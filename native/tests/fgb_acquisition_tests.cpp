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
#include "wav.hpp"
#include <algorithm>
#include <cmath>
#include <iostream>
#include <numbers>
#include <stdexcept>

namespace {
constexpr std::uint32_t rate = 230400;

void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

cospas::Bits word() {
    cospas::Bits bits;
    for (const char digit : std::string("FFFED08E320000002B802C8C053698EC7F97")) {
        const int value = digit <= '9' ? digit - '0' : digit - 'A' + 10;
        for (int bit = 3; bit >= 0; --bit) bits.push_back(std::uint8_t((value >> bit) & 1));
    }
    return bits;
}

std::vector<cospas::Sample> signal(bool broadband, float amplitude, double frequency = -16000,
                                 std::uint32_t sample_rate = rate, double carrier_seconds = .16,
                                 const cospas::Bits& bits = word()) {
    std::uint32_t random = 20261129;
    const auto noise = [&] {
        random = random * 1664525u + 1013904223u;
        const double u = (double(random) + 1) / 4294967297.0;
        random = random * 1664525u + 1013904223u;
        const double angle = 2 * std::numbers::pi * double(random) / 4294967296.0;
        return std::polar(float(std::sqrt(-2 * std::log(u))), float(angle));
    };
    const double duration = std::max(4.0, 3.12 + carrier_seconds + double(bits.size()) / 400 + .1);
    std::vector<cospas::Sample> samples(std::size_t(std::ceil(duration * sample_rate)));
    for (std::size_t n = 0; n < samples.size(); ++n) {
        const double t = double(n) / sample_rate;
        samples[n] = .01f * noise();
        if (broadband && t >= 3.10 && t < 3.35) samples[n] += .25f * noise();
        const double local = t - 3.12;
        if (local < 0 || local >= carrier_seconds + double(bits.size()) / 400 || amplitude == 0) continue;
        double phase = 2 * std::numbers::pi * frequency * t;
        if (local >= carrier_seconds) {
            const auto bit = std::min(std::size_t((local - carrier_seconds) * 400), bits.size() - 1);
            phase += (bits[bit] ? 1.1 : -1.1) * (int((local - carrier_seconds) * 800) % 2 ? -1 : 1);
        }
        samples[n] += std::polar(amplitude, float(std::remainder(phase, 2 * std::numbers::pi)));
    }
    return samples;
}

struct Reception {
    std::vector<cospas::Frame> frames;
    int peak_slots{};
    std::uint64_t capacity_rejections{};
    double target_start{-1}, target_end{-1};
    int target_trials{}, last_header_offset{};
};

Reception receive(std::span<const cospas::Sample> samples, int limit, double center, std::size_t chunk,
                  std::uint32_t sample_rate = rate, cospas::DecoderSettings settings = {}) {
    settings.sgb = false;
    settings.fgb_max_candidates = limit;
    settings.center_frequency_hz = center;
    cospas::StreamDecoder stream(sample_rate, settings);
    Reception result;
    for (std::size_t n = 0; n < samples.size(); n += chunk) {
        stream.push(samples.subspan(n, std::min(chunk, samples.size() - n)), result.frames);
        const auto& channels = stream.diagnostics().fgb_channels;
        result.peak_slots = std::max(result.peak_slots, int(std::count_if(channels.begin(), channels.end(),
            [](const auto& channel) { return channel.active; })));
        const bool target = std::any_of(channels.begin(), channels.end(), [](const auto& channel) {
            return channel.active && std::abs(channel.frequency_hz + 16000) < 1000;
        });
        const double time = double(std::min(n + chunk, samples.size())) / sample_rate;
        if (target && result.target_start < 0) result.target_start = time;
        if (!target && result.target_start >= 0 && result.target_end < 0) result.target_end = time;
    }
    stream.finish(result.frames);
    result.capacity_rejections = stream.diagnostics().fgb_capacity_rejections;
    for (std::size_t n = 0; n < stream.diagnostics().fgb_trial_count; ++n) {
        const auto& trial = stream.diagnostics().fgb_trials[n];
        if (std::abs(trial.frequency_hz + 16000) >= 1000) continue;
        ++result.target_trials;
        result.last_header_offset = std::max(result.last_header_offset, trial.offset);
    }
    return result;
}
}

