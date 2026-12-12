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
#include <iostream>
#include <limits>
#include <stdexcept>

namespace {
cospas::Bits bits(const std::string& value, std::size_t count) {
    cospas::Bits result;
    for (const char digit : value) {
        const int n = digit <= '9' ? digit - '0' : digit - 'A' + 10;
        for (int bit = 3; bit >= 0; --bit) result.push_back(std::uint8_t((n >> bit) & 1));
    }
    result.erase(result.begin(), result.begin() + static_cast<std::ptrdiff_t>(result.size() - count));
    return result;
}
void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}
template<class Action>
void require_invalid(Action action) {
    try { action(); }
    catch (const std::invalid_argument&) { return; }
    throw std::runtime_error("Invalid decoder configuration was accepted");
}

void fgb_ghost_filter() {
    const auto carrier = [](double offset) {
        std::vector<cospas::Sample> values(144 * 18);
        for (std::size_t n = 0; n < values.size(); ++n) {
            const double data = ((n / 18) % 3 == 0 ? 1.1 : -1.1) * (n % 18 < 9 ? 1 : -1);
            values[n] = std::polar(1.0f, float(2 * std::numbers::pi * offset * double(n) / 7200 + data));
        }
        return values;
    };
    for (const double offset : {-2800.0, 1000.1, 2800.0}) {
        const auto measured = cospas::fgb_foreign_carrier(carrier(offset), 0, 144);
        require(measured && std::abs(*measured - offset) < .01, "Foreign carrier measurement included Manchester data phase");
    }
    for (const double offset : {-999.9, 0.0, 999.9}) {
        const auto measured = cospas::fgb_carrier_offset(carrier(offset), 0, 144);
        require(measured && std::abs(*measured - offset) < .01, "Centered carrier frequency was not measured");
        require(!cospas::fgb_foreign_carrier(carrier(offset), 0, 144), "A centered real carrier qualified as a ghost");
    }
    auto incoherent = carrier(2800);
    for (std::size_t n = 0; n < incoherent.size(); ++n)
        incoherent[n] *= std::polar(1.0f, float(n * n));
    require(!cospas::fgb_foreign_carrier(incoherent, 0, 144), "Incoherent noise qualified as a foreign carrier");

    cospas::DecoderSettings settings;
    cospas::Frame real;
    real.generation = 1;
    real.frequency_offset_hz = -27900;
    real.fgb_bit_start_sample = 864;
    real.raw_bits = real.corrected_bits = bits("FFFE2FCE3000000000000DBD0E4033808363", 144);
    real.bch_valid = {true, true};
    auto suspect = real;
    suspect.time_seconds = .16;
    suspect.frequency_offset_hz = -31050;
    suspect.raw_bits = suspect.corrected_bits = bits("FFFA3FC0CD8CC3F823E6A7EDBC1D45BC9365", 144);
    suspect.bch_valid = {false, false};
    suspect.bch_count = 2;
    for (const bool suspect_first : {false, true}) {
        cospas::FgbFrameGate gate(settings);
        std::vector<cospas::Frame> output;
        if (suspect_first) gate.accept(suspect, 160000, output);
        gate.accept(real, 196800, output);
        if (!suspect_first) gate.accept(suspect, 196800, output);
        gate.advance(400000, output);
        gate.finish(output);
        require(output.size() == 1 && output[0].raw_bits == real.raw_bits,
                "A coincident valid neighbor did not remove the ghost in both completion orders");
    }
    for (const int variation : {0, 1, 2}) {
        cospas::FgbFrameGate gate(settings);
        std::vector<cospas::Frame> output;
        auto neighbor = real;
        if (variation == 0) neighbor.time_seconds = 1.1;
        if (variation == 1) neighbor.frequency_offset_hz = -20000;
        if (variation == 2) neighbor.frequency_offset_hz = -38000;
        gate.accept(neighbor, 0, output);
        gate.accept(suspect, 0, output);
        gate.advance(460799, output);
        require(output.size() == 1, "A suspect without a matching neighbor was released before its bounded wait");
        gate.advance(460800, output);
        require(output.size() == 2 && output.back().raw_bits == suspect.raw_bits,
                "A noncoincident, distant, differently centered or invalid neighbor hid a real failure");
    }
    {
        cospas::FgbFrameGate gate(settings);
        std::vector<cospas::Frame> output;
        gate.accept(real, 0, output);
        gate.accept(suspect, 0, output);
        auto partial = suspect;
        partial.corrected_bits[30] ^= 1;
        partial.bch_valid[1] = true;
        gate.accept(partial, 0, output);
        gate.finish(output);
        require(output.size() == 1, "A valid neighbor did not hide nearby invalid frames");
        gate.reset();
        output.clear();
        gate.accept(suspect, 0, output);
        gate.finish(output);
        require(output.size() == 1, "EOF or reset lost an unconfirmed suspect");
    }
    for (const bool invalid_first : {false, true}) {
        cospas::FgbFrameGate gate(settings);
        std::vector<cospas::Frame> output;
        auto invalid = real;
        invalid.bch_valid = {false, false};
        invalid.time_seconds = .75;
        invalid.frequency_offset_hz += 6000;
        if (invalid_first) gate.accept(invalid, 0, output);
        gate.accept(real, 0, output);
        if (!invalid_first) gate.accept(invalid, 0, output);
        gate.finish(output);
        require(output.size() == 1 && output[0].bch_valid[0],
                "A valid neighbor did not suppress an invalid frame at the window boundary");
    }
    {
        cospas::FgbFrameGate gate(settings);
        std::vector<cospas::Frame> output;
        gate.accept(suspect, 0, output, {}, false);
        gate.finish(output);
        require(output.empty(), "An invalid frame without a stable preamble was emitted");
        std::vector<cospas::Sample> tone(720);
        for (std::size_t n = 0; n < tone.size(); ++n)
            tone[n] = std::polar(1.0f, float(2 * std::numbers::pi * 300 * n / 7200));
        require(cospas::fgb_stable_preamble(tone, tone.size()), "Stable unmodulated carrier was rejected");
        for (std::size_t n = 0; n < tone.size(); ++n)
            tone[n] *= std::polar(1.0f, (n / 9) % 2 ? -1.1f : 1.1f);
        require(!cospas::fgb_stable_preamble(tone, tone.size()), "Manchester modulation qualified as a stable preamble");
        for (std::size_t n = 0; n < tone.size(); ++n)
            tone[n] = std::polar(1.0f, float(2 * std::numbers::pi * 1200 * n / 7200));
        require(!cospas::fgb_stable_preamble(tone, tone.size()), "A distant carrier qualified as the candidate's preamble");
    }
    {
        cospas::FgbFrameGate gate(settings);
        std::vector<cospas::Frame> output;
        auto first = suspect;
        first.bch_valid = {false, true};
        auto second = first;
        second.frequency_offset_hz += 1000;
        second.corrected_bits[30] ^= 1;
        gate.accept(first, 0, output);
        gate.accept(second, 0, output);
        gate.finish(output);
        require(output.size() == 1, "An invalid frame with matching BCH-2 was emitted twice");
    }
    {
        cospas::FgbFrameGate gate(settings);
        std::vector<cospas::Frame> output;
        auto duplicate = real;
        duplicate.time_seconds = .01;
        duplicate.fgb_bit_start_sample -= 72;
        duplicate.raw_bits[120] ^= 1;
        duplicate.corrected_bits[120] ^= 1;
        gate.accept(real, 0, output, -27900);
        gate.accept(duplicate, 0, output, -27920);
        require(output.size() == 1, "An unprotected trailing-bit difference duplicated a valid burst");
        gate.accept(duplicate, 0, output, -27600);
        require(output.size() == 2, "A distinct nearby carrier with the same protected payload was discarded");
        duplicate.time_seconds += .01;
        gate.accept(duplicate, 0, output, -27900);
        require(output.size() == 3, "A separate transmission with the same protected payload was discarded");
    }
    for (const bool suspect_first : {false, true}) {
        cospas::FgbFrameGate gate(settings);
        std::vector<cospas::Frame> output;
        auto uncertain = suspect;
        uncertain.bch_valid = {true, true};
        uncertain.header_errors = 2;
        uncertain.corrected_errors = {3, 2};
        uncertain.frequency_offset_hz = -26775;
        if (suspect_first) gate.accept(uncertain, 0, output, -27920);
        gate.accept(real, 0, output, -27900);
        if (!suspect_first) gate.accept(uncertain, 0, output, -27920);
        gate.finish(output);
        require(output.size() == 1 && output[0].raw_bits == real.raw_bits,
                "A maximally corrected ghost survived an exact neighbor on the same carrier");
        gate.reset();
        output.clear();
        gate.accept(real, 0, output, -27900);
        gate.accept(uncertain, 0, output, -26800);
        gate.finish(output);
        require(output.size() == 2, "A valid neighboring carrier was mistaken for a corrected ghost");
    }
    for (const bool suspect_first : {false, true}) {
        cospas::FgbFrameGate gate(settings);
        std::vector<cospas::Frame> output;
        auto uncertain = suspect;
        uncertain.bch_valid = {true, true};
        uncertain.header_errors = 2;
        uncertain.corrected_errors = {2, 2};
        if (suspect_first) gate.accept(uncertain, 0, output, {}, false);
        gate.accept(real, 0, output, -27900);
        if (!suspect_first) gate.accept(uncertain, 0, output, {}, false);
        gate.finish(output);
        require(output.size() == 1, "A corrected ghost without a stable preamble survived an exact neighbor");
    }
}

