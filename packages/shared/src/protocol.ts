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

import { z } from "zod";

const finite = z.number().finite();
export const fgbFrequencyBandSchema = z.object({
  offsetHz: finite.min(-1e9).max(1e9),
  deviationHz: finite.positive().max(1e6),
});
const settingsFields = z.object({
  fgb: z.boolean(), sgb: z.boolean(), normalPrn: z.boolean(), testPrn: z.boolean(),
  fgbNormal: z.boolean().default(true), fgbSelfTest: z.boolean().default(true),
  qualityCheck: z.boolean(), showBchFailures: z.boolean(),
  fgbAlpha: finite.nonnegative(), fgbBeta: finite.nonnegative(),
  fgbZeta: finite.nonnegative(), fgbAverage: finite.min(0).max(1),
  fgbRuntimeMs: z.number().int().positive(),
  fgbMaxCandidates: z.number().int().min(1).max(20).default(10),
  fgbExcludedBands: z.array(fgbFrequencyBandSchema).max(6).default([]),
  fgbMaxErrors: z.number().int().min(0).max(3),
  fgbHeaderErrors: z.number().int().min(0).max(3),
  fgbBch2MaxErrors: z.number().int().min(0).max(2),
  fgbOverPeakDb: finite.nonnegative(),
  sgbThreshold: finite.min(0).max(512), sgbPhaseGain: finite.nonnegative(),
  sgbFrequencyGain: finite.nonnegative(), sgbFilter: finite.min(0).max(1),
  sgbFeedback: finite.nonnegative(),
  sgbMaxErrors: z.number().int().min(0).max(6),
  searchDepth: z.number().int().min(3).max(9),
  prnAlignment: z.number().int().min(0).max(2),
});
export const settingsSchema = settingsFields;
export type Settings = z.infer<typeof settingsSchema>;

const playbackProfileSchema = z.object({
  removeDc: z.boolean(), noisePrerollMs: z.number().int().min(0).max(10000),
  settings: settingsFields.pick({ fgb: true, sgb: true, fgbOverPeakDb: true, fgbAlpha: true, fgbBeta: true,
    fgbAverage: true, fgbZeta: true, fgbMaxErrors: true, fgbHeaderErrors: true, fgbBch2MaxErrors: true })
    .partial({ fgbOverPeakDb: true, fgbAlpha: true, fgbBeta: true, fgbAverage: true,
      fgbZeta: true, fgbMaxErrors: true, fgbHeaderErrors: true, fgbBch2MaxErrors: true }).strict(),
}).strict();
export const playbackProfilesSchema = z.record(z.string(), playbackProfileSchema);
export function playbackConfiguration(defaults: Settings, profile: z.infer<typeof playbackProfileSchema>) {
  return { removeDc: profile.removeDc, noisePrerollMs: profile.noisePrerollMs,
    settings: settingsSchema.parse({ ...defaults, ...profile.settings }) };
}

const trace = z.object({
  count: z.number().int().nonnegative(), stride: z.number().int().positive(),
  values: z.array(finite).max(4400),
});
export const frameSchema = z.object({
  generation: z.union([z.literal(1), z.literal(2)]),
  mode: z.enum(["normal", "self_test"]), headerErrors: z.number().int().min(0).max(9).optional(),
  fgbBitStartSample: z.number().int().nonnegative().optional(),
  timeSeconds: finite, frequencyOffsetHz: finite, beaconType: z.string().min(1),
  rawHex: z.string().regex(/^[0-9A-F]{28,63}$/),
  correctedHex: z.string().regex(/^[0-9A-F]{28,63}$/),
  correctionLimit: z.number().int().min(0).max(6).optional(),
  bch2Limit: z.number().int().min(0).max(2).optional(),
  bch: z.array(z.object({ valid: z.boolean(), correctedErrors: z.number().int().nonnegative().nullable() })).min(1).max(2),
  fields: z.array(z.object({ section: z.string(), name: z.string(), value: z.string() })).max(64).optional(),
  traces: z.object({ phase: trace, i: trace, q: trace }).optional(),
});
export type Frame = z.infer<typeof frameSchema>;

export function isUnknownCountry(value: string | undefined) {
  return value === "UNK" || /^UNK\(\d+\)/.test(value ?? "");
}

