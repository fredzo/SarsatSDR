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

import type { PlaybackSpeed } from "@sarsat/shared/protocol";

export function nextPlaybackSpeed(speed: PlaybackSpeed): PlaybackSpeed {
  switch (speed) {
    case 1: return 2;
    case 2: return 4;
    case 4: return 6;
    case 6: return 0;
    case 0: return 1;
  }
}

export function playbackSpeedLabel(speed: PlaybackSpeed) {
  return speed === 0 ? "MAX" : `\u00d7${speed}`;
}

export function playbackProgress(samples: number, sampleRateHz: number, prerollMs: number, startSeconds = 0) {
  const processedMs = samples / sampleRateHz * 1000;
  return {
    remainingMs: Math.max(0, Math.ceil(prerollMs - processedMs)),
    elapsedSeconds: startSeconds + Math.max(0, (processedMs - prerollMs) / 1000),
  };
}

export function playbackStart(position: number, duration: number | null) {
  return duration !== null && position >= duration - Number.EPSILON * Math.max(1, duration) * 8 ? 0 : position;
}

export function sourceTimestamp(seconds: number, format: "full" | "minutes" = "full") {
  if (!Number.isFinite(seconds)) throw new RangeError("Invalid source timestamp");
  const sign = seconds < 0 ? "-" : "";
  seconds = Math.abs(seconds);
  if (format === "minutes") {
    const wholeSeconds = Math.floor(seconds);
    return `${sign}${String(Math.floor(wholeSeconds / 60)).padStart(2, "0")}:${String(wholeSeconds % 60).padStart(2, "0")}`;
  }
  const ms = Math.round(seconds * 1000);
  return `${sign}${String(Math.floor(ms / 3600000)).padStart(2, "0")}:` +
    `${String(Math.floor(ms / 60000) % 60).padStart(2, "0")}:` +
    `${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
}
