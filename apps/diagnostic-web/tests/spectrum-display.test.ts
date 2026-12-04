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

import { test } from "node:test";
import assert from "node:assert/strict";
import { averageSpectrum, persistSpectrum, detectionSegments, DecoderCapacityIndicators, adjustFftMaxDb, FftAutoRange, fftGridLines, fftLabels, fftMaxDb, fftOrdinate, WaterfallBuffer, waterfallBins, waterfallRows } from "@sarsat/shared/spectrum-display";
import { nativeEventSchema, type SpectrumEvent } from "@sarsat/shared/protocol";

test("FGB meter fills proportionally to the candidate limit and saturates at ten LEDs", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(count => detectionSegments(count, 5)), [0, 2, 4, 6, 8, 10, 10]);
  for (let maximum = 1; maximum <= 20; maximum++) {
    assert.equal(detectionSegments(maximum, maximum), 10);
    assert.equal(detectionSegments(0, maximum), 0);
    assert.equal(detectionSegments(1, maximum), Math.ceil(10 / maximum));
  }
  assert.equal(detectionSegments(3, 10), 3, "SGB keeps its one-LED-per-detection scale");
});

test("CLP expires two minutes after the latest new event, blinking for the final ten seconds", () => {
  const capacity = new DecoderCapacityIndicators();
  capacity.update(1, 0, 0);
  assert.equal(capacity.nextChangeAt, 110000);
  assert.deepEqual(capacity.tick(109999), { fgb: true, sgb: false });
  assert.deepEqual(capacity.tick(110000), { fgb: true, sgb: false });
  assert.equal(capacity.nextChangeAt, 110125);
  assert.deepEqual(capacity.tick(110125), { fgb: false, sgb: false });
  assert.deepEqual(capacity.tick(110250), { fgb: true, sgb: false });
  assert.deepEqual(capacity.update(1, 0, 110375), { fgb: false, sgb: false }, "Unchanged counters do not restart the delay");
  assert.deepEqual(capacity.update(2, 1, 110400), { fgb: true, sgb: true }, "New events stop blinking and restart the delay");
  assert.equal(capacity.nextChangeAt, 220400);
  capacity.clear("fgb", 110500);
  assert.deepEqual(capacity.tick(220525), { fgb: false, sgb: false });
  capacity.beginSession();
  assert.deepEqual(capacity.tick(220650), { fgb: false, sgb: true }, "Session changes preserve running timers");
  assert.deepEqual(capacity.tick(230275), { fgb: false, sgb: false }, "Blinking continues through the last interval");
  assert.equal(capacity.nextChangeAt, 230400);
  assert.deepEqual(capacity.tick(230400), { fgb: false, sgb: false });
  assert.equal(capacity.nextChangeAt, null);
  assert.deepEqual(capacity.update(0, 0, 230500), { fgb: false, sgb: false });
  assert.deepEqual(capacity.update(0, 1, 230600), { fgb: false, sgb: true });
});

test("CLP timers remain independent and expired events cannot relight them", () => {
  const capacity = new DecoderCapacityIndicators();
  capacity.update(1, 0, 0);
  capacity.update(1, 1, 1000);
  assert.deepEqual(capacity.tick(120000), { fgb: false, sgb: true });
  assert.deepEqual(capacity.tick(121000), { fgb: false, sgb: false });
  assert.deepEqual(capacity.update(1, 1, 121100), { fgb: false, sgb: false });
  capacity.update(2, 1, 121200);
  assert.deepEqual(capacity.clear("fgb", 121300), { fgb: false, sgb: false });
  assert.equal(capacity.nextChangeAt, null);
});

test("CLP latches native capacity events independently until acknowledged, across sessions", () => {
  const capacity = new DecoderCapacityIndicators();
  assert.deepEqual(capacity.update(0, 0), { fgb: false, sgb: false });
  assert.deepEqual(capacity.update(1, 0), { fgb: true, sgb: false });
  assert.deepEqual(capacity.update(1, 2), { fgb: true, sgb: true });
  assert.deepEqual(capacity.clear("fgb"), { fgb: false, sgb: true });
  assert.deepEqual(capacity.update(1, 2), { fgb: false, sgb: true }, "Old events must not relight an acknowledged LED");
  assert.deepEqual(capacity.update(2, 2), { fgb: true, sgb: true });
  capacity.beginSession();
  assert.deepEqual(capacity.update(0, 0), { fgb: true, sgb: true });
  capacity.clear("fgb");
  capacity.clear("sgb");
  assert.deepEqual(capacity.update(0, 1), { fgb: false, sgb: true });
});

