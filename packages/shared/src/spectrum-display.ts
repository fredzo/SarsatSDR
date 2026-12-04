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

import type { SpectrumEvent } from "./protocol";

export const waterfallColors = [[0, 0, 0], [25, 9, 65], [29, 100, 215], [109, 182, 232],
  [255, 228, 67], [255, 144, 30], [231, 43, 48]] as const;
export const spectrumColors = {
  panel: "#000", background: "#001000", border: "#335555", separator: "#003333",
  fill: ["#e72b30", "#e72b30", "#ff901e", "#ffe443", "#6ea6f2", "#2052c800"],
  fillStops: [0, .25, .48, .64, .82, 1],
  grid: "#335555", labels: "#99baba", trace: "#00ffff",
};
export const candidateColor = "#ffe443";
export const waterfallBins = 1024, waterfallRows = 281, waterfallLineMs = 100;
export const waterfallVisibleRows = (speed: number) => 70 / speed;

export const detectionSegments = (detections: number, maximum: number) =>
  Math.min(10, Math.max(0, Math.ceil(detections * 10 / maximum)));

export class DecoderCapacityIndicators {
  private previous = { fgb: 0, sgb: 0 };
  private held = { fgb: false, sgb: false };
  private expires: { fgb: number | null; sgb: number | null } = { fgb: null, sgb: null };
  nextChangeAt: number | null = null;
  get clipped() { return this.held; }
  beginSession() { this.previous = { fgb: 0, sgb: 0 }; }
  update(fgb: number, sgb: number, now = performance.now()) {
    if (fgb > this.previous.fgb) this.expires.fgb = now + 120000;
    if (sgb > this.previous.sgb) this.expires.sgb = now + 120000;
    this.previous = { fgb, sgb };
    return this.tick(now);
  }
  tick(now = performance.now()) {
    this.nextChangeAt = null;
    const lit = (generation: "fgb" | "sgb") => {
      const end = this.expires[generation];
      if (end === null) return false;
      if (now >= end) { this.expires[generation] = null; return false; }
      const blinking = now >= end - 10000;
      const phase = blinking ? Math.floor((now - (end - 10000)) / 125) : 0;
      const next = blinking ? Math.min(end, end - 10000 + (phase + 1) * 125) : end - 10000;
      this.nextChangeAt = this.nextChangeAt === null ? next : Math.min(this.nextChangeAt, next);
      return !blinking || phase % 2 === 0;
    };
    this.held = { fgb: lit("fgb"), sgb: lit("sgb") };
    return this.held;
  }
  clear(generation: "fgb" | "sgb", now = performance.now()) {
    this.expires[generation] = null;
    return this.tick(now);
  }
}

const shadesPerStop = 64;
const lastStop = waterfallColors.length - 1;
const waterfallPalette = Array.from({ length: lastStop * shadesPerStop + 1 }, (_, index) => {
  const position = index / shadesPerStop;
  const lower = Math.floor(position), fraction = position - lower;
  const from = waterfallColors[lower], to = waterfallColors[Math.min(lastStop, lower + 1)];
  return from.map((value, channel) => Math.round(value + fraction * (to[channel] - value)));
});

function waterfallNoiseFloor(values: ArrayLike<number>) {
  const noise = Array.from(values).slice(waterfallBins / 4, waterfallBins * 3 / 4)
    .filter(value => Number.isFinite(value) && value > -240).sort((a, b) => a - b);
  return noise.length ? noise[Math.floor(noise.length / 4)] : null;
}

export class WaterfallBuffer {
  readonly levels = new Float32Array(waterfallBins * waterfallRows).fill(-240);
  readonly pixels = new Uint8Array(waterfallBins * waterfallRows * 4);
  head = 0;
  private base = 27;
  private range = 11;
  private calibration = 0;
  private automatic = false;
  private noiseFloor: number | null = null;
  private time: number | null = null;

  get noiseFloorDb() { return this.noiseFloor; }

  constructor() {
    for (let n = 3; n < this.pixels.length; n += 4) this.pixels[n] = 255;
  }

  private colorRow(row: number) {
    const offset = row * waterfallBins;
    for (let n = 0; n < waterfallBins; ++n) {
      const level = this.levels[offset + n];
      const position = this.automatic && this.noiseFloor !== null ? (level - this.noiseFloor) / 3
        : (level + this.calibration + 180) * (100 - this.range) / 600 - this.base / 10;
      const color = !Number.isFinite(level) || level <= -240 ? waterfallColors[0]
        : waterfallPalette[Math.round(Math.max(0, Math.min(lastStop, position)) * shadesPerStop)];
      const pixel = (offset + n) * 4;
      this.pixels[pixel] = color[0];
      this.pixels[pixel + 1] = color[1];
      this.pixels[pixel + 2] = color[2];
    }
  }

