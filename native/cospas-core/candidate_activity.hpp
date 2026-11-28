/*
 * SarsatSDR
 * Copyright (C) 2026 Frederic BORRY - F4JRX
 * Authors: Frederic BORRY - F4JRX and Copilot (AI-assisted development).
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

namespace cospas {
class SgbCandidateActivity {
public:
    void reset() { first_ = count_ = 0; }

    bool observe(std::uint64_t sample) {
        if (sample < 3 * 76800) return false;
        while (count_ && sample - starts_[first_] >= 76800) {
            first_ = (first_ + 1) % starts_.size();
            --count_;
        }
        const bool exceeded = count_ == starts_.size();
        if (exceeded) {
            first_ = (first_ + 1) % starts_.size();
            --count_;
        }
        starts_[(first_ + count_) % starts_.size()] = sample;
        ++count_;
        return exceeded;
    }

private:
    std::array<std::uint64_t, 10> starts_{};
    std::size_t first_{}, count_{};
};
}