test("Waterfall interpolates fractional levels instead of snapping to seven colors", () => {
  const buffer = new WaterfallBuffer();
  buffer.recolor(0, 0);
  buffer.push(Array.from({ length: waterfallBins }, (_, n) => -180 + n / 2));
  const blue = (n: number) => buffer.pixels[n * 4 + 2];
  assert.ok(blue(0) < blue(1) && blue(1) < blue(2) && blue(2) < blue(12));
  assert.deepEqual([...buffer.pixels.subarray(48, 52)], [25, 9, 65, 255]);
});

test("Display applies native display offset before averaging, without coloring unavailable frequencies", () => {
  const line: SpectrumEvent = { type: "spectrum", timeSeconds: .1, startHz: 406000000,
    binWidthHz: 97.65625, displayOffsetDb: -80, fullBandwidthDbm: null, dbfs: Array<number | null>(1024).fill(-60) };
  line.dbfs[0] = null;
  const first = averageSpectrum(line, [], .5);
  assert.equal(first[1], -140);
  const next = averageSpectrum(line, Array<number>(1024).fill(-150), .9);
  assert.equal(next[1], -141);
  assert.equal(next[0], -240);
});

test("FFT clips strong and calibrated peaks at -110 dB without moving quieter ordinates", () => {
  const height = 230, ceiling = fftOrdinate(-110, fftMaxDb, height);
  for (const peak of [-110, -104, -60, -52])
    assert.equal(fftOrdinate(peak, fftMaxDb, height), ceiling);
  assert.ok(fftOrdinate(-130, fftMaxDb, height) > ceiling);
  assert.ok(fftOrdinate(-150, fftMaxDb, height) > fftOrdinate(-130, fftMaxDb, height));
});

test("FFT range changes by ten dB and stops at both upper-limit bounds", () => {
  let top = fftMaxDb;
  const increasing = [top];
  for (let n = 0; n < 9; ++n) increasing.push(top = adjustFftMaxDb(top, 1));
  assert.deepEqual(increasing, [-110, -100, -90, -80, -70, -60, -50, -40, -40, -40]);
  const decreasing = [top];
  for (let n = 0; n < 9; ++n) decreasing.push(top = adjustFftMaxDb(top, -1));
  assert.deepEqual(decreasing, [-40, -50, -60, -70, -80, -90, -100, -110, -110, -110]);
});

test("Expanded FFT reveals previously clipped bursts while preserving its floor and both endpoint labels", () => {
  for (const top of [-110, -100, -90, -80, -70, -60, -50, -40]) {
    assert.equal(fftOrdinate(top, top, 230), 12);
    assert.equal(fftOrdinate(-150, top, 230), 212);
    for (const compact of [false, true]) {
      const labels = fftLabels(top, compact);
      assert.equal(labels[0], top);
      assert.equal(labels[labels.length - 1], -150);
      assert.ok(labels.every((value, n) => n === 0 || value < labels[n - 1]));
    }
  }
  assert.equal(fftOrdinate(-90, -110, 230), fftOrdinate(-100, -110, 230));
  assert.ok(fftOrdinate(-90, -60, 230) < fftOrdinate(-100, -60, 230));
  assert.deepEqual(fftLabels(-60, true), [-60, -80, -100, -120, -140, -150]);
});

test("FFT grid never exceeds eleven horizontal lines and includes every numeric marker", () => {
  for (const top of [-110, -100, -90, -80, -70, -60, -50, -40]) {
    const grid = fftGridLines(top);
    assert.ok(grid.length <= 11);
    assert.equal(grid[0], top);
    assert.equal(grid.at(-1), -150);
    for (const compact of [false, true])
      assert.ok(fftLabels(top, compact).every(label => grid.includes(label)));
  }
  assert.equal(fftGridLines(-110)[0] - fftGridLines(-110)[1], 5);
  assert.equal(fftGridLines(-60)[0] - fftGridLines(-60)[1], 10);
});