void fgb_candidate_admission() {
    cospas::DecoderSettings settings;
    std::array<float, 2048> power, rise;
    power.fill(-70);
    rise.fill(0);
    for (int n = 440; n < 1600; n += 54) {
        power[n] = -20;
        rise[n] = 30;
    }
    for (const int limit : {1, 4, 10, 20}) {
        settings.fgb_max_candidates = limit;
        cospas::FgbCandidates candidates(power, rise, settings);
        std::vector<cospas::FgbCandidates::Occupied> occupied;
        for (int n = 0; n < limit; ++n) {
            const auto peak = candidates.select(occupied, true);
            require(peak.rise == 30 && !peak.broadband, "Adjacent narrow carriers were classified as broadband");
            occupied.push_back({peak.frequency(), peak.broadband});
        }
    }
    for (std::size_t n = 0; n < power.size(); ++n) {
        power[n] = -50 + float(n % 17) / 4;
        rise[n] = 25 + float(n % 17) / 4;
    }
    for (const int limit : {1, 4, 10, 20}) {
        settings.fgb_max_candidates = limit;
        cospas::FgbCandidates candidates(power, rise, settings);
        std::vector<cospas::FgbCandidates::Occupied> occupied;
        require(candidates.select(occupied, true, true).rise < 15,
                "Diffuse broadband peaks qualified for FGB CLP");
        for (int n = 0; n < std::max(1, limit / 5); ++n) {
            const auto peak = candidates.select(occupied, true);
            require(peak.rise >= 15 && peak.broadband, "Broadband exploration was disabled");
            occupied.push_back({peak.frequency(), peak.broadband});
        }
        require(candidates.select(occupied, true).rise < 15, "A broadband lobe consumed reserved decoder slots");
        require(candidates.select(occupied, false).rise >= 15, "Uncongested acquisition was restricted");
        cospas::FgbCandidates next_fft(power, rise, settings);
        require(next_fft.select(occupied, true).rise < 15, "Broadband quota did not survive between FFTs");
    }
    power[1000] = -20;
    rise[1000] = 30;
    rise[1500] = 40;
    settings.fgb_max_candidates = 10;
    const cospas::FgbCandidates mixed(power, rise, settings);
    require(mixed.select({}, false).bin != 1000, "Fixture must attract the original energy selector elsewhere");
    require(mixed.select({}, true).bin == 1000 && !mixed.select({}, true).broadband,
            "A weak narrow candidate was starved by stronger broadband rises");
    settings.fgb_excluded_bands.push_back({(1000 - 1023) * 56.25, 1000});
    require(cospas::FgbCandidates(power, rise, settings).select({}, true).bin != 1000,
            "Congestion bypassed a pre-decoder exclusion");
    settings.fgb_excluded_bands.clear();
    power.fill(-50);
    rise.fill(25);
    rise[1023] = rise[1100] = 26;
    settings.center_frequency_hz = 406022000;
    require(cospas::FgbCandidates(power, rise, settings).select({}, true).bin == 1023,
            "Known absolute RF reference did not prioritize the nominal channel");
    settings.center_frequency_hz = 406200000;
    require(cospas::FgbCandidates(power, rise, settings).select({}, true).bin == 1100,
            "Nominal RF channels incorrectly followed acquisition-center displacement");
    settings.center_frequency_hz = 0;
    require(cospas::FgbCandidates(power, rise, settings).select({}, true).bin == 1100,
            "An unknown RF reference was treated as a nominal acquisition center");
    power.fill(-70);
    rise.fill(0);
    power[1000] = power[1012] = -20;
    rise[1012] = 30;
    const std::array nearby{cospas::FgbCandidates::Occupied{(1000 - 1023) * 56.25, false}};
    require(cospas::FgbCandidates(power, rise, settings).select(nearby, false).bin == 1012,
            "A distinct resolved peak within 2.8125 kHz was rejected");
    std::fill(power.begin() + 1000, power.begin() + 1013, -20);
    require(cospas::FgbCandidates(power, rise, settings).select(nearby, false).rise < settings.fgb_over_peak_db,
            "One spectral lobe was assigned repeatedly");
}

