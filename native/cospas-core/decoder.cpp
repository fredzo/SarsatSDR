/*
 * SarsatSDR
 * Copyright (C) 2026 Frederic BORRY - F4JRX
 * Authors: Frederic BORRY - F4JRX and Copilot (AI-assisted development).
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */

#include <cospas/decoder.hpp>
#include "frontend_mixer.hpp"
#include "candidate_activity.hpp"
#include "fgb_candidates.hpp"
#include "fgb_frame_gate.hpp"
#include "dsp_tables.hpp"

#include <fftw3.h>
#include <algorithm>
#include <cmath>
#include <deque>
#include <limits>
#include <numbers>
#include <optional>
#include <stdexcept>
#include <utility>

namespace cospas {
namespace {
constexpr double pi = std::numbers::pi;

int bch_order(int degree, int primitive, int correction_limit) {
    if (degree < 2 || degree > 8 || correction_limit < 1 || correction_limit > 6)
        throw std::invalid_argument("Unsupported BCH configuration");
    const int size = 1 << degree;
    if (primitive < size || primitive >= size * 2 || !(primitive & 1))
        throw std::invalid_argument("Invalid BCH primitive polynomial");
    return size - 1;
}

class Fft {
public:
    explicit Fft(int size) : size_(size), input_(fftwf_alloc_complex(size)),
                            output_(fftwf_alloc_complex(size)) {
        if (!input_ || !output_) {
            fftwf_free(input_);
            fftwf_free(output_);
            throw std::bad_alloc();
        }
        forward_ = fftwf_plan_dft_1d(size_, input_, output_, FFTW_FORWARD, FFTW_ESTIMATE);
        inverse_ = fftwf_plan_dft_1d(size_, input_, output_, FFTW_BACKWARD, FFTW_ESTIMATE);
        if (!forward_ || !inverse_) {
            if (forward_) fftwf_destroy_plan(forward_);
            if (inverse_) fftwf_destroy_plan(inverse_);
            fftwf_free(input_);
            fftwf_free(output_);
            throw std::runtime_error("Cannot initialize FFTW plans");
        }
    }
    ~Fft() {
        fftwf_destroy_plan(forward_);
        fftwf_destroy_plan(inverse_);
        fftwf_free(input_);
        fftwf_free(output_);
    }
    Fft(const Fft&) = delete;
    Fft& operator=(const Fft&) = delete;
    void set(int index, Sample value) {
        input_[index][0] = value.real();
        input_[index][1] = value.imag();
    }
    Sample at(int index) const { return {output_[index][0], output_[index][1]}; }
    void execute(bool inverse = false) { fftwf_execute(inverse ? inverse_ : forward_); }
private:
    int size_;
    fftwf_complex* input_;
    fftwf_complex* output_;
    fftwf_plan forward_{};
    fftwf_plan inverse_{};
};

class FirDecimator {
public:
    FirDecimator(std::span<const float> taps, int factor)
        : taps_(taps), delay_(taps.size()), factor_(factor) {}
    void reset() {
        std::fill(delay_.begin(), delay_.end(), Sample{});
        position_ = 0;
        phase_ = 0;
    }
    std::size_t process(std::span<const Sample> input, std::span<Sample> output) {
        std::size_t count = 0;
        for (const auto sample : input) {
            delay_[position_] = sample;
            if (phase_ == 0) {
                Sample sum{};
                auto p = position_;
                for (const auto tap : taps_) {
                    sum += delay_[p] * tap;
                    p = p == 0 ? taps_.size() - 1 : p - 1;
                }
                if (count >= output.size()) throw std::logic_error("FIR output capacity exceeded");
                output[count++] = sum;
            }
            position_ = (position_ + 1) % taps_.size();
            phase_ = (phase_ + 1) % factor_;
        }
        return count;
    }
private:
    std::span<const float> taps_;
    std::vector<Sample> delay_;
    int factor_;
    int phase_{};
    std::size_t position_{};
};

constexpr int resample_radius = 96;
constexpr int resample_phases = 128;
using ResampleKernels = std::array<std::array<float, 2 * resample_radius>, resample_phases>;

ResampleKernels resample_kernels(std::uint32_t rate, std::uint32_t target) {
    constexpr int radius = resample_radius;
    constexpr int phases = resample_phases;
    const double ratio = double(rate) / target;
    const double cutoff = std::min(0.45, 0.45 / ratio);
    ResampleKernels kernels{};
    for (int phase = 0; phase < phases; ++phase) {
        double sum = 0;
        for (int tap = -radius + 1; tap <= radius; ++tap) {
            const double x = tap - double(phase) / phases;
            const double sinc = std::abs(x) < 1e-12 ? 2 * cutoff :
                std::sin(2 * pi * cutoff * x) / (pi * x);
            const double window = 0.42 + 0.5 * std::cos(pi * x / radius) +
                                  0.08 * std::cos(2 * pi * x / radius);
            kernels[phase][tap + radius - 1] = float(sinc * window);
            sum += sinc * window;
        }
        for (auto& value : kernels[phase]) value = float(value / sum);
    }
    return kernels;
}

// WAV adaptation only; all decoder paths below run at their internal rates.
std::vector<Sample> resample(std::span<const Sample> input, std::uint32_t rate,
                             std::uint32_t target) {
    if (rate == target) return {input.begin(), input.end()};
    constexpr int radius = resample_radius;
    constexpr int phases = resample_phases;
    const double ratio = double(rate) / target;
    const auto kernels = resample_kernels(rate, target);
    const auto size = static_cast<std::size_t>(std::ceil(double(input.size()) / ratio));
    std::vector<Sample> result(size);
    for (std::size_t index = 0; index < size; ++index) {
        const double time = double(index) * ratio;
        const auto center = static_cast<std::int64_t>(time);
        const int phase = std::clamp(int((time - double(center)) * phases), 0, phases - 1);
        Sample value{};
        for (int tap = -radius + 1; tap <= radius; ++tap) {
            const auto p = center + tap;
            if (p >= 0 && static_cast<std::uint64_t>(p) < input.size())
                value += input[static_cast<std::size_t>(p)] * kernels[phase][tap + radius - 1];
        }
        result[index] = value;
    }
    return result;
}

std::vector<Sample> rtl_baseband_frontend(std::span<const Sample> input, std::uint32_t rate) {
    auto adapted = resample(input, rate, 921600);
    FirDecimator first(dsp_tables::rtl_frontend_fir_1, 2);
    FirDecimator second(dsp_tables::rtl_frontend_fir_2, 2);
    std::vector<Sample> intermediate((adapted.size() + 1) / 2);
    intermediate.resize(first.process(adapted, intermediate));
    std::vector<Sample> result((intermediate.size() + 1) / 2);
    result.resize(second.process(intermediate, result));
    return result;
}

class FgbChannel {
    enum class Demodulation { pll, differential, coherent };
public:
    FgbChannel(const DecoderSettings& settings, DecodeDiagnostics& diagnostics)
        : settings_(settings), diagnostics_(diagnostics), first_(dsp_tables::fgb_fir_1, 4),
          second_(dsp_tables::fgb_fir_2, 4), third_(dsp_tables::fgb_fir_3, 2) {}
    bool busy() const { return runtime_ms_ > -150; }
    bool active() const { return runtime_ms_ > 0; }
    double frequency() const { return frequency_; }
    float level_dbfs() const { return level_dbfs_; }
    float above_noise_db() const { return above_noise_db_; }
    std::optional<double> measured_carrier(const Frame& frame) const {
        if (frame.fgb_bit_start_sample < 0 ||
            std::size_t(frame.fgb_bit_start_sample) > count_ ||
            frame.raw_bits.size() > (count_ - std::size_t(frame.fgb_bit_start_sample)) / 18)
            return {};
        const auto offset = fgb_carrier_offset(std::span(carrier_).first(count_),
            std::size_t(frame.fgb_bit_start_sample), frame.raw_bits.size());
        return offset ? std::optional(frequency_ + *offset) : std::nullopt;
    }
    bool stable_preamble(const Frame& frame) const {
        return (acceptable(frame) && (frame.bch_count != 2 || frame.header_errors < 2 ||
                frame.corrected_errors[0] < 2 || frame.corrected_errors[1] < 2)) ||
            frame.fgb_bit_start_sample < 0 ||
            fgb_stable_preamble(std::span(carrier_).first(count_), std::size_t(frame.fgb_bit_start_sample));
    }
    bool broadband() const { return broadband_; }
    std::uint64_t start_sample() const { return start_; }
    bool take_history_trial() { return std::exchange(history_trial_, false); }
    void finish_trial() { runtime_ms_ = -1; }
    bool replaceable(std::uint64_t sample) const {
        return active() && !strong_ && sample >= start_ && sample - start_ <= 230400 / 10;
    }
    void observe(const FgbCandidates& candidates) {
        if (strong_) return;
        // Temporal-rise ranking can select a bin on the carrier's main-lobe flank.
        const int center = int(std::lround(frequency_ / FgbCandidates::bin_hz)) + 1023;
        for (int bin = center - 4; bin <= center + 4; ++bin)
            strong_ = strong_ || candidates.strong(bin);
    }
    void reset() {
        runtime_ms_ = -201;
        first_.reset();
        second_.reset();
        third_.reset();
    }
    void start(double frequency, std::uint64_t sample, float level_dbfs, float above_noise_db, bool broadband, bool strong = false) {
        broadband_ = broadband;
        strong_ = strong;
        late_ = false;
        late_differential_ = false;
        late_bch_checked_ = false;
        late_frame_bits_ = 144;
        history_trial_ = false;
        discarded_ = 0;
        frequency_ = frequency;
        level_dbfs_ = level_dbfs;
        above_noise_db_ = above_noise_db;
        start_ = sample;
        runtime_ms_ = float(settings_.fgb_runtime_ms);
        count_ = 0;
        next_header_offset_ = 1200;
        nco_phase_ = 0;
        phase_ = 0;
        frequency_error_ = 0;
        frequency_average_ = 0;
    }
    std::optional<Frame> process(std::span<const Sample> block) {
        // Original channel timer includes a 150 ms frequency reservation after each trial.
        if (runtime_ms_ >= -200) runtime_ms_ = float(runtime_ms_ - 6.94444L);
        if (runtime_ms_ <= 0) return {};
        for (std::size_t n = 0; n < block.size(); ++n) {
            mixed_[n] = block[n] * Sample(float(std::cos(nco_phase_)), float(std::sin(nco_phase_)));
            nco_phase_ = std::remainder(nco_phase_ - 2 * pi * frequency_ / 230400.0, 2 * pi);
        }
        const auto n1 = first_.process(std::span(mixed_).first(block.size()), stage1_);
        const auto n2 = second_.process(std::span(stage1_).first(n1), stage2_);
        const auto n3 = third_.process(std::span(stage2_).first(n2), stage3_);
        for (std::size_t n = 0; n < n3; ++n) {
            if (count_ >= discriminator_.size()) throw std::logic_error("FGB phase buffer full");
            const auto z = stage3_[n] * Sample(float(std::cos(phase_)), float(std::sin(phase_)));
            const float error = -std::atan2(z.imag(), z.real());
            discriminator_[count_] = error;
            carrier_[count_] = stage3_[n];
            phase_ += (count_ < 650 ? settings_.fgb_alpha : settings_.fgb_zeta) * error;
            if (count_ == 650) frequency_average_ /= 350.0f;
            if (count_ < 650) frequency_error_ += settings_.fgb_beta * error;
            else frequency_error_ = frequency_average_;
            if (count_ > 299 && count_ < 650) frequency_average_ += frequency_error_;
            if (frequency_error_ > 2 * pi) frequency_error_ -= float(2 * pi);
            else if (frequency_error_ < -2 * pi) frequency_error_ += float(2 * pi);
            phase_ += frequency_error_;
            ++count_;
        }
        if (!late_) {
            if (count_ < 3900) return {};
            if (count_ == 3900) {
                auto frame = synchronize();
                if (strong_ && (!frame || !acceptable(*frame))) {
                    auto recovered = recover_manchester();
                    if (!recovered) recovered = recover_fractional_manchester();
                    if (recovered && acceptable(*recovered)) frame = std::move(recovered);
                } else if (strong_ && frame && frame->corrected_errors[0] == 3) {
                    // At BCH capacity, confirm possible miscorrections with an exact, timing-supported word.
                    auto confirmed = recover_manchester({}, true);
                    if (confirmed) frame = std::move(confirmed);
                }
                if (!frame || !acceptable(*frame)) history_trial_ = modulated_carrier();
                if (frame || !strong_) {
                    runtime_ms_ = -1;
                    return frame;
                }
                runtime_ms_ = float(1000.0 * double(late_trial_samples - count_) / 7200);
            }
            if (!recover_late_header()) {
                if (count_ >= late_header_deadline) runtime_ms_ = -1;
                return {};
            }
        }
        if (!late_bch_checked_ && count_ >= late_header_offset + 106 * 18) {
            auto bits = slice(late_header_offset, 106,
                              late_differential_ ? Demodulation::differential : Demodulation::pll);
            auto one = BchDecoder(7, 0x89, 3).decode(std::span(bits).subspan(24, 82));
            if (!late_differential_ && (!one.valid || one.corrected_errors > settings_.fgb_max_errors)) {
                bits = slice(late_header_offset, 106, Demodulation::differential);
                bool test = false;
                if (header_errors(bits, test) == 0 &&
                    (test ? settings_.fgb_self_test : settings_.fgb_normal)) {
                    one = BchDecoder(7, 0x89, 3).decode(std::span(bits).subspan(24, 82));
                    late_differential_ = one.valid && one.corrected_errors <= settings_.fgb_max_errors;
                }
            }
            if (!one.valid || one.corrected_errors > settings_.fgb_max_errors) {
                runtime_ms_ = -1;
                return {};
            }
            late_bch_checked_ = true;
            late_frame_bits_ = one.bits[0] ? 144 : 112;
        }
        if (count_ < late_header_offset + late_frame_bits_ * 18) return {};
        runtime_ms_ = -1;
        auto frame = synchronize(late_header_offset,
                                 late_differential_ ? Demodulation::differential : Demodulation::pll);
        if (!frame || !acceptable(*frame)) {
            auto recovered = recover_manchester(late_header_offset);
            if (recovered && acceptable(*recovered)) return recovered;
        }
        return frame;
    }
private:
    static constexpr std::size_t late_header_offset = 1152;
    static constexpr std::size_t late_trial_samples = 900 * 7200 / 1000;
    static constexpr std::size_t late_header_deadline = late_trial_samples - (144 - 24) * 18;