test("FFT Auto requires a strict majority for over three seconds and changes only one ten-dB step", () => {
  const auto = new FftAutoRange();
  const half = [-120, -120, -140, -140, -240, NaN];
  for (let time = 0; time <= 4; time += .5) assert.equal(auto.update(half, -110, time), -110);
  const majority = [-120, -120, -120, -140, -140, -240, NaN];
  for (let time = 4.5; time <= 7.5; time += .5) assert.equal(auto.update(majority, -110, time), -110);
  assert.equal(auto.update(majority, -110, 7.51), -100);
  for (let time = 8; time <= 11; time += .5) assert.equal(auto.update(majority, -100, time), -100);
  assert.equal(auto.update(majority, -100, 11.01), -90);
});

test("FFT Auto settles without alternating adjacent ranges, then steps down when the noise falls", () => {
  const auto = new FftAutoRange();
  let top = -110;
  const changes: number[] = [];
  for (let time = 0; time <= 30; time += .5) {
    const next = auto.update([-122, -122, -122, -140], top, time);
    if (next !== top) changes.push(top = next);
  }
  assert.equal(top, -90);
  assert.deepEqual(changes, [-100, -90]);
  for (let time = 30.5; time <= 50; time += .5) {
    const next = auto.update([-140, -140, -140, -120], top, time);
    if (next !== top) changes.push(top = next);
  }
  assert.deepEqual(changes, [-100, -90, -100, -110]);
  for (let time = 51; time <= 56; time += .5) assert.equal(auto.update([-50], -40, time), -40);
});

test("FFT Auto reaches the two extended ranges without exceeding -40 dB", () => {
  const auto = new FftAutoRange();
  let top = -60;
  const changes: number[] = [];
  for (let time = 0; time <= 15; time += .5) {
    const next = auto.update([-50, -50, -50, -140], top, time);
    if (next !== top) changes.push(top = next);
  }
  assert.deepEqual(changes, [-50, -40]);
});

test("FFT Auto resets interrupted observations and accounts for RF calibration", () => {
  const auto = new FftAutoRange();
  for (const time of [0, 1, 2]) assert.equal(auto.update([-140], -110, time, 20), -110);
  assert.equal(auto.update([-150], -110, 2.5), -110, "Noise below midpoint interrupts the timer");
  for (const time of [3, 4, 5, 6]) assert.equal(auto.update([-140], -110, time, 20), -110);
  assert.equal(auto.update([-140], -110, 6.01, 20), -100);
  for (const time of [7, 8, 12, 13, 14, 15]) assert.equal(auto.update([-120], -110, time), -110,
    "Missing spectra must not count as sustained noise");
  auto.reset();
  for (const time of [16, 17, 18, 19]) assert.equal(auto.update([-120], -110, time), -110);
  assert.equal(auto.update([-120], -110, 19.01), -100);
  auto.update([-120], -110, 20);
  auto.update([-240, NaN], -110, 20.5);
  for (const time of [21, 22, 23, 24]) assert.equal(auto.update([-120], -110, time), -110);
  assert.equal(auto.update([-120], -110, 24.01), -100);
});

