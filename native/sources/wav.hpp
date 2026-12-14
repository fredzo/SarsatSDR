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
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <functional>
#include <memory>
#include <optional>

namespace cospas {
struct WavSignal {
    std::uint32_t sample_rate_hz{};
    std::vector<Sample> samples;
    std::optional<std::uint32_t> center_hz;
};
WavSignal read_wav(const std::filesystem::path& path);
class WavReader {
public:
    explicit WavReader(const std::filesystem::path& path);
    std::uint32_t sample_rate_hz{};
    std::uint64_t sample_count{};
    std::optional<std::uint32_t> center_hz;
    std::size_t read_samples(std::span<Sample> output);
    std::optional<std::complex<double>> dc_offset(const std::function<bool()>& cancelled = {});
    void seek(std::uint64_t sample);
    void rewind();
private:
    std::filesystem::path path_;
    std::ifstream input_;
    std::unique_ptr<std::FILE, decltype(&std::fclose)> descriptor_input_{nullptr, &std::fclose};
    void read_bytes(unsigned char* data, std::size_t count);
    void seek_bytes(std::uint64_t offset);
    std::uint16_t bits_{}, alignment_{};
    std::uint64_t data_offset_{}, remaining_{};
};
}