void fgb_capacity_peaks() {
    cospas::DecoderSettings settings;
    std::array<float, 2048> power, rise;
    power.fill(-50);
    rise.fill(0);
    power[1000] = -40;
    rise[1000] = 45;
    power[1400] = -30;
    rise[1400] = 20;
    const cospas::FgbCandidates candidates(power, rise, settings);
    const auto weak = candidates.select({}, true);
    require(weak.bin == 1000 && !weak.broadband,
            "Fixture must select a weak local peak without a broadband classification");
    const auto strong = candidates.select({}, true, true);
    require(strong.bin == 1400, "A larger temporal rise masked a missed strong local peak");
    const std::array occupied{cospas::FgbCandidates::Occupied{strong.frequency(), false}};
    require(candidates.select(occupied, true).rise >= settings.fgb_over_peak_db,
            "Weak local peaks must remain eligible for normal acquisition");
    require(candidates.select(occupied, true, true).rise < settings.fgb_over_peak_db,
            "A weak rejected peak qualified for CLP or an occupied carrier was counted twice");
    require(candidates.select({}, false, true, 1351, 1449).bin == 1400 &&
            candidates.select({}, false, true, 951, 1049).rise < settings.fgb_over_peak_db,
            "Nearby replacement selected a distant carrier or a weak peak");
    require(candidates.select(occupied, false, true, 1351, 1449).rise < settings.fgb_over_peak_db,
            "Nearby replacement bypassed another carrier's reservation");
    settings.fgb_excluded_bands.push_back({strong.frequency(), 1000});
    require(cospas::FgbCandidates(power, rise, settings).select({}, true, true).rise < settings.fgb_over_peak_db,
            "A strong PRE-excluded peak qualified for CLP");
    require(cospas::FgbCandidates(power, rise, settings).select({}, false, true, 1351, 1449).rise < settings.fgb_over_peak_db,
            "Nearby replacement bypassed a PRE exclusion");
    settings.fgb_excluded_bands.clear();
    power.fill(0);
    rise.fill(0);
    rise[1000] = 30;
    for (const float contrast : {14.99f, 15.0f, 15.01f}) {
        power[1000] = contrast;
        const auto peak = cospas::FgbCandidates(power, rise, settings).select({}, true, true);
        require((peak.rise >= settings.fgb_over_peak_db) == (contrast >= 15),
                "FGB CLP local-contrast threshold is not 15 dB inclusive");
    }
    rise[1000] = settings.fgb_over_peak_db - .1f;
    require(cospas::FgbCandidates(power, rise, settings).select({}, true, true).rise < settings.fgb_over_peak_db,
            "Local contrast bypassed the normal temporal-rise threshold");
}