  push(values: ArrayLike<number>, timeSeconds = (this.time ?? 0) + .1) {
    const measured = waterfallNoiseFloor(values);
    if (measured !== null) {
      const elapsed = this.time === null ? 0 : Math.max(0, Math.min(1, timeSeconds - this.time));
      if (this.noiseFloor === null) this.noiseFloor = measured;
      else if (measured < this.noiseFloor) this.noiseFloor += Math.min(1, elapsed / .5) * (measured - this.noiseFloor);
      // Slow upward tracking keeps a short broadband burst above the noise estimate.
      else this.noiseFloor += Math.min(measured - this.noiseFloor, elapsed * .2);
    }
    this.time = timeSeconds;
    const row = this.head;
    this.levels.set(values, row * waterfallBins);
    this.colorRow(row);
    this.head = (row + 1) % waterfallRows;
    return row;
  }

  resetAutomatic() {
    const offset = ((this.head + waterfallRows - 1) % waterfallRows) * waterfallBins;
    this.noiseFloor = waterfallNoiseFloor(this.levels.subarray(offset, offset + waterfallBins));
  }

  recolor(base: number, range: number, calibration = 0, automatic = false) {
    this.base = base;
    this.range = range;
    this.calibration = calibration;
    this.automatic = automatic;
    for (let row = 0; row < waterfallRows; ++row) this.colorRow(row);
  }
}

export function averageSpectrum(line: SpectrumEvent, previous: number[], coefficient: number) {
  return line.dbfs.map((value, n) => {
    if (value === null) return -240;
    const level = value + line.displayOffsetDb;
    return previous[n] > -240 ? coefficient * level + (1 - coefficient) * previous[n] : level;
  });
}

export function persistSpectrum(levels: number[], previous: number[], elapsed: number, instantaneous = levels) {
  const release = Math.exp(-Math.max(0, elapsed) / .6);
  return levels.map((level, n) => {
    if (level <= -240 || previous[n] === undefined || previous[n] <= -240) return Math.max(level, instantaneous[n]);
    const target = Math.max(level, instantaneous[n]);
    const held = target + Math.max(0, previous[n] - target) * release;
    return held - target < .5 ? target : held;
  });
}

export const fftMinDb = -150, fftMaxDb = -110;
export const fftMaxLimitDb = -40;

export function adjustFftMaxDb(top: number, direction: -1 | 1) {
  return Math.max(fftMaxDb, Math.min(fftMaxLimitDb, top + direction * 10));
}

export class FftAutoRange {
  private direction = 0;
  private since: number | null = null;
  private previousTime: number | null = null;

  reset() {
    this.direction = 0;
    this.since = this.previousTime = null;
  }

  update(levels: number[], top: number, timeSeconds: number, calibrationDb = 0) {
    if (this.previousTime !== null && (timeSeconds < this.previousTime || timeSeconds - this.previousTime > 1))
      this.reset();
    this.previousTime = timeSeconds;
    const middle = (top + fftMinDb) / 2;
    const lower = adjustFftMaxDb(top, -1), lowerMiddle = (lower + fftMinDb) / 2;
    let count = 0, above = 0, belowLower = 0;
    for (const value of levels) {
      if (!Number.isFinite(value) || value <= -240) continue;
      const level = value + calibrationDb;
      ++count;
      if (level > middle) ++above;
      if (level <= lowerMiddle) ++belowLower;
    }
    // Test the lower range's midpoint before descending, otherwise adjacent steps oscillate.
    const direction = count && above > count / 2 && top < fftMaxLimitDb ? 1
      : count && belowLower >= count / 2 && lower < top ? -1 : 0;
    if (!direction || direction !== this.direction) this.since = direction ? timeSeconds : null;
    this.direction = direction;
    if (!direction || this.since === null || timeSeconds - this.since <= 3) return top;
    this.reset();
    return adjustFftMaxDb(top, direction);
  }
}

export function fftGridLines(top: number) {
  const step = top - fftMinDb <= 50 ? 5 : top - fftMinDb > 100 ? 20 : 10;
  const levels = Array.from({ length: Math.floor((top - fftMinDb) / step) + 1 }, (_, n) => top - n * step);
  if (levels[levels.length - 1] !== fftMinDb) levels.push(fftMinDb);
  return levels;
}

export function fftLabels(top: number, compact: boolean) {
  const step = top - fftMinDb > 100 || compact && top - fftMinDb > 50 ? 20 : 10;
  const labels = Array.from({ length: Math.floor((top - fftMinDb) / step) + 1 }, (_, n) => top - n * step);
  if (labels[labels.length - 1] !== fftMinDb) labels.push(fftMinDb);
  return labels;
}

export function fftOrdinate(level: number, top: number, height: number) {
  return 12 + Math.max(0, Math.min(1, (top - level) / (top - fftMinDb))) * Math.max(0, height - 30);
}