    bool acceptable(const Frame& frame) const {
        return frame.bch_valid[0] && frame.bch_valid[1] &&
            frame.corrected_errors[0] <= settings_.fgb_max_errors &&
            frame.corrected_errors[1] <= settings_.fgb_bch2_max_errors;
    }
    bool modulated_carrier() const {
        for (std::size_t timing = 0; timing < 18; ++timing) {
            double real = 0, weight = 0;
            for (auto offset = 650 + timing; offset + 18 <= count_; offset += 18) {
                const auto product = half_product(offset);
                real += product.real();
                weight += std::abs(product);
            }
            if (weight > 0 && real < -.25 * weight) return true;
        }
        return false;
    }
    std::optional<Frame> recover_manchester(std::optional<std::size_t> header = {},
                                          bool exact = false) const {
        for (int attempt = 0; attempt < 3; ++attempt) {
            if (header && attempt == 1) continue;
            const auto method = attempt == 2 ? Demodulation::coherent : Demodulation::differential;
            auto best = header.value_or(800);
            if (!header) {
                float score = 0;
                for (std::size_t offset = 800; offset < 1200; ++offset) {
                    const auto value = sync_score(offset, method, attempt != 0);
                    if (value > score) { score = value; best = offset; }
                }
            }
            // Try at most one Manchester half-symbol of timing uncertainty on either side.
            std::optional<Frame> recovered;
            int support = 0;
            for (int step = 0; step < 17; ++step) {
                const int delta = step == 0 ? 0 : (step & 1 ? -(step + 1) / 2 : step / 2);
                const auto offset = std::size_t(int(best) + delta);
                if (offset + (late_ ? late_frame_bits_ : 144) * 18 > count_) continue;
                auto frame = synchronize(offset, method);
                if (!frame || !acceptable(*frame) || (exact && frame->corrected_errors[0] != 0)) continue;
                if (recovered) {
                    if (!same_protected_word(*frame, *recovered)) return {};
                } else recovered = std::move(frame);
                ++support;
            }
            if (support >= 2) return recovered;
        }
        return {};
    }
    static bool same_protected_word(const Frame& frame, const Frame& other) {
        const auto end = frame.bch_count == 2 ? 144 : 106;
        return frame.self_test == other.self_test && frame.bch_count == other.bch_count &&
            std::equal(frame.corrected_bits.begin() + 24, frame.corrected_bits.begin() + end,
                       other.corrected_bits.begin() + 24);
    }
    std::optional<Frame> recover_fractional_manchester() const {
        std::optional<Frame> recovered;
        int support = 0;
        // Last resort: exact header, at most one BCH correction, and timing consensus.
        for (int step = 0; step < 1600; ++step) {
            const auto offset = std::size_t(800 + step / 4);
            const float fraction = float(step % 4) / 4;
            bool test = false;
            if (header_errors(slice(offset, 24, Demodulation::differential, fraction), test) != 0 ||
                (test ? !settings_.fgb_self_test : !settings_.fgb_normal)) continue;
            auto frame = synchronize(offset, Demodulation::differential, fraction);
            if (!frame || !acceptable(*frame) ||
                frame->corrected_errors[0] + frame->corrected_errors[1] > 1) continue;
            if (recovered) {
                if (!same_protected_word(*frame, *recovered)) return {};
                if (frame->corrected_errors[0] + frame->corrected_errors[1] <
                    recovered->corrected_errors[0] + recovered->corrected_errors[1])
                    recovered = std::move(frame);
            } else recovered = std::move(frame);
            ++support;
        }
        return support >= 2 ? std::move(recovered) : std::nullopt;
    }
    std::pair<Sample, Sample> half_sums(std::size_t offset, float fraction = 0) const {
        Sample first{}, second{};
        for (int n = 1; n < 8; ++n) first += carrier_[offset + std::size_t(n)];
        for (int n = 10; n < 17; ++n) second += carrier_[offset + std::size_t(n)];
        if (fraction != 0) {
            first += fraction * (carrier_[offset + 8] - carrier_[offset + 1]);
            second += fraction * (carrier_[offset + 17] - carrier_[offset + 10]);
        }
        return {first, second};
    }
    Sample half_product(std::size_t offset, float fraction = 0) const {
        const auto [first, second] = half_sums(offset, fraction);
        // Remove residual carrier rotation between Manchester halves, not the PLL's data phase.
        const float rotation = -9 * frequency_average_;
        return first * std::conj(second) * Sample(std::cos(rotation), std::sin(rotation));
    }
    float coherent_value(std::size_t offset) const {
        const auto rotation = std::polar(1.0f, 4.5f * frequency_average_);
        const auto [first, second] = half_sums(offset);
        const auto difference = first * std::conj(rotation) - second * rotation;
        Sample reference{};
        // Manchester halves cancel data phase in their sum; nearby symbols retain the fading carrier.
        for (int delta = -8; delta <= 8; ++delta) {
            const auto position = static_cast<std::ptrdiff_t>(offset) + delta * 18;
            if (position < 0 || std::size_t(position) + 17 > count_) continue;
            const auto [a, b] = half_sums(std::size_t(position));
            reference += (a * std::conj(rotation) + b * rotation) *
                std::polar(1.0f, float(delta * 18) * frequency_average_);
        }
        return (difference * std::conj(reference)).imag();
    }
    float sync_score(std::size_t offset, Demodulation method = Demodulation::pll,
                     bool full_header = false) const {
        float score = 0;
        if (method != Demodulation::pll) {
            float normal = 0, test = 0;
            for (int bit = 0; bit < (full_header ? 24 : 16); ++bit) {
                const auto position = offset + std::size_t(bit * 18);
                const float value = method == Demodulation::coherent ? coherent_value(position) : half_product(position).imag();
                normal += ((0xFFFE2F >> (23 - bit)) & 1 ? 1 : -1) * value;
                test += ((0xFFFED0 >> (23 - bit)) & 1 ? 1 : -1) * value;
            }
            return std::max(settings_.fgb_normal ? normal : 0, settings_.fgb_self_test ? test : 0);
        }
        for (int bit = 0; bit < 16; ++bit) {
            for (int half = 0; half < 2; ++half)
                for (int n = 0; n < 9; ++n) {
                    const float value = discriminator_[offset++];
                    score += ((bit < 15) == (half == 0)) ? -value : value;
                }
        }
        return score / 288.0f;
    }
    Bits slice(std::size_t offset, std::size_t length = 144, Demodulation method = Demodulation::pll,
               float fraction = 0) const {
        Bits bits(length);
        for (std::size_t bit = 0; bit < bits.size(); ++bit) {
            if (method != Demodulation::pll) {
                const auto position = offset + bit * 18;
                bits[bit] = (method == Demodulation::coherent ? coherent_value(position) :
                    half_product(position, fraction).imag()) > 0;
                continue;
            }
            float first = 0, second = 0;
            for (int n = 1; n < 8; ++n) first += discriminator_[offset + bit * 18 + std::size_t(n)];
            for (int n = 10; n < 17; ++n) second += discriminator_[offset + bit * 18 + std::size_t(n)];
            bits[bit] = first <= second;
        }
        return bits;
    }
    bool recover_late_header() {
        std::size_t best = 0;
        float score = 0;
        const auto first_offset = next_header_offset_;
        for (; next_header_offset_ + 24 * 18 <= count_ &&
               next_header_offset_ + 144 * 18 <= late_trial_samples; ++next_header_offset_) {
            const auto offset = next_header_offset_;
            const auto bits = slice(offset, 24);
            bool self_test = false;
            if (header_errors(bits, self_test) != 0 ||
                (self_test ? !settings_.fgb_self_test : !settings_.fgb_normal))
                continue;
            const float value = sync_score(offset);
            if (value > score) { score = value; best = offset; }
        }
        if (best == 0) {
            for (auto offset = first_offset; offset < next_header_offset_; ++offset) {
                const auto bits = slice(offset, 24, Demodulation::differential);
                bool test = false;
                if (header_errors(bits, test) != 0 ||
                    (test ? !settings_.fgb_self_test : !settings_.fgb_normal)) continue;
                const auto value = sync_score(offset, Demodulation::differential);
                if (value > score) { score = value; best = offset; }
            }
            late_differential_ = best != 0;
        }
        if (best == 0) return false;
        // Retain the PLL state, but move the late header into the normal trace window.
        discarded_ = best - late_header_offset;
        std::move(discriminator_.begin() + static_cast<std::ptrdiff_t>(discarded_),
                  discriminator_.begin() + static_cast<std::ptrdiff_t>(count_), discriminator_.begin());
        std::move(carrier_.begin() + static_cast<std::ptrdiff_t>(discarded_),
                  carrier_.begin() + static_cast<std::ptrdiff_t>(count_), carrier_.begin());
        count_ -= discarded_;
        late_ = true;
        return true;
    }
    static int votes(const Bits& bits) {
        return int(std::count(bits.begin(), bits.begin() + 15, std::uint8_t(1))) + (bits[15] == 0);
    }
    static int header_errors(const Bits& bits, bool& self_test) { return fgb_header_errors(bits, self_test); }
    std::optional<Frame> synchronize(std::optional<std::size_t> header = {},
                                    Demodulation method = Demodulation::pll, float fraction = 0) const {
        std::size_t best = header.value_or(800);
        float score = 0;
        if (!header) {
            for (std::size_t offset = 800; offset < 1200; ++offset) {
                const float value = sync_score(offset, method);
                if (value > score) { score = value; best = offset; }
            }
        }
        const auto length = late_ ? late_frame_bits_ : 144;
        Bits bits = slice(best, length, method, fraction);
        std::size_t bit_start = best;
        bool self_test = false;
        int errors = header_errors(bits, self_test);
        if (errors != 0) {
            for (const int delta : {-18, 18}) {
                const auto offset = static_cast<std::size_t>(static_cast<int>(best) + delta);
                if (offset + length * 18 > count_) continue;
                auto alternative = slice(offset, length, method, fraction);
                bool alternative_test = false;
                const int alternative_errors = header_errors(alternative, alternative_test);
                if (alternative_errors < errors) {
                    bits = std::move(alternative);
                    bit_start = static_cast<std::size_t>(static_cast<int>(best) + delta);
                    errors = alternative_errors;
                    self_test = alternative_test;
                }
                if (errors == 0) break;
            }
        }
        const int count = votes(bits);
        diagnostics_.fgb_max_sync_votes = std::max(diagnostics_.fgb_max_sync_votes, count);
        if (method == Demodulation::pll && diagnostics_.fgb_trial_count < diagnostics_.fgb_trials.size())
            diagnostics_.fgb_trials[diagnostics_.fgb_trial_count++] =
                {double(start_) / 230400, frequency_, count, int(best + discarded_)};
        if (errors > settings_.fgb_header_errors) return {};
        if (late_ && errors != 0) return {};
        if (self_test ? !settings_.fgb_self_test : !settings_.fgb_normal) return {};
        const auto one = BchDecoder(7, 0x89, 3).decode(std::span(bits).subspan(24, 82));
        if ((!one.valid || one.corrected_errors > settings_.fgb_max_errors) &&
            !settings_.show_bch_failures && !settings_.show_fgb_bch_failures)
            return {};
        const auto& pdf1 = one.valid ? one.bits : std::vector<std::uint8_t>(bits.begin() + 24, bits.begin() + 106);
        const bool long_frame = pdf1[0] != 0;
        // Orbitography user protocol (bit 26 = 1, bits 37-39 = 000) carries no BCH-2.
        const bool orbitography = pdf1[1] != 0 && !pdf1[12] && !pdf1[13] && !pdf1[14];
        const bool has_bch2 = long_frame && !orbitography;
        auto two = has_bch2 ? BchDecoder(6, 0x43, 2).decode(std::span(bits).subspan(106, 38)) : BchResult{};
        if (two.valid && two.corrected_errors > settings_.fgb_bch2_max_errors) two.valid = false;
        Frame frame;
        frame.generation = 1;
        frame.self_test = self_test;
        frame.header_errors = errors;
        frame.fgb_bit_start_sample = static_cast<int>(bit_start) + int(std::lround(fraction));
        frame.bch_count = has_bch2 ? 2 : 1;
        frame.time_seconds = double(start_) / 230400.0 + double(discarded_) / 7200.0;
        frame.frequency_offset_hz = frequency_;
        frame.raw_bits = bits;
        frame.corrected_bits = std::move(bits);
        std::copy(one.bits.begin(), one.bits.end(), frame.corrected_bits.begin() + 24);
        if (two.valid) std::copy(two.bits.begin(), two.bits.end(), frame.corrected_bits.begin() + 106);
        frame.corrected_errors = {one.corrected_errors, two.valid ? two.corrected_errors : 0};
        frame.bch_valid = {one.valid, !has_bch2 || two.valid};
        if (!long_frame) { frame.raw_bits.resize(112); frame.corrected_bits.resize(112); }
        frame.phase_error.assign(discriminator_.begin(), discriminator_.begin() + static_cast<std::ptrdiff_t>(count_));
        return frame;
    }
    const DecoderSettings& settings_;
    DecodeDiagnostics& diagnostics_;
    FirDecimator first_, second_, third_;
    float runtime_ms_{-201};
    float level_dbfs_{}, above_noise_db_{};
    bool broadband_{}, strong_{}, late_{}, late_bch_checked_{}, history_trial_{};
    bool late_differential_{};
    double frequency_{}, nco_phase_{};
    float phase_{}, frequency_error_{}, frequency_average_{};
    std::uint64_t start_{};
    std::size_t count_{}, discarded_{}, late_frame_bits_{144};
    std::size_t next_header_offset_{1200};
    std::array<Sample, 1600> mixed_{};
    std::array<Sample, 400> stage1_{};
    std::array<Sample, 100> stage2_{};
    std::array<Sample, 50> stage3_{};
    std::array<float, 4400> discriminator_{};
    std::array<Sample, 4400> carrier_{};
};

class FgbDecoder {
    static constexpr std::size_t pre_trigger_blocks = 32;
    static constexpr std::size_t history_blocks = 112;
public:
    FgbDecoder(const DecoderSettings& configuration, DecodeDiagnostics& counters)
        : settings(configuration), diagnostics(counters), fft(2048), frame_gate(settings),
          channels{FgbChannel(settings, diagnostics), FgbChannel(settings, diagnostics),
                   FgbChannel(settings, diagnostics), FgbChannel(settings, diagnostics),
                   FgbChannel(settings, diagnostics), FgbChannel(settings, diagnostics),
                   FgbChannel(settings, diagnostics), FgbChannel(settings, diagnostics),
                   FgbChannel(settings, diagnostics), FgbChannel(settings, diagnostics),
                   FgbChannel(settings, diagnostics), FgbChannel(settings, diagnostics),
                   FgbChannel(settings, diagnostics), FgbChannel(settings, diagnostics),
                   FgbChannel(settings, diagnostics), FgbChannel(settings, diagnostics),
                   FgbChannel(settings, diagnostics), FgbChannel(settings, diagnostics),
                   FgbChannel(settings, diagnostics), FgbChannel(settings, diagnostics)} {
        // FFT window: twice a 1024-point Blackman, then 1024 zeros.
        for (std::size_t n = 0; n < window.size() / 2; ++n)
            window[n] = float(2 * (0.42 - 0.5 * std::cos(2 * pi * double(n) / 1024) +
                                        0.08 * std::cos(4 * pi * double(n) / 1024)));
    }
    void reset() {
        average.fill(0);
        available = 0;
        base = 0;
        frame_gate.reset();
        history.clear();
        pending.clear();
        for (auto& channel : channels) channel.reset();
    }
    void process(std::span<const Sample> block, std::vector<Frame>& frames) {
        if (block.size() != 1600) throw std::logic_error("Invalid FGB processing block");
        history.emplace_back();
        std::copy(block.begin(), block.end(), history.back().begin());
        if (history.size() > history_blocks) history.pop_front();
        const auto active_channels = std::span(channels).first(std::size_t(settings.fgb_max_candidates));
        for (std::size_t n = 0; n < 800; ++n) spectrum_buffer[available + n] = block[n * 2];
        available += 800;
        if (available >= 2048) {
            for (int n = 0; n < 2048; ++n)
                fft.set(n, spectrum_buffer[std::size_t(n)] * window[std::size_t(n)]);
            fft.execute();
            for (int n = 0; n < 2048; ++n) {
                const int bin = (n + 1024) % 2048;
                const float squared = std::norm(fft.at(bin));
                power[std::size_t(n)] = squared > 0 ? 10 * std::log10(squared) - 58.0f : -200.0f;
                average[std::size_t(n)] = settings.fgb_average * power[std::size_t(n)] +
                    (1 - settings.fgb_average) * average[std::size_t(n)];
                difference[std::size_t(n)] = power[std::size_t(n)] - average[std::size_t(n)];
            }
            const FgbCandidates candidates(power, difference, settings);
            for (auto& channel : active_channels) {
                if (channel.active()) channel.observe(candidates);
                if (!channel.replaceable(base)) continue;
                std::array<FgbCandidates::Occupied, fgb_channel_count> others{};
                std::size_t other_count = 0;
                for (const auto& other : active_channels)
                    if (&other != &channel && other.busy())
                        others[other_count++] = {other.frequency(), other.broadband()};
                const int bin = int(std::lround(channel.frequency() / FgbCandidates::bin_hz)) + 1023;
                const auto peak = candidates.select(std::span(others).first(other_count), false, true, bin - 49, bin + 49);
                if (peak.rise < settings.fgb_over_peak_db || std::abs(peak.bin - bin) < 9 ||
                    power[std::size_t(peak.bin)] < power[std::size_t(bin)] + 6) continue;
                channel.reset();
                channel.start(peak.frequency(), base,
                    power[std::size_t(peak.bin)] + 58 - float(20 * std::log10(2048 * .42)),
                    peak.rise, peak.broadband);
                channel.observe(candidates);
                ++diagnostics.fgb_candidates;
            }
            std::array<FgbCandidates::Occupied, fgb_channel_count> occupied{};
            std::size_t count = 0;
            for (auto& channel : active_channels) {
                if (channel.busy()) occupied[count++] = {channel.frequency(), channel.broadband()};
            }
            const auto initial_count = count;
            const auto pressure_limit = std::size_t(settings.fgb_max_candidates);
            while (count < pressure_limit) {
                const auto peak = candidates.select(std::span(occupied).first(count), false);
                if (peak.rise < settings.fgb_over_peak_db) break;
                occupied[count++] = {peak.frequency(), peak.broadband};
            }
            const bool congested = count >= pressure_limit;
            count = initial_count;
            const auto history_start = base + 1600 - history.size() * 1600;
            std::erase_if(pending, [&](const auto& entry) { return entry.start < history_start; });
            for (auto& channel : active_channels) {
                if (channel.busy() || pending.empty()) continue;
                const auto best = std::max_element(pending.begin(), pending.end(), [](const auto& a, const auto& b) {
                    if (a.strong != b.strong) return !a.strong;
                    return a.peak.rise < b.peak.rise;
                });
                const auto entry = *best;
                pending.erase(best);
                channel.start(entry.peak.frequency(), entry.start, entry.level, entry.peak.rise,
                              entry.peak.broadband, entry.strong);
                for (auto n = std::size_t((entry.start - history_start) / 1600); n + 1 < history.size(); ++n) {
                    auto frame = channel.process(history[n]);
                    if (frame) {
                        const auto carrier = channel.measured_carrier(*frame);
                        const auto stable = channel.stable_preamble(*frame);
                        frame_gate.accept(std::move(*frame), base, frames, carrier, stable);
                    }
                }
                if (channel.busy()) occupied[count++] = {entry.peak.frequency(), entry.peak.broadband};
                ++diagnostics.fgb_candidates;
            }
            const auto candidate = [&] { return candidates.select(std::span(occupied).first(count), congested); };
            for (auto& channel : active_channels) {
                if (channel.busy()) continue;
                const auto selected = candidate();
                const auto best = selected.bin;
                const auto peak = selected.rise;
                diagnostics.fgb_max_peak_db = std::max(diagnostics.fgb_max_peak_db, peak);
                if (peak >= settings.fgb_over_peak_db) {
                    ++diagnostics.fgb_candidates;
                    channel.start(selected.frequency(), base,
                                  power[std::size_t(best)] + 58 - float(20 * std::log10(2048 * .42)),
                                  peak, selected.broadband);
                    channel.observe(candidates);
                    occupied[count++] = {selected.frequency(), selected.broadband};
                }
            }
            if (std::all_of(active_channels.begin(), active_channels.end(), [](const auto& channel) { return channel.busy(); })) {
                const auto missed = candidates.select(std::span(occupied).first(count), congested, true);
                if (base + block.size() >= 3 * 230400 && missed.rise >= settings.fgb_over_peak_db)
                    ++diagnostics.fgb_capacity_rejections;
                for (int attempt = 0; attempt < 3; ++attempt) {
                    std::array<FgbCandidates::Occupied, 2 * fgb_channel_count> tracked{};
                    std::copy_n(occupied.begin(), count, tracked.begin());
                    auto tracked_count = count;
                    for (const auto& entry : pending)
                        tracked[tracked_count++] = {entry.peak.frequency(), entry.peak.broadband};
                    const auto peak = candidates.select(std::span(tracked).first(tracked_count), congested);
                    if (peak.rise < settings.fgb_over_peak_db) break;
                    const PendingPeak entry{peak, base, power[std::size_t(peak.bin)] + 58 -
                        float(20 * std::log10(2048 * .42)), candidates.strong(peak.bin)};
                    if (pending.size() < fgb_channel_count) {
                        pending.push_back(entry);
                    } else {
                        const auto weakest = std::min_element(pending.begin(), pending.end(), [](const auto& a, const auto& b) {
                            if (a.strong != b.strong) return !a.strong;
                            return a.peak.rise < b.peak.rise;
                        });
                        if ((!entry.strong && weakest->strong) ||
                            (entry.strong == weakest->strong && entry.peak.rise <= weakest->peak.rise + 2))
                            break;
                        *weakest = entry;
                    }
                }
            }
            std::move(spectrum_buffer.begin() + 2048, spectrum_buffer.begin() + static_cast<std::ptrdiff_t>(available),
                      spectrum_buffer.begin());
            available -= 2048;
        }
        for (auto& channel : active_channels) {
            auto frame = channel.process(block);
            std::optional<double> replay_carrier;
            bool history_recovered = false;
            if (channel.take_history_trial() && channel.start_sample() >= pre_trigger_blocks * 1600) {
                const auto replay_start = channel.start_sample() - pre_trigger_blocks * 1600;
                const auto history_start = base + 1600 - history.size() * 1600;
                if (replay_start >= history_start) {
                    // A late detector can start after the header; retry once with retained pre-trigger I/Q.
                    DecodeDiagnostics replay_diagnostics;
                    FgbChannel replay(settings, replay_diagnostics);
                    replay.start(channel.frequency(), replay_start, channel.level_dbfs(), channel.above_noise_db(), channel.broadband(), true);
                    for (auto n = std::size_t((replay_start - history_start) / 1600); n < history.size(); ++n) {
                        auto recovered = replay.process(history[n]);
                        if (recovered && recovered->header_errors == 0 && recovered->bch_valid[0] &&
                            recovered->bch_valid[1] && recovered->corrected_errors[0] == 0 &&
                            recovered->corrected_errors[1] == 0) {
                            replay_carrier = replay.measured_carrier(*recovered);
                            history_recovered = true;
                            frame = std::move(recovered);
                            channel.finish_trial();
                            break;
                        }
                    }
                }
            }
            if (!frame) continue;
            const auto carrier = history_recovered ? replay_carrier : channel.measured_carrier(*frame);
            const auto stable = history_recovered || channel.stable_preamble(*frame);
            frame_gate.accept(std::move(*frame), base, frames, carrier, stable);
        }
        frame_gate.advance(base, frames);
        for (std::size_t n = 0; n < channels.size(); ++n)
            diagnostics.fgb_channels[n] = {channels[n].active(), channels[n].frequency(),
                channels[n].level_dbfs(), channels[n].above_noise_db()};
        base += 1600;
    }
    void finish(std::vector<Frame>& frames) { frame_gate.finish(frames); }
private:
    struct PendingPeak {
        FgbCandidates::Peak peak;
        std::uint64_t start;
        float level;
        bool strong;
    };
    const DecoderSettings& settings;
    DecodeDiagnostics& diagnostics;
    Fft fft;
    FgbFrameGate frame_gate;
    std::array<float, 2048> average{};
    std::array<float, 2048> power{};
    std::array<float, 2048> difference{};
    std::array<float, 2048> window{};
    std::array<FgbChannel, fgb_channel_count> channels;
    std::array<Sample, 2848> spectrum_buffer{};
    std::deque<std::array<Sample, 1600>> history;
    std::vector<PendingPeak> pending;
    std::size_t available{};
    std::uint64_t base{};
};

std::vector<Frame> decode_fgb(std::span<const Sample> input, const DecoderSettings& settings,
                              DecodeDiagnostics& diagnostics) {
    FgbDecoder decoder(settings, diagnostics);
    std::vector<Frame> frames;
    for (std::size_t base = 0; base + 1600 <= input.size(); base += 1600)
        decoder.process(input.subspan(base, 1600), frames);
    decoder.finish(frames);
    return frames;
}

float prn_value(bool test, int component, std::size_t chip, bool interpolate) {
    const auto& packed = test ? dsp_tables::test_prn : dsp_tables::normal_prn;
    const auto level = [&](std::size_t index) {
        const auto bit = std::size_t(component) * 38400 + index;
        return (packed[bit / 8] >> (bit % 8)) & 1 ? 1.0f : -1.0f;
    };
    const float current = level(chip);
    return interpolate ? 0.75f * current + 0.25f * level(chip ? chip - 1 : 0) : current;
}

enum class SgbTracking { standard, quarter, interpolated_quarter };

std::optional<Frame> despread(std::span<const Sample> input, std::size_t start,
                              bool test, int frequency_bin, float score,
                              const DecoderSettings& settings, DecodeDiagnostics& diagnostics,
                              bool retain_failure = false, SgbTracking tracking = SgbTracking::standard) {
    const bool interpolate = tracking == SgbTracking::interpolated_quarter;
    if (start + 76800 + std::size_t(interpolate) > input.size()) return {};
    Frame frame;
    frame.generation = 2;
    frame.self_test = test;
    frame.time_seconds = (double(start) + (interpolate ? .5 : 0)) / 76800;
    frame.detection_level = score;
    frame.raw_bits.resize(250);
    frame.phase_error.reserve(600);
    frame.recovered_i.reserve(150);
    frame.recovered_q.reserve(150);
    float frequency = float(-frequency_bin * 150 + 90);
    float oscillator_phase = 0, filtered_error = 0;
    float previous_q = 1, polarity = 0, quality_numerator = 0, quality_denominator = 0;
    std::size_t chip = 0, sample = start;
    for (int bit = 0; bit < 150; ++bit) {
        float recovered_i = 0, recovered_q = 0;
        float error = 0;
        for (int quarter = 0; quarter < 4; ++quarter) {
            float quarter_i = 0, quarter_q = 0;
            float cross_i = 0, cross_q = 0;
            for (int n = 0; n < 128; ++n) {
                auto value = input[sample++];
                if (interpolate) value = .5f * (value + input[sample]);
                const auto mixed = value *
                    Sample(float(std::cos(oscillator_phase)), float(std::sin(oscillator_phase)));
                oscillator_phase = float(std::remainder(oscillator_phase + 2 * pi * frequency / 76800.0, 2 * pi));
                const float prn_i = prn_value(test, 0, chip, settings.prn_alignment != 2);
                if (n & 1) previous_q = prn_value(test, 1, chip, settings.prn_alignment != 2);
                quarter_i += -mixed.imag() * prn_i;
                quarter_q += mixed.real() * previous_q;
                cross_i += mixed.real() * prn_i;
                cross_q += mixed.imag() * previous_q;
                if (n & 1) ++chip;
            }
            recovered_i += quarter_i;
            recovered_q += quarter_q;
            const auto feedback_i = tracking == SgbTracking::standard ? recovered_i : quarter_i;
            const auto feedback_q = tracking == SgbTracking::standard ? recovered_q : quarter_q;
            if (feedback_i > 0) cross_i = -cross_i;
            if (feedback_q > 0) cross_q = -cross_q;
            const float amplitude = std::abs(feedback_i) + std::abs(feedback_q);
            error = amplitude == 0 ? 0 : (cross_i + cross_q) * settings.sgb_feedback / amplitude;
            error = std::clamp(error, -1.5f, 1.5f);
            filtered_error = (1 - settings.sgb_filter) * error + settings.sgb_filter * filtered_error;
            frequency += filtered_error * settings.sgb_frequency_gain;
            oscillator_phase = float(std::remainder(oscillator_phase + filtered_error * settings.sgb_phase_gain, 2 * pi));
            frame.phase_error.push_back(error);
        }
        recovered_i /= 512;
        recovered_q /= 512;
        frame.recovered_i.push_back(recovered_i);
        frame.recovered_q.push_back(recovered_q);
        if (bit > 19 && bit < 25) {
            polarity += recovered_i + recovered_q;
            quality_numerator += recovered_i * recovered_q;
            quality_denominator += std::abs(recovered_i) * std::abs(recovered_q);
        }
        if (bit == 24 && settings.quality_check &&
            (quality_denominator == 0 || quality_numerator / quality_denominator < 0.85f)) {
            ++diagnostics.sgb_quality_rejections;
            return {};
        }
        if (bit >= 25) {
            frame.raw_bits[std::size_t((bit - 25) * 2)] = (recovered_i <= 0) == (polarity >= 0);
            frame.raw_bits[std::size_t((bit - 25) * 2 + 1)] = (recovered_q <= 0) == (polarity >= 0);
        }
    }
    const auto result = BchDecoder(8, 0x11d, 6).decode(frame.raw_bits);
    if ((!result.valid || result.corrected_errors > settings.sgb_max_errors) &&
        !settings.show_bch_failures && !retain_failure) {
        ++diagnostics.sgb_bch_rejections;
        return {};
    }
    frame.corrected_bits = result.bits;
    frame.corrected_errors = {result.corrected_errors, 0};
    frame.bch_valid = {result.valid, true};
    frame.frequency_offset_hz = -frequency;
    return frame;
}

bool restore_sgb_polarity(Frame& frame, bool adjacent_confidence = false) {
    std::array<float, 125> stress{};
    for (std::size_t n = 0; n < stress.size(); ++n)
        for (std::size_t quarter = 0; quarter < 4; ++quarter)
            stress[n] = std::max(stress[n], std::abs(frame.phase_error[(n + 25) * 4 + quarter]));
    std::vector<std::size_t> peaks;
    for (std::size_t n = 1; n + 1 < stress.size(); ++n) {
        if (stress[n] < 1.49f || stress[n] <= stress[n - 1]) continue;
        auto end = n;
        while (end + 1 < stress.size() && stress[end + 1] == stress[n]) ++end;
        if (end + 1 == stress.size() || stress[end + 1] >= stress[n]) { n = end; continue; }
        float left = stress[n], right = stress[n];
        for (auto p = n; p > 0 && stress[p - 1] <= stress[n]; --p) left = std::min(left, stress[p - 1]);
        for (auto p = end + 1; p < stress.size() && stress[p] <= stress[n]; ++p) right = std::min(right, stress[p]);
        if (stress[n] - std::max(left, right) >= .2f) peaks.push_back((n + end) / 2);
        n = end;
    }
    const BchDecoder bch(8, 0x11d, 6);
    Bits restored;
    std::vector<std::size_t> selected;
    std::optional<std::size_t> weak_decision;
    std::vector<std::vector<std::size_t>> hypotheses;
    for (const int shift : {0, -1, 1}) {
        std::vector<std::size_t> boundaries;
        for (const auto peak : peaks) {
            const int position = int(peak) + shift;
            if (position > 0 && position < 125) boundaries.push_back(std::size_t(position));
        }
        hypotheses.push_back(std::move(boundaries));
    }
    std::vector<std::size_t> fading_boundaries;
    std::array<float, 125> fading_stress{};
    for (std::size_t n = 1; n < stress.size(); ++n) {
        fading_stress[n] = stress[n] / std::max(1e-6f,
            std::hypot(frame.recovered_i[n + 24], frame.recovered_q[n + 24]));
        fading_boundaries.push_back(n);
    }
    std::stable_sort(fading_boundaries.begin(), fading_boundaries.end(),
                     [&](auto a, auto b) { return fading_stress[a] > fading_stress[b]; });
    fading_boundaries.resize(24);
    std::sort(fading_boundaries.begin(), fading_boundaries.end());
    hypotheses.push_back(std::move(fading_boundaries));
    if (adjacent_confidence) {
        std::vector<std::size_t> boundaries;
        for (std::size_t n = 1; n < stress.size(); ++n) boundaries.push_back(n);
        const auto confidence = [&](auto n) {
            return std::min(std::hypot(frame.recovered_i[n + 24], frame.recovered_q[n + 24]),
                            std::hypot(frame.recovered_i[n + 25], frame.recovered_q[n + 25]));
        };
        std::stable_sort(boundaries.begin(), boundaries.end(),
                         [&](auto a, auto b) { return confidence(a) < confidence(b); });
        boundaries.resize(24);
        std::sort(boundaries.begin(), boundaries.end());
        hypotheses.push_back(std::move(boundaries));
    }
    for (std::size_t alignment = 0; alignment < hypotheses.size(); ++alignment) {
        if (alignment >= 3 && !restored.empty()) break;
        const auto& boundaries = hypotheses[alignment];
        if (boundaries.empty() || boundaries.size() > 24) continue;
        const auto transitions = bch.sgb_polarity_transitions(frame.raw_bits, boundaries);
        if (transitions.empty()) continue;
        auto bits = frame.raw_bits;
        for (const auto boundary : transitions)
            for (auto n = boundary * 2; n < bits.size(); ++n) bits[n] ^= 1;
        const auto checked = bch.decode(bits);
        if (!checked.valid || checked.corrected_errors != 0)
            throw std::logic_error("SGB polarity reconstruction failed exact BCH validation");
        if (!restored.empty() && restored != bits) return false;
        restored = std::move(bits);
        selected = transitions;
    }
    if (restored.empty() && adjacent_confidence) {
        std::vector<std::size_t> decisions;
        for (std::size_t n = 0; n < frame.raw_bits.size(); ++n) decisions.push_back(n);
        const auto confidence = [&](auto n) {
            return std::abs(n % 2 ? frame.recovered_q[n / 2 + 25] : frame.recovered_i[n / 2 + 25]);
        };
        std::stable_sort(decisions.begin(), decisions.end(),
                         [&](auto a, auto b) { return confidence(a) < confidence(b); });
        decisions.resize(8);
        // A weak I/Q decision can coexist with phase slips; retain the exact parity constraints.
        for (const auto decision : decisions) {
            auto bits = frame.raw_bits;
            bits[decision] ^= 1;
            const auto transitions = bch.sgb_polarity_transitions(bits, hypotheses.back());
            if (transitions.empty()) continue;
            for (const auto boundary : transitions)
                for (auto n = boundary * 2; n < bits.size(); ++n) bits[n] ^= 1;
            const auto checked = bch.decode(bits);
            if (!checked.valid || checked.corrected_errors != 0)
                throw std::logic_error("SGB soft polarity reconstruction failed exact BCH validation");
            if (!restored.empty() && restored != bits) return false;
            restored = std::move(bits);
            selected = transitions;
            weak_decision = decision;
        }
    }
    if (restored.empty() && adjacent_confidence) {
        constexpr std::size_t max_fades = 12;
        const auto amplitude = [&](auto n) {
            return std::hypot(frame.recovered_i[n + 25], frame.recovered_q[n + 25]);
        };
        std::vector<std::size_t> minima;
        for (std::size_t n = 1; n + 1 < stress.size(); ++n)
            if (amplitude(n) < amplitude(n - 1) && amplitude(n) <= amplitude(n + 1))
                minima.push_back(n);
        std::stable_sort(minima.begin(), minima.end(),
                         [&](auto a, auto b) { return amplitude(a) < amplitude(b); });
        if (minima.size() > max_fades + 1) minima.resize(max_fades + 1);
        // Spread the 24 boundary variables across distinct fades, not adjacent low-level symbols.
        for (int replacement = 0; replacement < (minima.size() > max_fades ? 2 : 1); ++replacement) {
            auto chosen = minima;
            if (chosen.size() > max_fades)
                chosen.erase(chosen.begin() + std::ptrdiff_t(max_fades - std::size_t(replacement)));
            for (std::size_t shifted = 0; shifted <= chosen.size(); ++shifted) {
                std::vector<std::size_t> boundaries;
                for (std::size_t n = 0; n < chosen.size(); ++n) {
                    const auto left = chosen[n] - std::size_t(shifted == n + 1);
                    if (left) boundaries.push_back(left);
                    boundaries.push_back(chosen[n] + 1);
                }
                std::sort(boundaries.begin(), boundaries.end());
                boundaries.erase(std::unique(boundaries.begin(), boundaries.end()), boundaries.end());
                const auto transitions = bch.sgb_polarity_transitions(frame.raw_bits, boundaries);
                if (transitions.empty()) continue;
                auto bits = frame.raw_bits;
                for (const auto boundary : transitions)
                    for (auto n = boundary * 2; n < bits.size(); ++n) bits[n] ^= 1;
                const auto checked = bch.decode(bits);
                if (!checked.valid || checked.corrected_errors != 0)
                    throw std::logic_error("SGB fading reconstruction failed exact BCH validation");
                if (!restored.empty() && restored != bits) return false;
                restored = std::move(bits);
                selected = transitions;
            }
        }
    }
    if (restored.empty()) return false;
    for (const auto boundary : selected)
        for (auto n = boundary + 25; n < frame.recovered_i.size(); ++n) {
            frame.recovered_i[n] = -frame.recovered_i[n];
            frame.recovered_q[n] = -frame.recovered_q[n];
        }
    frame.raw_bits = restored;
    if (weak_decision) frame.raw_bits[*weak_decision] ^= 1;
    frame.corrected_bits = std::move(restored);
    frame.corrected_errors = {int(weak_decision.has_value()), 0};
    frame.bch_valid = {true, true};
    return true;
}

class SgbDecoder {
public:
    SgbDecoder(const DecoderSettings& configuration, DecodeDiagnostics& counters)
        : settings(configuration), diagnostics(counters), fft(512), inverse(512) {}
    void reset() {
        last_start = {}; last_recovery = {}; last_quality_recovery = {};
        last_tracking_candidate = {}; last_tracking_recovery = {}; activity.reset();
    }
    void process(std::span<const Sample> signal, std::size_t block, std::uint64_t origin,
                 std::vector<Frame>& frames) {
        for (int n = 0; n < 512; ++n) fft.set(n, signal[block + std::size_t(n)]);
        fft.execute();
        for (int n = 0; n < 512; ++n) spectrum[std::size_t(n)] = fft.at(n);
        for (int mode = 0; mode < 2; ++mode) {
            if ((mode == 0 && !settings.normal_prn) || (mode == 1 && !settings.test_prn)) continue;
            const auto& replica = mode == 0 ? dsp_tables::normal_spectrum : dsp_tables::test_spectrum;
            float best_score = 0;
            int best_lag = 0, best_frequency = 0;
            for (int frequency = -settings.search_depth; frequency <= settings.search_depth; ++frequency) {
                for (int n = 0; n < 512; ++n) {
                    const auto p = std::size_t(n + 9 - frequency) * 2;
                    inverse.set(n, spectrum[std::size_t(n)] * Sample(replica[p], replica[p + 1]));
                }
                inverse.execute(true);
                float peak = -1, sum = 0;
                int lag = 0;
                for (int n = -100; n <= 100; ++n) {
                    const float magnitude = std::norm(inverse.at((n + 512) % 512));
                    sum += magnitude;
                    if (magnitude >= peak) { peak = magnitude; lag = n; }
                }
                const float score = sum > 0 ? peak / (sum / 512) : 0;
                if (score > best_score) { best_score = score; best_lag = lag; best_frequency = frequency; }
            }
            diagnostics.sgb_max_detection_level = std::max(diagnostics.sgb_max_detection_level, best_score);
            if (best_score <= settings.sgb_detection_threshold) continue;
            ++diagnostics.sgb_candidates;
            const auto candidate = static_cast<std::int64_t>(block) + best_lag;
            if (candidate < 0) continue;
            const auto start = static_cast<std::size_t>(candidate);
            const auto absolute_start = origin + start;
            const auto previous = last_start[std::size_t(mode)];
            if (previous &&
                std::abs(double(absolute_start) - double(*previous)) < 76800 * 0.8) continue;
            // Observe when the full one-second candidate window is available.
            if (activity.observe(origin + block + 76800)) ++diagnostics.sgb_capacity_exceedances;
            auto frame = despread(signal, start, mode == 1, best_frequency, best_score, settings, diagnostics, true);
            const auto acceptable = [&](const Frame& value) {
                return value.bch_valid[0] && value.corrected_errors[0] <= settings.sgb_max_errors;
            };
            const auto retry_slow_frequency = [&]() -> std::optional<Frame> {
                if (settings.sgb_frequency_gain == 1.0f) return {};
                auto retry_settings = settings;
                retry_settings.sgb_frequency_gain = 1.0f;
                const std::array<std::array<float, 2>, 4> profiles{{
                    {settings.sgb_phase_gain, settings.sgb_filter},
                    {settings.sgb_phase_gain, 0}, {1.6f, .25f}, {2.0f, .25f}
                }};
                for (const auto& profile : profiles) {
                    retry_settings.sgb_phase_gain = profile[0];
                    retry_settings.sgb_filter = profile[1];
                    DecodeDiagnostics retry_diagnostics;
                    auto retry = despread(signal, start, mode == 1, best_frequency, best_score,
                                          retry_settings, retry_diagnostics, true);
                    if (retry && ((acceptable(*retry) && retry->corrected_errors[0] == 0) ||
                                  restore_sgb_polarity(*retry)))
                        return retry;
                }
                return {};
            };
            auto& recovery_start = last_recovery[std::size_t(mode)];
            if (frame && !acceptable(*frame) && best_score >= std::max(70.0f, 2 * settings.sgb_detection_threshold) &&
                (!recovery_start || std::abs(double(absolute_start) - double(*recovery_start)) >= 76800 * .8)) {
                recovery_start = absolute_start;
                std::vector<Frame> failed;
                failed.push_back(*frame);
                const std::array<std::array<float, 2>, 3> profiles{{
                    {settings.sgb_phase_gain, 0}, {1.6f, .25f}, {2.0f, .25f}
                }};
                for (const auto& profile : profiles) {
                    if (profile[0] == settings.sgb_phase_gain && profile[1] == settings.sgb_filter) continue;
                    auto retry_settings = settings;
                    retry_settings.sgb_phase_gain = profile[0];
                    retry_settings.sgb_filter = profile[1];
                    DecodeDiagnostics retry_diagnostics;
                    auto retry = despread(signal, start, mode == 1, best_frequency, best_score,
                                          retry_settings, retry_diagnostics, true);
                    if (!retry) continue;
                    if (acceptable(*retry)) { frame = std::move(retry); break; }
                    failed.push_back(std::move(*retry));
                }
                if (!acceptable(*frame))
                    for (auto& retry : failed)
                        if (restore_sgb_polarity(retry)) { frame = std::move(retry); break; }
                if (!acceptable(*frame)) {
                    if (auto retry = retry_slow_frequency()) frame = std::move(retry);
                }
            } else if (!frame && best_score >= std::max(70.0f, 2 * settings.sgb_detection_threshold)) {
                auto& quality_recovery = last_quality_recovery[std::size_t(mode)];
                if (!quality_recovery ||
                    std::abs(double(absolute_start) - double(*quality_recovery)) >= 76800 * .8) {
                    quality_recovery = absolute_start;
                    frame = retry_slow_frequency();
                }
            }
            auto& tracking_candidate = last_tracking_candidate[std::size_t(mode)];
            const bool repeated = tracking_candidate &&
                std::abs(double(absolute_start) - double(*tracking_candidate)) <= 2;
            tracking_candidate = absolute_start;
            auto& tracking_recovery = last_tracking_recovery[std::size_t(mode)];
            if ((!frame || !acceptable(*frame)) && repeated &&
                (!tracking_recovery || std::abs(double(absolute_start) - double(*tracking_recovery)) >= 76800 * .8)) {
                tracking_recovery = absolute_start;
                auto retry_settings = settings;
                retry_settings.quality_check = true;
                retry_settings.sgb_phase_gain = 1.6f;
                retry_settings.sgb_filter = .5f;
                // Repeated PRN hits justify bounded timing/PLL trials; require exact reconstructed BCH.
                for (const auto frequency_gain : {settings.sgb_frequency_gain, 1.0f}) {
                    retry_settings.sgb_frequency_gain = frequency_gain;
                    for (const int frequency : {best_frequency, best_frequency - 1, best_frequency + 1}) {
                        if (std::abs(frequency) > settings.search_depth) continue;
                        for (const auto tracking : {SgbTracking::interpolated_quarter, SgbTracking::quarter}) {
                            const auto retry_start = start + std::size_t(tracking == SgbTracking::quarter);
                            DecodeDiagnostics retry_diagnostics;
                            auto retry = despread(signal, retry_start, mode == 1, frequency, best_score,
                                                  retry_settings, retry_diagnostics, true, tracking);
                            if (!retry) continue;
                            bool restored = !acceptable(*retry) && restore_sgb_polarity(*retry, true);
                            if (!acceptable(*retry)) {
                                auto reversed = *retry;
                                for (auto& bit : reversed.raw_bits) bit ^= 1;
                                for (std::size_t n = 25; n < reversed.recovered_i.size(); ++n) {
                                    reversed.recovered_i[n] = -reversed.recovered_i[n];
                                    reversed.recovered_q[n] = -reversed.recovered_q[n];
                                }
                                const auto checked = BchDecoder(8, 0x11d, 6).decode(reversed.raw_bits);
                                if (checked.valid && checked.corrected_errors == 0) {
                                    reversed.corrected_bits = checked.bits;
                                    reversed.corrected_errors = {0, 0};
                                    reversed.bch_valid = {true, true};
                                    restored = true;
                                } else {
                                    restored = restore_sgb_polarity(reversed, true);
                                }
                                if (restored) retry = std::move(reversed);
                            }
                            if (acceptable(*retry) && (retry->corrected_errors[0] == 0 || restored)) {
                                frame = std::move(retry);
                                break;
                            }
                        }
                        if (frame && acceptable(*frame)) break;
                    }
                    if (frame && acceptable(*frame)) break;
                    if (settings.sgb_frequency_gain == 1.0f) break;
                }
            }
            if (frame && !acceptable(*frame) && !settings.show_bch_failures) {
                ++diagnostics.sgb_bch_rejections;
                frame.reset();
            }
            if (frame) {
                frame->time_seconds += double(origin) / 76800;
                if (frame->bch_valid[0]) last_start[std::size_t(mode)] = absolute_start;
                frames.push_back(std::move(*frame));
            }
        }
    }
private:
    const DecoderSettings& settings;
    DecodeDiagnostics& diagnostics;
    Fft fft, inverse;
    std::array<Sample, 512> spectrum{};
    std::array<std::optional<std::uint64_t>, 2> last_start{};
    std::array<std::optional<std::uint64_t>, 2> last_recovery{};
    std::array<std::optional<std::uint64_t>, 2> last_quality_recovery{};
    std::array<std::optional<std::uint64_t>, 2> last_tracking_candidate{}, last_tracking_recovery{};
    SgbCandidateActivity activity;
};

std::vector<Frame> decode_sgb(std::span<const Sample> input, const DecoderSettings& settings,
                              DecodeDiagnostics& diagnostics) {
    std::vector<Sample> signal((input.size() + 2) / 3);
    for (std::size_t n = 0; n < signal.size(); ++n) signal[n] = input[n * 3];
    SgbDecoder decoder(settings, diagnostics);
    std::vector<Frame> frames;
    for (std::size_t block = 0; block + 76800 <= signal.size(); block += 100)
        decoder.process(signal, block, 0, frames);
    return frames;
}

void validate_settings(std::uint32_t rate, const DecoderSettings& settings) {
    if (rate < 76800 || rate > 10000000) throw std::invalid_argument("Unsupported I/Q sample rate");
    if (!std::isfinite(settings.center_frequency_hz) || settings.center_frequency_hz < 0 ||
        settings.center_frequency_hz > 1e9)
        throw std::invalid_argument("Invalid RF center frequency");
    if (settings.fgb_excluded_bands.size() > 6 ||
        std::any_of(settings.fgb_excluded_bands.begin(), settings.fgb_excluded_bands.end(), [](const auto& band) {
            return !std::isfinite(band.offset_hz) || std::abs(band.offset_hz) > 1e9 ||
                !std::isfinite(band.deviation_hz) || band.deviation_hz <= 0 || band.deviation_hz > 1e6;
        }))
        throw std::invalid_argument("Invalid FGB excluded frequency band");
    if (settings.search_depth < 3 || settings.search_depth > 9 ||
        settings.prn_alignment < 0 || settings.prn_alignment > 2)
        throw std::invalid_argument("Invalid search settings");
    const std::array coefficients{settings.fgb_alpha, settings.fgb_beta, settings.fgb_zeta,
        settings.fgb_over_peak_db, settings.fgb_average, settings.sgb_detection_threshold,
        settings.sgb_filter, settings.sgb_phase_gain, settings.sgb_frequency_gain, settings.sgb_feedback};
    if (std::any_of(coefficients.begin(), coefficients.end(),
                    [](float value) { return !std::isfinite(value) || value < 0; }) ||
        settings.fgb_average > 1 || settings.sgb_filter > 1 ||
        settings.sgb_detection_threshold > 512 || settings.fgb_runtime_ms <= 0 || settings.fgb_max_errors < 0 ||
        settings.fgb_max_errors > 3 || settings.fgb_bch2_max_errors < 0 || settings.fgb_bch2_max_errors > 2 || settings.sgb_max_errors < 0 || settings.sgb_max_errors > 6 ||
        settings.fgb_header_errors < 0 || settings.fgb_header_errors > 3 ||
        settings.fgb_max_candidates < 1 || settings.fgb_max_candidates > int(fgb_channel_count))
        throw std::invalid_argument("Invalid decoder settings");
}

class StreamingResampler {
public:
    explicit StreamingResampler(std::uint32_t rate)
        : passthrough_(rate == 921600), ratio_(double(rate) / 921600),
          kernels_(passthrough_ ? ResampleKernels{} : resample_kernels(rate, 921600)) {}
    void reset() { received_ = produced_ = 0; }
    template<class Sink>
    void push(Sample value, Sink emit) {
        if (passthrough_) { emit(value); return; }
        history_[received_ % history_.size()] = value;
        ++received_;
        while (std::uint64_t(double(produced_) * ratio_) + resample_radius < received_)
            emit(next());
    }
    template<class Sink>
    void finish(Sink emit) {
        if (passthrough_) return;
        const auto count = std::uint64_t(std::ceil(double(received_) / ratio_));
        while (produced_ < count) emit(next());
    }
private:
    Sample next() {
        const double time = double(produced_++) * ratio_;
        const auto center = static_cast<std::int64_t>(time);
        const int phase = std::clamp(int((time - double(center)) * resample_phases), 0, resample_phases - 1);
        Sample value{};
        for (int tap = -resample_radius + 1; tap <= resample_radius; ++tap) {
            const auto p = center + tap;
            if (p >= 0 && std::uint64_t(p) < received_)
                value += history_[std::uint64_t(p) % history_.size()] *
                    kernels_[phase][tap + resample_radius - 1];
        }
        return value;
    }
    bool passthrough_;
    double ratio_;
    ResampleKernels kernels_;
    std::array<Sample, 256> history_{};
    std::uint64_t received_{}, produced_{};
};
}

struct StreamDecoder::Impl {
    Impl(std::uint32_t rate, const DecoderSettings& configuration, float mixer_hz)
        : sample_rate(rate), settings(configuration), resampler(rate), mixer(mixer_hz),
          first(dsp_tables::rtl_frontend_fir_1, 2),
          second(dsp_tables::rtl_frontend_fir_2, 2),
          fgb(settings, counters), sgb(settings, counters), sgb_ring(2 * sgb_capacity) {}

