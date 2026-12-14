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

#include "iq_recording.hpp"
#include "wav.hpp"

#include <algorithm>
#include <bit>
#include <cmath>
#include <filesystem>
#include <iostream>
#include <memory>
#include <numbers>
#include <stdexcept>

#ifdef __linux__
#include <unistd.h>
#endif
namespace {
void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}
template<class Action>
void require_error(Action action) {
    try { action(); }
    catch (const std::exception&) { return; }
    throw std::runtime_error("Invalid recording operation was accepted");
}
}

int main(int argc, char** argv) {
    try {
        if (argc != 2) throw std::runtime_error("Expected recording output path");
        const std::filesystem::path path(argv[1]);
        const auto open = [&] {
            auto* file = std::fopen(path.string().c_str(), "w+b");
            if (!file) throw std::runtime_error("Could not open recording test output");
            return file;
        };
        cospas::IqRecorder recorder;
        require_error([&] { recorder.start(open()); });
        constexpr std::uint32_t rate = 921600, center = 145825123;
        constexpr std::size_t count = 32000;
        recorder.configure(rate, -70000, center);
        std::vector<std::uint8_t> input(count * 2);
        for (std::size_t n = 0; n < count; ++n) {
            const auto tone = std::polar(.4, 2 * std::numbers::pi * (-70000 + 125) * double(n) / rate);
            input[n * 2] = std::uint8_t(std::lround(128 + 128 * tone.real()));
            input[n * 2 + 1] = std::uint8_t(std::lround(128 + 128 * tone.imag()));
        }
        recorder.start(open());
        recorder.push(std::span(input).first(4006));
        recorder.pause_session();
        recorder.pause_session();
        require(recorder.samples() == 2003, "Pausing lost the recorded sample position");
        require_error([&] { recorder.configure(rate, -70000, center + 1); });
        require_error([&] { recorder.configure(rate / 2, -70000, center); });
        recorder.configure(rate, -70000, center);
        require(recorder.samples() == 2003, "Acquisition recovery reset the recording position");
        recorder.push(std::span(input).subspan(4006, 19724));
        recorder.pause_session();
        recorder.configure(rate, -70000, center);
        recorder.push(std::span(input).subspan(23730));
        recorder.stop();
        recorder.stop();
        const auto wav = cospas::read_wav(path);
        require(wav.sample_rate_hz == rate && wav.center_hz == center, "WAV rate or center metadata was lost");
        require(wav.samples.size() == count, "WAV sample count changed across input blocks");
        {
            cospas::WavReader reader(path);
            std::vector<cospas::Sample> first(17), rest(count);
            require(reader.sample_count == count && reader.center_hz == center, "Streaming WAV metadata changed");
            require(reader.read_samples(first) == 17 && reader.read_samples(rest) == count - 17 &&
                    reader.read_samples(rest) == 0, "Streaming WAV read did not respect blocks and EOF");
            require(std::equal(first.begin(), first.end(), wav.samples.begin()) &&
                    std::equal(rest.begin(), rest.begin() + count - 17, wav.samples.begin() + 17),
                    "Streaming WAV changed I/Q conversion across reads");
            reader.rewind();
            require(reader.read_samples(first) == 17 && first.front() == wav.samples.front(),
                    "WAV rewind did not restore the first sample");
            reader.seek(12345);
            require(reader.read_samples(first) == 17 &&
                    std::equal(first.begin(), first.end(), wav.samples.begin() + 12345),
                    "WAV seek did not preserve sample alignment");
            reader.seek(count);
            require(reader.read_samples(first) == 0, "WAV seek to EOF did not stop reading");
            require_error([&] { reader.seek(count + 1); });
            reader.seek(0);
            require(reader.read_samples(first) == 17 && first.front() == wav.samples.front(),
                    "WAV seek after EOF did not restore reading");
            std::complex<double> sum{};
            for (const auto sample : wav.samples) sum += std::complex<double>(sample);
            int checks = 0;
            require(!reader.dc_offset([&] { return ++checks == 2; }),
                    "DC preparation did not cancel during its input scan");
            checks = 0;
            const auto cancelled = [&] { ++checks; return false; };
            const auto mean = reader.dc_offset(cancelled);
            require(mean && *mean == sum / double(count), "Optimized PCM mean changed DC removal");
            require(checks > 1, "DC fixture did not scan input blocks");
            checks = 0;
            cospas::WavReader reopened(path);
            require(reopened.dc_offset(cancelled) == mean && checks == 1,
                    "Unchanged WAV did not reuse its DC mean");
            require(!reopened.dc_offset([] { return true; }), "Cached DC preparation ignored cancellation");
            require(reader.read_samples(first) == 17 && first.front() == wav.samples.front(),
                    "DC preparation did not restore the source position");
        }
#ifdef __linux__
        {
            std::unique_ptr<std::FILE, decltype(&std::fclose)> original(
                std::fopen(path.string().c_str(), "rb"), &std::fclose);
            require(bool(original), "Could not open descriptor WAV fixture");
            require(std::fseek(original.get(), 123, SEEK_SET) == 0, "Could not position descriptor fixture");
            const auto permissions = std::filesystem::status(path).permissions();
            const auto descriptor_path = std::filesystem::path("/proc/self/fd") / std::to_string(fileno(original.get()));
            const bool restrict = geteuid() != 0;
            if (restrict) std::filesystem::permissions(path, std::filesystem::perms::none);
            try {
                cospas::WavReader reader(descriptor_path);
                if (restrict) std::filesystem::permissions(path, permissions);
                original.reset();
                require(reader.sample_count == count && reader.sample_rate_hz == rate && reader.center_hz == center,
                        "Descriptor WAV header or duration changed");
                std::vector<cospas::Sample> block(17);
                require(reader.read_samples(block) == block.size() &&
                        std::equal(block.begin(), block.end(), wav.samples.begin()),
                        "Descriptor WAV read changed I/Q after the owner closed its descriptor");
                reader.seek(12345);
                require(reader.read_samples(block) == block.size() &&
                        std::equal(block.begin(), block.end(), wav.samples.begin() + 12345),
                        "Descriptor WAV seek changed sample alignment");
                std::complex<double> sum{};
                for (const auto sample : wav.samples) sum += std::complex<double>(sample);
                require(reader.dc_offset() == sum / double(count), "Descriptor WAV DC preparation changed");
                reader.seek(count);
                require(reader.read_samples(block) == 0, "Descriptor WAV EOF did not stop reading");
                reader.rewind();
                require(reader.read_samples(block) == block.size() && block.front() == wav.samples.front(),
                        "Descriptor WAV rewind failed after EOF");
            } catch (...) {
                if (restrict) std::filesystem::permissions(path, permissions);
                throw;
            }
        }
#endif
        for (std::size_t n = 0; n < count; ++n) {
            const auto expected = std::polar(.4, 2 * std::numbers::pi * 125 * double(n) / rate);
            require(std::abs(std::complex<double>(wav.samples[n]) - expected) < .006,
                    "Recording changed I/Q order, amplitude, tuner correction or phase continuity");
        }
        recorder.start(open());
        recorder.push(std::span(input).first(200));
        recorder.pause_session();
        recorder.finish_session();
        require(cospas::read_wav(path).samples.size() == 100, "Session exit did not finalize the WAV");
        require_error([&] { recorder.start(open()); });
        recorder.configure(rate, 0, center);
        recorder.start(open());
        const std::array<std::uint8_t, 4> extrema{0, 255, 128, 128};
        recorder.push(extrema);
        recorder.stop();
        const auto exact = cospas::read_wav(path);
        require(exact.samples.size() == 2 && exact.samples[0] == cospas::Sample(-1, 127.0f / 128) &&
                exact.samples[1] == cospas::Sample(0, 0), "PCM16 conversion changed raw I/Q values");
        {
            cospas::WavReader reader(path);
            const auto mean = reader.dc_offset();
            require(mean && *mean == std::complex<double>(-.5, 127.0 / 256),
                    "Modified WAV reused a stale DC mean");
        }
        const auto modified = std::filesystem::last_write_time(path);
        recorder.start(open());
        const std::array<std::uint8_t, 4> changed{255, 0, 128, 128};
        recorder.push(changed);
        recorder.stop();
        std::filesystem::last_write_time(path, modified);
        {
            cospas::WavReader reader(path);
            const auto mean = reader.dc_offset();
            require(mean && *mean == std::complex<double>(127.0 / 256, -.5),
                    "Same-size WAV replacement with preserved modification time reused stale DC");
        }
        recorder.start(open());
        require_error([&] { recorder.push(std::span(extrema).first(1)); });
        require_error([&] { recorder.stop(); });
        require_error([&] { recorder.finish_session(); });
        recorder.configure(rate, 0, center);
        recorder.start(open());
        recorder.stop();
        require(cospas::read_wav(path).samples.empty(), "Empty recording is not a valid WAV");
        recorder.finish_session();
        cospas::IqRecorder limited(12);
        limited.configure(rate, 0, center);
        limited.start(open());
        require(!limited.push(extrema), "Recording stopped before the byte limit");
        require(limited.push(extrema), "Recording did not stop at the last complete I/Q sample");
        require(limited.samples() == 3, "Size limit lost the recorded sample timestamp");
        require(!limited.push(extrema), "Completed recording accepted more samples");
        limited.stop();
        require(cospas::read_wav(path).samples.size() == 3, "Size-limited WAV was not finalized");
        limited.start(open());
        require(!limited.push(extrema), "Reaching the limit disabled the still-running acquisition");
        limited.stop();
        require(cospas::read_wav(path).samples.size() == 2, "A new recording could not start after the limit");
        limited.finish_session();
        for (const int bits : {8, 16, 32}) {
            std::vector<unsigned char> bytes(44 + 6 * std::size_t(bits / 8));
            const auto put = [&](std::size_t offset, std::uint32_t value, int size) {
                for (int n = 0; n < size; ++n) bytes[offset + std::size_t(n)] = std::uint8_t(value >> (n * 8));
            };
            std::copy_n("RIFF", 4, bytes.begin());
            put(4, std::uint32_t(bytes.size() - 8), 4);
            std::copy_n("WAVEfmt ", 8, bytes.begin() + 8);
            put(16, 16, 4); put(20, bits == 32 ? 3 : 1, 2); put(22, 2, 2);
            put(24, rate, 4); put(28, rate * std::uint32_t(bits / 4), 4);
            put(32, std::uint32_t(bits / 4), 2); put(34, std::uint32_t(bits), 2);
            std::copy_n("data", 4, bytes.begin() + 36);
            put(40, std::uint32_t(bytes.size() - 44), 4);
            const std::array<std::uint8_t, 6> pcm8{0, 255, 128, 0, 255, 128};
            const std::array<std::int16_t, 6> pcm16{-32768, 32767, 1, -1, 10000, -7000};
            const std::array<float, 6> floating{-.75f, .5f, .125f, -.25f, .25f, .875f};
            for (std::size_t n = 0; n < 6; ++n)
                put(44 + n * std::size_t(bits / 8), bits == 8 ? pcm8[n] :
                    bits == 16 ? std::bit_cast<std::uint16_t>(pcm16[n]) : std::bit_cast<std::uint32_t>(floating[n]), bits / 8);
            {
                std::ofstream output(path, std::ios::binary | std::ios::trunc);
                output.write(reinterpret_cast<const char*>(bytes.data()), std::streamsize(bytes.size()));
                require(bool(output), "Could not write DC format fixture");
            }
            const auto reference = cospas::read_wav(path);
            std::complex<double> sum{};
            for (const auto sample : reference.samples) sum += std::complex<double>(sample);
            cospas::WavReader reader(path);
            require(reader.dc_offset() == sum / double(reference.samples.size()),
                    "Optimized DC changed PCM8, PCM16 or floating-point mean");
        }
        recorder.configure(76800, 0, center);
        recorder.start(open());
        std::vector<std::uint8_t> minute(76800 * 60 * 2);
        for (std::size_t n = 0; n < minute.size(); n += 2) {
            minute[n] = 160;
            minute[n + 1] = 96;
        }
        recorder.push(minute);
        const std::array<std::uint8_t, 4> tail{0, 255, 0, 255};
        recorder.push(tail);
        recorder.stop();
        {
            cospas::WavReader reader(path);
            const auto mean = reader.dc_offset();
            require(mean && *mean == std::complex<double>(.25, -.25),
                    "DC estimation exceeded its first-minute input budget or included later samples");
            std::array<cospas::Sample, 1> first{};
            require(reader.read_samples(first) == 1 && first[0] == cospas::Sample(.25f, -.25f),
                    "Bounded DC preparation did not rewind the capture");
        }
        std::filesystem::remove(path);
        std::cout << "I/Q WAV recording, tuner correction, restart and finalization passed\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
