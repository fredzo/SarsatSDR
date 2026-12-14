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
#include <limits>
#include <numbers>
#include <stdexcept>
#include <string_view>
#include <utility>

namespace {
void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}
template<class Action>
void rejected(Action action) {
    try { action(); } catch (const std::invalid_argument&) { return; }
    throw std::runtime_error("Invalid stream operation accepted");
}
void compare(std::vector<cospas::Frame> expected, std::vector<cospas::Frame> actual, double origin = 0) {
    const auto order = [](const auto& a, const auto& b) { return a.time_seconds < b.time_seconds; };
    std::stable_sort(expected.begin(), expected.end(), order);
    std::stable_sort(actual.begin(), actual.end(), order);
    require(expected.size() == actual.size(), "Streaming frame count differs");
    for (std::size_t n = 0; n < expected.size(); ++n) {
        const auto& a = expected[n];
        const auto& b = actual[n];
        require(a.generation == b.generation && a.self_test == b.self_test, "Streaming changed frame mode");
        require(a.raw_bits == b.raw_bits && a.corrected_bits == b.corrected_bits &&
                a.bch_valid == b.bch_valid && a.corrected_errors == b.corrected_errors,
                "Streaming changed received bits or BCH");
        require(a.fgb_bit_start_sample == b.fgb_bit_start_sample,
                "Streaming changed phase-trace bit alignment");
        require(std::abs(a.time_seconds + origin - b.time_seconds) < 1e-10 &&
                std::abs(a.frequency_offset_hz - b.frequency_offset_hz) < .001,
                "Streaming changed frame time or frequency");
        for (const auto fields : {std::pair(&a.phase_error, &b.phase_error),
                                  std::pair(&a.recovered_i, &b.recovered_i),
                                  std::pair(&a.recovered_q, &b.recovered_q)}) {
            require(fields.first->size() == fields.second->size(), "Streaming trace length differs");
            for (std::size_t k = 0; k < fields.first->size(); ++k)
                require(std::abs((*fields.first)[k] - (*fields.second)[k]) < 1e-4f,
                        "Streaming changed engineering trace");
        }
    }
}
void feed(cospas::StreamDecoder& stream, std::span<const cospas::Sample> iq,
          std::vector<cospas::Frame>& output) {
    constexpr std::array<std::size_t, 6> chunks{1, 17, 4093, 100, 1601, 31};
    std::size_t position = 0, index = 0;
    while (position < iq.size()) {
        const auto count = std::min(chunks[index++ % chunks.size()], iq.size() - position);
        stream.push(iq.subspan(position, count), output);
        position += count;
    }
}
void player_dc_samples(const std::filesystem::path& directory) {
    for (const std::string name : {"mobile-sgb-quarter-tracking.wav", "mobile-sgb-subsample-tracking.wav"}) {
        cospas::WavReader reader(directory / name);
        const auto sample_dc = reader.dc_offset();
        require(sample_dc.has_value(), "Expected sample DC estimate");
        const auto burst = cospas::read_wav(directory / name);
        // The parent capture's first-minute DC differs from the excerpt's mean.
        for (const auto dc : {std::complex<double>(-1.8846932936597752e-5, -3.4537370558138245e-6), *sample_dc}) {
            std::vector<cospas::Sample> centered;
            centered.reserve(burst.samples.size());
            for (const auto value : burst.samples)
                centered.emplace_back(std::complex<double>(value) - dc);
            auto retry_settings = cospas::DecoderSettings{};
            retry_settings.fgb = false;
            cospas::StreamDecoder retry_stream(burst.sample_rate_hz, retry_settings);
            std::vector<cospas::Frame> frames;
            feed(retry_stream, centered, frames);
            retry_stream.finish(frames);
            require(frames.size() == 1 && frames[0].generation == 2 && frames[0].bch_valid[0] &&
                    frames[0].corrected_errors[0] <= retry_settings.sgb_max_errors &&
                    cospas::hex(frames[0].corrected_bits, frames[0].self_test) ==
                        "BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B" &&
                    std::abs(frames[0].time_seconds - 1.76430338542) < .00003,
                    "Player DC changed a fading SGB word, lost its burst or emitted a duplicate");
        }
    }
}
}

