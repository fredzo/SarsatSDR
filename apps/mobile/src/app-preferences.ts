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
import { settingsSchema } from "@sarsat/shared/protocol";

const defaultSample = "sgb.wav";

export function formatDecoderNumber(value: number) {
  if (!Number.isFinite(value)) throw new RangeError("Invalid decoder number");
  const nativeValue = Math.fround(value);
  if (Number.isInteger(value) || !Number.isFinite(nativeValue) || nativeValue === 0) return String(value);
  // Use the shortest decimal that preserves the decoder's float32 value.
  for (let digits = 1; digits <= 9; digits++) {
    const rounded = Number(value.toPrecision(digits));
    if (Math.fround(rounded) === nativeValue) return String(rounded);
  }
  return String(value);
}

export const appPreferencesSchema = z.object({
  settings: settingsSchema.nullable().default(null),
  center: z.number().finite().min(100).max(999).default(406.05),
  gain: z.number().int().min(0).max(11).default(8),
  agc: z.boolean().default(true),
  sample: z.string().max(128).default(defaultSample),
  useSampleProfile: z.boolean().default(true),
  removeDc: z.boolean().default(false),
  preroll: z.number().int().min(0).max(10000).default(0),
  base: z.number().min(0).max(100).default(27),
  range: z.number().min(0).max(100).default(11),
  fftAutomatic: z.boolean().default(true),
  waterfallAutomatic: z.boolean().default(true),
  calibrationDb: z.number().finite().default(0),
  average: z.number().min(.01).max(.99).default(.5),
  waterfallSpeed: z.number().min(.25).max(4).default(1),
});

export const storedAppPreferencesSchema = appPreferencesSchema.transform(preferences =>
  preferences.sample.startsWith("file/") ? { ...preferences, sample: defaultSample } : preferences);