void sgb_polarity_reconstruction() {
    const cospas::BchDecoder decoder(8, 0x11d, 6);
    const auto original = bits("BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B", 250);
    const std::vector<std::size_t> transitions{29, 36, 52, 55, 77};
    const std::vector<std::size_t> candidates{
        4, 9, 13, 16, 21, 25, 29, 31, 36, 38, 42, 45, 49, 52, 55, 59, 63, 69, 74, 77};
    auto slipped = original;
    for (const auto boundary : transitions)
        for (auto n = boundary * 2; n < slipped.size(); ++n) slipped[n] ^= 1;
    require(!decoder.decode(slipped).valid, "Multiple polarity slips must exceed ordinary BCH repair");
    const auto restored = decoder.sgb_polarity_transitions(slipped, candidates);
    require(restored == transitions, "Exact parity did not select the evidenced polarity transitions");
    for (const auto boundary : restored)
        for (auto n = boundary * 2; n < slipped.size(); ++n) slipped[n] ^= 1;
    require(slipped == original && decoder.decode(slipped).corrected_errors == 0,
            "Polarity recovery must produce the original word without BCH corrections");
    slipped[15] ^= 1;
    require(decoder.sgb_polarity_transitions(slipped, candidates).empty(),
            "Polarity recovery accepted an ordinary bit error needing BCH repair");
    require(decoder.sgb_polarity_transitions(original, candidates).empty(),
            "A valid word must not acquire polarity transitions");
    std::vector<std::size_t> excessive;
    for (std::size_t n = 1; n <= 25; ++n) excessive.push_back(n);
    require_invalid([&] { decoder.sgb_polarity_transitions(original, excessive); });
    require_invalid([&] { decoder.sgb_polarity_transitions(original, std::array<std::size_t, 2>{29, 29}); });
    excessive.resize(13);
    slipped = original;
    for (const auto boundary : excessive)
        for (auto n = boundary * 2; n < slipped.size(); ++n) slipped[n] ^= 1;
    require(decoder.sgb_polarity_transitions(slipped, excessive).empty(),
            "Polarity recovery exceeded its twelve-transition limit");
}
}

