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
import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { argumentsFor, Session } from "../session.js";
import { SessionCore, type EngineHandlers } from "@sarsat/shared/session-core";
import { nativeEventSchema, settingsSchema, speedSchema, startSchema, playbackProfilesSchema, playbackConfiguration,
  type Frame, type ServerEvent } from "@sarsat/shared/protocol";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const executable = resolve(root, "build", process.platform === "win32" ? "cospas-cli.exe" : "cospas-cli");
const execute = promisify(execFile);
async function defaults() {
  const result = await execute(executable, ["settings", "--json"]);
  return settingsSchema.parse(JSON.parse(result.stdout));
}

test("WAV seek restarts once at the latest position, and STOP cancels a pending restart", async () => {
  const command = startSchema.parse({ type: "start", source: "sample", sample: "sgb.wav",
    centerHz: 406050000, gainIndex: 8, agc: false, removeDc: false, noisePrerollMs: 2000, settings: await defaults() });
  const events: ServerEvent[] = [];
  const launches: { args: string[]; engine: EngineHandlers }[] = [];
  let stops = 0;
  const core = new SessionCore((args, engine) => {
    launches.push({ args, engine });
    return { stop() { stops++; }, kill() {} };
  }, () => ["sgb.wav"], sample => sample, event => events.push(event));
  const complete = JSON.stringify({ type: "complete", result: { frames: [],
    diagnostics: { fgbMaxPeakDb: 0, fgbCandidates: 0, fgbMaxSyncVotes: 0,
      sgbMaxDetectionLevel: 0, sgbCandidates: 0, sgbQualityRejections: 0, sgbBchRejections: 0 } } });
  const session = JSON.stringify({ type: "session", source: "sample", sampleRateHz: 921600,
    centerHz: 406050000, durationSeconds: 12 });
  core.start(command);
  const preroll = (args: string[]) => args[args.indexOf("--noise-preroll-ms") + 1];
  assert.equal(preroll(launches[0].args), "2000");
  assert.equal(preroll(argumentsFor({ ...command, startSeconds: 4 }, ["sgb.wav"], root)), "0");
  assert.throws(() => core.seek(1), /active WAV session/);
  launches[0].engine.line(session);
  assert.throws(() => core.seek(12.1), /duration/);
  core.seek(2); core.seek(5);
  assert.equal(stops, 1);
  launches[0].engine.line(complete); launches[0].engine.close(2);
  assert.equal(launches.length, 2);
  assert.deepEqual(launches[1].args.slice(-2), ["--start-seconds", "5"]);
  assert.equal(preroll(launches[1].args), "0");
  launches[1].engine.line(session);
  core.seek(0);
  launches[1].engine.line(complete); launches[1].engine.close(2);
  assert.equal(launches.length, 3);
  assert.equal(preroll(launches[2].args), "0");
  launches[2].engine.line(session);
  core.seek(10); core.stop();
  assert.throws(() => core.seek(3), /active WAV session/);
  launches[2].engine.line(complete); launches[2].engine.close(2);
  assert.equal(launches.length, 3);
  assert.equal(core.status, "idle");
  assert.ok(events.every(event => event.type !== "error"));
});

test("WAV offsets preserve source timestamps and validate boundaries", async () => {
  const sample = resolve(root, "samples", "fgb.wav");
  const metadata = JSON.parse((await execute(executable, ["wav-info", "--input", sample])).stdout);
  assert.equal(metadata.durationSeconds, 1.7175);
  for (const offset of [0, .1, metadata.durationSeconds]) {
    const args = ["decode", "--input", sample, "--events", "--fgb-only", "--noise-preroll-ms", "2000",
      "--fgb-over-peak", "15", "--fgb-average", "0.02", "--start-seconds", String(offset)];
    const result = await execute(executable, args, { maxBuffer: 8 * 1024 * 1024, timeout: 15000 }).catch(error => {
      if (error.code === 2) return { stdout: String(error.stdout) };
      throw error;
    });
    const events = result.stdout.trim().split(/\r?\n/).map(line => nativeEventSchema.parse(JSON.parse(line)));
    const session = events.find(event => event.type === "session");
    assert.equal(session?.startSeconds, offset);
    assert.equal(session?.durationSeconds, metadata.durationSeconds);
    const complete = events.find(event => event.type === "complete");
    assert.equal(complete?.result.dspSamples, Math.round((metadata.durationSeconds - offset + 2) * 1536000));
    const spectra = events.filter(event => event.type === "spectrum");
    assert.ok(spectra.every(event => event.timeSeconds >= offset));
    const frames = events.filter(event => event.type === "frame");
    if (offset === metadata.durationSeconds) assert.equal(frames.length, 0);
    else {
      assert.equal(frames.length, 1);
      assert.equal(frames[0].frame.correctedHex, "FFFED08E320000002B802C8C053698EC7F97");
      assert.ok(Math.abs(frames[0].frame.timeSeconds - .382) < .02);
    }
  }
  for (const offset of ["-1", "nan", "2"]) {
    await assert.rejects(execute(executable, ["decode", "--input", sample, "--start-seconds", offset]));
  }
  for (const worker of [false, true]) {
    const args = ["decode", "--input", sample, "--json", "--fgb-only", "--noise-preroll-ms", "2000",
      "--fgb-over-peak", "15", "--fgb-average", "0.02", "--start-seconds", ".1"];
    if (worker) args.push("--block-samples", "4093", "--worker-queue", "2");
    const result = JSON.parse((await execute(executable, args, { maxBuffer: 8 * 1024 * 1024, timeout: 15000 })).stdout);
    assert.equal(result.frames.length, 1);
    assert.equal(result.frames[0].correctedHex, "FFFED08E320000002B802C8C053698EC7F97");
    assert.ok(Math.abs(result.frames[0].timeSeconds - .382) < .02);
  }
});

test("Live WAV speed changes do not restart the engine and survive seeks and resumed playback", async () => {
  const command = startSchema.parse({
    type: "start", source: "sample", sample: "fgb.wav",
    centerHz: 406050000, gainIndex: 8, agc: false, removeDc: false, noisePrerollMs: 1000,
    settings: await defaults()
  });
  const events: ServerEvent[] = [];
  const launches: { args: string[]; engine: EngineHandlers }[] = [];
  const speeds: number[] = [];
  const core = new SessionCore((args, engine) => {
    launches.push({ args, engine });
    return { stop() { }, kill() { }, setPlaybackSpeed(speed) { speeds.push(speed); } };
  }, () => ["fgb.wav"], sample => sample, event => events.push(event));
  const session = JSON.stringify({
    type: "session", source: "sample", sampleRateHz: 921600,
    centerHz: 406050000, durationSeconds: 12
  });
  const complete = JSON.stringify({
    type: "complete", result: {
      frames: [],
      diagnostics: {
        fgbMaxPeakDb: 0, fgbCandidates: 0, fgbMaxSyncVotes: 0,
        sgbMaxDetectionLevel: 0, sgbCandidates: 0, sgbQualityRejections: 0, sgbBchRejections: 0
      }
    }
  });
  assert.throws(() => core.setPlaybackSpeed(2), /active WAV/);
  for (const speed of [-1, 3, 8, Infinity]) assert.equal(speedSchema.safeParse({ type: "playbackSpeed", speed }).success, false);
  core.start(command);
  launches[0].engine.line(session);
  for (const speed of [2, 4, 6, 0, 1] as const) core.setPlaybackSpeed(speed);
  assert.deepEqual(speeds, [2, 4, 6, 0, 1]);
  assert.equal(launches.length, 1);
  core.setPlaybackSpeed(4);
  core.seek(5);
  core.setPlaybackSpeed(6);
  launches[0].engine.line(complete); launches[0].engine.close(2);
  assert.equal(launches.length, 2);
  const args = launches[1].args;
  assert.equal(args[args.indexOf("--playback-speed") + 1], "6");
  assert.equal(args[args.indexOf("--noise-preroll-ms") + 1], "0");
  launches[1].engine.line(session);
  core.stop();
  launches[1].engine.line(complete); launches[1].engine.close(2);
  core.start({ ...command, startSeconds: 5, playbackSpeed: 6 });
  assert.equal(launches[2].args[launches[2].args.indexOf("--playback-speed") + 1], "6");
  launches[2].engine.line(complete); launches[2].engine.close(2);
  core.start({ ...command, source: "rtl" });
  launches[3].engine.line(session.replace('"sample"', '"rtl"'));
  assert.throws(() => core.setPlaybackSpeed(2), /active WAV/);
  core.stop(); launches[3].engine.line(complete); launches[3].engine.close(2);
  assert.ok(events.every(event => event.type !== "error"));
});