    void common(Sample value, std::vector<Frame>& output) {
        Sample intermediate, baseband;
        if (!first.process(std::span(&value, 1), std::span(&intermediate, 1))) return;
        intermediate = mixer.process(intermediate);
        if (!second.process(std::span(&intermediate, 1), std::span(&baseband, 1))) return;
        if (settings.fgb && (settings.fgb_normal || settings.fgb_self_test)) {
            fgb_block[fgb_available++] = baseband;
            if (fgb_available == fgb_block.size()) {
                fgb.process(fgb_block, output);
                fgb_available = 0;
            }
        }
        if (settings.sgb && (settings.normal_prn || settings.test_prn) && common_phase == 0) {
            const auto position = sgb_received % sgb_capacity;
            sgb_ring[position] = sgb_ring[position + sgb_capacity] = baseband;
            ++sgb_received;
            if (sgb_received >= sgb_block + 76900) acquire(output);
        }
        common_phase = (common_phase + 1) % 3;
    }
    void acquire(std::vector<Frame>& output) {
        // Keep 100 past samples for negative correlation lags and 100 future samples.
        const auto begin = sgb_block > 100 ? sgb_block - 100 : 0;
        if (sgb_received - begin > sgb_capacity)
            throw std::logic_error("SGB history exceeds fixed ring capacity");
        const auto signal = std::span<const Sample>(sgb_ring).subspan(
            std::size_t(begin % sgb_capacity), std::size_t(sgb_received - begin));
        sgb.process(signal, std::size_t(sgb_block - begin), begin, output);
        sgb_block += 100;
    }
    void adjust(std::vector<Frame>& output, std::size_t begin) {
        for (auto n = begin; n < output.size(); ++n)
            output[n].time_seconds += double(origin) / sample_rate;
        while (adjusted_trials < counters.fgb_trial_count)
            counters.fgb_trials[adjusted_trials++].time_seconds += double(origin) / sample_rate;
    }
    std::uint32_t sample_rate;
    DecoderSettings settings;
    DecodeDiagnostics counters;
    StreamingResampler resampler;
    FrontendMixer mixer;
    FirDecimator first, second;
    FgbDecoder fgb;
    SgbDecoder sgb;
    static constexpr std::size_t sgb_capacity = 77000;
    std::vector<Sample> sgb_ring;
    std::array<Sample, 1600> fgb_block{};
    std::size_t fgb_available{};
    std::size_t adjusted_trials{};
    int common_phase{};
    std::uint64_t sgb_received{}, sgb_block{}, consumed{}, origin{};
    bool finished{}, failed{};
};

StreamDecoder::StreamDecoder(std::uint32_t rate, const DecoderSettings& settings, float mixer_hz) {
    validate_settings(rate, settings);
    impl_ = std::make_unique<Impl>(rate, settings, mixer_hz);
}
StreamDecoder::~StreamDecoder() = default;

void StreamDecoder::push(std::span<const Sample> iq, std::vector<Frame>& output) {
    auto& state = *impl_;
    if (state.finished || state.failed) throw std::invalid_argument("Stream requires reset before more input");
    if (iq.size() > std::numeric_limits<std::uint64_t>::max() - next_sample_index())
        throw std::invalid_argument("Stream sample index overflow");
    if (std::any_of(iq.begin(), iq.end(), [](Sample value) {
            return !std::isfinite(value.real()) || !std::isfinite(value.imag());
        })) throw std::invalid_argument("Non-finite I/Q sample");
    const auto begin = output.size();
    try {
        for (const auto sample : iq)
            state.resampler.push(sample, [&](Sample value) { state.common(value, output); });
        state.consumed += iq.size();
        state.adjust(output, begin);
    } catch (...) {
        state.failed = true;
        throw;
    }
}

void StreamDecoder::finish(std::vector<Frame>& output) {
    auto& state = *impl_;
    if (state.finished || state.failed) throw std::invalid_argument("Stream requires reset before finalization");
    const auto begin = output.size();
    try {
        state.resampler.finish([&](Sample value) { state.common(value, output); });
        if (state.settings.sgb)
            while (state.sgb_block + 76800 <= state.sgb_received) state.acquire(output);
        state.fgb.finish(output);
        state.finished = true;
        state.adjust(output, begin);
    } catch (...) {
        state.failed = true;
        throw;
    }
}

void StreamDecoder::reset(std::uint64_t next_sample_index) {
    auto& state = *impl_;
    state.resampler.reset();
    state.first.reset();
    state.mixer.reset();
    state.second.reset();
    state.fgb.reset();
    state.sgb.reset();
    state.counters = {};
    state.fgb_available = 0;
    state.adjusted_trials = 0;
    state.common_phase = 0;
    state.sgb_received = state.sgb_block = state.consumed = 0;
    state.origin = next_sample_index;
    state.finished = state.failed = false;
}

std::uint64_t StreamDecoder::next_sample_index() const { return impl_->origin + impl_->consumed; }
const DecodeDiagnostics& StreamDecoder::diagnostics() const { return impl_->counters; }

BchDecoder::BchDecoder(int degree, int primitive, int correction_limit)
    : order_(bch_order(degree, primitive, correction_limit)), limit_(correction_limit),
      exponent_(std::size_t(order_)), logarithm_(std::size_t(order_ + 1), -1) {
    int x = 1;
    for (int i = 0; i < order_; ++i) {
        if (x < 1 || x > order_ || logarithm_[std::size_t(x)] != -1)
            throw std::invalid_argument("BCH polynomial does not generate the field");
        exponent_[std::size_t(i)] = x;
        logarithm_[std::size_t(x)] = i;
        x <<= 1;
        if (x & (order_ + 1)) x ^= primitive;
    }
}
int BchDecoder::power(int exponent) const {
    exponent %= order_;
    if (exponent < 0) exponent += order_;
    return exponent_[std::size_t(exponent)];
}
int BchDecoder::multiply(int a, int b) const {
    return !a || !b ? 0 : power(logarithm_[std::size_t(a)] + logarithm_[std::size_t(b)]);
}
int BchDecoder::divide(int a, int b) const {
    if (!b) throw std::logic_error("BCH division by zero");
    return a ? power(logarithm_[std::size_t(a)] - logarithm_[std::size_t(b)]) : 0;
}
std::vector<int> BchDecoder::syndromes(std::span<const std::uint8_t> bits) const {
    std::vector<int> result(std::size_t(2 * limit_ + 1));
    for (int j = 1; j <= 2 * limit_; ++j)
        for (std::size_t n = 0; n < bits.size(); ++n)
            if (bits[n]) result[std::size_t(j)] ^= power(j * int(bits.size() - 1 - n));
    return result;
}
BchResult BchDecoder::decode(std::span<const std::uint8_t> input) const {
    if (input.empty() || input.size() > std::size_t(order_) ||
        std::any_of(input.begin(), input.end(), [](auto bit) { return bit > 1; }))
        throw std::invalid_argument("Invalid BCH codeword");
    BchResult result{{input.begin(), input.end()}, 0, true};
    const auto syndrome = syndromes(input);
    if (std::all_of(syndrome.begin(), syndrome.end(), [](int value) { return value == 0; })) return result;
    std::vector<int> locator(std::size_t(2 * limit_ + 1)), previous(locator.size());
    locator[0] = previous[0] = 1;
    int degree = 0, distance = 1, last_discrepancy = 1;
    for (int n = 0; n < 2 * limit_; ++n) {
        int discrepancy = syndrome[std::size_t(n + 1)];
        for (int i = 1; i <= degree; ++i)
            discrepancy ^= multiply(locator[std::size_t(i)], syndrome[std::size_t(n + 1 - i)]);
        if (!discrepancy) { ++distance; continue; }
        auto saved = locator;
        const int scale = divide(discrepancy, last_discrepancy);
        for (std::size_t i = std::size_t(distance); i < locator.size(); ++i)
            locator[i] ^= multiply(scale, previous[i - std::size_t(distance)]);
        if (2 * degree <= n) {
            degree = n + 1 - degree;
            previous = std::move(saved);
            last_discrepancy = discrepancy;
            distance = 1;
        } else ++distance;
    }
    std::vector<std::size_t> positions;
    if (degree <= limit_) {
        for (std::size_t i = 0; i < input.size(); ++i) {
            int value = 0;
            for (int j = 0; j <= degree; ++j)
                value ^= multiply(locator[std::size_t(j)], power(-int(input.size() - 1 - i) * j));
            if (!value) positions.push_back(i);
        }
    }
    if (degree > limit_ || positions.size() != std::size_t(degree)) {
        result.corrected_errors = limit_ + 1;
        result.valid = false;
        return result;
    }
    for (const auto position : positions) result.bits[position] ^= 1;
    const auto checked = syndromes(result.bits);
    result.valid = std::all_of(checked.begin(), checked.end(), [](int value) { return value == 0; });
    result.corrected_errors = result.valid ? degree : limit_ + 1;
    if (!result.valid) result.bits.assign(input.begin(), input.end());
    return result;
}

std::vector<std::size_t> BchDecoder::sgb_polarity_transitions(
    std::span<const std::uint8_t> bits, std::span<const std::size_t> boundaries) const {
    if (order_ != 255 || limit_ != 6 || bits.size() != 250 || boundaries.size() > 24 ||
        std::any_of(bits.begin(), bits.end(), [](auto bit) { return bit > 1; }) ||
        std::any_of(boundaries.begin(), boundaries.end(), [](auto n) { return n == 0 || n >= 125; }) ||
        !std::is_sorted(boundaries.begin(), boundaries.end()) ||
        std::adjacent_find(boundaries.begin(), boundaries.end()) != boundaries.end())
        throw std::invalid_argument("Invalid SGB polarity reconstruction input");
    const auto key = [&](std::span<const std::uint8_t> word) {
        const auto syndrome = syndromes(word);
        std::uint64_t result = 0;
        for (int n = 0; n < 6; ++n) result |= std::uint64_t(syndrome[std::size_t(2 * n + 1)]) << (8 * n);
        return result;
    };
    // 24 independent polarity variables retain at least 24 exact parity constraints.
    std::array<std::uint64_t, 48> basis{};
    std::array<std::uint32_t, 48> flags{};
    for (std::size_t n = 0; n < boundaries.size(); ++n) {
        Bits suffix(250);
        std::fill(suffix.begin() + static_cast<std::ptrdiff_t>(2 * boundaries[n]), suffix.end(), 1);
        auto value = key(suffix);
        auto mask = std::uint32_t(1) << n;
        for (int pivot = 47; pivot >= 0; --pivot) {
            if (!(value & (std::uint64_t(1) << pivot))) continue;
            if (!basis[std::size_t(pivot)]) {
                basis[std::size_t(pivot)] = value;
                flags[std::size_t(pivot)] = mask;
                break;
            }
            value ^= basis[std::size_t(pivot)];
            mask ^= flags[std::size_t(pivot)];
        }
        if (!value) return {};
    }
    auto value = key(bits);
    std::uint32_t solution = 0;
    for (int pivot = 47; pivot >= 0; --pivot) {
        if (!(value & (std::uint64_t(1) << pivot))) continue;
        if (!basis[std::size_t(pivot)]) return {};
        value ^= basis[std::size_t(pivot)];
        solution ^= flags[std::size_t(pivot)];
    }
    std::vector<std::size_t> transitions;
    for (std::size_t n = 0; n < boundaries.size(); ++n)
        if (solution & (std::uint32_t(1) << n)) transitions.push_back(boundaries[n]);
    if (transitions.size() > 12) return {};
    return transitions;
}

int fgb_header_errors(std::span<const std::uint8_t> bits, bool& self_test) {
    if (bits.size() < 24) throw std::invalid_argument("FGB header requires 24 bits");
    constexpr std::array<std::uint8_t, 9> normal{0, 0, 0, 1, 0, 1, 1, 1, 1}, test{0, 1, 1, 0, 1, 0, 0, 0, 0};
    int normal_errors = 0, test_errors = 0;
    for (std::size_t n = 0; n < normal.size(); ++n) {
        normal_errors += bits[15 + n] != normal[n];
        test_errors += bits[15 + n] != test[n];
    }
    self_test = test_errors < normal_errors;
    return int(std::count(bits.begin(), bits.begin() + 15, std::uint8_t(0))) + std::min(normal_errors, test_errors);
}

std::string hex(std::span<const std::uint8_t> bits, bool self_test_marker) {
    const auto padding = (4 - bits.size() % 4) % 4;
    std::string result((bits.size() + padding) / 4, '0');
    for (std::size_t nibble = 0; nibble < result.size(); ++nibble) {
        unsigned value = 0;
        for (std::size_t bit = 0; bit < 4; ++bit) {
            const auto p = nibble * 4 + bit;
            value = (value << 1) | (p >= padding ? bits[p - padding] : 0);
        }
        if (nibble == 0 && self_test_marker) value |= 8;
        result[nibble] = "0123456789ABCDEF"[value];
    }
    return result;
}
std::string tables_sha256() { return dsp_tables::sha256; }

std::vector<Frame> decode(std::span<const Sample> iq, std::uint32_t rate,
                          const DecoderSettings& settings, DecodeDiagnostics* diagnostics) {
    validate_settings(rate, settings);
    auto input = rtl_baseband_frontend(iq, rate);
    DecodeDiagnostics local;
    auto& counters = diagnostics ? *diagnostics : local;
    std::vector<Frame> frames;
    if (settings.fgb && (settings.fgb_normal || settings.fgb_self_test)) frames = decode_fgb(input, settings, counters);
    if (settings.sgb && (settings.normal_prn || settings.test_prn)) {
        auto sgb = decode_sgb(input, settings, counters);
        frames.insert(frames.end(), std::make_move_iterator(sgb.begin()), std::make_move_iterator(sgb.end()));
    }
    std::stable_sort(frames.begin(), frames.end(), [](const auto& a, const auto& b) {
        return a.time_seconds < b.time_seconds;
    });
    return frames;
}
}