int main() {
    try {
        fgb_ghost_filter();
        fgb_candidate_admission();
        fgb_capacity_peaks();
        sgb_polarity_reconstruction();
        cospas::SgbCandidateActivity activity;
        constexpr std::uint64_t warmup = 3 * 76800;
        for (std::uint64_t sample = 0; sample < warmup; sample += 100)
            require(!activity.observe(sample), "SGB overload must be ignored during the first three seconds");
        require(!activity.observe(warmup - 1), "SGB warmup ended before three seconds");
        for (std::uint64_t sample = warmup; sample < warmup + 1000; sample += 100)
            require(!activity.observe(sample), "Ten overlapping SGB candidates must not clip");
        require(activity.observe(warmup + 1000), "Eleventh overlapping SGB candidate must clip");
        require(activity.observe(warmup + 1100), "Continued SGB overload must remain observable after acknowledgement");
        require(!activity.observe(warmup + 77900), "Expired SGB windows must release their capacity");
        activity.reset();
        for (std::uint64_t sample = warmup; sample < warmup + 20 * 76800; sample += 76800)
            require(!activity.observe(sample), "Sequential SGB candidates must not clip");
        activity.reset();
        for (std::uint64_t sample = 0; sample < warmup; sample += 100)
            require(!activity.observe(sample), "Reset must restart the SGB startup grace period");
        require(!activity.observe(warmup), "Startup candidates must not be replayed after the grace period");
        {
            cospas::DecoderSettings settings;
            settings.fgb = false;
            settings.test_prn = false;
            settings.sgb_detection_threshold = 0;
            std::vector<cospas::Sample> noise(230400 * 31 / 10);
            std::uint32_t random = 1234567;
            for (auto& sample : noise) {
                random = random * 1664525u + 1013904223u;
                const float i = float(int(random >> 16) - 32768) / 32768;
                random = random * 1664525u + 1013904223u;
                sample = {i, float(int(random >> 16) - 32768) / 32768};
            }
            cospas::DecodeDiagnostics diagnostics;
            cospas::decode(std::span(noise).first(230400 * 3 - 1), 230400, settings, &diagnostics);
            require(diagnostics.sgb_candidates > 10 && diagnostics.sgb_capacity_exceedances == 0,
                    "Real SGB overload during startup must not light CLP");
            diagnostics = {};
            cospas::decode(noise, 230400, settings, &diagnostics);
            require(diagnostics.sgb_capacity_exceedances > 0,
                    "Real SGB trial windows did not report more than ten simultaneous candidates");
        }
        // Original ippsTone_32fc, hint=2, with float phase retained after each 3200 samples.
        const std::array<std::size_t, 9> indices{0, 1, 7, 1599, 3199, 3200, 6399, 6400, 9599};
        struct ToneOracle {
            float frequency;
            std::array<cospas::Sample, 9> samples;
        };
        const std::array<ToneOracle, 3> oracles{{
            {10000, {{{1, 0}, {.9907182f, -.13593173f}, {.578035653f, -.816011548f},
                      {-.305893123f, .9520659f}, {-.8844889f, -.466561228f},
                      {-.939699769f, -.3420005f}, {.671589851f, .7409231f},
                      {.7660713f, .642755568f}, {-.377696753f, -.925929368f}}}},
            {-70000, {{{1, 0}, {.578035653f, .8160115f}, {.92177856f, .38771677f},
                       {.822277665f, -.5690865f}, {.9673315f, -.2535147f},
                       {.76602304f, .642813146f}, {.9039608f, .427615285f},
                       {.1735826f, .9848193f}, {.4175781f, .90864104f}}}},
            {-69750.9765625f, {{{1, 0}, {.580803156f, .814044058f}, {.9307329f, .365699619f},
                               {.9693346f, .24574469f}, {.12282826f, .992427945f},
                               {-.736541f, .676393f}, {-.7617393f, -.647883654f},
                               {.08498515f, -.996382236f}, {.999276161f, -.03804225f}}}}
        }};
        for (const auto& oracle : oracles) for (const float sign : {-1.0f, 1.0f}) {
            cospas::FrontendMixer mixer(sign * oracle.frequency);
            for (int pass = 0; pass < 2; ++pass) {
                std::size_t next = 0;
                for (std::size_t n = 0; n <= indices.back(); ++n) {
                    const auto value = mixer.process({1, 0});
                    if (n == indices[next]) {
                        const auto expected = sign > 0 ? oracle.samples[next] : std::conj(oracle.samples[next]);
                        require(std::abs(value - expected) < 1e-6f, "NCO differs from expected oscillator samples");
                        if (++next == indices.size()) break;
                    }
                }
                mixer.reset();
            }
        }
        cospas::FrontendMixer bypass(0);
        const cospas::Sample unchanged{.375f, -.125f};
        require(bypass.process(unchanged) == unchanged, "Zero NCO changed WAV samples");
        for (const float invalid_hz : {230400.0f, -230400.0f, std::numeric_limits<float>::infinity(),
                                      std::numeric_limits<float>::quiet_NaN()})
            require_invalid([=] { cospas::FrontendMixer mixer(invalid_hz); });
        for (const int degree : {-1, 0, 31, 255})
            require_invalid([=] { cospas::BchDecoder invalid(degree, 0x11d, 6); });
        for (const int polynomial : {-1, 0x80, 0x81, 0x189})
            require_invalid([=] { cospas::BchDecoder invalid(7, polynomial, 3); });
        cospas::DecoderSettings invalid;
        invalid.sgb_detection_threshold = std::numeric_limits<float>::quiet_NaN();
        require_invalid([&] { cospas::decode({}, 230400, invalid); });
        invalid.sgb_detection_threshold = -1;
        require_invalid([&] { cospas::decode({}, 230400, invalid); });
        for (const int runtime : {0, -1}) {
            invalid = cospas::DecoderSettings{};
            invalid.fgb_runtime_ms = runtime;
            require_invalid([&] { cospas::decode({}, 230400, invalid); });
        }
        for (const float feedback : {-1.0f, std::numeric_limits<float>::infinity(),
                                     std::numeric_limits<float>::quiet_NaN()}) {
            invalid = cospas::DecoderSettings{};
            invalid.sgb_feedback = feedback;
            require_invalid([&] { cospas::decode({}, 230400, invalid); });
        }
        for (const int header : {-1, 4}) {
            invalid = cospas::DecoderSettings{};
            invalid.fgb_header_errors = header;
            require_invalid([&] { cospas::decode({}, 230400, invalid); });
        }
        const auto fgb = bits("FFFED08E320000002B802C8C053698EC7F97", 144);
        for (int count = 0; count <= 3; ++count) {
            for (const bool test : {false, true}) {
                auto header = fgb;
                if (!test) for (std::size_t n = 16; n < 24; ++n) header[n] ^= 1;
                for (int n = 0; n < count; ++n) header[std::size_t(n * 8 + 2)] ^= 1;
                bool self_test = !test;
                require(cospas::fgb_header_errors(header, self_test) == count && self_test == test,
                        "FGB header distance or frame sync mode failed");
            }
        }
        for (const auto config : {std::array{7, 0x89, 3, 24, 82}, std::array{6, 0x43, 2, 106, 38}}) {
            const cospas::BchDecoder decoder(config[0], config[1], config[2]);
            const auto word = std::span(fgb).subspan(std::size_t(config[3]), std::size_t(config[4]));
            for (int count = 0; count <= config[2]; ++count) {
                cospas::Bits damaged(word.begin(), word.end());
                for (int n = 0; n < count; ++n) damaged[std::size_t(n * 11)] ^= 1;
                const auto corrected = decoder.decode(damaged);
                require(corrected.valid && corrected.corrected_errors == count &&
                        std::equal(corrected.bits.begin(), corrected.bits.end(), word.begin()),
                        "FGB BCH correction failed");
            }
        }
        const auto sgb = bits("3FFFE1A738C95C7BE00BD8BE00000000001FFFF0FFFF7FFFEF0470400A448FD", 250);
        const cospas::BchDecoder decoder(8, 0x11d, 6);
        for (int count = 0; count <= 6; ++count) {
            auto damaged = sgb;
            for (int n = 0; n < count; ++n) damaged[std::size_t(n * 37)] ^= 1;
            const auto corrected = decoder.decode(damaged);
            require(corrected.valid && corrected.corrected_errors == count && corrected.bits == sgb,
                    "SGB BCH correction failed");
        }
        const auto self_test = bits("0039823D38C95CD5500BAAB0000000000007FFF000007FE0058129B30C1E32A", 250);
        require(cospas::hex(self_test, true) == "8039823D38C95CD5500BAAB0000000000007FFF000007FE0058129B30C1E32A",
                "SGB self-test marker must not modify BCH-protected bits");
        std::cout << "BCH and SGB framing checks passed\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