test("Accelerated WAV playback preserves every FFT line, decoded sample and frame", async () => {
  const profiles = playbackProfilesSchema.parse(JSON.parse(await readFile(resolve(root, "samples", "playback-profiles.json"), "utf8")));
  const playback = playbackConfiguration(await defaults(), profiles["fgb.wav"]);
  const command = startSchema.parse({
    type: "start", source: "sample", sample: "fgb.wav",
    centerHz: 406050000, gainIndex: 8, agc: false, ...playback, fgbFm: true
  });
  let baseline: Extract<ServerEvent, { type: "frame" }>[] = [];
  let baselineSpectra: Extract<ServerEvent, { type: "spectrum" }>[] = [];
  for (const speed of [1, 2, 4, 6, 0] as const) {
    const args = argumentsFor({ ...command, playbackSpeed: speed }, ["fgb.wav"], root)
      .filter(arg => arg !== "--control-stdin");
    const began = performance.now();
    const result = await execute(executable, args, { maxBuffer: 16 * 1024 * 1024, timeout: 15000 });
    const wallSeconds = (performance.now() - began) / 1000;
    const events = result.stdout.trim().split(/\r?\n/).map(line => nativeEventSchema.parse(JSON.parse(line)));
    const frames = events.filter(event => event.type === "frame");
    const spectra = events.filter(event => event.type === "spectrum");
    const session = events.find(event => event.type === "session");
    const complete = events.find(event => event.type === "complete");
    assert.equal(session?.playbackSpeed, speed);
    assert.equal(complete?.result.dspSamples, Math.round((1.7175 + command.noisePrerollMs / 1000) * 1536000));
    assert.equal(frames.length, 1);
    if (speed === 1) {
      baseline = frames;
      baselineSpectra = spectra;
      assert.equal(spectra.length, 17);
      spectra.forEach((spectrum, index) => assert.ok(Math.abs(spectrum.timeSeconds - (index + 1) / 10) < 1e-6));
    }
    else {
      assert.deepEqual(frames, baseline, "Acceleration must not change raw/corrected bits, BCH checks or timestamps");
      assert.deepEqual(spectra, baselineSpectra, "Acceleration must preserve FFT values and 100 ms source-time spacing");
      assert.equal(events.filter(event => event.type === "fmAudio").length, 0);
      for (const type of ["metrics", "acquisition"]) {
        const count = events.filter(event => event.type === type).length;
        assert.ok(count > 0 && count <= Math.ceil(wallSeconds * 10) + 2, `${type} exceeded its wall-clock display budget`);
      }
    }
    if (speed !== 0) assert.ok(wallSeconds >= (1.7175 + command.noisePrerollMs / 1000) / speed - .08);
    if (speed === 2) assert.ok(wallSeconds < (1.7175 + command.noisePrerollMs / 1000) * .8);
  }
  await assert.rejects(execute(executable, ["decode", "--input", resolve(root, "samples", "fgb.wav"),
    "--playback-speed", "3", "--events"]), /Playback speed/);
});

