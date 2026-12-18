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
import type { Frame } from "@sarsat/shared/protocol";
import { frameNotification, isFrameFiltered, startsFgbCountdown, receptionPreferencesSchema } from "../../mobile/src/reception-preferences";
import { FgbCountdown } from "../../mobile/src/fgb-countdown";
import { appPreferencesSchema, formatDecoderNumber, storedAppPreferencesSchema } from "../../mobile/src/app-preferences";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { settingsSchema } from "@sarsat/shared/protocol";

const frame = (generation: 1 | 2, beaconType: string, valid = true): Frame => ({
  generation, beaconType, mode: "normal", timeSeconds: 0, frequencyOffsetHz: 0,
  rawHex: "A".repeat(36), correctedHex: "A".repeat(36),
  bch: generation === 1 ? [{ valid: true, correctedErrors: 0 }, { valid, correctedErrors: valid ? 0 : null }]
    : [{ valid, correctedErrors: valid ? 0 : null }],
});

test("Decoder numbers hide native float32 tails without changing effective decoder values", () => {
  for (const [value, display] of [
    [0.1000000015, "0.1"], [0.009999999776, "0.01"], [0.04500000179, "0.045"],
    [0.8299999833, "0.83"], [3.809999943, "3.81"], [0.123456789, "0.12345679"], [1e-10, "1e-10"],
  ] as const) {
    assert.equal(formatDecoderNumber(value), display);
    assert.equal(Math.fround(Number(display)), Math.fround(value));
  }
  assert.equal(formatDecoderNumber(16777217), "16777217", "Integer settings retain their exact value");
});

test("Saved app preferences round-trip all receiver, decoder, display and player settings", () => {
  const executable = fileURLToPath(new URL(`../../../build/cospas-cli${process.platform === "win32" ? ".exe" : ""}`, import.meta.url));
  const settings = settingsSchema.parse(JSON.parse(execFileSync(executable, ["settings", "--json"], { encoding: "utf8" })));
  const saved = appPreferencesSchema.parse({ settings: { ...settings, fgbOverPeakDb: 17, fgbMaxCandidates: 20, sgbThreshold: 80 },
    center: 145.825, gain: 5, agc: false, device: "1:2", calibrationDb: -3.5,
    sample: "fgb.wav", useSampleProfile: false, removeDc: true, preroll: 2000,
    base: 30, range: 20, fftAutomatic: false, waterfallAutomatic: false, average: .8, waterfallSpeed: 2 });
  assert.deepEqual(appPreferencesSchema.parse(JSON.parse(JSON.stringify(saved))), saved);
  const { fftAutomatic: _automatic, ...legacyPreferences } = saved;
  assert.equal(appPreferencesSchema.parse(legacyPreferences).fftAutomatic, true);
  assert.ok(saved.settings);
  const { fgbMaxCandidates: _limit, ...legacySettings } = saved.settings;
  const migrated = appPreferencesSchema.parse({ ...saved, settings: legacySettings });
  assert.equal(migrated.settings?.fgbMaxCandidates, 10);
  assert.equal(migrated.settings?.fgbOverPeakDb, 17);
  assert.equal("device" in saved, false, "Legacy USB addresses must not survive loading or saving");
  for (const invalid of [{ center: 99 }, { gain: 12 }, { average: 0 }, { waterfallSpeed: 5 },
    { settings: { ...settings, fgbMaxErrors: 4 } }, { settings: { ...settings, fgbMaxCandidates: 21 } }])
    assert.equal(appPreferencesSchema.safeParse({ ...saved, ...invalid }).success, false);
});

test("Frame notification checks every BCH and prioritizes active display filters", () => {
  const preferences = receptionPreferencesSchema.parse({ filterInvalid: false, filterOrbitographic: false });
  assert.equal(frameNotification(frame(1, "EPIRB"), preferences), "ok");
  assert.equal(frameNotification(frame(1, "EPIRB", false), preferences), "ko");
  assert.equal(frameNotification(frame(2, "ELT", false), preferences), "ko");
  assert.equal(frameNotification(frame(1, "EPIRB", false), { ...preferences, filterInvalid: true }), "filtered");
  assert.equal(frameNotification(frame(2, "SYSTM", false), { ...preferences, filterOrbitographic: true }), "filtered");
  assert.equal(frameNotification(frame(1, "ORB"), { ...preferences, notifications: false, filterOrbitographic: true }), "filtered");
});

