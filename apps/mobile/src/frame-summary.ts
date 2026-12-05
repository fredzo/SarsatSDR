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

import { beaconLocator, beaconPosition } from "@sarsat/shared/beacon-position";
import { isUnknownCountry, type Frame } from "@sarsat/shared/protocol";

export const frameTableHeaders = ["Received", "Gen.", "Type", "Mode", "MHz", "Country", "Locator", "BCH"] as const;
export const frameTableFontSize = 11;
export const frameBadgeFontSize = 10;

export function frameTableLayout(rows: { values: string[]; bch: string[]; countryUnknown?: boolean }[], glyphWidth: number, availableWidth: number, showLocator = true) {
  const headers = frameTableHeaders.filter(header => showLocator || header !== "Locator");
  const contentWidths = headers.map(header => {
    const n = frameTableHeaders.indexOf(header);
    const values = n === 7 ? rows.flatMap(row => row.bch) : rows.map(row => row.values[n]);
    const length = Math.max(0, ...values.map(value => value.length));
    const badge = n === 3 || n === 7;
    const valueWidth = badge && length ? length * glyphWidth * frameBadgeFontSize / frameTableFontSize + 12 : length * glyphWidth;
    const countryBadgeWidth = n === 5 ? Math.max(0, ...rows.filter(row => row.countryUnknown)
      .map(row => row.values[n].length * glyphWidth * frameBadgeFontSize / frameTableFontSize + 12)) : 0;
    return Math.ceil(Math.max(header.length * glyphWidth, valueWidth, countryBadgeWidth, n === 3 ? 16 : 0));
  });
  const contentWidth = contentWidths.reduce((sum, width) => sum + width, 0);
  const padding = Math.max(1, Math.min(9, Math.floor((availableWidth - contentWidth) / (2 * contentWidths.length))));
  return { headers, widths: contentWidths.map(width => width + 2 * padding), padding };
}

export function countryStatus(value: string | undefined) {
  const match = value?.match(/^([A-Z]{3})\(\d+\)/);
  return { short: match?.[0] ?? value ?? "—", unknown: isUnknownCountry(value) };
}

export function receivedTime(received: string) {
  const date = new Date(received);
  if (!Number.isFinite(date.getTime())) throw new RangeError(`Invalid reception timestamp: ${received}`);
  return `${date.toLocaleDateString("en-GB")} ${date.toLocaleTimeString("en-GB", { hour12: false })}.${String(date.getMilliseconds()).padStart(3, "0")}`;
}

export function headerStatus(frame: Frame, compact = false) {
  if (frame.generation !== 1 || !frame.headerErrors) return null;
  const description = `HEADER ${frame.headerErrors} bit${frame.headerErrors > 1 ? "s" : ""} mismatch`;
  return { text: compact ? `H${frame.headerErrors}` : description, accessibilityLabel: description, tone: "corrected" } as const;
}

export function signalBitStatus(frame: Frame, index: number): "corrected" | "valid" | "invalid" | undefined {
  if (index < (frame.generation === 1 ? 0 : 2) || index >= frame.rawHex.length * 4) return undefined;
  const digit = Math.floor(index / 4), mask = 1 << (3 - index % 4);
  // Accepted FGB header mismatches are not rewritten in correctedHex.
  const corrected = frame.generation === 1 && index < 24
    ? (frame.mode === "self_test" ? "FFFED0" : "FFFE2F")[digit] : frame.correctedHex[digit];
  if ((parseInt(frame.rawHex[digit], 16) ^ parseInt(corrected, 16)) & mask) return "corrected";
  const n = frame.generation === 2 ? index >= 204 ? 0 : -1
    : index >= 85 && index < 106 ? 0 : index >= 132 && index < 144 && frame.bch.length === 2 ? 1 : -1;
  if (n < 0) return undefined;
  const bch = frame.bch[n];
  if (bch.correctedErrors !== null && bch.correctedErrors > 0) return undefined;
  return bch.valid ? "valid" : "invalid";
}

export function formatFieldFrequencies(value: string) {
  return value.replace(/\b(\d+(?:\.\d+)?)\s*(GHz|MHz|kHz|Hz)\b/g,
    (_, frequency: string, unit: string) => `${Number(frequency).toFixed(3)} ${unit}`);
}

export function frameDetailType(value: string) {
  return value === "SYSTM" ? "System Beacon" : value;
}

function dms(value: number, positive: string, negative: string) {
  const tenths = Math.round(Math.abs(value) * 36000);
  const degrees = Math.floor(tenths / 36000);
  const minutes = Math.floor(tenths % 36000 / 600);
  const seconds = (tenths % 600 / 10).toFixed(1).padStart(4, "0");
  return `${degrees}°${String(minutes).padStart(2, "0")}'${seconds}"${value < 0 || Object.is(value, -0) ? negative : positive}`;
}

export function frameSummary(frame: Frame) {
  const field = (name: string, section?: string) =>
    frame.fields?.find(item => item.name === name && (!section || item.section === section))?.value;
  const position = beaconPosition(frame);
  const info = frame.generation === 1
    ? [field("Protocol"), field("Protocol Description"), field("Additional Data")]
    : [frameDetailType(field("Type", "Identification") ?? frame.beaconType), field("Vessel ID", "Identification")];
  const emergency = frame.generation === 1
    ? [field("Emergency", "Emergency"), field("Emergency Mode", "Emergency")]
    : [field("Triggering Event", "Rotating Field 1")];
  const displayed: Record<string, string[]> = {
    Identification: ["Frame Mode", "Protocol", "Protocol Description", "Additional Data", "Country",
      "Hex ID", "23 Hex ID", "Serial Number", ...(frame.generation === 2 ? ["Type", "Vessel ID"] : [])],
    Location: ["Latitude", "Longitude", "Position"],
    "Encoded GNSS Location": ["Latitude", "Longitude", "Position"],
    Emergency: ["Emergency", "Emergency Mode"],
    Devices: ["Main Locating Device", "Auxiliary Locating Device"],
    Status: frame.generation === 2 ? ["Homing Device"] : [],
    "Rotating Field 1": frame.generation === 2 ? ["Triggering Event"] : [],
  };
  return {
    info: info.filter((value): value is string => !!value),
    country: field("Country"),
    position: position && {
      locator: beaconLocator(frame),
      dms: `${dms(position.lat, "N", "S")}, ${dms(position.lon, "E", "W")}`,
      decimal: `${position.lat.toFixed(6)}, ${position.lon.toFixed(6)}`,
    },
    positionStatus: field("Position"),
    emergency: emergency.filter((value): value is string => !!value),
    hexId: field(frame.generation === 1 ? "Hex ID" : "23 Hex ID"),
    serial: field("Serial Number"),
    mainDevice: field("Main Locating Device"),
    auxDevice: field("Auxiliary Locating Device"),
    homingDevice: frame.generation === 2 ? field("Homing Device", "Status") : undefined,
    extraFields: frame.fields?.filter(item => !displayed[item.section]?.includes(item.name)) ?? [],
  };
}

export function fitExtraFields(heights: (number | undefined)[], available: [number, number], gap: number) {
  const remaining = [...available];
  const columns: [number[], number[]] = [[], []];
  heights.forEach((height, index) => {
    if (height === undefined) return;
    const column = remaining[0] >= remaining[1] ? 0 : 1;
    if (height + gap <= remaining[column]) {
      columns[column].push(index);
      remaining[column] -= height + gap;
    }
  });
  return columns;
}