int main(int argc, char** argv) {
    try {
        if (argc == 3 && std::string_view(argv[2]) == "--player-dc") {
            player_dc_samples(std::filesystem::path(argv[1]).parent_path());
            std::cout << "Player and parent-capture DC preserve both fading SGB bursts without duplicates\n";
            return 0;
        }
        if (argc != 2) throw std::invalid_argument("Expected SGB capture path [--player-dc]");
        const auto signal = cospas::read_wav(argv[1]);
        cospas::DecoderSettings settings;
        settings.fgb = false;
        cospas::DecodeDiagnostics diagnostics;
        const auto expected = cospas::decode(signal.samples, signal.sample_rate_hz, settings, &diagnostics);
        require(!expected.empty(), "Expected a real SGB frame");
        auto alternate_settings = settings;
        alternate_settings.sgb_phase_gain = .83f;
        alternate_settings.sgb_frequency_gain = 3.81f;
        alternate_settings.sgb_feedback = 4;
        alternate_settings.sgb_max_errors = 5;
        compare(cospas::decode(signal.samples, signal.sample_rate_hz, alternate_settings), expected);
        cospas::StreamDecoder stream(signal.sample_rate_hz, settings);
        std::vector<cospas::Frame> actual;
        feed(stream, signal.samples, actual);
        stream.finish(actual);
        compare(expected, actual);
        require(stream.diagnostics().sgb_candidates == diagnostics.sgb_candidates &&
                stream.diagnostics().sgb_bch_rejections == diagnostics.sgb_bch_rejections &&
                stream.diagnostics().sgb_max_detection_level == diagnostics.sgb_max_detection_level,
                "Chunking changed acquisition diagnostics");
        {
            const auto self_test = cospas::read_wav(std::filesystem::path(argv[1]).parent_path() / "sgb-self-test.wav");
            for (const float gain : {100.0f, 1000.0f}) {
                auto retry_settings = settings;
                retry_settings.sgb_frequency_gain = gain;
                const auto frames = cospas::decode(self_test.samples, self_test.sample_rate_hz, retry_settings);
                require(frames.size() == 1 && frames[0].self_test && frames[0].bch_valid[0] &&
                        frames[0].corrected_errors[0] == 0 &&
                        cospas::hex(frames[0].corrected_bits, true) ==
                            "8039823D38C95CD5500BAAB0000000000007FFF000007FE0058129B30C1E32A",
                        "Strong SGB recovery failed exact BCH validation");
                cospas::StreamDecoder retry_stream(self_test.sample_rate_hz, retry_settings);
                std::vector<cospas::Frame> chunked;
                feed(retry_stream, self_test.samples, chunked);
                retry_stream.finish(chunked);
                compare(frames, chunked);
            }
        }
        rejected([&] { stream.finish(actual); });
        rejected([&] { stream.push({}, actual); });

        stream.reset(2 * std::uint64_t(signal.sample_rate_hz));
        actual.clear();
        stream.push(std::span(signal.samples).first(signal.samples.size() / 2), actual);
        stream.reset(2 * std::uint64_t(signal.sample_rate_hz));
        actual.clear();
        const std::array<cospas::Sample, 1> invalid{{{0, std::numeric_limits<float>::infinity()}}};
        rejected([&] { stream.push(invalid, actual); });
        require(stream.next_sample_index() == 2 * std::uint64_t(signal.sample_rate_hz),
                "Invalid chunk advanced stream position");
        feed(stream, signal.samples, actual);
        stream.finish(actual);
        compare(expected, actual, 2);
        for (const float mixer_hz : {-10000.0f, 10000.0f}) {
            auto shifted = signal.samples;
            for (std::size_t n = 0; n < shifted.size(); ++n) {
                const double angle = 2 * std::numbers::pi * mixer_hz * double(n) / signal.sample_rate_hz;
                shifted[n] *= cospas::Sample{static_cast<float>(std::cos(angle)),
                                             static_cast<float>(std::sin(angle))};
            }
            cospas::StreamDecoder mixed(signal.sample_rate_hz, settings, mixer_hz);
            std::vector<cospas::Frame> whole;
            mixed.push(shifted, whole);
            mixed.finish(whole);
            require(whole.size() == expected.size(), "NCO lost a real SGB frame");
            for (std::size_t n = 0; n < whole.size(); ++n) {
                require(whole[n].corrected_bits == expected[n].corrected_bits &&
                        whole[n].bch_valid == expected[n].bch_valid, "NCO changed protected SGB payload");
                require(std::abs(whole[n].frequency_offset_hz - expected[n].frequency_offset_hz) < 2,
                        "NCO failed to restore SGB frequency (wrong sign or omitted mixer)");
            }
            mixed.reset();
            actual.clear();
            feed(mixed, std::span(shifted).first(12345), actual);
            mixed.reset();
            actual.clear();
            feed(mixed, shifted, actual);
            mixed.finish(actual);
            compare(whole, actual);
        }
        stream.reset(std::numeric_limits<std::uint64_t>::max());
        rejected([&] { stream.push(std::span(signal.samples).first(1), actual); });
        for (const std::string name : {"fgb.wav", "real-fgb.wav"}) {
            const auto fgb_signal = cospas::read_wav(std::filesystem::path(argv[1]).parent_path() / name);
            settings = cospas::DecoderSettings{};
            settings.sgb = false;
            if (name == "real-fgb.wav") {
                const auto cold = cospas::decode(fgb_signal.samples, fgb_signal.sample_rate_hz, settings);
                require(cold.size() == 1 && cold[0].raw_bits == cold[0].corrected_bits &&
                        cospas::hex(cold[0].raw_bits) == "FFFE2F8E3E04844E7FDFFE32627783E0F66C" &&
                        cold[0].header_errors == 0 && cold[0].bch_valid[0] && cold[0].bch_valid[1] &&
                        cold[0].corrected_errors[0] == 0 && cold[0].corrected_errors[1] == 0,
                        "A coarse early carrier flank prevented real FGB recovery without preroll");
            }
            const auto preroll = std::size_t(fgb_signal.sample_rate_hz) * 2;
            std::vector<cospas::Sample> padded(preroll);
            for (std::size_t n = 0; n < preroll; ++n)
                padded[n] = fgb_signal.samples[n % (fgb_signal.sample_rate_hz / 5)];
            padded.insert(padded.end(), fgb_signal.samples.begin(), fgb_signal.samples.end());
            cospas::DecodeDiagnostics fgb_diagnostics;
            const auto expected_fgb = cospas::decode(padded, fgb_signal.sample_rate_hz, settings, &fgb_diagnostics);
            require(!expected_fgb.empty(), "Expected a real FGB frame");
            alternate_settings = settings;
            alternate_settings.fgb_alpha = .7f;
            alternate_settings.fgb_beta = .2f;
            alternate_settings.fgb_zeta = .03f;
            alternate_settings.fgb_max_errors = 2;
            const auto words = [](const std::vector<cospas::Frame>& frames) {
                std::vector<std::vector<std::uint8_t>> result;
                for (const auto& frame : frames) result.push_back(frame.corrected_bits);
                std::sort(result.begin(), result.end());
                return result;
            };
            require(words(cospas::decode(padded, fgb_signal.sample_rate_hz, alternate_settings)) == words(expected_fgb),
                    "Alternate FGB loop gains changed decoded words or emitted a duplicate burst");
            cospas::StreamDecoder fgb_stream(fgb_signal.sample_rate_hz, settings);
            actual.clear();
            const auto prefix = name == "real-fgb.wav"
                ? std::size_t(fgb_signal.sample_rate_hz) * 31 / 10 : padded.size() / 2;
            feed(fgb_stream, std::span(padded).first(prefix), actual);
            if (name == "real-fgb.wav")
                require(std::any_of(fgb_stream.diagnostics().fgb_channels.begin(), fgb_stream.diagnostics().fgb_channels.end(),
                                    [](const auto& channel) { return channel.active; }),
                        "Reset test must interrupt an active late-header recovery");
            fgb_stream.reset(2 * std::uint64_t(fgb_signal.sample_rate_hz));
            actual.clear();
            feed(fgb_stream, padded, actual);
            fgb_stream.finish(actual);
            compare(expected_fgb, actual, 2);
            require(fgb_stream.diagnostics().fgb_candidates == fgb_diagnostics.fgb_candidates &&
                    fgb_stream.diagnostics().fgb_trial_count == fgb_diagnostics.fgb_trial_count,
                    "Reset changed FGB acquisition diagnostics");
            require(fgb_diagnostics.fgb_trial_count > 0, "FGB reset test needs an acquisition trial");
            for (std::size_t n = 0; n < fgb_diagnostics.fgb_trial_count; ++n)
                require(fgb_stream.diagnostics().fgb_trials[n].time_seconds ==
                        fgb_diagnostics.fgb_trials[n].time_seconds + 2, "FGB trial lost absolute time after reset");
            settings.fgb_runtime_ms = 100;
            require(cospas::decode(padded, fgb_signal.sample_rate_hz, settings).empty(),
                    "FGB RunTime must stop trials before enough samples exist to decode a frame");
        }
        std::cout << "Streaming matches batch bits, traces, timing and diagnostics; reset and finalization checked\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