export const diagnosticsSchema = z.object({
  fgbMaxPeakDb: finite, fgbCandidates: finite, fgbMaxSyncVotes: finite,
  sgbMaxDetectionLevel: finite, sgbCandidates: finite, sgbQualityRejections: finite, sgbBchRejections: finite,
});
export type Diagnostics = z.infer<typeof diagnosticsSchema>;
export const acquisitionChannelSchema = z.object({
  channel: z.number().int().min(0).max(19), frequencyOffsetHz: finite, levelDbfs: finite,
});
export type AcquisitionChannel = z.infer<typeof acquisitionChannelSchema>;
export const playbackSpeedSchema = z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(6), z.literal(0)]);
export type PlaybackSpeed = z.infer<typeof playbackSpeedSchema>;
export const speedSchema = z.object({ type: z.literal("playbackSpeed"), speed: playbackSpeedSchema });
export const nativeEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("session"), source: z.enum(["rtl", "sample"]), sampleRateHz: finite.positive(),
    centerHz: finite, durationSeconds: finite.nonnegative().nullable(), noisePrerollMs: finite.optional(),
    startSeconds: finite.nonnegative().optional(),
    playbackSpeed: playbackSpeedSchema.optional(),
    label: z.string().optional(), startedAt: z.iso.datetime().optional() }),
  z.object({ type: z.literal("spectrum"), timeSeconds: finite, startHz: finite, binWidthHz: finite.positive(),
    displayOffsetDb: finite, fullBandwidthDbm: finite.nullable(), dbfs: z.array(finite.nullable()).length(1024) }),
  z.object({ type: z.literal("acquisition"),
    fgbCapacityRejections: z.number().int().nonnegative().default(0),
    sgbCapacityExceedances: z.number().int().nonnegative().default(0),
    channels: z.array(acquisitionChannelSchema).max(20)
    .refine(channels => new Set(channels.map(channel => channel.channel)).size === channels.length,
      "Duplicate FGB channel") }),
  z.object({ type: z.literal("frame"), frame: frameSchema }),
  z.object({ type: z.literal("fmAudio"), channel: z.number().int().min(0).max(19),
    pcm: z.string().min(4).max(1280).regex(/^[A-Za-z0-9+/]+={0,2}$/)
      .refine(text => text.length % 4 === 0 && (text.length / 4 * 3 -
        (text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0)) % 2 === 0) }),
  z.object({ type: z.literal("metrics"), samples: finite.nonnegative(), diagnostics: diagnosticsSchema,
    gainIndex: finite.optional(), clippedSamples: finite.optional(), recordingSamples: finite.nonnegative().optional() }),
  z.object({ type: z.literal("recordingLimit") }),
  z.object({ type: z.literal("complete"), result: z.object({
    diagnostics: diagnosticsSchema, frames: z.array(frameSchema), dspSamples: finite.nonnegative().optional(),
  }).passthrough() }),
]);
export const serverEventSchema = z.union([nativeEventSchema,
  speedSchema,
  z.object({ type: z.literal("recording"), file: z.string().nullable(), saved: z.string().optional() }),
  z.object({ type: z.literal("status"), status: z.enum(["idle", "starting", "running", "stopping", "retrying"]) }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type ServerEvent = z.infer<typeof serverEventSchema>;
export type SpectrumEvent = Extract<ServerEvent, { type: "spectrum" }>;

const centerFrequencyHz = z.number().int().min(100000000).max(999000000);
export const retuneSchema = z.object({ type: z.literal("retune"), centerHz: centerFrequencyHz });
export const seekSchema = z.object({ type: z.literal("seek"), seconds: finite.nonnegative() });
export const startSchema = z.object({
  type: z.literal("start"), source: z.enum(["rtl", "sample"]),
  centerHz: centerFrequencyHz,
  gainIndex: z.number().int().min(0).max(11), agc: z.boolean(),
  bus: z.number().int().min(0).max(255).optional(), address: z.number().int().min(0).max(255).optional(),
  sample: z.string().max(128).optional(),
  removeDc: z.boolean(), noisePrerollMs: z.number().int().min(0).max(10000),
  startSeconds: finite.nonnegative().optional(),
  playbackSpeed: playbackSpeedSchema.default(1),
  settings: settingsSchema,
  fgbFm: z.boolean().optional(),
}).refine(s => (s.bus === undefined) === (s.address === undefined), "Bus and address must be specified together");
export const commandSchema = z.union([startSchema, retuneSchema, seekSchema, speedSchema, z.object({ type: z.literal("stop") })]);
export type StartCommand = z.infer<typeof startSchema>;

export const infoSchema = z.object({
  settings: settingsSchema,
  devices: z.array(z.object({ vendorId: finite, productId: finite, bus: finite, address: finite })),
  samples: z.array(z.string()), status: z.enum(["idle", "starting", "running", "stopping", "retrying"]),
  sampleProfiles: playbackProfilesSchema,
});
export type Info = z.infer<typeof infoSchema>;