test("External WAV selections remain live but restore a bundled capture on restart", () => {
  const live = appPreferencesSchema.parse({ sample: "file/field.wav", removeDc: true, preroll: 1000 });
  const stored = storedAppPreferencesSchema.parse(live);
  assert.equal(live.sample, "file/field.wav");
  assert.deepEqual(stored, { ...live, sample: appPreferencesSchema.parse({}).sample });
  assert.deepEqual(storedAppPreferencesSchema.parse(JSON.parse(JSON.stringify(live))), stored,
    "Legacy persisted external selections must migrate without registering stale WAVs");
  const bundled = appPreferencesSchema.parse({ ...live, sample: "fgb.wav" });
  assert.deepEqual(storedAppPreferencesSchema.parse(bundled), bundled);
});

test("Notification categories can be muted independently without falling back to another sound", () => {
  const preferences = receptionPreferencesSchema.parse({ filterInvalid: false, filterOrbitographic: false });
  assert.equal(frameNotification(frame(1, "EPIRB"), { ...preferences, notifications: false }), null);
  assert.equal(frameNotification(frame(1, "EPIRB", false), { ...preferences, notifications: false }), "ko");
  assert.equal(frameNotification(frame(1, "EPIRB", false), { ...preferences, invalidNotifications: false }), null);
  assert.equal(frameNotification(frame(1, "EPIRB"), { ...preferences, invalidNotifications: false }), "ok");
  assert.equal(frameNotification(frame(1, "ORB", false), {
    ...preferences, filterOrbitographic: true, filteredNotifications: false,
  }), null);
  const restored = receptionPreferencesSchema.parse({ notifications: false });
  assert.equal(restored.notifications, false);
  assert.equal(restored.invalidNotifications, true);
  assert.equal(restored.filteredNotifications, true);
  assert.equal(restored.errorNotifications, true);
  assert.equal(receptionPreferencesSchema.parse({ errorNotifications: false }).errorNotifications, false);
});

test("Unknown countries are invalid for filtering and notifications in both generations", () => {
  const preferences = receptionPreferencesSchema.parse({ filterInvalid: false, filterOrbitographic: false });
  for (const generation of [1, 2] as const) {
    for (const country of ["UNK", "UNK(0) - Unknown country", "UNK(1023) - Unknown country"]) {
      const received = { ...frame(generation, "EPIRB"),
        fields: [{ section: "Identification", name: "Country", value: country }] };
      const original = JSON.stringify(received);
      assert.equal(isFrameFiltered(received, preferences), false);
      assert.equal(frameNotification(received, preferences), "ko");
      assert.equal(frameNotification(received, { ...preferences, invalidNotifications: false }), null);
      assert.equal(isFrameFiltered(received, { ...preferences, filterInvalid: true }), true);
      assert.equal(frameNotification(received, { ...preferences, filterInvalid: true }), "filtered");
      assert.equal(JSON.stringify(received), original, "Filtering must preserve stored data");
    }
    const known = { ...frame(generation, "EPIRB"),
      fields: [{ section: "Identification", name: "Country", value: "FRA(228) - France" }] };
    assert.equal(isFrameFiltered(known, { ...preferences, filterInvalid: true }), false);
    assert.equal(frameNotification(known, preferences), "ok");
  }
});

test("Default filtering hides invalid frames and excludes only the 406.061 MHz band before decoding", () => {
  const defaults = receptionPreferencesSchema.parse({});
  assert.equal(defaults.filterInvalid, true);
  assert.equal(defaults.filterOrbitographic, false);
  assert.deepEqual(defaults.fgbFrequencyFilters.filter(filter => filter.enabled),
    [{ offsetHz: 11000, deviationHz: 2000, enabled: true, preDecoder: true }]);
  assert.equal(isFrameFiltered(frame(1, "ORB"), defaults), false);
  assert.equal(isFrameFiltered(frame(2, "SYSTM"), defaults), false);
  assert.equal(isFrameFiltered(frame(1, "EPIRB", false), defaults), true);
  for (const offset of [-28000, -19000, -16000, -1000, 2000])
    assert.equal(isFrameFiltered({ ...frame(1, "EPIRB"), frequencyOffsetHz: offset }, defaults), false);
  assert.equal(isFrameFiltered({ ...frame(1, "EPIRB"), frequencyOffsetHz: 11000 }, defaults), true);
  const saved = { ...defaults, filterInvalid: false, filterOrbitographic: true,
    fgbFrequencyFilters: defaults.fgbFrequencyFilters.map((filter, index) => ({ ...filter, enabled: index === 0 })) };
  assert.deepEqual(receptionPreferencesSchema.parse(JSON.parse(JSON.stringify(saved))), saved);
});

