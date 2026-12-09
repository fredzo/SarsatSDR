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

#include "wav.hpp"

#include <bit>
#include <charconv>
#include <cmath>
#include <fstream>
#include <limits>
#include <mutex>
#include <memory>
#include <stdexcept>
#include <string_view>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#else
#include <sys/stat.h>
#endif

namespace cospas {
namespace {
std::uint32_t u32(const unsigned char* p) {
    return std::uint32_t(p[0]) | (std::uint32_t(p[1]) << 8) |
           (std::uint32_t(p[2]) << 16) | (std::uint32_t(p[3]) << 24);
}
std::uint16_t u16(const unsigned char* p) {
    return std::uint16_t(std::uint16_t(p[0]) | (std::uint16_t(p[1]) << 8));
}
void read(std::ifstream& input, unsigned char* data, std::size_t count) {
    if (!input.read(reinterpret_cast<char*>(data), static_cast<std::streamsize>(count)))
        throw std::runtime_error("Truncated WAV file");
}
using FileStamp = std::array<std::uint64_t, 7>;
FileStamp file_stamp(const std::filesystem::path& path) {
#ifdef _WIN32
    const auto handle = CreateFileW(path.c_str(), FILE_READ_ATTRIBUTES,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, 0, nullptr);
    if (handle == INVALID_HANDLE_VALUE) throw std::runtime_error("Cannot identify WAV input");
    const std::unique_ptr<void, decltype(&CloseHandle)> owner(handle, CloseHandle);
    BY_HANDLE_FILE_INFORMATION info{};
    FILE_BASIC_INFO basic{};
    if (!GetFileInformationByHandle(handle, &info) ||
        !GetFileInformationByHandleEx(handle, FileBasicInfo, &basic, sizeof(basic)))
        throw std::runtime_error("Cannot read WAV file identity");
    return {info.dwVolumeSerialNumber, info.nFileIndexHigh, info.nFileIndexLow,
        info.nFileSizeHigh, info.nFileSizeLow, std::uint64_t(basic.LastWriteTime.QuadPart),
        std::uint64_t(basic.ChangeTime.QuadPart)};
#else
    struct stat info{};
    if (stat(path.c_str(), &info) != 0) throw std::runtime_error("Cannot identify WAV input");
#ifdef __APPLE__
    const auto modified = info.st_mtimespec, changed = info.st_ctimespec;
#else
    const auto modified = info.st_mtim, changed = info.st_ctim;
#endif
    return {std::uint64_t(info.st_dev), std::uint64_t(info.st_ino), std::uint64_t(info.st_size),
        std::uint64_t(modified.tv_sec), std::uint64_t(modified.tv_nsec),
        std::uint64_t(changed.tv_sec), std::uint64_t(changed.tv_nsec)};
#endif
}
}

WavReader::WavReader(const std::filesystem::path& path) : path_(path), input_(path, std::ios::binary) {
    auto& input = input_;
    if (!input) throw std::runtime_error("Cannot open WAV input");
    const auto file_size = std::filesystem::file_size(path);
    std::array<unsigned char, 40> header{};
    read(input, header.data(), 12);
    if (std::string(reinterpret_cast<char*>(header.data()), 4) != "RIFF" ||
        std::string(reinterpret_cast<char*>(header.data() + 8), 4) != "WAVE")
        throw std::runtime_error("Expected RIFF/WAVE I/Q input");
    const std::uint64_t riff_end = std::uint64_t(u32(header.data() + 4)) + 8;
    if (riff_end > file_size || riff_end < 12) throw std::runtime_error("Invalid RIFF size");
    std::uint16_t format = 0, channels = 0, bits = 0, alignment = 0;
    std::uint32_t rate = 0;
    std::uint64_t data_offset = 0, data_size = 0, offset = 12;
    while (offset + 8 <= riff_end) {
        input.seekg(static_cast<std::streamoff>(offset));
        read(input, header.data(), 8);
        const auto size = u32(header.data() + 4);
        const auto body = offset + 8;
        if (size > riff_end - body) throw std::runtime_error("WAV chunk exceeds RIFF boundary");
        const std::string id(reinterpret_cast<char*>(header.data()), 4);
        if (id == "fmt ") {
            if (size < 16) throw std::runtime_error("Short WAV format chunk");
            read(input, header.data(), 16);
            format = u16(header.data());
            channels = u16(header.data() + 2);
            rate = u32(header.data() + 4);
            alignment = u16(header.data() + 12);
            bits = u16(header.data() + 14);
        } else if (id == "LIST" && size >= 4 && size <= 4096) {
            std::vector<unsigned char> info(size);
            read(input, info.data(), info.size());
            if (std::string(reinterpret_cast<char*>(info.data()), 4) == "INFO") {
                for (std::size_t p = 4; p + 8 <= info.size();) {
                    const auto length = u32(info.data() + p + 4);
                    if (length > info.size() - p - 8) throw std::runtime_error("Invalid WAV INFO chunk");
                    if (std::string(reinterpret_cast<char*>(info.data() + p), 4) == "ICMT") {
                        const std::string_view comment(reinterpret_cast<char*>(info.data() + p + 8), length);
                        constexpr std::string_view prefix = "SarsatSDR centerHz=";
                        if (comment.starts_with(prefix)) {
                            const auto value = comment.substr(prefix.size(), comment.find('\0') - prefix.size());
                            std::uint32_t hz = 0;
                            const auto [end, error] = std::from_chars(value.data(), value.data() + value.size(), hz);
                            if (error != std::errc{} || end != value.data() + value.size() || hz < 100000000 || hz > 999000000)
                                throw std::runtime_error("Invalid I/Q WAV center frequency");
                            center_hz = hz;
                        }
                    }
                    p += 8 + length + (length & 1);
                }
            }
        } else if (id == "data") {
            if (data_offset) throw std::runtime_error("Multiple WAV data chunks are unsupported");
            data_offset = body;
            data_size = size;
        }
        offset = body + size + (size & 1);
    }
    if (!data_offset || channels != 2 || rate < 76800 || rate > 10000000 ||
        !((format == 1 && (bits == 8 || bits == 16)) || (format == 3 && bits == 32)) ||
        alignment != 2 * (bits / 8) || data_size % alignment != 0)
        throw std::runtime_error("Unsupported or invalid stereo I/Q WAV format");
    sample_rate_hz = rate;
    sample_count = data_size / alignment;
    bits_ = bits;
    alignment_ = alignment;
    data_offset_ = data_offset;
    rewind();
}

void WavReader::rewind() {
    seek(0);
}

void WavReader::seek(std::uint64_t sample) {
    if (sample > sample_count) throw std::out_of_range("WAV seek exceeds capture duration");
    input_.clear();
    input_.seekg(static_cast<std::streamoff>(data_offset_ + sample * alignment_));
    if (!input_) throw std::runtime_error("Could not seek WAV input");
    remaining_ = sample_count - sample;
}

std::optional<std::complex<double>> WavReader::dc_offset(const std::function<bool()>& cancelled) {
    if (!sample_count) throw std::invalid_argument("DC removal requires non-empty WAV input");
    static std::mutex mutex;
    static std::optional<std::pair<FileStamp, std::complex<double>>> cache;
    std::lock_guard lock(mutex);
    rewind();
    if (cancelled && cancelled()) return {};
    const auto stamp = file_stamp(path_);
    if (cache && cache->first == stamp) return cache->second;
    std::array<unsigned char, 65536> buffer{};
    std::int64_t integer_i = 0, integer_q = 0;
    std::complex<double> floating{};
    const auto analysis_samples = std::min(sample_count, std::uint64_t(sample_rate_hz) * 60);
    for (std::uint64_t position = 0; position < analysis_samples;) {
        if (cancelled && cancelled()) { rewind(); return {}; }
        const auto count = std::min<std::uint64_t>(analysis_samples - position, buffer.size() / alignment_);
        read(input_, buffer.data(), std::size_t(count) * alignment_);
        if (bits_ == 8) {
            for (std::size_t n = 0; n < count * 2; n += 2) {
                integer_i += int(buffer[n]) - 128;
                integer_q += int(buffer[n + 1]) - 128;
            }
        } else if (bits_ == 16) {
            for (std::size_t n = 0; n < count * 4; n += 4) {
                integer_i += std::bit_cast<std::int16_t>(u16(buffer.data() + n));
                integer_q += std::bit_cast<std::int16_t>(u16(buffer.data() + n + 2));
            }
        } else {
            for (std::size_t n = 0; n < count * 8; n += 8) {
                const float i = std::bit_cast<float>(u32(buffer.data() + n));
                const float q = std::bit_cast<float>(u32(buffer.data() + n + 4));
                if (!std::isfinite(i) || !std::isfinite(q)) throw std::runtime_error("Non-finite WAV I/Q sample");
                floating += std::complex<double>(i, q);
            }
        }
        position += count;
    }
    if (cancelled && cancelled()) { rewind(); return {}; }
    const auto mean = bits_ == 32 ? floating / double(analysis_samples)
        : std::complex<double>(double(integer_i), double(integer_q)) /
            (double(analysis_samples) * (bits_ == 8 ? 128 : 32768));
    if (file_stamp(path_) != stamp) throw std::runtime_error("WAV changed during DC preparation");
    cache = std::pair(stamp, mean);
    rewind();
    return mean;
}

std::size_t WavReader::read_samples(std::span<Sample> output) {
    std::array<unsigned char, 65536> buffer{};
    std::size_t index = 0;
    const auto count = std::size_t(std::min<std::uint64_t>(remaining_, output.size()));
    while (index < count) {
        const auto size = std::min(count - index, buffer.size() / alignment_) * alignment_;
        read(input_, buffer.data(), size);
        for (std::size_t p = 0; p < size; p += alignment_) {
            const auto component = [&](std::size_t position) {
                if (bits_ == 8) return (float(buffer[position]) - 128.0f) / 128.0f;
                if (bits_ == 16) return float(std::bit_cast<std::int16_t>(u16(buffer.data() + position))) / 32768.0f;
                return std::bit_cast<float>(u32(buffer.data() + position));
            };
            const float i = component(p), q = component(p + bits_ / 8);
            if (!std::isfinite(i) || !std::isfinite(q)) throw std::runtime_error("Non-finite WAV I/Q sample");
            output[index++] = {i, q};
        }
    }
    remaining_ -= index;
    return index;
}

WavSignal read_wav(const std::filesystem::path& path) {
    WavReader reader(path);
    WavSignal result{reader.sample_rate_hz, std::vector<Sample>(std::size_t(reader.sample_count)), reader.center_hz};
    reader.read_samples(result.samples);
    return result;
}
}
