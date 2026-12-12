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

#pragma once

#include <cospas/decoder.hpp>
#include <algorithm>
#include <array>
#include <cmath>
#include <numbers>
#include <optional>
#include <stdexcept>

namespace cospas {

inline std::optional<double> fgb_carrier_offset(std::span<const Sample> carrier,
                                              std::size_t start, std::size_t bits) {
    if (bits < 24 || start > carrier.size() || bits > (carrier.size() - start) / 18)
        throw std::invalid_argument("Incomplete FGB carrier history");
    std::complex<double> rotation{};
    double weight = 0;
    // Inside Manchester halves, phase rotation measures the carrier, not data transitions.
    for (std::size_t bit = 24; bit < bits; ++bit)
        for (int half = 0; half < 2; ++half)
            for (int n = 3; n < 7; ++n) {
                const auto position = start + bit * 18 + std::size_t(half * 9 + n);
                const auto product = std::complex<double>(carrier[position]) *
                    std::conj(std::complex<double>(carrier[position - 1]));
                rotation += product;
                weight += std::abs(product);
            }
    if (weight == 0 || std::abs(rotation) < .9 * weight) return {};
    return std::arg(rotation) * 7200 / (2 * std::numbers::pi);
}

inline std::optional<double> fgb_foreign_carrier(std::span<const Sample> carrier,
                                               std::size_t start, std::size_t bits) {
    const auto offset = fgb_carrier_offset(carrier, start, bits);
    return offset && std::abs(*offset) > 1000 ? offset : std::nullopt;
}

inline bool fgb_stable_preamble(std::span<const Sample> carrier, std::size_t header) {
    // At 7.2 kHz, test 20 ms windows for coherent carrier rather than Manchester halves.
    constexpr std::size_t window = 144;
    if (header > carrier.size()) throw std::invalid_argument("Invalid FGB header position");
    if (header < window) return true;
    for (std::size_t start = 0; start + window <= header; start += 36) {
        std::complex<double> rotation{};
        for (auto n = start + 1; n < start + window; ++n)
            rotation += std::complex<double>(carrier[n]) * std::conj(std::complex<double>(carrier[n - 1]));
        if (std::abs(rotation) == 0) continue;
        if (std::abs(std::arg(rotation)) > 2 * std::numbers::pi * 1000 / 7200) continue;
        const auto step = std::conj(rotation / std::abs(rotation));
        std::complex<double> phase{1, 0}, sum{};
        std::array<std::complex<double>, 18> halves{};
        double weight = 0;
        for (auto n = start; n < start + window; ++n) {
            const auto value = std::complex<double>(carrier[n]) * phase;
            sum += value;
            halves[(n - start) % 18] += value;
            weight += std::abs(carrier[n]);
            phase *= step;
        }
        if (weight == 0 || std::abs(sum) < .4 * weight) continue;
        std::complex<double> first{};
        for (int n = 0; n < 9; ++n) first += halves[n];
        double modulation = 0;
        for (int n = 0; n < 18; ++n) {
            modulation = std::max(modulation, std::abs(2.0 * first - sum));
            first += halves[(n + 9) % 18] - halves[n];
        }
        if (modulation < 1.5 * std::abs(sum)) return true;
    }
    return false;
}

class FgbFrameGate {
public:
    explicit FgbFrameGate(const DecoderSettings& settings) : settings_(settings) {}
    void reset() { recent_.clear(); pending_.clear(); }
    void accept(Frame frame, std::uint64_t sample,
                std::vector<Frame>& output, std::optional<double> measured_carrier = {},
                bool stable_preamble = true) {
        const bool valid = frame.bch_valid[0] && frame.bch_valid[1] &&
            frame.corrected_errors[0] <= settings_.fgb_max_errors &&
            frame.corrected_errors[1] <= settings_.fgb_bch2_max_errors;
        if (!valid && !stable_preamble) return;
        const double header = frame.time_seconds + double(frame.fgb_bit_start_sample) / 7200;
        Recent decoded{frame.time_seconds, header, frame.frequency_offset_hz, frame.corrected_bits,
                       valid, sample + hold_samples, measured_carrier, frame.bch_count, frame.self_test,
                       frame.header_errors, frame.corrected_errors, frame.bch_valid[1]};
        if (valid)
            std::erase_if(pending_, [&](const auto& suspect) {
                return suspect.invalid ? nearby(suspect.frame, decoded) : ghost(suspect, decoded);
            });
        const bool duplicate = std::any_of(recent_.begin(), recent_.end(), [&](const auto& previous) {
            const bool measured = previous.carrier && measured_carrier;
            const bool same_carrier = measured
                ? std::abs(*previous.carrier - *measured_carrier) < 300
                : std::abs(previous.frequency - frame.frequency_offset_hz) < 1500;
            if (previous.bits == frame.corrected_bits && std::abs(previous.time - frame.time_seconds) < .5)
                return same_carrier;
            if (!valid && !previous.valid && previous.bch_count == 2 && frame.bch_count == 2 &&
                previous.bch2_valid && frame.bch_valid[1] && previous.self_test == frame.self_test &&
                same_carrier && std::abs(previous.header - header) < .003 &&
                previous.bits.size() >= 144 && frame.corrected_bits.size() >= 144 &&
                std::equal(previous.bits.begin() + 106, previous.bits.begin() + 144,
                           frame.corrected_bits.begin() + 106))
                return true;
            const auto end = frame.bch_count == 2 ? std::size_t(144) : std::size_t(106);
            return valid && previous.valid && same_carrier &&
                previous.bch_count == frame.bch_count && previous.self_test == frame.self_test &&
                std::abs(previous.header - header) < .003 &&
                previous.bits.size() >= end && frame.corrected_bits.size() >= end &&
                std::equal(previous.bits.begin() + 24, previous.bits.begin() + end,
                           frame.corrected_bits.begin() + 24);
        });
        if (duplicate) return;
        recent_.push_back(std::move(decoded));
        if (!valid) {
            if (!std::any_of(recent_.begin(), recent_.end(), [&](const auto& previous) {
                    return nearby(frame, previous);
                }))
                pending_.push_back({std::move(frame), 0, sample + hold_samples, true, false});
            return;
        }
        const bool weak_preamble = !stable_preamble && frame.corrected_errors[0] >= 2;
        const bool foreign = frame.corrected_errors[0] >= 3 && measured_carrier &&
            std::abs(*measured_carrier - frame.frequency_offset_hz) > 1000;
        const bool uncertain_valid = frame.bch_count == 2 && frame.header_errors >= 2 &&
            frame.corrected_errors[1] >= 2 && (weak_preamble || foreign);
        if (uncertain_valid) {
            Pending suspect{std::move(frame), measured_carrier.value_or(0), sample + hold_samples, false, weak_preamble};
            if (!std::any_of(recent_.begin(), recent_.end(), [&](const auto& previous) { return ghost(suspect, previous); }))
                pending_.push_back(std::move(suspect));
        } else output.push_back(std::move(frame));
    }
    void advance(std::uint64_t sample, std::vector<Frame>& output) {
        std::erase_if(pending_, [&](auto& suspect) {
            if (sample < suspect.expires) return false;
            output.push_back(std::move(suspect.frame));
            return true;
        });
        std::erase_if(recent_, [&](const auto& previous) { return sample >= previous.expires; });
    }
    void finish(std::vector<Frame>& output) {
        for (auto& suspect : pending_) output.push_back(std::move(suspect.frame));
        pending_.clear();
    }
private:
    // Allow delayed candidate replay to finish before releasing a neighboring invalid frame.
    static constexpr std::uint64_t hold_samples = 2 * 230400;
    struct Recent {
        double time, header, frequency;
        Bits bits;
        bool valid;
        std::uint64_t expires;
        std::optional<double> carrier;
        int bch_count;
        bool self_test;
        int header_errors;
        std::array<int, 2> corrected_errors;
        bool bch2_valid;
    };
    struct Pending {
        Frame frame;
        double carrier;
        std::uint64_t expires;
        bool invalid;
        bool weak_preamble;
    };
    static bool nearby(const Frame& frame, const Recent& previous) {
        const double header = frame.time_seconds + double(frame.fgb_bit_start_sample) / 7200;
        return previous.valid && std::abs(header - previous.header) <= .75 &&
            std::abs(frame.frequency_offset_hz - previous.frequency) <= 6000;
    }
    static bool ghost(const Pending& suspect, const Recent& previous) {
        const auto& frame = suspect.frame;
        const double header = frame.time_seconds + double(frame.fgb_bit_start_sample) / 7200;
        const bool reliable_neighbor = suspect.weak_preamble ||
            (previous.header_errors == 0 && previous.corrected_errors[0] == 0 &&
             previous.corrected_errors[1] == 0 && previous.carrier &&
             std::abs(suspect.carrier - *previous.carrier) < 150);
        const bool exact_neighbor = previous.header_errors == 0 && previous.corrected_errors[0] == 0 &&
            previous.corrected_errors[1] == 0;
        return previous.valid && exact_neighbor && reliable_neighbor && std::abs(header - previous.header) <= .25 &&
            header < previous.header + double(previous.bits.size()) / 400 &&
            previous.header < header + double(frame.raw_bits.size()) / 400 &&
            std::abs(frame.frequency_offset_hz - previous.frequency) <= 4000 &&
            (suspect.weak_preamble || std::abs(suspect.carrier - previous.frequency) <= 500);
    }
    const DecoderSettings& settings_;
    std::vector<Recent> recent_;
    std::vector<Pending> pending_;
};

}
