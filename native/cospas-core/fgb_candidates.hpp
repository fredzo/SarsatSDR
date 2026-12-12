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
#include <span>

namespace cospas {

class FgbCandidates {
public:
    static constexpr int first = 406, last = 1650;
    static constexpr double bin_hz = 56.25;
    struct Occupied { double frequency; bool broadband; };
    struct Peak {
        int bin{first};
        float rise{-100};
        bool broadband{};
        double frequency() const { return (bin - 1023) * bin_hz; }
    };

    FgbCandidates(const std::array<float, 2048>& power, const std::array<float, 2048>& rise,
                  const DecoderSettings& settings)
        : power_(power), rise_(rise), settings_(settings) {
        std::array<int, 2049> elevated{};
        for (std::size_t n = 0; n < power.size(); ++n) {
            energy_[n] = std::pow(10.0, power[n] / 10.0);
            // Catch a common rise before its first random peaks fill the decoder budget.
            elevated[n + 1] = elevated[n] + (rise[n] >= std::max(3.0f, settings.fgb_over_peak_db - 12));
        }
        std::array<bool, 2048> wide{};
        for (int n = first; n <= last; ++n) {
            wide[n] = elevated[n + 51] - elevated[n - 50] >= 61;
            if (!wide[n]) continue;
            broadband_[n] = !strong(n);
        }
        for (int n = first; n <= last;) {
            if (!wide[n]) { ++n; continue; }
            const int begin = n;
            int end = n++;
            while (n <= last && n - end <= 50) {
                if (wide[n]) end = n;
                ++n;
            }
            for (int bin = begin; bin <= end; ++bin) {
                begin_[bin] = begin;
                end_[bin] = end;
            }
        }
    }

    bool strong(int bin) const { return local_peak_db(bin) >= strong_peak_db; }

    Peak select(std::span<const Occupied> occupied, bool congested, bool strong_only = false,
                int begin = first, int end = last) const {
        Peak best;
        float best_score = -100;
        for (int n = std::max(first, begin); n <= std::min(last, end); ++n) {
            const double frequency = (n - 1023) * bin_hz;
            if (std::any_of(settings_.fgb_excluded_bands.begin(), settings_.fgb_excluded_bands.end(),
                [&](const auto& band) { return std::abs(frequency - band.offset_hz) <= band.deviation_hz; }))
                continue;
            if (std::any_of(occupied.begin(), occupied.end(),
                [&](const auto& other) { return same_peak(n, other.frequency); }))
                continue;
            const auto peak = rise_[n];
            if (!(rise_[n - 40] < peak && rise_[n + 40] < peak)) continue;
            if (strong_only && (peak < settings_.fgb_over_peak_db || !strong(n))) continue;
            if (congested && broadband_[n]) {
                const auto trials = std::count_if(occupied.begin(), occupied.end(), [&](const auto& other) {
                    return other.broadband && other.frequency >= (begin_[n] - 1023 - 50) * bin_hz &&
                        other.frequency <= (end_[n] - 1023 + 50) * bin_hz;
                });
                if (trials >= std::max(1, settings_.fgb_max_candidates / 5)) continue;
            }
            const float score = peak + (congested && broadband_[n] ? nominal_bonus(frequency) : 0);
            const bool prefer_narrow = congested && best.broadband && !broadband_[n];
            const bool same_class = !congested || best.broadband == broadband_[n];
            if (peak >= settings_.fgb_over_peak_db &&
                (best.rise < settings_.fgb_over_peak_db || prefer_narrow || (same_class && score >= best_score))) {
                best = {n, peak, broadband_[n]};
                best_score = score;
            } else if (best.rise < settings_.fgb_over_peak_db && peak >= best.rise) {
                best = {n, peak, broadband_[n]};
                best_score = score;
            }
        }
        return best;
    }

private:
    static constexpr float strong_peak_db = 15;

    bool same_peak(int bin, double frequency) const {
        const int other = int(std::lround(frequency / bin_hz)) + 1023;
        if (other < 2 || other >= int(power_.size()) - 2 || std::abs(other - bin) >= 16) return false;
        if (!strong(bin)) return true;
        const auto smooth = [&](int n) {
            double sum = 0;
            for (int delta = -2; delta <= 2; ++delta)
                sum += energy_[std::size_t(n + delta)];
            return 10 * std::log10(sum / 5);
        };
        const double floor = std::min(smooth(bin), smooth(other)) - 6;
        for (int n = std::min(bin, other) + 1; n < std::max(bin, other); ++n)
            if (smooth(n) < floor) return false;
        return true;
    }

    double local_peak_db(int bin) const {
        // Exclude the Blackman main lobe from the local spectral floor.
        double floor = 0;
        for (int delta = 9; delta <= 24; ++delta) floor += energy_[bin - delta] + energy_[bin + delta];
        return power_[bin] - 10 * std::log10(floor / 32);
    }

    float nominal_bonus(double frequency) const {
        if (settings_.center_frequency_hz == 0) return 0;
        const double rf = settings_.center_frequency_hz + frequency;
        const double channel = std::clamp(std::round((rf - 406022000) / 3000), 0.0, 18.0);
        const double distance = std::abs(rf - (406022000 + 3000 * channel));
        return float(3 * std::max(0.0, 1 - distance / 1500));
    }

    const std::array<float, 2048>& power_;
    const std::array<float, 2048>& rise_;
    const DecoderSettings& settings_;
    std::array<double, 2048> energy_{};
    std::array<bool, 2048> broadband_{};
    std::array<int, 2048> begin_{}, end_{};
};

}