test("Six FGB frequency filters use inclusive center-relative bands, never SGB, and remain reversible", () => {
  const defaults = receptionPreferencesSchema.parse({ filterInvalid: false, filterOrbitographic: false });
  const preferences = { ...defaults, fgbFrequencyFilters: defaults.fgbFrequencyFilters.map((filter, index) =>
    index === 0 ? { ...filter, enabled: true } : filter) };
  const received = { ...frame(1, "EPIRB"), frequencyOffsetHz: -28000 };
  for (const offset of [-29000, -28000, -27000])
    assert.equal(isFrameFiltered({ ...received, frequencyOffsetHz: offset }, preferences), true);
  assert.equal(isFrameFiltered({ ...received, frequencyOffsetHz: -26999 }, preferences), false);
  assert.equal(isFrameFiltered({ ...received, frequencyOffsetHz: -19000 }, preferences), false);
  assert.equal(isFrameFiltered({ ...received, frequencyOffsetHz: 13000 }, preferences), true);
  assert.equal(isFrameFiltered({ ...received, generation: 2 }, preferences), false);
  assert.equal(frameNotification(received, preferences), "filtered");
  assert.equal(isFrameFiltered(received, { ...preferences,
    fgbFrequencyFilters: preferences.fgbFrequencyFilters.map(filter => ({ ...filter, enabled: false })) }), false);
  const restored = receptionPreferencesSchema.parse(JSON.parse(JSON.stringify(preferences)));
  assert.deepEqual(restored, preferences);
  assert.equal(406200000 + restored.fgbFrequencyFilters[0].offsetHz, 406172000);
  for (const bands of [[], preferences.fgbFrequencyFilters.slice(1),
    preferences.fgbFrequencyFilters.map(filter => ({ ...filter, deviationHz: 0 }))])
    assert.equal(receptionPreferencesSchema.safeParse({ fgbFrequencyFilters: bands }).success, false);
});

test("Countdown excludes filtered frames and orbitography unless explicitly enabled", () => {
  const preferences = receptionPreferencesSchema.parse({ filterInvalid: false, filterOrbitographic: false });
  assert.equal(startsFgbCountdown(frame(1, "EPIRB"), preferences), true);
  assert.equal(startsFgbCountdown(frame(2, "ELT"), preferences), false);
  assert.equal(startsFgbCountdown(frame(1, "EPIRB"), { ...preferences, countdown: false }), false);
  assert.equal(startsFgbCountdown(frame(1, "ORB"), preferences), false);
  assert.equal(startsFgbCountdown(frame(1, "ORB"), { ...preferences, orbitoCountdown: true }), true);
  assert.equal(startsFgbCountdown(frame(1, "ORB"), { ...preferences, orbitoCountdown: true, filterOrbitographic: true }), false);
  assert.equal(startsFgbCountdown(frame(1, "EPIRB", false), { ...preferences, filterInvalid: true }), false);
  assert.equal(startsFgbCountdown({ ...frame(1, "ORB"), frequencyOffsetHz: 11000 },
    { ...preferences, orbitoCountdown: true }), false);
});

test("Invalid countdown defaults off and cannot override active filters or orbitography settings", () => {
  const preferences = receptionPreferencesSchema.parse({ filterInvalid: false, filterOrbitographic: false });
  assert.equal(preferences.invalidFramesCountdown, false, "Existing preferences also acquire the safe default");
  const enabled = { ...preferences, invalidFramesCountdown: true };
  assert.equal(receptionPreferencesSchema.parse(JSON.parse(JSON.stringify(enabled))).invalidFramesCountdown, true);
  const unknown = { ...frame(1, "EPIRB"),
    fields: [{ section: "Identification", name: "Country", value: "UNK(1023) - Unknown country" }] };
  const overLimit = { ...frame(1, "EPIRB"), correctionLimit: 2, bch: [{ valid: true, correctedErrors: 3 }] };
  for (const received of [frame(1, "EPIRB", false), unknown, overLimit]) {
    assert.equal(startsFgbCountdown(received, preferences), false);
    assert.equal(startsFgbCountdown(received, enabled), true);
    assert.equal(startsFgbCountdown(received, { ...enabled, filterInvalid: true }), false);
    assert.equal(startsFgbCountdown(received, { ...enabled, countdown: false }), false);
  }
  assert.equal(startsFgbCountdown({ ...unknown, generation: 2 }, enabled), false);
  const orbitographic = { ...unknown, beaconType: "ORB" };
  assert.equal(startsFgbCountdown(orbitographic, enabled), false);
  assert.equal(startsFgbCountdown(orbitographic, { ...preferences, orbitoCountdown: true }), false);
  assert.equal(startsFgbCountdown(orbitographic, { ...enabled, orbitoCountdown: true }), true);
  assert.equal(startsFgbCountdown(orbitographic, { ...enabled, orbitoCountdown: true, filterOrbitographic: true }), false);
  assert.equal(startsFgbCountdown({ ...unknown, frequencyOffsetHz: 11000 }, enabled), false);
});

