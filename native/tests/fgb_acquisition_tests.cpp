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
                                 std::uint32_t sample_rate = rate) {
    std::uint32_t random = 20261129;
    const auto noise = [&] {
        random = random * 1664525u + 1013904223u;
        const double u = (double(random) + 1) / 4294967297.0;
        random = random * 1664525u + 1013904223u;
        const double angle = 2 * std::numbers::pi * double(random) / 4294967296.0;
        return std::polar(float(std::sqrt(-2 * std::log(u))), float(angle));
    };
    const auto bits = word();
    std::vector<cospas::Sample> samples(4 * sample_rate);
    for (std::size_t n = 0; n < samples.size(); ++n) {
        const double t = double(n) / sample_rate;
        samples[n] = .01f * noise();
        if (broadband && t >= 3.10 && t < 3.35) samples[n] += .25f * noise();
        const double local = t - 3.12;
        if (local < 0 || local >= .52 || amplitude == 0) continue;
        double phase = 2 * std::numbers::pi * frequency * t;
        if (local >= .16) {
            const auto bit = std::min(std::size_t((local - .16) * 400), bits.size() - 1);
            phase += (bits[bit] ? 1.1 : -1.1) * (int((local - .16) * 800) % 2 ? -1 : 1);
        }
        samples[n] += std::polar(amplitude, float(std::remainder(phase, 2 * std::numbers::pi)));
    }
    return samples;
}

struct Reception {
    std::vector<cospas::Frame> frames;
    int peak_slots{};
    std::uint64_t capacity_rejections{};
};

Reception receive(std::span<const cospas::Sample> samples, int limit, double center, std::size_t chunk,
                  std::uint32_t sample_rate = rate) {
    cospas::DecoderSettings settings;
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
    }
    stream.finish(result.frames);
    result.capacity_rejections = stream.diagnostics().fgb_capacity_rejections;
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
        std::cout << "FGB broadband protection and weak/off-grid frame acquisition verified\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