test("FFT attacks immediately, then returns near noise in about three seconds regardless of update cadence", () => {
  const peak = persistSpectrum([-104, -131], [-130, -132], .1);
  assert.deepEqual(peak, [-104, -131]);
  assert.equal(persistSpectrum([-133, -240], peak, .1)[1], -240);
  assert.equal(persistSpectrum([-130], [-140], .1, [-100])[0], -100, "Averaging must not hide a new burst");
  for (const step of [.05, .1, .2]) {
    let trace = [-90];
    for (let n = 0; n < Math.round(1 / step); n++) trace = persistSpectrum([-140], trace, step);
    assert.ok(trace[0] > -138 && trace[0] < -130, "Peak remains visible after one second");
    for (let n = 0; n < Math.round(1 / step); n++) trace = persistSpectrum([-140], trace, step);
    assert.ok(trace[0] > -139.5, "Release now lasts longer than two seconds");
    for (let n = 0; n < Math.round(1 / step); n++) trace = persistSpectrum([-140], trace, step);
    assert.ok(trace[0] <= -139.5, "Peak has returned to noise after three seconds");
    assert.ok(trace[0] >= -140, "Release never overshoots below noise");
  }
  assert.deepEqual(persistSpectrum([-140], [-100], 0), [-100]);
  assert.deepEqual(persistSpectrum([-140], [-100], 5), [-140]);
  const line: SpectrumEvent = { type: "spectrum", timeSeconds: 0, startHz: 406000000,
    binWidthHz: 97.65625, displayOffsetDb: -80, fullBandwidthDbm: null, dbfs: Array(1024).fill(-60) };
  let averaged = averageSpectrum(line, [], .5), trace = averaged;
  line.dbfs.fill(-10);
  averaged = averageSpectrum(line, averaged, .5);
  trace = persistSpectrum(averaged, trace, .1, averageSpectrum(line, [], 1));
  assert.equal(trace[0], -90, "Real display pipeline attacks in one spectrum update");
  line.dbfs.fill(-60);
  for (let n = 0; n < 30; n++) {
    averaged = averageSpectrum(line, averaged, .5);
    trace = persistSpectrum(averaged, trace, .1, averageSpectrum(line, [], 1));
  }
  assert.ok(trace[0] <= -139.5, "Averaged display pipeline returns to noise within three seconds");
});

test("Manual calibration recolors existing history without coloring missing bins", () => {
  const buffer = new WaterfallBuffer();
  const levels = Array<number>(waterfallBins).fill(-140);
  levels[0] = -240;
  buffer.push(levels);
  const red = buffer.pixels[4];
  buffer.recolor(27, 11, 7);
  assert.deepEqual([...buffer.pixels.subarray(0, 4)], [0, 0, 0, 255]);
  assert.ok(buffer.pixels[4] > red);
  assert.equal(buffer.head, 1);
  assert.equal(buffer.levels[1], -140);
  buffer.recolor(27, 11, 100);
  assert.deepEqual([...buffer.pixels.subarray(waterfallBins * 4, waterfallBins * 4 + 4)], [0, 0, 0, 255]);
});

test("Automatic waterfall keeps quiet noise dark and does not track a broadband frame away", () => {
  const buffer = new WaterfallBuffer();
  buffer.recolor(27, 11, 0, true);
  const noise = Array.from({ length: waterfallBins }, (_, n) => -141 + n % 3);
  buffer.push(noise, .1);
  const floor = buffer.noiseFloorDb!;
  assert.deepEqual([...buffer.pixels.subarray(0, 4)], [0, 0, 0, 255]);
  assert.ok(buffer.pixels[10] > buffer.pixels[2], "Auto mode also shades intermediate levels");
  const burst = noise.map(value => value + 18);
  for (let n = 2; n <= 8; ++n) buffer.push(burst, n / 10);
  assert.ok(buffer.noiseFloorDb! - floor <= .15, "A short broadband burst must not become the estimated noise floor");
  assert.deepEqual([...buffer.pixels.subarray(waterfallBins * 4, waterfallBins * 4 + 4)], [231, 43, 48, 255]);
  buffer.push(noise, .9);
  buffer.recolor(27, 11, 0, true);
  const before = buffer.pixels.slice();
  buffer.recolor(27, 11, 20, true);
  assert.ok(buffer.pixels.every((value, n) => value === before[n]), "RF calibration must not change relative automatic contrast");
  buffer.recolor(27, 11);
  assert.notDeepEqual(buffer.pixels.subarray(0, 4), before.subarray(0, 4), "Manual mode restores absolute colors");
});