test("Display filters are reversible, combine with OR and keep source frames unchanged", () => {
  const stored = [frame(1, "EPIRB"), frame(1, "EPIRB", false), frame(1, "ORB"), frame(2, "SYSTM"), frame(2, "PLB")];
  const original = JSON.stringify(stored);
  const preferences = receptionPreferencesSchema.parse({ filterInvalid: false, filterOrbitographic: false });
  const visible = (filterInvalid: boolean, filterOrbitographic: boolean) => stored.filter(item =>
    !isFrameFiltered(item, { ...preferences, filterInvalid, filterOrbitographic }));
  assert.equal(visible(true, false).length, 4);
  assert.deepEqual(visible(false, true).map(item => item.beaconType), ["EPIRB", "EPIRB", "PLB"]);
  assert.deepEqual(visible(true, true).map(item => item.beaconType), ["EPIRB", "PLB"]);
  assert.equal(visible(false, false).length, stored.length);
  assert.equal(JSON.stringify(stored), original);
});

test("Over-limit FGB corrections use the KO notification and display filter", () => {
  const preferences = receptionPreferencesSchema.parse({ filterInvalid: false, filterOrbitographic: false });
  const overLimit = { ...frame(1, "EPIRB"), correctionLimit: 2,
    bch: [{ valid: true, correctedErrors: 3 }] };
  assert.equal(frameNotification(overLimit, preferences), "ko");
  assert.equal(isFrameFiltered(overLimit, preferences), false);
  assert.equal(frameNotification(overLimit, { ...preferences, filterInvalid: true }), "filtered");
});

test("Countdown beeps once at 5/4/3/2/1 and counts up after expiry without auto reload", () => {
  const countdown = new FgbCountdown();
  countdown.start(1000, 50);
  assert.deepEqual(countdown.tick(1000, 50, false), { remaining: 50, elapsed: null, beep: null });
  assert.deepEqual(countdown.tick(45999, 50, false), { remaining: 6, elapsed: null, beep: null });
  for (const remaining of [5, 4, 3, 2, 1]) {
    const time = 51000 - remaining * 1000;
    assert.deepEqual(countdown.tick(time, 50, false), { remaining, elapsed: null, beep: remaining === 1 ? "counth" : "countl" });
    assert.deepEqual(countdown.tick(time + 500, 50, false), { remaining, elapsed: null, beep: null });
  }
  assert.deepEqual(countdown.tick(51000, 50, false), { remaining: null, elapsed: 0, beep: null });
  assert.deepEqual(countdown.tick(70000, 50, true), { remaining: null, elapsed: 19, beep: null });
});

test("Countdown restarts, stops and reloads without timer drift or catch-up beep bursts", () => {
  const countdown = new FgbCountdown();
  countdown.start(0, 50);
  countdown.start(48000, 50);
  assert.deepEqual(countdown.tick(49000, 50, true), { remaining: 49, elapsed: null, beep: null });
  assert.deepEqual(countdown.tick(98000, 50, true), { remaining: 50, elapsed: null, beep: null });
  assert.deepEqual(countdown.tick(249200, 50, true), { remaining: 49, elapsed: null, beep: null });
  countdown.stop();
  assert.deepEqual(countdown.tick(250000, 50, true), { remaining: null, elapsed: null, beep: null });
  countdown.start(0, 3);
  assert.deepEqual(countdown.tick(0, 3, true), { remaining: 3, elapsed: null, beep: "countl" });
  assert.deepEqual(countdown.tick(2000, 3, true), { remaining: 1, elapsed: null, beep: "counth" });
  assert.deepEqual(countdown.tick(3000, 3, true), { remaining: 3, elapsed: null, beep: "countl" });
});

test("Elapsed counter starts at zero and wraps from 999 to 0", () => {
  const countdown = new FgbCountdown();
  countdown.countUp(1000);
  assert.deepEqual(countdown.tick(1000, 50, true), { remaining: null, elapsed: 0, beep: null });
  assert.equal(countdown.tick(1999, 50, true).elapsed, 0);
  assert.equal(countdown.tick(2000, 50, true).elapsed, 1);
  assert.equal(countdown.tick(1000999, 50, true).elapsed, 999);
  assert.equal(countdown.tick(1001000, 50, true).elapsed, 0);
});

test("Reset counts up and suspends auto reload until the next FGB countdown", () => {
  const countdown = new FgbCountdown();
  countdown.start(0, 50);
  countdown.countUp(46000);
  assert.deepEqual(countdown.tick(46000, 50, true), { remaining: null, elapsed: 0, beep: null });
  assert.deepEqual(countdown.tick(55000, 50, true), { remaining: null, elapsed: 9, beep: null });
  countdown.start(56000, 50);
  assert.equal(countdown.tick(56000, 50, true).remaining, 50);
  assert.equal(countdown.tick(106000, 50, true).remaining, 50);
});