test("Native control pipe applies multiple live speed commands without dropping frame data", async () => {
  const profiles = playbackProfilesSchema.parse(JSON.parse(await readFile(resolve(root, "samples", "playback-profiles.json"), "utf8")));
  const command = startSchema.parse({
    type: "start", source: "sample", sample: "fgb.wav", centerHz: 406050000,
    gainIndex: 8, agc: false, ...playbackConfiguration(await defaults(), profiles["fgb.wav"])
  });
  const began = performance.now();
  const child = spawn(executable, argumentsFor(command, ["fgb.wav"], root), { stdio: "pipe", windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  const events: ServerEvent[] = [];
  let stderr = "";
  let changed = false;
  child.stderr.setEncoding("utf8").on("data", text => { stderr += text; });
  lines.on("line", line => {
    const event = nativeEventSchema.parse(JSON.parse(line));
    events.push(event);
    if (event.type === "metrics" && !changed) {
      changed = true;
      child.stdin.write("speed 2\nspeed 4\nspeed 6\nspeed 0\n");
    }
  });
  const timer = setTimeout(() => child.kill(), 10000);
  try {
    const code = await new Promise<number | null>((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
    assert.equal(code, 0, stderr);
    assert.ok(changed);
    assert.ok((performance.now() - began) / 1000 < 2.5, "Live acceleration did not remove real-time waiting");
    assert.equal(events.filter(event => event.type === "session").length, 1);
    assert.equal(events.filter(event => event.type === "frame").length, 1);
    assert.equal(events.find(event => event.type === "frame")?.frame.correctedHex, "FFFED08E320000002B802C8C053698EC7F97");
  } finally { clearTimeout(timer); lines.close(); child.stdin.destroy(); }
});

test("Recording limit keeps reception running, and cancelling WAV preparation closes cleanly", async () => {
  const settings = await defaults();
  const events: ServerEvent[] = [];
  let engine!: EngineHandlers;
  const core = new SessionCore((_args, handlers) => {
    engine = handlers;
    return { stop() {}, kill() {} };
  }, () => ["sgb.wav"], sample => sample, event => events.push(event));
  const diagnostics = { fgbMaxPeakDb: 0, fgbCandidates: 0, fgbMaxSyncVotes: 0,
    sgbMaxDetectionLevel: 0, sgbCandidates: 0, sgbQualityRejections: 0, sgbBchRejections: 0 };
  const command = startSchema.parse({ type: "start", source: "rtl", centerHz: 406050000,
    gainIndex: 8, agc: false, removeDc: false, noisePrerollMs: 0, settings });
  core.start(command);
  engine.line(JSON.stringify({ type: "session", source: "rtl", sampleRateHz: 921600,
    centerHz: 406050000, durationSeconds: null }));
  engine.line(JSON.stringify({ type: "recordingLimit" }));
  engine.line(JSON.stringify({ type: "metrics", samples: 20, recordingSamples: 3, diagnostics }));
  assert.equal(core.status, "running");
  assert.ok(events.some(event => event.type === "recordingLimit"));
  assert.ok(events.some(event => event.type === "metrics" && event.samples === 20 && event.recordingSamples === 3));
  engine.line(JSON.stringify({ type: "complete", result: { diagnostics, frames: [] } }));
  engine.close(2);
  core.start({ ...command, source: "sample", sample: "sgb.wav" });
  core.stop();
  engine.line(JSON.stringify({ type: "complete", result: { cancelled: true, dspSamples: 0, diagnostics, frames: [] } }));
  engine.close(2);
  assert.equal(core.status, "idle");
  assert.ok(events.every(event => event.type !== "error"));
});

test("FGB pre-decoder bands cross the transport and exclude candidates before acquisition", async () => {
  const sample = "fgb.wav";
  const profiles = playbackProfilesSchema.parse(JSON.parse(await readFile(resolve(root, "samples", "playback-profiles.json"), "utf8")));
  const playback = playbackConfiguration(await defaults(), profiles[sample]);
  const command = startSchema.parse({ type: "start", source: "sample", sample, centerHz: 406050000,
    gainIndex: 8, agc: true, ...playback, settings: { ...playback.settings, sgb: false } });
  for (const streaming of [false, true]) {
    let baselineCandidates = 0;
    for (const band of [null, { offsetHz: 200000, deviationHz: 1000 }, { offsetHz: 0, deviationHz: 100000 }]) {
      const settings = { ...command.settings, fgbExcludedBands: band ? [band] : [] };
      const args = argumentsFor({ ...command, settings }, [sample], root)
        .filter(arg => !["--events", "--control-stdin", "--realtime"].includes(arg));
      if (band) {
        const index = args.indexOf("--fgb-exclude-band");
        assert.deepEqual(args.slice(index + 1, index + 3), [String(band.offsetHz), String(band.deviationHz)]);
      }
      if (streaming) args.push("--block-samples", "4093", "--worker-queue", "2");
      const result = await execute(executable, [...args, "--json"], { maxBuffer: 8 * 1024 * 1024, timeout: 15000 }).catch(error => {
        if (error.code === 2) return { stdout: String(error.stdout) };
        throw error;
      });
      const decoded = JSON.parse(result.stdout);
      if (band?.offsetHz === 0) {
        assert.equal(decoded.diagnostics.fgbCandidates, 0);
        assert.deepEqual(decoded.frames, []);
      } else {
        assert.ok(decoded.frames.length > 0);
        if (!band) baselineCandidates = decoded.diagnostics.fgbCandidates;
        else assert.equal(decoded.diagnostics.fgbCandidates, baselineCandidates, "An unrelated band must not change acquisition");
      }
    }
  }
  for (const bands of [
    [{ offsetHz: 0, deviationHz: 0 }], [{ offsetHz: Infinity, deviationHz: 1000 }],
    Array.from({ length: 7 }, () => ({ offsetHz: 11000, deviationHz: 2000 })),
  ]) assert.equal(startSchema.safeParse({ ...command, settings: { ...command.settings, fgbExcludedBands: bands } }).success, false);
  for (const values of [["11000"], ["11000", "0"], ["nan", "1000"]]) {
    await assert.rejects(execute(executable, ["decode", "--input", resolve(root, "samples", sample),
      "--fgb-exclude-band", ...values]), /requires offset and deviation|Invalid FGB excluded frequency band|Invalid number/);
  }
});

test("Recorded WAV center metadata reaches playback and spectrum frequencies", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "sarsat-recording-"));
  try {
    const centerHz = 145825123, rate = 230400;
    const comment = Buffer.from(`SarsatSDR centerHz=${centerHz}\0`);
    const padded = comment.length + (comment.length & 1);
    const dataSize = rate / 5 * 4;
    const header = Buffer.alloc(64 + padded);
    header.write("RIFF"); header.writeUInt32LE(header.length - 8 + dataSize, 4); header.write("WAVEfmt ", 8);
    header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22);
    header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 4, 28);
    header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34);
    header.write("LIST", 36); header.writeUInt32LE(12 + padded, 40);
    header.write("INFOICMT", 44); header.writeUInt32LE(comment.length, 52); comment.copy(header, 56);
    header.write("data", 56 + padded); header.writeUInt32LE(dataSize, 60 + padded);
    const path = resolve(directory, "capture.wav");
    await writeFile(path, Buffer.concat([header, Buffer.alloc(dataSize)]));
    const result = await execute(executable, ["decode", "--input", path, "--events"]).catch(error => {
      if (error.code === 2) return { stdout: String(error.stdout) };
      throw error;
    });
    const events = result.stdout.trim().split(/\r?\n/).map(line => nativeEventSchema.parse(JSON.parse(line)));
    const session = events.find(event => event.type === "session");
    assert.equal(session?.centerHz, centerHz);
    const spectra = events.filter(event => event.type === "spectrum");
    assert.ok(spectra.length > 0);
    for (const spectrum of spectra) assert.equal(spectrum.startHz, centerHz - 50000);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("FGB mode controls reach the native decoder and independently select normal and self-test frames", async () => {
  const sample = "cnes-long-1.wav";
  const profiles = playbackProfilesSchema.parse(JSON.parse(await readFile(resolve(root, "samples", "playback-profiles.json"), "utf8")));
  const playback = playbackConfiguration(await defaults(), profiles[sample]);
  const command = startSchema.parse({ type: "start", source: "sample", sample, centerHz: 406050000,
    gainIndex: 8, agc: true, ...playback, settings: { ...playback.settings, sgb: false } });
  let baseline: Frame[] = [];
  for (const mode of ["both", "normal", "self_test", "none"] as const) {
    const settings = { ...command.settings, fgbNormal: mode === "both" || mode === "normal",
      fgbSelfTest: mode === "both" || mode === "self_test" };
    const args = argumentsFor({ ...command, settings }, [sample], root)
      .filter(arg => !["--events", "--control-stdin", "--realtime"].includes(arg));
    if (mode === "normal") assert.ok(args.includes("--fgb-normal-only"));
    if (mode === "self_test") assert.ok(args.includes("--fgb-self-test-only"));
    const result = await execute(executable, [...args, "--json", "--block-samples", "4093", "--worker-queue", "2"],
      { maxBuffer: 8 * 1024 * 1024, timeout: 60000 }).catch(error => {
      if (mode === "none" && error.code === 2) return { stdout: String(error.stdout) };
      throw error;
    });
    const decoded = JSON.parse(result.stdout);
    const frames: Frame[] = decoded.frames;
    if (mode === "both") {
      baseline = frames;
      assert.ok(frames.some(frame => frame.mode === "normal") && frames.some(frame => frame.mode === "self_test"));
    } else if (mode === "none") {
      assert.deepEqual(frames, []);
      assert.equal(decoded.diagnostics.fgbCandidates, 0);
      assert.equal(decoded.diagnostics.fgbMaxPeakDb, 0);
    } else assert.deepEqual(frames, baseline.filter(frame => frame.mode === mode));
  }
  assert.equal(startSchema.safeParse({ ...command, settings: { ...command.settings, fgbNormal: false, fgbSelfTest: false } }).success, true);
  assert.equal(startSchema.safeParse({ ...command, settings: { ...command.settings, fgb: false, sgb: true,
    fgbNormal: false, fgbSelfTest: false } }).success, true);
});

test("Empty decoder selections disable native acquisition in batch and streaming workers", async () => {
  const settings = await defaults();
  const disabled = [
    { fgb: true, sgb: false, fgbNormal: false, fgbSelfTest: false },
    { fgb: false, sgb: true, normalPrn: false, testPrn: false },
    { fgb: true, sgb: true, fgbNormal: false, fgbSelfTest: false, normalPrn: false, testPrn: false },
    { fgb: false, sgb: false },
  ];
  for (const selection of disabled) for (const streaming of [false, true]) {
    const command = startSchema.parse({ type: "start", source: "sample", sample: "sgb.wav", centerHz: 406050000,
      gainIndex: 8, agc: true, removeDc: false, noisePrerollMs: 0, settings: { ...settings, ...selection } });
    const args = argumentsFor(command, ["sgb.wav"], root)
      .filter(arg => !["--events", "--control-stdin", "--realtime"].includes(arg));
    if (streaming) args.push("--block-samples", "4093", "--worker-queue", "2");
    const result = await execute(executable, [...args, "--json"], { maxBuffer: 8 * 1024 * 1024, timeout: 15000 }).catch(error => {
      if (error.code === 2) return { stdout: String(error.stdout) };
      throw error;
    });
    const decoded = JSON.parse(result.stdout);
    assert.deepEqual(decoded.frames, []);
    assert.equal(decoded.diagnostics.fgbCandidates, 0);
    assert.equal(decoded.diagnostics.fgbMaxPeakDb, 0);
    assert.equal(decoded.diagnostics.sgbCandidates, 0);
    assert.equal(decoded.diagnostics.sgbMaxDetectionLevel, 0);
  }
});

test("FGB WAV playback emits non-silent FM PCM only when requested", async () => {
  for (const [sample, options, expected] of [
    ["fgb.wav", ["--fgb-only", "--fgb-fm"], true],
    ["fgb.wav", ["--fgb-only"], false],
    ["sgb.wav", ["--sgb-only", "--fgb-fm"], false],
  ] as const) {
    const profile = sample === "fgb.wav" ? ["--noise-preroll-ms", "2000", "--fgb-over-peak", "15", "--fgb-average", "0.02"] : [];
    const result = await execute(executable, ["decode", "--input", resolve(root, "samples", sample), "--events", ...profile, ...options],
      { maxBuffer: 8 * 1024 * 1024, timeout: 15000 }).catch(error => {
      if (error.code === 2) return { stdout: String(error.stdout) };
      throw error;
    });
    const events = result.stdout.trim().split(/\r?\n/).map(line => nativeEventSchema.parse(JSON.parse(line)));
    const chunks = events.filter(event => event.type === "fmAudio");
    if (!expected) { assert.equal(chunks.length, 0); continue; }
    const audio = Buffer.concat(chunks.map(chunk => Buffer.from(chunk.pcm, "base64")));
    assert.ok(audio.length >= 4800, "PCM should contain at least 200 ms of the burst");
    assert.equal(audio.length % 2, 0);
    let peak = 0;
    for (let n = 0; n < audio.length; n += 2) peak = Math.max(peak, Math.abs(audio.readInt16LE(n)));
    assert.ok(peak >= 1024, "Expected audible, non-silent FM samples");
  }
});

test("RTL capture and worker overflows preserve the error and restart with the same arguments; Stop cancels a retry", async t => {
  const command = startSchema.parse({ type: "start", source: "rtl", centerHz: 406050000,
    gainIndex: 8, agc: true, removeDc: false, noisePrerollMs: 0, settings: await defaults(), bus: 1, address: 2 });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const events: ServerEvent[] = [];
  const launches: { args: string[]; engine: EngineHandlers }[] = [];
  const core = new SessionCore((args, engine) => {
    launches.push({ args, engine });
    return { stop() {}, kill() {} };
  }, () => ["sgb.wav"], sample => sample, event => events.push(event));
  const overflow = "cospas-cli: RTL-SDR I/Q acquisition queue full; sample continuity lost";
  const startedAt = "2026-11-25T23:59:59.000Z";
  const session = JSON.stringify({ type: "session", source: "rtl", centerHz: 406050000,
    sampleRateHz: 921600, durationSeconds: null });
  const announce = () => {
    launches.at(-1)!.engine.line(session);
    assert.equal(core.lastSession?.startedAt, startedAt);
  };
  const workerOverflow = "cospas-cli: Worker input queue is full; block was not accepted.";
  const fail = (message: string) => {
    const { engine } = launches.at(-1)!;
    engine.stderr(message);
    engine.close(1);
  };
  core.start(command, startedAt);
  announce();
  fail(overflow);
  assert.equal(core.status, "retrying");
  assert.ok(events.some(event => event.type === "error" && event.message.startsWith(overflow)));
  assert.equal(launches.length, 1);
  t.mock.timers.tick(2000);
  assert.equal(launches.length, 2);
  announce();
  assert.deepEqual(launches[1].args, launches[0].args);
  fail(workerOverflow);
  assert.equal(core.status, "retrying");
  assert.ok(events.some(event => event.type === "error" && event.message.startsWith(workerOverflow)));
  t.mock.timers.tick(4000);
  assert.equal(launches.length, 3);
  announce();
  assert.deepEqual(launches[2].args, launches[0].args);
  fail(workerOverflow);
  core.stop();
  t.mock.timers.tick(1000);
  assert.equal(core.status, "idle");
  assert.equal(launches.length, 3);

  core.start(command);
  fail("cospas-cli: Opening RTL-SDR: LIBUSB_ERROR_ACCESS");
  assert.equal(core.status, "idle");
  core.start({ ...command, source: "sample", sample: "sgb.wav" });
  fail(workerOverflow);
  assert.equal(core.status, "idle");
  t.mock.timers.tick(1000);
  assert.equal(launches.length, 5);
});

test("RTL USB recovery uses five delayed attempts even when each restart briefly runs", async t => {
  const command = startSchema.parse({ type: "start", source: "rtl", centerHz: 406050000,
    gainIndex: 8, agc: false, removeDc: false, noisePrerollMs: 0, settings: await defaults() });
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const launches: { args: string[]; engine: EngineHandlers }[] = [];
  const events: ServerEvent[] = [];
  const core = new SessionCore((args, engine) => {
    launches.push({ args, engine });
    return { stop() {}, kill() {} };
  }, () => [], sample => sample, event => events.push(event));
  const session = JSON.stringify({ type: "session", source: "rtl", centerHz: command.centerHz,
    sampleRateHz: 921600, durationSeconds: null });
  const overflow = "cospas-cli: Reading RTL-SDR I/Q: LIBUSB_ERROR_OVERFLOW (code -8, partial bytes 0)";
  core.start(command);
  launches[0].engine.line(session);
  for (const [attempt, delay] of [2000, 4000, 8000, 8000, 8000].entries()) {
    const old = launches.at(-1)!.engine;
    if (attempt % 2) old.error(new Error("Selected RTL-SDR USB device is unavailable"));
    else old.stderr(overflow);
    old.close(1);
    assert.equal(core.status, "retrying");
    assert.ok(events.some(event => event.type === "error" && event.message.includes(`(${attempt + 1}/5)`)));
    t.mock.timers.tick(delay - 1);
    assert.equal(launches.length, attempt + 1);
    t.mock.timers.tick(1);
    assert.equal(launches.length, attempt + 2);
    assert.deepEqual(launches.at(-1)!.args, launches[0].args);
    launches.at(-1)!.engine.line(session);
    old.close(1);
    assert.equal(core.status, "running", "A duplicate old exit must not close the replacement");
  }
  launches.at(-1)!.engine.stderr(overflow);
  launches.at(-1)!.engine.close(1);
  assert.equal(core.status, "idle");
  assert.ok(events.some(event => event.type === "error" && event.message.includes("failed after 5 attempts")));
  t.mock.timers.tick(60000);
  assert.equal(launches.length, 6);
});

test("RTL recovery budget resets after thirty seconds of healthy metrics, and Stop cancels it", async t => {
  const command = startSchema.parse({ type: "start", source: "rtl", centerHz: 406050000,
    gainIndex: 8, agc: false, removeDc: false, noisePrerollMs: 0, settings: await defaults() });
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const engines: EngineHandlers[] = [];
  const core = new SessionCore((_args, engine) => {
    engines.push(engine);
    return { stop() {}, kill() {} };
  }, () => [], sample => sample, () => {});
  const session = JSON.stringify({ type: "session", source: "rtl", centerHz: command.centerHz,
    sampleRateHz: 921600, durationSeconds: null });
  const diagnostics = { fgbMaxPeakDb: 0, fgbCandidates: 0, fgbMaxSyncVotes: 0,
    sgbMaxDetectionLevel: 0, sgbCandidates: 0, sgbQualityRejections: 0, sgbBchRejections: 0 };
  const metrics = JSON.stringify({ type: "metrics", samples: 921600, diagnostics });
  const fail = () => {
    engines.at(-1)!.stderr("cospas-cli: Reading RTL-SDR I/Q: LIBUSB_ERROR_IO");
    engines.at(-1)!.close(1);
  };
  core.start(command); engines[0].line(session); fail();
  t.mock.timers.tick(2000); engines.at(-1)!.line(session);
  t.mock.timers.tick(29999); engines.at(-1)!.line(metrics); fail();
  t.mock.timers.tick(3999);
  assert.equal(engines.length, 2, "A short successful restart must not reset the budget");
  t.mock.timers.tick(1); engines.at(-1)!.line(session);
  t.mock.timers.tick(30000); engines.at(-1)!.line(metrics); fail();
  t.mock.timers.tick(1999);
  assert.equal(engines.length, 3);
  t.mock.timers.tick(1);
  assert.equal(engines.length, 4, "Healthy acquisition must restore the first retry delay");
  engines.at(-1)!.line(session); fail(); core.stop();
  t.mock.timers.tick(60000);
  assert.equal(core.status, "idle");
  assert.equal(engines.length, 4);
});

test("RTL recovery handles startup failures without retrying permission or WAV errors", async t => {
  const command = startSchema.parse({ type: "start", source: "rtl", centerHz: 406050000,
    gainIndex: 8, agc: false, removeDc: false, noisePrerollMs: 0, settings: await defaults() });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let engine!: EngineHandlers;
  let launches = 0;
  const events: ServerEvent[] = [];
  const core = new SessionCore((_args, handlers) => {
    ++launches;
    if (launches === 1) throw new Error("Initializing libusb: LIBUSB_ERROR_IO");
    engine = handlers;
    return { stop() {}, kill() {} };
  }, () => ["sgb.wav"], sample => sample, event => events.push(event));
  core.start(command);
  assert.equal(core.status, "retrying");
  t.mock.timers.tick(2000);
  core.stop(); engine.close(0);
  assert.equal(core.status, "idle");
  assert.ok(!events.some(event => event.type === "error" && event.message.includes("without a final result")));
  core.start(command);
  engine.error(new Error("USB permission denied")); engine.close(1);
  assert.equal(core.status, "idle");
  core.start({ ...command, source: "sample", sample: "sgb.wav" });
  engine.stderr("LIBUSB_ERROR_OVERFLOW"); engine.close(1);
  assert.equal(core.status, "idle");
  t.mock.timers.tick(60000);
  assert.equal(launches, 4);
});

test("RTL recovery retries PLL unlock without accepting unlocked tuning", async t => {
  const command = startSchema.parse({ type: "start", source: "rtl", centerHz: 406050000,
    gainIndex: 8, agc: false, removeDc: false, noisePrerollMs: 0, settings: await defaults() });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const launches: { args: string[]; engine: EngineHandlers }[] = [];
  const events: ServerEvent[] = [];
  const core = new SessionCore((args, engine) => {
    launches.push({ args, engine });
    return { stop() {}, kill() {} };
  }, () => [], sample => sample, event => events.push(event));
  const unlock = "cospas-cli: R820 PLL did not lock after two status reads at 407820000 Hz";
  core.start(command);
  for (const delay of [2000, 4000, 8000, 8000, 8000]) {
    launches.at(-1)!.engine.stderr(unlock);
    launches.at(-1)!.engine.close(1);
    assert.equal(core.status, "retrying");
    t.mock.timers.tick(delay);
    assert.deepEqual(launches.at(-1)!.args, launches[0].args);
  }
  launches.at(-1)!.engine.stderr(unlock);
  launches.at(-1)!.engine.close(1);
  assert.equal(core.status, "idle");
  assert.equal(launches.length, 6);
  assert.ok(events.some(event => event.type === "error" && event.message.includes(unlock) &&
    event.message.includes("failed after 5 attempts")));
  core.start(command);
  launches.at(-1)!.engine.stderr(unlock);
  launches.at(-1)!.engine.close(1);
  core.stop();
  t.mock.timers.tick(60000);
  assert.equal(core.status, "idle");
  assert.equal(launches.length, 7);
});

test("UI command validation preserves native defaults and constrains sample access", async () => {
  const settings = await defaults();
  const command = startSchema.parse({ type: "start", source: "sample", centerHz: 406050000,
    gainIndex: 8, agc: true, sample: "sgb.wav", removeDc: false, noisePrerollMs: 0, settings });
  const args = argumentsFor(command, ["sgb.wav"], root);
  assert.ok(args.includes("--events") && args.includes("--control-stdin"));
  assert.equal(args.includes("--remove-dc"), false);
  assert.equal(args[args.indexOf("--sgb-threshold") + 1], String(settings.sgbThreshold));
  assert.throws(() => argumentsFor({ ...command, sample: "..\\outside\\unexpected.exe" }, ["sgb.wav"], root));
  assert.equal(startSchema.safeParse({ ...command, settings: { ...settings, fgb: false, sgb: false } }).success, true);
  for (const centerHz of [100000000, 145825123, 407000000, 999000000]) {
    const tuned = startSchema.parse({ ...command, source: "rtl", centerHz });
    const args = argumentsFor(tuned, [], root);
    assert.equal(args[args.indexOf("--frequency-hz") + 1], String(centerHz));
  }
  for (const centerHz of [99999999, 999000001, 145825123.5])
    assert.equal(startSchema.safeParse({ ...command, centerHz }).success, false);
  assert.equal(startSchema.safeParse({ ...command, bus: 1 }).success, false);
  assert.equal(startSchema.safeParse({ ...command, settings: { ...settings, sgbThreshold: 513 } }).success, false);
  assert.equal(startSchema.safeParse({ ...command, settings: { ...settings, sgbThreshold: 0 } }).success, true);
  assert.equal(settings.fgbMaxCandidates, 10);
  assert.equal(settings.sgbMaxErrors, 6);
  const tuned = { ...settings, fgbZeta: .03, fgbAverage: .15, fgbRuntimeMs: 575, fgbMaxCandidates: 20, fgbMaxErrors: 1, fgbHeaderErrors: 2, fgbBch2MaxErrors: 1,
    sgbFilter: .25, sgbFrequencyGain: 1.75, sgbFeedback: 3, sgbMaxErrors: 2, searchDepth: 5 };
  for (const source of ["sample", "rtl"] as const) {
    const mapped = argumentsFor(startSchema.parse({ ...command, source, settings: tuned }), ["sgb.wav"], root);
    for (const [option, expected] of [
      ["--fgb-zeta", ".03"], ["--fgb-average", ".15"], ["--fgb-max-errors", "1"],
      ["--fgb-runtime-ms", "575"], ["--fgb-header-errors", "2"], ["--fgb-bch2-max-errors", "1"],
      ["--fgb-max-candidates", "20"],
      ["--sgb-filter", ".25"], ["--sgb-frequency-gain", "1.75"], ["--sgb-max-errors", "2"],
      ["--sgb-feedback", "3"],
      ["--search-depth", "5"],
    ]) {
      assert.ok(mapped.includes(option), option);
      assert.equal(Number(mapped[mapped.indexOf(option) + 1]), Number(expected), option);
    }
  }
  for (const invalid of [{ fgbZeta: -1 }, { fgbAverage: 1.01 }, { fgbMaxErrors: 4 },
    { fgbRuntimeMs: 0 }, { fgbRuntimeMs: -1 }, { fgbRuntimeMs: 550.5 },
    { fgbMaxCandidates: 0 }, { fgbMaxCandidates: 21 }, { fgbMaxCandidates: 4.5 },
    { sgbFilter: -0.01 }, { sgbFrequencyGain: -1 }, { sgbFeedback: -1 }, { sgbFeedback: Infinity },
    { sgbMaxErrors: 7 }, { searchDepth: 2 },
    { searchDepth: 10 }, { searchDepth: 3.5 }, { fgbMaxErrors: 1.5 }, { fgbHeaderErrors: 4 }, { fgbHeaderErrors: 1.5 }, { fgbBch2MaxErrors: 3 }])
    assert.equal(startSchema.safeParse({ ...command, settings: { ...settings, ...invalid } }).success, false);
});

test("RTL retuning restarts only after shutdown, keeps settings, and Stop cancels a pending retune", async () => {
  const command = startSchema.parse({ type: "start", source: "rtl", centerHz: 406050000,
    gainIndex: 8, agc: true, removeDc: false, noisePrerollMs: 0, settings: await defaults(), bus: 1, address: 2 });
  const events: ServerEvent[] = [];
  const launches: { args: string[]; engine: EngineHandlers }[] = [];
  let stops = 0;
  const core = new SessionCore((args, engine) => {
    launches.push({ args, engine });
    return { stop() { stops++; }, kill() {} };
  }, () => ["sgb.wav"], sample => sample, event => events.push(event));
  assert.throws(() => core.retune(145825123), /active RTL-SDR/);
  const startedAt = "2026-11-25T23:59:59.000Z";
  core.start(command, startedAt);
  assert.throws(() => core.retune(999000001));
  assert.equal(stops, 0);
  core.retune(100000000);
  core.retune(145825123);
  assert.equal(stops, 1);
  assert.equal(launches.length, 1);
  assert.equal(core.status, "stopping");
  const complete = () => {
    const last = launches.at(-1)!;
    last.engine.line(JSON.stringify({ type: "complete", result: { frames: [], diagnostics: {
      fgbMaxPeakDb: 0, fgbCandidates: 0, fgbMaxSyncVotes: 0, sgbMaxDetectionLevel: 0,
      sgbCandidates: 0, sgbQualityRejections: 0, sgbBchRejections: 0,
    } } }));
    last.engine.close(0);
  };
  complete();
  assert.equal(launches.length, 2);
  launches[1].engine.line(JSON.stringify({ type: "session", source: "rtl", centerHz: 145825123,
    sampleRateHz: 921600, durationSeconds: null }));
  assert.equal(core.lastSession?.startedAt, startedAt, "Retuning must not change the acquisition day");
  assert.deepEqual(launches[1].args, argumentsFor({ ...command, centerHz: 145825123 }, [], root));
  assert.deepEqual(events.filter(event => event.type === "error"), []);
  core.retune(999000000);
  core.stop();
  complete();
  assert.equal(launches.length, 2);
  assert.equal(core.status, "idle");
  core.start({ ...command, source: "sample", sample: "sgb.wav" });
  assert.throws(() => core.retune(145825123), /active RTL-SDR/);
  core.stop();
  complete();
  core.start(command);
  core.retune(100000000);
  launches.at(-1)!.engine.stderr("USB disconnected");
  launches.at(-1)!.engine.close(1);
  assert.equal(launches.length, 4);
  assert.equal(core.status, "idle");
  assert.ok(events.some(event => event.type === "error" && event.message === "USB disconnected"));
});

test("Configured BCH limit suppresses corrected frames unless explicitly requested", { timeout: 15000 }, async () => {
  const settings = { ...await defaults(), fgb: false, sgbMaxErrors: 0 };
  for (const showBchFailures of [false, true]) {
    const events: ServerEvent[] = [];
    await new Promise<void>((complete, fail) => {
      const session = new Session(executable, root, ["sgb.wav"], event => {
        events.push(event);
        if (event.type === "status" && event.status === "idle") {
          clearTimeout(timer);
          complete();
        }
      });
      const timer = setTimeout(() => { session.stop(); fail(new Error("Native playback timed out")); }, 6000);
      session.start(startSchema.parse({ type: "start", source: "sample", centerHz: 406050000,
        gainIndex: 8, agc: false, sample: "sgb.wav", removeDc: false, noisePrerollMs: 0,
        settings: { ...settings, showBchFailures } }));
    });
    assert.deepEqual(events.filter(event => event.type === "error"), []);
    assert.ok(events.some(event => event.type === "complete"));
    const frames = events.filter(event => event.type === "frame");
    if (showBchFailures) {
      assert.equal(frames.length, 1);
      assert.equal(frames[0].frame.correctionLimit, 0);
      assert.equal(frames[0].frame.bch[0].valid, true);
      assert.equal(frames[0].frame.bch[0].correctedErrors, 1);
    } else {
      assert.equal(frames.length, 0);
      assert.ok(events.some(event => event.type === "complete" && event.result.diagnostics.sgbBchRejections > 0));
    }
  }
});

test("FGB BCH-1 limit 2 rejects the degraded capture that the spec default of three corrections decodes", async () => {
  const settings = await defaults();
  const profiles = playbackProfilesSchema.parse(JSON.parse(
    await readFile(resolve(root, "samples", "playback-profiles.json"), "utf8")));
  const sample = "fgb-cnes.wav";
  const playback = playbackConfiguration(settings, profiles[sample]);
  const command = startSchema.parse({ type: "start", source: "sample", centerHz: 406050000,
    gainIndex: 8, agc: false, sample, ...playback });
  const args = (fgbMaxErrors: number) => [...argumentsFor({
    ...command, settings: { ...command.settings, fgbMaxErrors },
  }, [sample], root).filter(arg => !["--events", "--control-stdin", "--realtime", "--show-fgb-bch-failures"].includes(arg)), "--json"];
  const [capture, strict] = await Promise.allSettled([
    execute(executable, args(settings.fgbMaxErrors)),
    execute(executable, args(2)),
  ]);
  assert.ok(capture.status === "fulfilled");
  const decoded = nativeEventSchema.parse({ type: "complete", result: JSON.parse(capture.value.stdout) });
  assert.ok(decoded.type === "complete");
  assert.equal(decoded.result.frames.length, 1);
  assert.equal(decoded.result.frames[0].bch[0].valid, true);
  assert.equal(decoded.result.frames[0].bch[0].correctedErrors, 3);
  assert.ok(strict.status === "rejected");
  assert.equal(strict.reason.code, 2);
  const rejected = nativeEventSchema.parse({ type: "complete", result: JSON.parse(strict.reason.stdout) });
  assert.ok(rejected.type === "complete");
  assert.deepEqual(rejected.result.frames, []);
  const events: ServerEvent[] = [];
  await new Promise<void>((complete, fail) => {
    const session = new Session(executable, root, [sample], event => {
      events.push(event);
      if (event.type === "status" && event.status === "idle") {
        clearTimeout(timer);
        complete();
      }
    });
    const timer = setTimeout(() => { session.stop(); fail(new Error("Native playback timed out")); }, 10000);
    session.start({ ...command, settings: { ...command.settings, fgbMaxErrors: 2, showBchFailures: false } });
  });
  assert.deepEqual(events.filter(event => event.type === "error"), []);
  const frames = events.filter(event => event.type === "frame");
  assert.equal(frames.length, 1);
  assert.equal(frames[0].frame.correctionLimit, 2);
  assert.equal(frames[0].frame.bch[0].correctedErrors, 3);
});

test("A synchronized FGB with uncorrectable BCH-1 reaches the UI transport", async () => {
  const wav = await readFile(resolve(root, "samples", "fgb.wav"));
  let chunk = 12;
  while (chunk + 8 <= wav.length && wav.toString("ascii", chunk, chunk + 4) !== "data") {
    const length = wav.readUInt32LE(chunk + 4);
    chunk += 8 + length + (length % 2);
  }
  assert.ok(chunk + 8 < wav.length);
  const sample = "fgb-ko.wav";
  const dir = await mkdtemp(resolve(tmpdir(), "sarsat-bch-"));
  const samples = resolve(dir, "samples");
  try {
    // Drop 100 ms inside BCH-1; the shorter dropout is now recovered by Manchester demodulation.
    wav.fill(0, chunk + 8 + 4 * Math.round(1536000 * .60), chunk + 8 + 4 * Math.round(1536000 * .70));
    await mkdir(samples);
    await writeFile(resolve(samples, sample), wav);
    const settings = { ...await defaults(), sgb: false, fgbOverPeakDb: 15, fgbAverage: .02 };
    const command = startSchema.parse({ type: "start", source: "sample", centerHz: 406050000,
      gainIndex: 8, agc: false, sample, noisePrerollMs: 2000, removeDc: false, settings });
    const events: ServerEvent[] = [];
    await new Promise<void>((complete, fail) => {
      const session = new Session(executable, dir, [sample], event => {
        events.push(event);
        if (event.type === "status" && event.status === "idle") {
          clearTimeout(timer);
          complete();
        }
      });
      const timer = setTimeout(() => { session.stop(); fail(new Error("Native playback timed out")); }, 10000);
      session.start(command);
    });
    assert.deepEqual(events.filter(event => event.type === "error"), []);
    const frames = events.filter(event => event.type === "frame");
    assert.equal(frames.length, 1);
    assert.equal(frames[0].frame.generation, 1);
    assert.deepEqual(frames[0].frame.bch[0], { valid: false, correctedErrors: null });
  } finally {
    await rm(dir, { recursive: true });
  }
});

test("Native JSONL supplies real spectra, decoded sample bits and bounded ENG traces", async () => {
  const result = await execute(executable, ["decode", "--input", resolve(root, "samples", "sgb.wav"),
    "--sgb-only", "--events"], { maxBuffer: 8 * 1024 * 1024, timeout: 15000 });
  const events = result.stdout.trim().split(/\r?\n/).map(line => nativeEventSchema.parse(JSON.parse(line)));
  assert.equal(events[0].type, "session");
  assert.equal(events.at(-1)?.type, "complete");
  assert.ok(events.some(event => event.type === "acquisition"));
  assert.ok(events.every(event => event.type !== "acquisition" || event.channels.length === 0),
    "SGB-only decoding must not fabricate FGB candidate markers");
  const spectra = events.filter(event => event.type === "spectrum");
  assert.ok(spectra.length > 10);
  for (let n = 0; n < spectra.length; n++) {
    assert.ok(Math.abs(spectra[n].timeSeconds - (n + 1) / 10) < 1e-6);
    assert.equal(spectra[n].dbfs.length, 1024);
    assert.equal(spectra[n].fullBandwidthDbm, null, "A WAV without tuner gain must not claim RF power");
    assert.ok(spectra[n].dbfs.some(value => value !== null && value > -100));
  }
  const expected = [...(await readFile(resolve(root, "samples", "sgb.md"), "utf8"))
    .matchAll(/^```([0-9A-F]{63})```/gm)].map(match => match[1]);
  const frames = events.filter(event => event.type === "frame");
  assert.ok(frames.length > 0 && expected.length > 0);
  assert.deepEqual(frames.map(event => event.frame.correctedHex).sort(), expected.sort());
  for (const { frame } of frames) {
    assert.equal(frame.beaconType, "SYSTM");
    assert.ok(frame.traces);
    for (const trace of Object.values(frame.traces)) {
      assert.ok(trace.count > 0 && trace.values.length <= 1024);
      assert.equal(trace.values.length, Math.ceil(trace.count / trace.stride));
    }
    // One second: 150 I/Q symbols (300 transmitted bits) and four phase updates per symbol.
    assert.equal(frame.traces.i.values.length * 2, 50 + 250);
    assert.equal(frame.traces.q.values.length, frame.traces.i.values.length);
    assert.equal(frame.traces.phase.values.length, frame.traces.i.values.length * 4);
    assert.ok(frame.bch.every(field => field.valid));
    assert.ok(frame.fields?.some(field => field.section === "Encoded GNSS Location"));
  }
});

test("FGB engineering output preserves phase resolution and aligns with the raw bits", async () => {
  const result = await execute(executable, ["decode", "--input", resolve(root, "samples", "fgb.wav"),
    "--fgb-only", "--fgb-over-peak", "15", "--noise-preroll-ms", "2000", "--events"],
  { maxBuffer: 8 * 1024 * 1024, timeout: 15000 });
  const events = result.stdout.trim().split(/\r?\n/).map(line => nativeEventSchema.parse(JSON.parse(line)));
  const frames = events.filter(event => event.type === "frame");
  assert.ok(frames.length > 0);
  const frame = frames[0].frame;
  const markerIndex = events.findIndex(event => event.type === "acquisition" &&
    event.channels.some(channel => Math.abs(channel.frequencyOffsetHz - frame.frequencyOffsetHz) < 1));
  assert.ok(markerIndex >= 0 && markerIndex < events.findIndex(event => event.type === "frame"),
    "A native FGB candidate must be visible before BCH/frame output");
  const marker = events[markerIndex];
  assert.ok(marker.type === "acquisition");
  const selected = marker.channels.find(channel => Math.abs(channel.frequencyOffsetHz - frame.frequencyOffsetHz) < 1);
  assert.ok(selected && Number.isFinite(selected.levelDbfs));
  assert.ok(events.slice(markerIndex + 1).some(event => event.type === "acquisition" &&
    !event.channels.some(channel => channel.channel === selected.channel)),
  "Marker must disappear when the native trial ends, not remain as frame history");
  const documentation = await readFile(resolve(root, "samples", "fgb.md"), "utf8");
  for (const { frame } of frames) {
    assert.equal(frame.beaconType, "EPIRB");
    assert.ok(documentation.includes(frame.correctedHex.slice(6)));
    assert.equal(frame.headerErrors, 0);
    assert.ok(frame.fields?.some(field => field.name === "Hex ID"));
    const trace = frame.traces?.phase;
    assert.ok(trace && trace.count > 1024 && trace.stride === 1);
    assert.equal(trace.values.length, trace.count);
    const start = frame.fgbBitStartSample;
    assert.ok(start !== undefined && start + frame.rawHex.length * 4 * 18 <= trace.count);
    const phaseBits = Array.from({ length: frame.rawHex.length * 4 }, (_, n) => {
      const offset = start + n * 18;
      const sum = (index: number) => trace.values.slice(index, index + 7).reduce((a, b) => a + b, 0);
      return sum(offset + 1) <= sum(offset + 10) ? "1" : "0";
    });
    const rawBits = Array.from(frame.rawHex, digit => parseInt(digit, 16).toString(2).padStart(4, "0")).join("");
    assert.equal(phaseBits.join(""), rawBits);
  }
});

test("Transport stop drains native process and permits a new player session", { timeout: 15000 }, async () => {
  const settings = await defaults();
  const command = startSchema.parse({ type: "start", source: "sample", centerHz: 406050000,
    gainIndex: 8, agc: false, sample: "sgb.wav", removeDc: false, noisePrerollMs: 0, settings });
  for (let pass = 0; pass < 2; pass++) {
    const events: ServerEvent[] = [];
    await new Promise<void>((complete, fail) => {
      const timer = setTimeout(() => { session.stop(); fail(new Error("Native stop timed out")); }, 6000);
      const session = new Session(executable, root, ["sgb.wav"], event => {
        events.push(event);
        if (event.type === "spectrum") session.stop();
        if (event.type === "status" && event.status === "idle") {
          clearTimeout(timer);
          complete();
        }
      });

      session.start(command);
    });
    assert.deepEqual(events.filter(event => event.type === "error"), []);
    assert.ok(events.some(event => event.type === "complete"));
    assert.ok(events.some(event => event.type === "status" && event.status === "stopping"));
    assert.ok(events.some(event => event.type === "session" && event.label === "sgb.wav"));
  }
});

test("Player profiles decode all validated captures through the real-time GUI transport", { timeout: 240000 }, async t => {
  const settings = await defaults();
  const originalSettings = { ...settings };
  const profiles = playbackProfilesSchema.parse(JSON.parse(
    await readFile(resolve(root, "samples", "playback-profiles.json"), "utf8")));
  const samples = (await readdir(resolve(root, "samples"))).filter(name => name.endsWith(".wav")).sort();
  assert.deepEqual(Object.keys(profiles).sort(), samples);
  for (const sample of samples) await t.test(sample, { timeout: 90000 }, async () => {
    const command = startSchema.parse({ type: "start", source: "sample", centerHz: 406050000,
      gainIndex: 8, agc: false, sample, ...playbackConfiguration(settings, profiles[sample]) });
    const batchArgs = argumentsFor(command, samples, root)
      .filter(arg => !["--events", "--control-stdin", "--realtime"].includes(arg));
    const batch = await execute(executable, [...batchArgs, "--json"], { timeout: 45000, maxBuffer: 8 * 1024 * 1024 });
    const baseline = nativeEventSchema.parse({ type: "complete", result: JSON.parse(batch.stdout) });
    assert.ok(baseline.type === "complete");
    assert.ok(baseline.result.frames.length > 0);
    const frames: Frame[] = [], errors: string[] = [];
    let completed = false;
    await new Promise<void>((complete, fail) => {
      const session = new Session(executable, root, samples, event => {
        if (event.type === "frame") frames.push(event.frame);
        if (event.type === "error") errors.push(event.message);
        if (event.type === "complete") completed = true;
        if (event.type === "status" && event.status === "idle") {
          clearTimeout(timer);
          complete();
        }
      });
      const timer = setTimeout(() => { session.stop(); fail(new Error(`${sample}: playback timed out`)); }, 80000);
      session.start(command);
    });
    assert.deepEqual(errors, [], sample);
    assert.equal(completed, true);
    const distinct = (values: Frame[]) => [...new Set(values.map(frame =>
      `${frame.generation}:${frame.mode}:${frame.correctedHex}`))].sort();
    assert.deepEqual(distinct(frames), distinct(baseline.result.frames), sample);
    assert.ok(frames.every(frame => frame.bch[0].valid));
    if (sample === "real-fgb.wav") {
      assert.equal(frames.length, 1);
      const frame = frames[0];
      assert.equal(frame.rawHex, "FFFE2F8E3E04844E7FDFFE32627783E0F66C");
      assert.equal(frame.correctedHex, frame.rawHex);
      assert.equal(frame.headerErrors, 0);
      assert.deepEqual(frame.bch, [{ valid: true, correctedErrors: 0 }, { valid: true, correctedErrors: 0 }]);
      assert.ok(frame.traces && frame.fgbBitStartSample !== undefined);
      assert.equal(frame.traces.phase.stride, 1);
      assert.ok(frame.fgbBitStartSample + 144 * 18 <= frame.traces.phase.values.length);
      assert.ok(frame.traces.phase.values.length <= 4400);
    }
    if (sample === "mobile-fgb-miscorrection.wav") {
      assert.equal(frames.length, 1);
      const frame = frames[0];
      assert.equal(frame.rawHex, "FFFE2FCE3000000000000DBD0E4033808363");
      assert.equal(frame.correctedHex, frame.rawHex);
      assert.equal(frame.headerErrors, 0);
      assert.deepEqual(frame.bch, [{ valid: true, correctedErrors: 0 }]);
    }
    if (sample === "mobile-fgb-early-candidate.wav") {
      assert.equal(frames.length, 1);
      assert.equal(frames[0].correctedHex, "FFFE2FCE3000000000000DBD0E4033808330");
      assert.deepEqual(frames[0].bch, [{ valid: true, correctedErrors: 3 }]);
      assert.ok(frames[0].timeSeconds > 8.3 && frames[0].timeSeconds < 8.5);
    }
    if (sample === "mobile-sgb-multiple-slips.wav" || sample === "mobile-sgb-fading-slips.wav" ||
        sample === "mobile-sgb-quarter-tracking.wav" || sample === "mobile-sgb-subsample-tracking.wav") {
      assert.equal(frames.length, 1);
      const frame = frames[0];
      assert.equal(frame.rawHex, "BFFFA18C38C95C7BF00BD8DE00000000001FFFF0FFFF7FFFEF068A6AEAFB31B");
      assert.equal(frame.correctedHex, frame.rawHex);
      assert.deepEqual(frame.bch, [{ valid: true, correctedErrors: 0 }]);
      assert.ok(frame.traces);
      const { i, q } = frame.traces;
      assert.equal(i.stride, 1);
      assert.equal(q.stride, 1);
      assert.equal(i.values.length, 150);
      assert.equal(q.values.length, 150);
      const polarity = i.values.slice(20, 25).reduce((sum, value, n) => sum + value + q.values[n + 20], 0);
      const received = i.values.slice(25).flatMap((value, n) =>
        [Number((value <= 0) === (polarity >= 0)), Number((q.values[n + 25] <= 0) === (polarity >= 0))]).join("");
      assert.equal(received, BigInt(`0x${frame.rawHex}`).toString(2).slice(-250));
      if (sample === "mobile-sgb-quarter-tracking.wav" || sample === "mobile-sgb-subsample-tracking.wav")
        assert.ok(Math.abs(frame.timeSeconds - 1.7643) < .001);
    }
  });
  assert.deepEqual(settings, originalSettings, "Profiles must not modify radio defaults");
});