int main(int argc, char** argv) {
    try {
        if (argc != 2) throw std::invalid_argument("Expected real SGB capture path");
        const auto interference = signal(true, 0);
        for (const int limit : {4, 10}) {
            const auto received = receive(interference, limit, 406050000, 1600);
            std::cout << "Broadband limit " << limit << ": " << received.peak_slots << " slots\n";
            require(received.peak_slots < limit, "Broadband noise exhausted every decoder");
            require(received.frames.empty(), "Broadband noise produced a valid frame");
        }
        {
            auto input = interference;
            for (std::size_t n = 3 * rate; n < 7 * rate / 2; ++n) {
                const double t = double(n - 3 * rate) / rate;
                const float amplitude = float(.025 * (1 - std::cos(std::numbers::pi * std::min(1.0, t / .02))));
                input[n] += std::polar(amplitude, float(std::remainder(2 * std::numbers::pi * -16000 * t,
                                                                     2 * std::numbers::pi)));
            }
            const auto full = receive(input, 1, 406050000, 1600);
            const auto spare = receive(input, 2, 406050000, 1600);
            require(full.peak_slots == 1 && spare.peak_slots == 2,
                    "Weak rejection fixture must admit another candidate when a slot is available");
            require(full.capacity_rejections == 0,
                    "Diffuse interference rejected by an occupied decoder triggered FGB CLP");
        }
        const auto mixed = signal(true, .15f);
        for (const std::size_t chunk : {std::size_t(1600), std::size_t(4093)}) {
            const auto received = receive(mixed, 10, 406050000, chunk);
            require(received.peak_slots < 10, "Mixed broadband input exhausted every decoder");
            require(std::any_of(received.frames.begin(), received.frames.end(),
                [](const auto& frame) { return frame.corrected_bits == word(); }),
                "A later FGB frame could not use the protected slots");
        }
        {
            const auto sgb = cospas::read_wav(argv[1]);
            const auto window = sgb.sample_rate_hz / 100;
            std::vector<float> energy;
            for (std::size_t n = 0; n + window <= sgb.samples.size(); n += window) {
                double power = 0;
                for (std::size_t k = 0; k < window; ++k) power += std::norm(sgb.samples[n + k]);
                energy.push_back(float(power / window));
            }
            const float peak = *std::max_element(energy.begin(), energy.end());
            const auto onset = std::size_t(std::find_if(energy.begin(), energy.end(),
                [&](float power) { return power > peak / 10; }) - energy.begin()) * window;
            auto input = signal(false, .15f, -16000, sgb.sample_rate_hz);
            const auto position = std::size_t(3.10 * sgb.sample_rate_hz);
            const auto size = std::min(input.size() - position, sgb.samples.size() - onset);
            for (std::size_t n = 0; n < size; ++n)
                input[position + n] += sgb.samples[onset + n] * (.25f / std::sqrt(peak));
            const auto received = receive(input, 10, 406050000, 4093, sgb.sample_rate_hz);
            std::cout << "Real SGB mixed input: " << received.peak_slots << " slots, "
                      << received.frames.size() << " frames\n";
            require(std::any_of(received.frames.begin(), received.frames.end(),
                [](const auto& frame) { return frame.corrected_bits == word(); }),
                "A later FGB frame was lost during strong real SGB reception");
        }
        for (const double offset : {-16700.0, -16000.0, -15300.0, -14600.0}) {
            const auto weak = signal(false, .004f, offset);
            const auto expected = receive(weak, 10, 0, 1600);
            require(expected.frames.size() == 1 && expected.frames[0].corrected_bits == word(),
                    "Weak FGB sensitivity fixture did not decode");
            for (const double center : {406050000.0, 406200000.0}) {
                const auto received = receive(weak, 10, center, 4093);
                require(received.frames.size() == expected.frames.size() &&
                        received.frames[0].raw_bits == expected.frames[0].raw_bits &&
                        received.frames[0].corrected_bits == expected.frames[0].corrected_bits &&
                        received.frames[0].frequency_offset_hz == expected.frames[0].frequency_offset_hz &&
                        received.frames[0].time_seconds == expected.frames[0].time_seconds,
                        "Nominal RF prioritization or chunking changed a weak unpressured frame");
            }
        }
        const auto ordinary = receive(signal(false, .15f), 5, 406050000, 1600);
        require(ordinary.frames.size() == 1 && ordinary.target_end - ordinary.target_start < .55,
                "Ordinary frame timing changed");
        {
            auto input = signal(false, .15f);
            for (std::size_t n = std::size_t(2.98 * rate); n < std::size_t(3.30 * rate); ++n) {
                const double t = double(n) / rate;
                for (const double frequency : {-33000.0, -24000.0, 5000.0, 15000.0, 27000.0})
                    input[n] += std::polar(.08f, float(std::remainder(2 * std::numbers::pi * frequency * t,
                                                                    2 * std::numbers::pi)));
            }
            const auto received = receive(input, 5, 406050000, 1600);
            require(received.capacity_rejections > 0 && received.frames.size() == 1 &&
                    received.frames[0].corrected_bits == word(),
                    "A strong candidate missed during saturation was not recovered exactly once");
        }
        {
            auto input = signal(false, .15f);
            const auto neighbor = signal(false, .15f, -14000);
            for (std::size_t n = 0; n < input.size(); ++n) input[n] += neighbor[n];
            const auto received = receive(input, 5, 406050000, 1600);
            require(received.frames.size() == 2 &&
                    received.frames[0].corrected_bits == word() && received.frames[1].corrected_bits == word() &&
                    std::any_of(received.frames.begin(), received.frames.end(), [](const auto& frame) {
                        return std::abs(frame.frequency_offset_hz + 16000) < 300;
                    }) &&
                    std::any_of(received.frames.begin(), received.frames.end(), [](const auto& frame) {
                        return std::abs(frame.frequency_offset_hz + 14000) < 300;
                    }),
                    "Two distinguishable simultaneous carriers were merged");
        }
        {
            auto damaged = word();
            for (const int bit : {30, 39, 48, 57}) damaged[std::size_t(bit)] ^= 1;
            require(!cospas::BchDecoder(7, 0x89, 3).decode(std::span(damaged).subspan(24, 82)).valid,
                    "Neighbor fixture must contain an actual BCH-1 failure");
            auto input = signal(false, .15f);
            const auto neighbor = signal(false, .15f, -19000, rate, .16, damaged);
            for (std::size_t n = 0; n < input.size(); ++n) input[n] += neighbor[n];
            cospas::DecoderSettings settings;
            settings.show_fgb_bch_failures = true;
            const auto received = receive(input, 5, 406050000, 4093, rate, settings);
            require(std::any_of(received.frames.begin(), received.frames.end(), [&](const auto& frame) {
                return frame.corrected_bits == word() && frame.bch_valid[0];
            }) && std::none_of(received.frames.begin(), received.frames.end(), [&](const auto& frame) {
                return frame.raw_bits == damaged && !frame.bch_valid[0];
            }), "A simultaneous valid FGB neighbor did not suppress the invalid frame 3 kHz away");
        }
        const auto header_time = [](const cospas::Frame& frame) {
            return frame.time_seconds + double(frame.fgb_bit_start_sample) / 7200;
        };
        for (const double carrier : {.34, .42, .48, .53, .559}) {
            const auto input = signal(false, .15f, -16000, rate, carrier);
            for (const std::size_t chunk : {std::size_t(1600), std::size_t(4093)}) {
                const auto received = receive(input, 5, 406050000, chunk);
                if (received.frames.size() != 1)
                    std::cerr << "Carrier " << carrier << " s, chunk " << chunk << ": "
                              << received.frames.size() << " frames, active "
                              << (received.target_end - received.target_start) * 1000 << " ms\n";
                require(received.frames.size() == 1 && received.frames[0].raw_bits == word() &&
                        received.frames[0].corrected_bits == word() && received.frames[0].header_errors == 0 &&
                        received.frames[0].bch_valid[0] && received.frames[0].bch_valid[1] &&
                        received.frames[0].corrected_errors[0] == 0 && received.frames[0].corrected_errors[1] == 0,
                        "A strong exact late header must recover the unchanged FGB word");
                const auto& frame = received.frames[0];
                require(std::abs(header_time(frame) - header_time(ordinary.frames[0]) - (carrier - .16)) < .003,
                        "Sliding phase buffer changed absolute preamble time");
                require(frame.phase_error.size() <= 4400 && frame.fgb_bit_start_sample >= 0 &&
                        std::size_t(frame.fgb_bit_start_sample) + frame.raw_bits.size() * 18 <= frame.phase_error.size(),
                        "Late FGB trace lost payload samples or exceeded the engineering protocol bound");
                require(received.target_start >= 0 && received.target_end > received.target_start &&
                        received.target_end - received.target_start <= .9 + double(chunk) / rate,
                        "Late-header recovery exceeded the total 900 ms candidate lifetime");
                const double delay = double(received.last_header_offset) / 7200;
                require(delay <= .54 && (carrier < .53 || delay > (3900.0 - 24 * 18) / 7200),
                        "New late-header fixture did not exercise the promised progressive-search window");
                if (chunk == 1600)
                    std::cout << "Carrier " << carrier << " s: header " << delay * 1000
                              << " ms, active " << (received.target_end - received.target_start) * 1000 << " ms\n";
            }
        }
        {
            auto input = signal(false, .15f, -16000, rate, .34);
            for (std::size_t n = std::size_t(3.12 * rate); n < std::size_t(3.84 * rate); ++n) {
                for (const double frequency : {-17000.0, -15000.0}) {
                    const double phase = 2 * std::numbers::pi * frequency * double(n) / rate;
                    input[n] += std::polar(.075f, float(std::remainder(phase, 2 * std::numbers::pi)));
                }
            }
            const auto received = receive(input, 5, 406050000, 1600);
            require(received.frames.empty() && received.target_start >= 0 && received.target_end > 0 &&
                    received.target_end - received.target_start < .56,
                    "A locally masked carrier qualified for late-header recovery");
        }
        {
            auto short_word = word();
            std::fill(short_word.begin() + 24, short_word.end(), 0);
            short_word.resize(112);
            const auto received = receive(signal(false, .15f, -16000, rate, .34, short_word),
                                          5, 406050000, 1600);
            require(received.frames.size() == 1 && received.frames[0].raw_bits == short_word &&
                    received.frames[0].corrected_bits == short_word && received.frames[0].bch_valid[0] &&
                    received.frames[0].bch_count == 1 &&
                    std::size_t(received.frames[0].fgb_bit_start_sample) + 112 * 18 <=
                        received.frames[0].phase_error.size(),
                    "Late-header recovery changed a short frame or truncated its phase trace");
        }
        {
            auto damaged = word();
            damaged[7] ^= 1;
            const auto input = signal(false, .15f, -16000, rate, .34, damaged);
            const auto received = receive(input, 5, 406050000, 1600);
            require(received.frames.empty() && received.target_start >= 0 && received.target_end > 0 &&
                    received.target_end - received.target_start < .61,
                    "A non-exact late header prolonged a candidate beyond the search deadline");
        }
        {
            cospas::DecoderSettings settings;
            settings.fgb_self_test = false;
            const auto received = receive(signal(false, .15f, -16000, rate, .34),
                                          5, 406050000, 1600, rate, settings);
            require(received.frames.empty() && received.target_start >= 0 && received.target_end > 0 &&
                    received.target_end - received.target_start < .61,
                    "A disabled late-header mode prolonged a candidate beyond the search deadline");
        }
        for (const double carrier : {.34, .53}) {
            for (const bool invalid_bch : {false, true}) {
                auto damaged = word();
                damaged[30] ^= 1;
                if (invalid_bch) for (const int bit : {39, 48, 57}) damaged[std::size_t(bit)] ^= 1;
                const auto one = cospas::BchDecoder(7, 0x89, 3).decode(std::span(damaged).subspan(24, 82));
                require(invalid_bch ? !one.valid : one.valid && one.corrected_errors == 1,
                        "Late BCH rejection fixture does not have the intended correction status");
                cospas::DecoderSettings settings;
                settings.fgb_max_errors = invalid_bch ? 3 : 0;
                settings.show_fgb_bch_failures = true;
                const auto received = receive(signal(false, .15f, -16000, rate, carrier, damaged),
                                              5, 406050000, 1600, rate, settings);
                const double duration = received.target_end - received.target_start;
                require(received.frames.empty() && received.target_start >= 0 &&
                        duration > carrier + .22 && duration < carrier + .32,
                        "Late recovery must reject failed/excessive BCH-1 at the first available block");
            }
        }
        {
            const auto incomplete = receive(signal(false, .15f, -16000, rate, .562),
                                            5, 406050000, 1600);
            require(incomplete.frames.empty() && incomplete.target_start >= 0 &&
                    incomplete.target_end - incomplete.target_start > .88 &&
                    incomplete.target_end - incomplete.target_start <= .9 + 1600.0 / rate,
                    "A complete late header let payload collection overrun the 900 ms trial cap");
            const auto received = receive(signal(false, .15f, -16000, rate, .565), 5, 406050000, 1600);
            require(received.frames.empty() && received.target_start >= 0 && received.target_end > 0 &&
                    received.target_end - received.target_start < .61,
                    "A header too late to complete within 900 ms extended a candidate");
            const auto carrier = receive(signal(false, .15f, -16000, rate, .75, {}),
                                         5, 406050000, 1600);
            require(carrier.frames.empty() && carrier.target_start >= 0 && carrier.target_trials == 1 &&
                    carrier.target_end - carrier.target_start > .59 &&
                    carrier.target_end - carrier.target_start < .61,
                    "A strong carrier without a header repeated normal synchronization or exceeded 600 ms search");
            cospas::DecoderSettings settings;
            settings.fgb_runtime_ms = 100;
            const auto stopped = receive(signal(false, .15f, -16000, rate, .34),
                                         5, 406050000, 1600, rate, settings);
            require(stopped.frames.empty() && stopped.target_start >= 0 && stopped.target_end > 0 &&
                    stopped.target_end - stopped.target_start < .11,
                    "Late-header recovery overrode a short user-configured RunTime");
        }
        {
            cospas::DecoderSettings settings;
            settings.sgb = false;
            cospas::StreamDecoder stream(rate, settings);
            std::vector<cospas::Frame> frames;
            const auto waiting = signal(false, .15f, -16000, rate, .53);
            stream.push(std::span(waiting).first(std::size_t(3.70 * rate)), frames);
            require(frames.empty() && stream.diagnostics().fgb_trial_count > 0 &&
                    std::any_of(stream.diagnostics().fgb_channels.begin(), stream.diagnostics().fgb_channels.end(),
                                [](const auto& channel) { return channel.active; }),
                    "Reset fixture must interrupt the extended header search");
            stream.reset(2 * rate);
            stream.push(signal(false, .15f, -16000, rate, .34), frames);
            stream.finish(frames);
            require(frames.size() == 1 && frames[0].raw_bits == word() && frames[0].corrected_bits == word() &&
                    std::abs(header_time(frames[0]) - 2 - header_time(ordinary.frames[0]) - .18) < .003,
                    "Reset during progressive header search lost the next earlier header or absolute timing");
        }
        std::cout << "FGB broadband protection and weak/off-grid frame acquisition verified\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
