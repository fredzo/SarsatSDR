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

import * as DocumentPicker from "expo-document-picker";
import { AppState } from "react-native";
import { infoSchema, playbackProfilesSchema, retuneSchema, seekSchema, settingsSchema, speedSchema, startSchema } from "@sarsat/shared/protocol";
import { SessionCore, type EngineHandlers } from "@sarsat/shared/session-core";
import SarsatNative from "../modules/sarsat-native";
import type { Transport, TransportHandlers } from "./transport-types";

export function createTransport(handlers: TransportHandlers): Transport {
  const embedded = SarsatNative.listSamples();
  const picked = new Map<string, string>();
  const preparing = new Map<string, Promise<string>>();
  const samples = () => [...embedded, ...picked.keys()];
  const samplePath = (sample: string) => {
    const uri = picked.get(sample);
    if (uri) return Promise.resolve(uri);
    let task = preparing.get(sample);
    if (!task) {
      task = SarsatNative.prepareSample(sample).finally(() => preparing.delete(sample));
      preparing.set(sample, task);
    }
    return task;
  };
  let current: EngineHandlers | null = null;
  let preparingStart = 0;
  let pendingStart = false;
  let recordingLimitReached = false;
  let sessionCleanup = Promise.resolve();
  const finishSession = () => {
    sessionCleanup = sessionCleanup.then(() => SarsatNative.finishSession()).catch((error: Error) => {
      handlers.event({ type: "error", message: `Could not finalize acquisition: ${error.message}` });
    });
  };
  const subscriptions = [
    SarsatNative.addListener("onLine", ({ stream, line }) => {
      if (stream === 1) current?.line(line); else current?.stderr(line + "\n");
    }),
    SarsatNative.addListener("onExit", ({ code }) => { const done = current; current = null; done?.close(code); }),
    SarsatNative.addListener("onRecording", event => {
      handlers.event({ type: "recording", ...event,
        saved: event.saved && recordingLimitReached
          ? `${event.saved} · WAV size limit reached; reception continues.` : event.saved });
      if (!event.file) recordingLimitReached = false;
    }),
  ];
  const core = new SessionCore((args, engine) => {
    current = engine;
    let stopped = false;
    sessionCleanup.then(() => {
      if (stopped) { if (current === engine) current = null; engine.close(0); }
      else return SarsatNative.start(args);
    }).catch((error: Error) => { if (current === engine) current = null; engine.error(error); engine.close(1); });
    return { stop: () => { stopped = true; SarsatNative.stop(); }, kill: () => SarsatNative.stop(),
      setPlaybackSpeed: speed => SarsatNative.setPlaybackSpeed(speed) };
  }, samples, sample => picked.get(sample) ?? `${SarsatNative.samplesDirectory()}/${sample}`, event => {
    if (event.type === "status" && event.status === "idle") finishSession();
    if (event.type !== "recordingLimit") return handlers.event(event);
    recordingLimitReached = true;
    SarsatNative.stopRecording().catch((error: Error) => {
      recordingLimitReached = false;
      handlers.event({ type: "error", message: `Could not publish the size-limited capture: ${error.message}` });
    });
  });
  setTimeout(() => handlers.connection(true), 0);
  return {
    label: "Embedded native engine · Android",
    startRecording: () => SarsatNative.startRecording(),
    stopRecording: () => SarsatNative.stopRecording(),
    async info() {
      const settings = settingsSchema.parse(JSON.parse(await SarsatNative.settings()));
      return infoSchema.parse({ settings, devices: SarsatNative.devices(), samples: samples(), status: core.status,
        sampleProfiles: playbackProfilesSchema.parse(JSON.parse(SarsatNative.readAsset("playback-profiles.json"))) });
    },
    async captureDuration(sample) {
      if (!samples().includes(sample)) throw new Error("Unknown capture");
      const path = await samplePath(sample);
      return SarsatNative.wavDuration(path);
    },
    watchDevices(listener) {
      let previous: string | undefined;
      let lastError: string | undefined;
      const scan = () => {
        try {
          const devices = SarsatNative.devices();
          const key = devices.map(d => `${d.bus}:${d.address}:${d.vendorId}:${d.productId}`).sort().join(",");
          lastError = undefined;
          if (key === previous) return;
          previous = key;
          listener(devices);
        } catch (reason) {
          const message = `Could not enumerate USB devices: ${String(reason)}`;
          if (message !== lastError) handlers.event({ type: "error", message });
          lastError = message;
        }
      };
      scan();
      const timer = setInterval(() => { if (AppState.currentState === "active") scan(); }, 1000);
      const appState = AppState.addEventListener("change", state => { if (state === "active") scan(); });
      return () => { clearInterval(timer); appState.remove(); };
    },
    send(command) {
      try {
        if (command.type === "stop") {
          if (pendingStart) {
            pendingStart = false;
            preparingStart++;
            handlers.event({ type: "status", status: "idle" });
            return;
          }
          return core.stop();
        }
        if (command.type === "retune") return core.retune(retuneSchema.parse(command).centerHz);
        if (command.type === "seek") return core.seek(seekSchema.parse(command).seconds);
        if (command.type === "playbackSpeed") return core.setPlaybackSpeed(speedSchema.parse(command).speed);
        const start = startSchema.parse(command);
        if (start.source === "sample" && start.sample && !picked.has(start.sample)) {
          const generation = ++preparingStart;
          pendingStart = true;
          handlers.event({ type: "status", status: "starting" });
          samplePath(start.sample).then(() => {
            if (generation !== preparingStart) return;
            pendingStart = false;
            core.start(start);
          }).catch((error: Error) => {
            if (generation !== preparingStart) return;
            pendingStart = false;
            handlers.event({ type: "error", message: error.message });
            handlers.event({ type: "status", status: "idle" });
          });
        } else core.start(start);
      } catch (error) { handlers.event({ type: "error", message: error instanceof Error ? error.message : String(error) }); }
    },
    close() {
      preparingStart++; pendingStart = false;
      core.stop(); finishSession();
      subscriptions.forEach(subscription => subscription.remove());
    },
    async pickFile() {
      const result = await DocumentPicker.getDocumentAsync({ type: ["audio/wav", "audio/x-wav", "audio/*"], copyToCacheDirectory: false });
      if (result.canceled || !result.assets[0]) return null;
      const asset = result.assets[0];
      const name = `file/${asset.name}`.slice(0, 128);
      const path = asset.uri.startsWith("file://") ? decodeURIComponent(asset.uri.slice(7)) : asset.uri;
      picked.set(name, path);
      return name;
    },
  };
}