test("Resetting WF Auto immediately reanchors the latest noise without losing history or its ring position", () => {
  const buffer = new WaterfallBuffer();
  buffer.recolor(27, 11, 0, true);
  buffer.push(Array<number>(waterfallBins).fill(-140), 0);
  for (const time of [.1, .2, .3]) buffer.push(Array<number>(waterfallBins).fill(-120), time);
  assert.ok(buffer.noiseFloorDb! < -139);
  const levels = buffer.levels.slice(), head = buffer.head;
  buffer.resetAutomatic();
  buffer.recolor(27, 11, 0, true);
  assert.equal(buffer.noiseFloorDb, -120);
  assert.equal(buffer.head, head);
  assert.deepEqual(buffer.levels, levels);
  assert.deepEqual([...buffer.pixels.subarray((head - 1) * waterfallBins * 4, (head - 1) * waterfallBins * 4 + 4)],
    [0, 0, 0, 255]);
  buffer.push(Array<number>(waterfallBins).fill(-102), .4);
  assert.ok(buffer.noiseFloorDb! < -119.9, "Normal slow tracking resumes after recalibration");
});

test("Waterfall updates one ring row at a time and wraps without losing older lines", () => {
  const buffer = new WaterfallBuffer();
  const blue = Array<number>(waterfallBins).fill(-140);
  const orange = Array<number>(waterfallBins).fill(-130);
  const untouched = buffer.pixels.slice(waterfallBins * 4);
  assert.equal(buffer.push(blue), 0);
  const first = buffer.pixels.slice(0, 4);
  assert.deepEqual(buffer.pixels.subarray(waterfallBins * 4), untouched);
  for (let n = 1; n < waterfallRows; ++n) buffer.push(orange);
  assert.equal(buffer.head, 0);
  assert.equal(buffer.push(orange), 0);
  assert.equal(buffer.head, 1);
  assert.notDeepEqual(buffer.pixels.subarray(0, 4), first);
  assert.deepEqual(buffer.pixels.subarray(0, 4), buffer.pixels.subarray(waterfallBins * 4, waterfallBins * 4 + 4));
});

test("Waterfall recolors stored history without resetting chronology or painting missing rows", () => {
  const buffer = new WaterfallBuffer();
  buffer.push(Array<number>(waterfallBins).fill(-140));
  buffer.push(Array<number>(waterfallBins).fill(-160));
  const levels = buffer.levels.slice();
  buffer.recolor(0, 0);
  assert.equal(buffer.head, 2);
  assert.deepEqual(buffer.levels, levels);
  assert.deepEqual([...buffer.pixels.subarray(0, 4)], [231, 43, 48, 255]);
  assert.deepEqual([...buffer.pixels.subarray(waterfallBins * 8, waterfallBins * 8 + 4)], [0, 0, 0, 255]);
});

test("Acquisition telemetry accepts twenty FGB candidates and rejects extra channels, duplicates and invalid levels", () => {
  const channel = { channel: 0, frequencyOffsetHz: -24975, levelDbfs: -50 };
  assert.equal(nativeEventSchema.safeParse({ type: "acquisition", channels: [channel] }).success, true);
  const capacity = nativeEventSchema.parse({ type: "acquisition", channels: [], fgbCapacityRejections: 2, sgbCapacityExceedances: 1 });
  assert.equal(capacity.type === "acquisition" && capacity.fgbCapacityRejections, 2);
  for (const value of [-1, 1.5, Infinity])
    assert.equal(nativeEventSchema.safeParse({ type: "acquisition", channels: [], sgbCapacityExceedances: value }).success, false);
  const simultaneous = Array.from({ length: 20 }, (_, n) =>
    ({ ...channel, channel: n, frequencyOffsetHz: -27000 + 6000 * n }));
  assert.equal(nativeEventSchema.safeParse({ type: "acquisition", channels: simultaneous }).success, true);
  for (const channels of [[channel, channel], [{ ...channel, channel: 20 }],
    [{ ...channel, levelDbfs: Infinity }], [...simultaneous, channel]])
    assert.equal(nativeEventSchema.safeParse({ type: "acquisition", channels }).success, false);
  assert.equal(nativeEventSchema.safeParse({ type: "fmAudio", channel: 19, pcm: "AAA=" }).success, true);
  assert.equal(nativeEventSchema.safeParse({ type: "fmAudio", channel: 20, pcm: "AAA=" }).success, false);
});
