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

class FgbFrameGate {
public:
    explicit FgbFrameGate(const DecoderSettings& settings) : settings_(settings) {}
    void reset() { recent_.clear(); pending_.clear(); }
    void accept(Frame frame, std::optional<double> foreign_carrier, std::uint64_t sample,
                std::vector<Frame>& output, std::optional<double> measured_carrier = {}) {
        const bool valid = frame.bch_valid[0] && frame.bch_valid[1] &&
            frame.corrected_errors[0] <= settings_.fgb_max_errors &&
            frame.corrected_errors[1] <= settings_.fgb_bch2_max_errors;
        const double header = frame.time_seconds + double(frame.fgb_bit_start_sample) / 7200;
        Recent decoded{frame.time_seconds, header, frame.frequency_offset_hz, frame.corrected_bits,
                       valid, sample + hold_samples, measured_carrier, frame.bch_count, frame.self_test,
                       frame.header_errors, frame.corrected_errors};
        if (valid)
            std::erase_if(pending_, [&](const auto& suspect) { return ghost(suspect, decoded); });
        const bool duplicate = std::any_of(recent_.begin(), recent_.end(), [&](const auto& previous) {
            const bool measured = previous.carrier && measured_carrier;
            const bool same_carrier = measured
                ? std::abs(*previous.carrier - *measured_carrier) < 150
                : std::abs(previous.frequency - frame.frequency_offset_hz) < 1500;
            if (previous.bits == frame.corrected_bits && std::abs(previous.time - frame.time_seconds) < .5)
                return same_carrier;
            const auto end = frame.bch_count == 2 ? std::size_t(144) : std::size_t(106);
            return valid && previous.valid && same_carrier &&
                (measured || std::abs(previous.frequency - frame.frequency_offset_hz) < 1500) &&
                previous.bch_count == frame.bch_count && previous.self_test == frame.self_test &&
                std::abs(previous.header - header) < .003 &&
                previous.bits.size() >= end && frame.corrected_bits.size() >= end &&
                std::equal(previous.bits.begin() + 24, previous.bits.begin() + end,
                           frame.corrected_bits.begin() + 24);
        });
        if (duplicate) return;
        recent_.push_back(std::move(decoded));
        const bool all_failed = !frame.bch_valid[0] && (frame.bch_count == 1 || !frame.bch_valid[1]);
        const bool uncertain_valid = valid && frame.bch_count == 2 && frame.header_errors >= 2 &&
            frame.corrected_errors[0] >= 3 && frame.corrected_errors[1] >= 2 && measured_carrier &&
            std::abs(*measured_carrier - frame.frequency_offset_hz) > 1000;
        if ((all_failed && foreign_carrier) || uncertain_valid) {
            const auto carrier = uncertain_valid ? *measured_carrier : *foreign_carrier;
            Pending suspect{std::move(frame), carrier, sample + hold_samples, uncertain_valid};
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
    static constexpr std::uint64_t hold_samples = 230400 / 2;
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
    };
    struct Pending {
        Frame frame;
        double carrier;
        std::uint64_t expires;
        bool uncertain_valid;
    };
    static bool ghost(const Pending& suspect, const Recent& previous) {
        const auto& frame = suspect.frame;
        const double header = frame.time_seconds + double(frame.fgb_bit_start_sample) / 7200;
        const bool reliable_neighbor = !suspect.uncertain_valid ||
            (previous.header_errors == 0 && previous.corrected_errors[0] == 0 &&
             previous.corrected_errors[1] == 0 && previous.carrier &&
             std::abs(suspect.carrier - *previous.carrier) < 150);
        return previous.valid && reliable_neighbor && std::abs(header - previous.header) <= .25 &&
            header < previous.header + double(previous.bits.size()) / 400 &&
            previous.header < header + double(frame.raw_bits.size()) / 400 &&
            std::abs(frame.frequency_offset_hz - previous.frequency) <= 4000 &&
            std::abs(suspect.carrier - previous.frequency) <= 500;
    }
    const DecoderSettings& settings_;
    std::vector<Recent> recent_;
    std::vector<Pending> pending_;
};

}
