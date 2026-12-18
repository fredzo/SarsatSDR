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

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, Easing, FlatList, Keyboard, KeyboardAvoidingView, Linking, Modal, PanResponder, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, useWindowDimensions, View, type StyleProp,
  type TextStyle, type ViewStyle } from "react-native";
import { Picker } from "@react-native-picker/picker";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Slider from "@react-native-community/slider";
import * as Clipboard from "expo-clipboard";
import Svg, { G, Path, Polyline, Rect, SvgXml, Text as SvgText } from "react-native-svg";
import qrcode from "qrcode-generator";
import { Activity, ChevronLeft, ChevronRight, Download, Eraser, FileAudio, FileSearch, FileText, FlaskConical, FolderClock, FolderOpen, Globe, MapPin,
  Navigation, Play, FastForward, BoomBox, Radio, RadioTower, RefreshCw, Settings as SettingsIcon, Square, Usb, type LucideIcon,
  ArrowBigRight,
  ArrowBigLeft, Circle, CircleHelp, Coffee, Copy, ExternalLink, Minus, Pencil, Plus, ScrollText, Share2, Trash2, X } from "lucide-react-native";
import { startSchema, playbackConfiguration, type Frame, type Info, type Settings, type SpectrumEvent,
  type Diagnostics, type AcquisitionChannel, type PlaybackSpeed, type ServerEvent } from "@sarsat/shared/protocol";
import { beaconLocator, beaconPosition, geoUrl, googleMapsUrl, wazeUrl } from "@sarsat/shared/beacon-position";
import { DecoderCapacityIndicators, fftMaxDb, waterfallRows } from "@sarsat/shared/spectrum-display";
import { Spectrum } from "./Spectrum";
import { BeaconMap } from "./BeaconMap";
import { createTransport } from "./transport";
import { countryStatus, fitExtraFields, formatFieldFrequencies, frameBadgeFontSize, frameDetailType, frameSummary,
  frameTableFontSize, frameTableLayout, headerStatus, receivedTime, signalBitStatus } from "./frame-summary";
import type { Transport } from "./transport-types";
import { AcquisitionSpinner, type CountdownStart } from "./AcquisitionSpinner";
import { frameNotification, isFrameFiltered, startsFgbCountdown, receptionPreferencesSchema, type ReceptionPreferences } from "./reception-preferences";
import { useReceptionPreferences, useStoredPreferences } from "./use-reception-preferences";
import { appPreferencesSchema, formatDecoderNumber, storedAppPreferencesSchema } from "./app-preferences";
import { useReceptionAudio } from "./use-reception-audio";
import { createFmAudio } from "./fm-audio";
import { OfficialDecoder } from "./OfficialDecoder";
import { FrameSessions, formatSessionDate, localSessionDate, sessionExport, type Entry, type FrameSession, type SessionSummary } from "./frame-sessions";
import { createSessionStorage, saveJson } from "./session-storage";
import { nextPlaybackSpeed, playbackProgress, playbackSpeedLabel, playbackStart, sourceTimestamp } from "./playback-progress";
import appConfig from "../app.json";

qrcode.stringToBytes = value => Array.from(
  encodeURIComponent(value).replace(/%([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))),
  byte => byte.charCodeAt(0));

type Action = { label: string; icon: LucideIcon; run: () => void; kind?: "stop" };
function AboutPopup({ close, onError }: { close: () => void; onError: (message: string) => void }) {
  function open(url: string) {
    void Linking.openURL(url).catch(reason => onError(`Could not open link: ${String(reason)}`));
  }
  return <Modal transparent animationType="fade" onRequestClose={close}>
    <View style={s.popupBackdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />
      <View style={[s.popup, { width: 650, maxHeight: "85%" }]} accessibilityViewIsModal>
        <View style={s.popupHeader}>
          <Text style={[s.h3, { marginBottom: 0 }]}>About SarsatSDR</Text>
          <Button iconOnly title="Close about" icon={X} onPress={close} />
        </View>
        <ScrollView style={{ flexShrink: 1 }}>
          <Text style={s.p}>Developed by Frédéric BORRY - F4JRX and Copilot.</Text>
          <Text style={s.p}>SarsatSDR receives and decodes first- and second-generation COSPAS-SARSAT beacon messages using RTL-SDR receivers or I/Q WAV recordings.</Text>
          <Text style={s.p}>SarsatSDR is free to use and licensed under the GNU General Public License, version 3 or later (GPL-3.0-or-later). The full license governs its use. Third-party components retain their own licenses.</Text>
          <Text style={s.p}>The application is provided "AS IS", without any warranty, including merchantability, fitness for a particular purpose, or the accuracy, completeness, or availability of decoded information. To the extent permitted by applicable law, the authors and contributors accept no liability for any loss, damage, or other consequences arising from its use.</Text>
          <Text style={s.p}>This is not a certified distress-alerting or search-and-rescue system. Do not rely on it for emergency or safety-critical decisions, or as a replacement for official COSPAS-SARSAT services. You are responsible for complying with applicable radio and privacy laws.</Text>
        </ScrollView>
        <Button title="Detailed documentation" icon={ExternalLink}
          onPress={() => open("https://github.com/fredzo/SarsatSDR/blob/main/docs/README.md")} />
        <Button title="Full license" icon={ExternalLink}
          onPress={() => open("https://github.com/fredzo/SarsatSDR/blob/main/LICENSE")} />
      </View>
    </View>
  </Modal>;
}
function useErrorLog() {
  const [error, setErrorState] = useState("");
  const [errorLogs, setErrorLogs] = useState<{ time: string; message: string }[]>([]);
  const [logsOpen, setLogsOpen] = useState(false);
  const errorAudio = useRef<((sound: "error", volume: number) => void) | null>(null);
  const errorAudioSettings = useRef({ enabled: true, volume: 1 });
  const retryMessage = useRef<string | null>(null);
  const logs = useRef<Promise<{ time: string; message: string }[]> | null>(null);
  const loadLogs = useCallback(() => {
    if (!logs.current) logs.current = AsyncStorage.getItem("sarsat.error-logs").then(value => {
      if (value === null) return [];
      const entries: unknown = JSON.parse(value);
      if (!Array.isArray(entries) || !entries.every(item => item && typeof item.time === "string" && typeof item.message === "string"))
        throw new Error("Invalid error log data");
      return entries as { time: string; message: string }[];
    });
    return logs.current;
  }, []);
  const reportError = useCallback((message: string, sound: boolean) => {
    setErrorState(message);
    if (!message) return;
    retryMessage.current = null;
    const entry = { time: new Date().toISOString(), message };
    const next = loadLogs().then(async previous => {
      const updated = [...previous, entry].slice(-500);
      await AsyncStorage.setItem("sarsat.error-logs", JSON.stringify(updated));
      setErrorLogs(updated);
      return updated;
    });
    logs.current = next;
    void next.catch(reason => {
      console.error("Could not save error log:", reason);
      setErrorState(`Could not save error log: ${String(reason)}\n${message}`);
      if (logs.current === next) logs.current = null;
    });
    if (sound && errorAudioSettings.current.enabled)
      errorAudio.current?.("error", errorAudioSettings.current.volume);
  }, [loadLogs]);
  const setError = useCallback((message: string) => reportError(message, true), [reportError]);
  const setAudioError = useCallback((message: string) => reportError(message, false), [reportError]);
  return { error, setErrorState, errorLogs, setErrorLogs, logsOpen, setLogsOpen,
    errorAudio, errorAudioSettings, retryMessage, loadLogs, setError, setAudioError };
}
function QrCode({ value, size }: { value: string; size: number }) {
  const xml = useMemo(() => {
    const code = qrcode(0, "M");
    code.addData(value);
    code.make();
    return code.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
  }, [value]);
  return <View accessibilityRole="image" accessibilityLabel={`QR code: ${value}`}>
    <SvgXml xml={xml} width={size} height={size} />
  </View>;
}
function ActionPopup({ title, actions, close, qrValues }: {
  title: string; actions: Action[]; close: () => void; qrValues?: string[];
}) {
  const [qrIndex, setQrIndex] = useState(0);
  const { width } = useWindowDimensions();
  const qrSize = Math.min(180, width * .32);
  return <Modal transparent animationType="fade" onRequestClose={close}>
    <View style={s.popupBackdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />
      <View style={[s.popup, qrValues && { width: qrValues.length > 1 ? 600 : 380 }]} accessibilityViewIsModal>
        <View style={s.popupHeader}><Text style={s.h3}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close popup" onPress={close} hitSlop={8}>
            <X size={20} color="#fff" />
          </Pressable>
        </View>
        <View style={qrValues && [s.qrPopupContent, qrValues.length > 1 && { gap: 4 }]}>
          <View style={[{ gap: 8 }, qrValues && { flex: 1, minWidth: 0 }]}>
            {actions.map(({ label, icon, run, kind }, index) => <View key={label} style={s.qrActionRow}>
              <Button title={label} icon={icon} kind={kind} style={{ flex: 1 }}
                onPress={() => { close(); run(); }} />
              {qrValues && qrValues.length > 1 && <Pressable accessibilityRole="radio"
                accessibilityLabel={`QR code: ${label}`} aria-checked={qrIndex === index}
                onPress={() => setQrIndex(index)} style={s.qrRadio}>
                <View style={[s.box, { borderRadius: 10, alignItems: "center", justifyContent: "center" }]}>
                  {qrIndex === index && <View style={s.qrRadioDot} />}
                </View>
              </Pressable>}
            </View>)}
          </View>
          {qrValues && <QrCode value={qrValues[qrIndex]} size={qrSize} />}
        </View>
      </View>
    </View>
  </Modal>;
}
async function copyText(value: string) {
  if (!await Clipboard.setStringAsync(value)) throw new Error("Could not copy to the clipboard");
}
async function shareContent(value: string, url = false) {
  if (Platform.OS !== "web") { await Share.share({ message: value }); return; }
  if (!navigator.share) throw new Error("Sharing is unavailable in this browser. Use Copy instead.");
  await navigator.share(url ? { url: value } : { text: value });
}
const frameMhz = (entry: Entry) => ((entry.centerHz + entry.frame.frequencyOffsetHz) / 1e6).toFixed(3);
const modeLabel = (mode: Frame["mode"]) => mode === "self_test" ? "Self-test" : "Normal";
function ModeIcon({ mode }: { mode: Frame["mode"] }) {
  const Icon = mode === "self_test" ? FlaskConical : Radio;
  return <View accessibilityRole="image" accessibilityLabel={modeLabel(mode)}>
    <Icon size={16} color={mode === "self_test" ? "#C084FC" : "#60A5FA"} />
  </View>;
}
const tabs = ["Detection", "Frames", "Map", "Detail", "Signal", "Receiver", "Player", "Settings"] as const;
type Tab = typeof tabs[number];
const tabIcons: Record<Tab, LucideIcon> = { Detection: RadioTower, Frames: FileText, Map: MapPin,
  Detail: FileSearch, Signal: Activity, Receiver: BoomBox, Player: FileAudio, Settings: SettingsIcon };
const numericSettings: { key: keyof Pick<Settings, "fgbAlpha" | "fgbBeta" | "fgbOverPeakDb" |
  "fgbZeta" | "fgbAverage" | "fgbRuntimeMs" | "fgbMaxCandidates" | "fgbMaxErrors" | "fgbBch2MaxErrors" | "fgbHeaderErrors" | "sgbThreshold" | "sgbPhaseGain" |
  "sgbFrequencyGain" | "sgbFilter" | "sgbFeedback" | "sgbMaxErrors" | "searchDepth">;
  label: string; min?: number; max?: number }[] = [
  { key: "fgbOverPeakDb", label: "FGB OverPeak · dB" },
  { key: "fgbAverage", label: "FGB Detection Average", max: 1 },
  { key: "fgbRuntimeMs", label: "FGB RunTime · ms", min: 1 },
  { key: "fgbAlpha", label: "FGB PLL Alpha" },
  { key: "fgbBeta", label: "FGB PLL Beta" },
  { key: "fgbZeta", label: "FGB PLL Zeta" },
  { key: "fgbMaxErrors", label: "FGB BCH-1 max corrections", max: 3 },
  { key: "fgbBch2MaxErrors", label: "FGB BCH-2 max corrections", max: 2 },
  { key: "fgbHeaderErrors", label: "FGB header max corrections", max: 3 },
  { key: "fgbMaxCandidates", label: "FGB max candidates · 1–20", min: 1, max: 20 },
  { key: "sgbThreshold", label: "SGB Detection", max: 512 },
  { key: "sgbPhaseGain", label: "SGB PLL Alpha" },
  { key: "sgbFrequencyGain", label: "SGB PLL Beta" },
  { key: "sgbFilter", label: "SGB PLL TC", max: 1 },
  { key: "sgbFeedback", label: "SGB PLL FB" },
  { key: "searchDepth", label: "SGB Search Depth", min: 3, max: 9 },
  { key: "sgbMaxErrors", label: "SGB BCH max corrections", max: 6 },
];

function Button({ title, onPress, disabled, kind, icon: Icon, backgroundColor, iconOnly, style }: { title: string; onPress: () => void; disabled?: boolean;
  iconOnly?: boolean;
  kind?: "primary" | "stop"; icon?: LucideIcon; backgroundColor?: string; style?: StyleProp<ViewStyle> }) {
  const color = kind === "stop" ? "#ff8484" : "#ffffff";
  return <Pressable accessibilityRole="button" accessibilityLabel={title}
    accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.button, kind === "primary" && s.primary,
      iconOnly && s.iconButton, style, backgroundColor ? { backgroundColor, borderColor: backgroundColor } : undefined,
      pressed && { opacity: .7 }, disabled && { opacity: .45 }]}>
    {Icon && <Icon size={iconOnly ? 26 : 20} color={color} />}
    {!iconOnly && <Text style={[s.buttonText, { color }, kind === "primary" && { fontWeight: "600" }]}>{title}</Text>}
  </Pressable>;
}
function PlayerTimestamp({ seconds, recording, prerollMs }: { seconds: number; recording: boolean; prerollMs: number }) {
  const preroll = prerollMs > 0;
  if (preroll) seconds = -prerollMs / 1000;
  const time = sourceTimestamp(seconds);
  const digits = [
    ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
    ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
    ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  ];
  let x = time.startsWith("-") ? 0 : 18;
  const glyphs = Array.from(time, (char, n) => {
    const position = x;
    x += char === ":" || char === "." ? 6 : 18;
    const rows = char === ":" ? ["0", "0", "1", "0", "1", "0", "0"]
      : char === "." ? ["0", "0", "0", "0", "0", "0", "1"]
      : char === "-" ? ["00000", "00000", "00000", "11111", "00000", "00000", "00000"] : digits[Number(char)];
    const dots = rows.map((row, y) => Array.from(row, (pixel, column) =>
      pixel === "1" ? `M${column * 3} ${y * 3}h2v2h-2Z` : "").join("")).join("");
    return <G key={n} x={position}>
      <Path d={dots} fill={preroll ? "#ffdd66" : "#3fe6e6"} />
    </G>;
  });
  return <View style={{ padding: 4, backgroundColor: "#001010", borderWidth: 1, borderColor: "#003333", borderRadius: 5 }}
    accessible accessibilityLabel={`${preroll ? "Preroll" : recording ? "Recording" : "Playback"} timestamp ${time}`}>
    <Svg width="100%" height={28} viewBox={`0 0 ${x} 21`}>{glyphs}</Svg>
  </View>;
}

function RecordingProgress({ miniature = false }: { miniature?: boolean }) {
  const movement = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!width) return;
    const animation = Animated.loop(Animated.timing(movement, {
      toValue: 1, duration: 1500, easing: Easing.linear, useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    }));
    animation.start();
    return () => { animation.stop(); movement.setValue(0); };
  }, [width, movement]);
  return <View accessibilityLabel="I/Q recording in progress" accessibilityRole="progressbar"
    style={[s.progress, { marginTop: 0, backgroundColor: "#4a1616" }, miniature ? { width: 42, height: 3 } : s.fill]}
    onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    <Animated.View style={[s.progressBar, { backgroundColor: "#ff4444", width: width / 4,
      transform: [{ translateX: movement.interpolate({ inputRange: [0, 1], outputRange: [-width / 4, width] }) }] }]} />
  </View>;
}
function CaptureProgress({ current, duration, recording, seekable, preview, onPreview, onSeek }: {
  current: number; duration: number | null; recording: boolean; seekable: boolean; onSeek: (seconds: number) => void;
  preview: number | null; onPreview: (seconds: number | null) => void;
}) {
  useEffect(() => () => onPreview(null), [onPreview]);
  const shown = preview ?? current;
  return <View style={[s.row, { flexWrap: "nowrap", gap: 8, marginTop: 10 }]}>
    <Text style={s.progressTime} numberOfLines={1} accessibilityLabel={`Current source time ${sourceTimestamp(shown, "minutes")}`}>
      {sourceTimestamp(shown, "minutes")}</Text>
    {duration !== null && !recording ? <Slider accessibilityLabel="Capture position"
      style={[s.fill, { height: 32 }]} minimumValue={0} maximumValue={Math.max(duration, .001)}
      value={Math.min(duration, shown)} disabled={!seekable || duration === 0}
      minimumTrackTintColor="#3fe6e6" maximumTrackTintColor="#244444" thumbTintColor="#3fe6e6"
      onSlidingStart={onPreview} onValueChange={onPreview}
      onSlidingComplete={value => { onPreview(null); onSeek(Math.min(duration, Math.max(0, value))); }} />
      : recording ? <RecordingProgress /> : <View accessibilityLabel="Capture progress" accessibilityRole="progressbar"
          style={[s.progress, s.fill, { marginTop: 0 }]} />}
    <Text style={[s.progressTime, { textAlign: "right" }]} numberOfLines={1}
      accessibilityLabel={duration === null ? "Capture duration unknown" : `End source time ${sourceTimestamp(duration, "minutes")}`}>
      {duration === null ? "--:--" : sourceTimestamp(duration, "minutes")}</Text>
  </View>;
}
function Check({ label, value, onChange, disabled, compact, accessibilityLabel }: { label: ReactNode; value: boolean; onChange: (value: boolean) => void; disabled?: boolean; compact?: boolean; accessibilityLabel?: string }) {
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={accessibilityLabel} accessibilityState={{ checked: value, disabled }} disabled={disabled}
    onPress={() => onChange(!value)} style={[s.check, compact && { minHeight: 20 }, disabled && { opacity: .5 }]}>
    <View style={[s.box, value && s.boxOn]}>{value && <Text style={s.tick}>✓</Text>}</View>
    {typeof label === "string" ? <Text style={s.small}>{label}</Text> : label}
  </Pressable>;
}
function NumberField({ label, value, onChange, disabled, style, big, onFocus, min, max, formatValue = String }: { label: string; value: number | string | undefined;
  onChange: (value: number) => void; disabled?: boolean; style?: StyleProp<ViewStyle>; big?: boolean; onFocus?: () => void;
  min?: number; max?: number; formatValue?: (value: number) => string }) {
  const display = value === undefined ? "" : typeof value === "number" ? formatValue(value) : value;
  const [text, setText] = useState(display);
  useEffect(() => { if (Number(text) !== Number(value)) setText(display); }, [value, formatValue]);
  return <View style={[s.field, style]}><Text style={s.label}>{label}</Text>
    <TextInput accessibilityLabel={label} editable={!disabled} keyboardType="numeric" value={text} onFocus={onFocus}
      style={[s.input, big && s.bigInput, disabled && { opacity: .5 }]}
      onBlur={() => setText(display)}
      onChangeText={next => {
        const n = Number(next.replace(",", "."));
        if (next === "" || !Number.isFinite(n)) { setText(next); return; }
        const bounded = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
        setText(bounded === n ? next : formatValue(bounded));
        onChange(bounded);
      }} /></View>;
}
function Select({ label, value, onChange, items, disabled, narrow = false }: { label: string; value: string; onChange: (value: string) => void;
  items: { label: string; value: string }[]; disabled?: boolean; narrow?: boolean }) {
  return <View style={s.field}><Text style={s.label}>{label}</Text>
    <View style={s.picker}><Picker accessibilityLabel={label} enabled={!disabled} selectedValue={value} onValueChange={next => onChange(String(next))}
      dropdownIconColor="#00ffff" style={{ ...(narrow ? { width: "100%" as const } : { minWidth: 220 }), color: "#ffffff", backgroundColor: "#001a1a" }}>
      {items.map(item => <Picker.Item key={item.value} label={item.label} value={item.value} color="#ffffff" style={{ backgroundColor: "#001a1a" }} />)}</Picker></View></View>;
}
function Range({ label, value, min, max, step, onChange, digits = 0, disabled, stacked = false }: { label: string; value: number; min: number; max: number;
  step: number; onChange: (value: number) => void; digits?: number; disabled?: boolean; stacked?: boolean }) {
  return <View style={[s.range, stacked && { flexDirection: "column", alignItems: "stretch", gap: 0 }, disabled && { opacity: .5 }]}>
    <Text style={s.small}>{label}</Text><View style={s.row}>
    <Slider accessibilityLabel={label} style={stacked ? { flex: 1, height: 32 } : { width: 160, height: 36 }} minimumValue={min} maximumValue={max} step={step} value={value}
      disabled={disabled} onValueChange={onChange} minimumTrackTintColor="#00ffff" maximumTrackTintColor="#335555" thumbTintColor="#3fe6e6" />
    <Text style={[s.small, s.mono]}>{value.toFixed(digits)}</Text></View></View>;
}
function CenterFrequency({ value, disabled, onChange }: {
  value: number; disabled: boolean; onChange: (value: number) => void;
}) {
  const [text, setText] = useState(value.toFixed(3));
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [validation, setValidation] = useState("");
  useEffect(() => setText(value.toFixed(3)), [value]);
  function apply() {
    const mhz = Number(text.replace(",", "."));
    if (!text.trim() || !Number.isFinite(mhz) || mhz < 100 || mhz > 999) {
      setValidation("Center frequency must be between 100 and 999 MHz."); return;
    }
    setValidation("");
    setText(mhz.toFixed(3));
    if (mhz !== value) onChange(Math.round(mhz * 1e6) / 1e6);
  }
  return <View style={s.field}>
    <Text style={s.label}>Center · MHz</Text>
    <View style={s.row}><TextInput ref={input} accessibilityLabel="Center · MHz" keyboardType="decimal-pad" editable={!disabled}
      style={[s.input, s.mono, { flex: 1, minWidth: 0, fontSize: 20 }]} value={text}
      onFocus={() => setValidation("")} onChangeText={setText} onBlur={apply} onSubmitEditing={() => input.current?.blur()} />
      <Button iconOnly title="Edit center frequency" icon={Pencil} disabled={disabled}
        onPress={() => input.current?.focus()} />
    </View>
    {!!validation && <Text accessibilityRole="alert" style={s.errorText}>{validation}</Text>}
  </View>;
}
function Badge({ text, tone, accessibilityLabel }: { text: string; tone: "valid" | "invalid" | "corrected"; accessibilityLabel?: string }) {
  return <Text accessibilityLabel={accessibilityLabel} style={[s.badge, s[tone]]}>{text}</Text>;
}
function FrequencyFiltersPopup({ filters, centerHz, save, close }: {
  filters: ReceptionPreferences["fgbFrequencyFilters"]; centerHz: number;
  save: (filters: ReceptionPreferences["fgbFrequencyFilters"]) => void; close: () => void;
}) {
  const toDraft = (values: ReceptionPreferences["fgbFrequencyFilters"]) => values.map(filter => ({
    frequency: String((centerHz + filter.offsetHz) / 1e6),
    deviation: String(filter.deviationHz / 1000), preDecoder: filter.preDecoder,
  }));
  const [draft, setDraft] = useState(() => toDraft(filters));
  const [error, setError] = useState("");
  function apply() {
    const values = draft.map((item, index) => ({
      ...filters[index], offsetHz: Math.round(Number(item.frequency.replace(",", ".")) * 1e6) - centerHz,
      deviationHz: Number(item.deviation.replace(",", ".")) * 1000, preDecoder: item.preDecoder,
    }));
    const parsed = receptionPreferencesSchema.shape.fgbFrequencyFilters.safeParse(values);
    if (!parsed.success || draft.some(item => !item.frequency.trim() || !item.deviation.trim() ||
      Number(item.frequency.replace(",", ".")) < 100 || Number(item.frequency.replace(",", ".")) > 999)) {
      setError("Enter frequencies between 100 and 999 MHz and deviations greater than 0, up to 1000 kHz.");
      return;
    }
    save(parsed.data);
    close();
  }
  return <Modal transparent animationType="fade" onRequestClose={close}>
    <KeyboardAvoidingView style={s.popupBackdrop} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={[s.popup, { width: 750, maxHeight: "85%" }]} accessibilityViewIsModal>
        <View style={s.popupHeader}><Text style={s.h3}>FGB frequency filters</Text>
          <Button iconOnly title="Close frequency filters" icon={X} onPress={close} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled">
          {draft.map((item, index) => <View key={index} style={[s.row, { marginBottom: 8 }]}>
            <View style={[s.field, s.fill]}><Text style={s.label}>Filter {index + 1} · MHz</Text>
              <TextInput accessibilityLabel={`Filter ${index + 1} frequency · MHz`} style={s.input} keyboardType="decimal-pad"
                value={item.frequency} onChangeText={frequency => setDraft(old => old.map((row, n) => n === index ? { ...row, frequency } : row))} />
            </View>
            <View style={[s.field, s.fill]}><Text style={s.label}>Deviation · kHz</Text>
              <TextInput accessibilityLabel={`Filter ${index + 1} deviation · kHz`} style={s.input} keyboardType="decimal-pad"
                value={item.deviation} onChangeText={deviation => setDraft(old => old.map((row, n) => n === index ? { ...row, deviation } : row))} />
            </View>
            <Check label={<Badge text="PRE" tone="corrected" />} accessibilityLabel={`Filter ${index + 1} pre-decoder`} value={item.preDecoder}
              onChange={preDecoder => setDraft(old => old.map((row, n) => n === index ? { ...row, preDecoder } : row))} />
          </View>)}
        </ScrollView>
        {!!error && <Text accessibilityRole="alert" style={s.errorText}>{error}</Text>}
        <View style={s.row}><Button title="Cancel" icon={X} onPress={close} />
          <Button title="Default Settings" icon={RefreshCw} onPress={() => {
            setDraft(toDraft(receptionPreferencesSchema.parse({}).fgbFrequencyFilters));
            setError("");
          }} />
          <Button title="Save" icon={Pencil} onPress={apply} /></View>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
function bchStatus(frame: Frame, n: number, compact = false) {
    const bch = frame.bch[n];
    const name = frame.generation === 2 ? "BCH" : `BCH${n + 1}`;
    const overLimit = n === 0 && frame.correctionLimit !== undefined &&
      bch.correctedErrors !== null && bch.correctedErrors > frame.correctionLimit;
    const text = !bch.valid ? "FAIL" : overLimit ? `OVER LIMIT · ${bch.correctedErrors} bits`
      : bch.correctedErrors ? `corrected ${bch.correctedErrors} bit${bch.correctedErrors > 1 ? "s" : ""}` : "OK";
    const short = !bch.valid ? "FAIL" : overLimit ? ">LIMIT" : bch.correctedErrors ? `corr. ${bch.correctedErrors}` : "OK";
    const tone = bch.valid && !overLimit ? bch.correctedErrors ? "corrected" : "valid" : "invalid";
    return { text: `${name} ${compact ? short : text}`, accessibilityLabel: `${name} ${text}`, tone } as const;
}
function bchBadges(frame: Frame, compact = false) {
  return frame.bch.map((_, n) => <Badge key={n} {...bchStatus(frame, n, compact)} />);
}
function headerBadge(frame: Frame, compact = false) {
  const status = headerStatus(frame, compact);
  return status ? <Badge {...status} /> : null;
}
const Badges = ({ children }: { children: ReactNode }) => <View style={s.badges}>{children}</View>;
type SignalTrace = NonNullable<Frame["traces"]>["phase"];
type SignalSeries = { trace: SignalTrace; scale: number; offset: number; color: string };
type SignalBits = { start: number; samplesPerBit: number; hex: string; padding?: number; frame: Frame };
const signalBitColors = { corrected: "#ffcf4a", valid: "#005b2a", invalid: "#6e2222" };
const minBitWidth = 16;
const TraceContent = memo(function TraceContent({ series, start, end, pixelsPerSample, minimum, maximum, bits }: {
  series: SignalSeries[]; start: number; end: number; pixelsPerSample: number; minimum: number; maximum: number;
  bits?: SignalBits;
}) {
  const span = Math.max(1e-6, maximum - minimum);
  const x = (sample: number) => sample * pixelsPerSample;
  const y = (value: number) => 130 - (value - minimum) / span * 115;
  const samplesPerBit = bits?.samplesPerBit ?? 0;
  const bitWidth = samplesPerBit * pixelsPerSample;
  const labels = bits ? [...bits.hex].flatMap((hex, n) => {
    const skip = n === 0 ? bits.padding ?? 0 : 0;
    const sample = bits.start + Math.max(0, n * 4 - (bits.padding ?? 0)) * samplesPerBit;
    const count = 4 - skip;
    return sample + count * samplesPerBit > start && sample < end ? [{ hex, sample, skip, count, digit: n }] : [];
  }) : [];
  const mid = y(minimum <= 0 && maximum >= 0 ? 0 : (minimum + maximum) / 2);
  return <>
      <Path d={`M${x(start)} ${mid} H${x(end)}`} stroke="#003333" />
      {series.map(({ trace, scale, offset, color }, n) => {
        const step = trace.stride * scale;
        const from = Math.max(0, Math.floor((start - offset) / step));
        const to = Math.ceil((end - offset) / step) + 1;
        const points = trace.values.slice(from, to).map((value, i) =>
          `${x(offset + (from + i) * step).toFixed(2)},${y(value).toFixed(2)}`).join(" ");
        return points ? <Polyline key={n} points={points} fill="none" stroke={color} strokeWidth={1} /> : null;
      })}
      {labels.map(({ hex, sample, skip, count, digit }) => {
        const left = x(sample), right = left + bitWidth * count, middle = (left + right) / 2;
        return <G key={sample}>
          {Array.from({ length: count }, (_, n) => {
            const center = left + (n + .5) * bitWidth;
            const status = bits && signalBitStatus(bits.frame, digit * 4 + skip + n);
            return <G key={n}>
              {status && <Rect x={center - bitWidth / 2 + 1} y={140} width={bitWidth - 2} height={18}
                fill={signalBitColors[status]} />}
              <SvgText x={center} y={153} textAnchor="middle" fill={status === "corrected" ? "#101010" : "#c6dddd"} fontSize={12}>
                {(parseInt(hex, 16) >> (3 - skip - n)) & 1}
              </SvgText>
            </G>;
          })}
          <Path d={`M${left + 1} 159 H${right - 1}`} stroke="#335555" />
          <SvgText x={middle} y={175} textAnchor="middle" fill="#00ffff" fontSize={12}>{hex}</SvgText>
        </G>;
      })}
  </>;
});
const Trace = memo(function Trace({ title, series, start, end, viewportWidth, pixelsPerSample, translateX, rate, bits }: {
  title: string; series: SignalSeries[]; start: number; end: number; viewportWidth: number; pixelsPerSample: number;
  translateX: ReturnType<typeof Animated.multiply>; rate: number; bits?: SignalBits;
}) {
  const levels = useMemo(() => {
    const values = series.flatMap(({ trace }) => trace.values);
    return values.length ? { minimum: Math.min(...values), maximum: Math.max(...values) } : null;
  }, [series]);
  if (!levels) return <Text style={[s.empty, { padding: 25 }]}>{title}: no trace received</Text>;
  const left = start * pixelsPerSample;
  const width = (end - start) * pixelsPerSample;
  const showBits = bits && bits.samplesPerBit * pixelsPerSample >= minBitWidth - 1e-6;
  const height = showBits ? 195 : 158;
  const tickStep = viewportWidth / 4;
  const firstTick = Math.ceil(left / tickStep);
  const timeLabels = Array.from({ length: Math.floor((left + width) / tickStep) - firstTick + 1 },
    (_, i) => (firstTick + i) * tickStep);
  return <View style={s.trace}><View style={s.traceHeader}><Text style={s.traceText}>{title}</Text>
    <Text style={[s.traceText, { fontSize: 10 }]}>{levels.minimum.toPrecision(4)} … {levels.maximum.toPrecision(4)}</Text></View>
    <View style={{ overflow: "hidden", height }}>
      <Animated.View testID="signal-trace-strip" style={{ position: "absolute", left, width, height, transform: [{ translateX }] }}>
        <Svg width={width} height={height} viewBox={`${left} 0 ${width} ${height}`} accessibilityLabel={title}>
          {timeLabels.map(x => <Path key={x} d={`M${x} 0 V140`} stroke="#003333" />)}
          <TraceContent series={series} start={start} end={end}
            pixelsPerSample={pixelsPerSample} {...levels} bits={showBits ? bits : undefined} />
          {timeLabels.map(x => <SvgText key={x} x={x === 0 ? 3 : x} y={showBits ? 191 : 154}
            textAnchor={x === 0 ? "start" : "middle"} fill="#99baba" fontSize={10}>
            {(x * 1000 / (pixelsPerSample * rate)).toFixed(1)} ms
          </SvgText>)}
        </Svg>
      </Animated.View>
    </View>
  </View>;
});
const maxSignalZoom = 32;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
type SignalWindow = { zoom: number; start: number };
function SignalPlots({ frame, children }: { frame: Frame; children: ReactNode }) {
  const [manualWindow, setWindow] = useState<SignalWindow | null>(null);
  const current = useRef<SignalWindow | null>(null);
  const [position] = useState(() => new Animated.Value(0, { useNativeDriver: Platform.OS === "android" }));
  const animation = useRef(0);
  useEffect(() => () => cancelAnimationFrame(animation.current), []);
  const [width, setWidth] = useState(0);
  const { traces } = frame;
  const fgb = frame.generation === 1;
  // SGB: four PLL updates per I/Q symbol; place each recovered value at its interval's center.
  const duration = traces ? Math.max(traces.phase.count, fgb ? 0 : 4 * Math.max(traces.i.count, traces.q.count)) : 0;
  const bits = useMemo<SignalBits | undefined>(() => {
    if (frame.generation === 1) return frame.fgbBitStartSample === undefined ? undefined :
      { start: frame.fgbBitStartSample, samplesPerBit: 18, hex: frame.rawHex, frame };
    // The first hex digit includes two non-transmitted bits (one marks self-test).
    return { start: 100, samplesPerBit: 2, padding: 2, hex: (parseInt(frame.rawHex[0], 16) & 3).toString(16) + frame.rawHex.slice(1), frame };
  }, [frame]);
  const phaseSeries = useMemo<SignalSeries[]>(() => traces ? [{ trace: traces.phase, scale: 1, offset: .5, color: "#99ec80" }] : [], [traces]);
  const iqSeries = useMemo<SignalSeries[]>(() => traces ? [
    { trace: traces.i, scale: 4, offset: 2, color: "#99ec80" },
    { trace: traces.q, scale: 4, offset: 2, color: "#ff6060" },
  ] : [], [traces]);
  const initialZoom = bits && width > 0 && duration > 0
    ? clamp(minBitWidth * duration / (width * bits.samplesPerBit), 1, maxSignalZoom) : 1;
  const window = manualWindow ?? { zoom: initialZoom, start: clamp(bits?.start ?? 0, 0, duration - duration / initialZoom) };
  const spanSamples = duration / window.zoom;
  const pixelsPerSample = duration > 0 ? width / spanSamples : 0;
  const translateX = useMemo(() => Animated.multiply(position, -pixelsPerSample), [position, pixelsPerSample]);
  const painted = useRef(window);
  painted.current = window;
  useLayoutEffect(() => { if (!current.current) position.setValue(window.start); }, [position, window.start]);
  const applyZoom = (base: SignalWindow, factor: number, from: number, to: number) => {
    const zoom = clamp(base.zoom * factor, 1, maxSignalZoom);
    const span = duration / zoom;
    const start = clamp(base.start + from * duration / base.zoom - to * span, 0, duration - span);
    const active = current.current ?? painted.current;
    if (zoom === active.zoom && start === active.start) return;
    current.current = { zoom, start };
    if (!animation.current) animation.current = requestAnimationFrame(() => {
      animation.current = 0;
      const next = current.current;
      if (!next) return;
      const previous = painted.current;
      // Move the existing SVG layer; only rebuild its overscan when nearing an edge or changing zoom.
      if (next.zoom !== previous.zoom || Math.abs(next.start - previous.start) >= duration / next.zoom / 2) {
        setWindow(next);
      }
      position.setValue(next.start);
    });
  };
  const gestures = useMemo(() => {
    let origin = 0;
    let baseline: { window: SignalWindow; count: number; center: number; distance: number } | undefined;
    return PanResponder.create({
      onStartShouldSetPanResponder: event => event.nativeEvent.touches.length >= 2,
      onMoveShouldSetPanResponder: (event, { dx, dy }) => event.nativeEvent.touches.length >= 2 ||
        ((current.current ?? painted.current).zoom > 1 && Math.abs(dx) > Math.max(4, Math.abs(dy))),
      onPanResponderGrant: ({ nativeEvent }) => {
        origin = nativeEvent.pageX - nativeEvent.locationX;
        baseline = undefined;
      },
      onPanResponderMove: ({ nativeEvent: { touches } }) => {
        const [first, second] = touches;
        if (!first || width <= 0) return;
        const count = second ? 2 : 1;
        const center = ((second ? (first.pageX + second.pageX) / 2 : first.pageX) - origin) / width;
        const distance = second ? Math.max(1, Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY)) : 1;
        if (!baseline || baseline.count !== count) baseline = { window: current.current ?? painted.current, count, center, distance };
        applyZoom(baseline.window, distance / baseline.distance, baseline.center, center);
      },
    });
  }, [duration, width]);
  const viewport = { start: Math.max(0, window.start - spanSamples * .6),
    end: Math.min(duration, window.start + spanSamples * 1.6), viewportWidth: width,
    translateX, pixelsPerSample, rate: fgb ? 7200 : 600 };
  const gestureStyle: ViewStyle & { touchAction?: "pan-y" } = {
    ...StyleSheet.absoluteFill,
    ...(Platform.OS === "web" ? { touchAction: "pan-y" } : {}),
  };
  const hasTrace = !!traces?.phase.values.length;
  return <View onLayout={event => setWidth(Math.max(0, event.nativeEvent.layout.width - 2))}>
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      {hasTrace && <View style={s.row}>
        <Button iconOnly icon={Minus} title="Zoom out" disabled={window.zoom === 1} onPress={() => applyZoom(current.current ?? window, .5, .5, .5)} />
        <Button iconOnly icon={Plus} title="Zoom in" disabled={window.zoom === maxSignalZoom} onPress={() => applyZoom(current.current ?? window, 2, .5, .5)} />
      </View>}
    </View>
    {!hasTrace && <Text style={[s.empty, { padding: 25 }]}>No phase trace received.</Text>}
    {hasTrace && width > 0 && <View>
      <Text style={[s.detail, { marginVertical: 4 }]}>Raw bits · yellow: corrected (incl. header) · BCH check bits: green OK / red FAIL / no fill if corrected</Text>
      {!fgb && <Trace title="Recovered I (green) / Q (red)" {...viewport} series={iqSeries} bits={bits} />}
      <Trace title="Recovered phase / PLL error" series={phaseSeries} {...viewport} bits={fgb ? bits : undefined} />
      <View {...gestures.panHandlers} testID="signal-gesture-surface" style={gestureStyle} />
    </View>}
  </View>;
}
function Signal({ entry }: { entry: Entry | undefined }) {
    return <View style={s.panel}>
      <Text style={[s.h2, { marginBottom: 3 }]}>Signal <Text style={s.h2Small}>Current frame · latest received by default</Text></Text>
      {!entry ? <Text style={[s.empty, { paddingVertical: 80 }]}>No frames received.</Text> : <SignalPlots key={entry.id} frame={entry.frame}>
        <Text style={s.detail}>{entry.frame.generation === 1 ? "FGB" : "SGB"} · {entry.source} · Received: {receivedTime(entry.received)}</Text>
        <Text selectable style={[s.mono, s.code]}>{entry.frame.correctedHex}</Text>
        <Text style={s.detail}>{frameMhz(entry)} MHz · t = {entry.frame.timeSeconds.toFixed(6)} s · Δf = {entry.frame.frequencyOffsetHz.toFixed(3)} Hz</Text>
        <Badges>{bchBadges(entry.frame)}{headerBadge(entry.frame)}</Badges>
      </SignalPlots>}
    </View>;
}
const frameRowHeight = 62;
const FrameRow = memo(function FrameRow({ entry, index, locator, country, widths, padding, selected, compact, select }: {
  entry: Entry; index: number; locator: string; country: ReturnType<typeof countryStatus>; widths: number[]; padding: number;
  selected: boolean; compact: boolean; select: (id: number) => void;
}) {
  const cell = { paddingHorizontal: padding };
  return <Pressable accessibilityRole="button" accessibilityLabel={`Select frame ${index + 1}`}
    accessibilityHint={`Mode: ${modeLabel(entry.frame.mode)}`} accessibilityState={{ selected }} onPress={() => select(entry.id)}
    style={[s.tr, { height: frameRowHeight }, selected && { backgroundColor: "#004444" }]}>
    <Text style={[s.td, s.mono, cell, { width: widths[0] }]}>
      {receivedTime(entry.received).replace(" ", "\n")}
    </Text>
    <Text style={[s.td, s.mono, cell, { width: widths[1] }]}>{entry.frame.generation === 1 ? "FGB" : "SGB"}</Text>
    <Text numberOfLines={2} style={[s.td, s.mono, cell, { width: widths[2] }]}>{entry.frame.beaconType}</Text>
    <View style={[s.tableBadges, cell, { width: widths[3] }]}>
      <View style={s.tableModeIcon}><ModeIcon mode={entry.frame.mode} /></View>{!compact && headerBadge(entry.frame, true)}
    </View>
    <Text style={[s.td, s.mono, cell, { width: widths[4] }]}>{frameMhz(entry)}</Text>
    <View style={[cell, { width: widths[5], alignItems: "center", gap: 3 }]}>
      {country.unknown ? <Badge text={country.short} tone="invalid" /> :
        <Text style={[s.td, s.mono, { paddingHorizontal: 0, paddingVertical: 0 }]}>{country.short}</Text>}
      {locator !== "—" && <MapPin size={14} color="#409cff" accessibilityLabel="Frame has coordinates" />}
    </View>
    {compact && <Text style={[s.td, s.mono, cell, { width: widths[6] }]}>{locator}</Text>}
    <View style={[s.tableBadges, cell, { width: widths[widths.length - 1] }]}>{bchBadges(entry.frame, true)}</View>
  </Pressable>;
});
const FrameTable = memo(function FrameTable({ entries, active, select, glyphWidth, compact = false, filtered = false }: {
  entries: Entry[]; active: Entry | undefined; select: (id: number) => void; compact?: boolean; filtered?: boolean;
  glyphWidth: number | null;
}) {
  const rows = useRef<FlatList<{ entry: Entry; locator: string; country: ReturnType<typeof countryStatus>; index: number }>>(null);
  const [tableWidth, setTableWidth] = useState(0);
  const viewport = useRef({ y: 0, height: 0 });
  const revealSelection = () => {
    const index = entries.findIndex(entry => entry.id === active?.id);
    if (index < 0 || !viewport.current.height) return;
    const top = (entries.length - 1 - index) * frameRowHeight;
    const { y, height } = viewport.current;
    const target = top < y ? top : top + frameRowHeight > y + height ? top + frameRowHeight - height : y;
    viewport.current.y = Math.max(0, target);
    rows.current?.scrollToOffset({ offset: viewport.current.y, animated: false });
  };
  useEffect(() => {
    revealSelection();
  }, [active?.id, entries]);
  const tableRows = useMemo(() => entries.map((entry, index) => {
    const locator = beaconLocator(entry.frame)?.slice(0, 8) ?? "—";
    const country = countryStatus(frameSummary(entry.frame).country);
    const values = ["00:00:00.000", entry.frame.generation === 1 ? "FGB" : "SGB", entry.frame.beaconType, "", frameMhz(entry), country.short, locator];
    if (!compact) values[3] = headerStatus(entry.frame, true)?.text ?? "";
    return { entry, index, locator, country, countryUnknown: country.unknown, values, bch: entry.frame.bch.map((_, n) => bchStatus(entry.frame, n, true).text) };
  }).reverse(), [entries, compact]);
  const layout = useMemo(() => glyphWidth === null || tableWidth === 0 ? null
    : frameTableLayout(tableRows, glyphWidth, tableWidth, compact), [tableRows, glyphWidth, tableWidth, compact]);
  const renderRow = useCallback(({ item }: { item: { entry: Entry; locator: string; country: ReturnType<typeof countryStatus>; index: number } }) =>
    layout && <FrameRow {...item} widths={layout.widths} padding={layout.padding}
      selected={active?.id === item.entry.id} compact={compact} select={select} />,
  [layout, active?.id, compact, select]);
  return <View style={s.fill} accessibilityLabel="Received frames" onLayout={event => setTableWidth(event.nativeEvent.layout.width)}>
    {!entries.length ? <View style={s.emptyPane}><Text style={s.emptyStrong}>{filtered ? "All frames are filtered" : "No frames received"}</Text>
      <Text style={s.empty}>{filtered ? "Change display filters in Settings to show stored frames." : "Start the receiver or play an I/Q capture."}</Text></View> :
      layout && <ScrollView horizontal style={s.fill} contentContainerStyle={{ minWidth: "100%" }}>
        <View style={{ minWidth: "100%", width: layout.widths.reduce((a, b) => a + b, 0), flex: 1 }}>
          <View style={[s.tr, s.th]}>{layout.headers.map((name, n) =>
            <Text key={name} style={[s.thText, s.mono, { width: layout.widths[n], paddingHorizontal: layout.padding },
              name === "Country" && { textAlign: "center" }]}>{name}</Text>)}</View>
          <FlatList ref={rows} data={tableRows} renderItem={renderRow} keyExtractor={item => String(item.entry.id)}
            extraData={active?.id} style={s.fill} nestedScrollEnabled accessibilityLabel="Frame rows"
            initialNumToRender={8} maxToRenderPerBatch={8} windowSize={3}
            getItemLayout={(_, index) => ({ length: frameRowHeight, offset: index * frameRowHeight, index })}
            onContentSizeChange={revealSelection}
            onScroll={event => { viewport.current.y = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}
            onLayout={event => { viewport.current.height = event.nativeEvent.layout.height; revealSelection(); }} />
        </View>
      </ScrollView>}
  </View>;
});
function CompactFrameDetails({ entry }: { entry: Entry }) {
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyError, setCopyError] = useState("");
  const summary = frameSummary(entry.frame);
  const country = countryStatus(summary.country);
  const [height, setHeight] = useState(0);
  const [baseHeights, setBaseHeights] = useState<[number, number]>([0, 0]);
  const [fieldHeights, setFieldHeights] = useState<(number | undefined)[]>([]);
  const columns = fitExtraFields(summary.extraFields.map((_, n) => fieldHeights[n]),
    [Math.max(0, height - baseHeights[0]), Math.max(0, height - baseHeights[1])], 3);
  const extra = (index: number) => {
    const field = summary.extraFields[index];
    return <Text style={s.summaryLine}><Text style={s.summaryLabel}>{field.name}: </Text>{formatFieldFrequencies(field.value)}</Text>;
  };
  const recordBase = (column: 0 | 1, value: number) => setBaseHeights(previous =>
    previous[column] === value ? previous : column === 0 ? [value, previous[1]] : [previous[0], value]);
  return <View style={s.summaryColumns} onLayout={event => setHeight(event.nativeEvent.layout.height)}>
    <View style={s.summaryColumn}>
      <View style={s.summaryBase} onLayout={event => recordBase(0, event.nativeEvent.layout.height)}>
        <View style={s.summaryControl}>
          <Text style={s.summaryLine}><Text style={s.summaryLabel}>Mode: </Text>{modeLabel(entry.frame.mode)}</Text>
          <ModeIcon mode={entry.frame.mode} />
        </View>
        <Text style={s.summaryLine}><Text style={s.summaryLabel}>Info: </Text>{formatFieldFrequencies(summary.info[0] ?? "Not available")}</Text>
        {summary.info.slice(1).map((value, n) => <Text key={n} style={s.summaryLine}>{formatFieldFrequencies(value)}</Text>)}
        <View style={s.locationRow}>
          <View style={[s.fill, s.summaryBase]}>
            <Text style={s.summaryLine}><Text style={s.summaryLabel}>Location: </Text>{summary.position?.locator ?? summary.positionStatus ?? "Not available"}</Text>
            {country.unknown ? <View style={s.badges}><Badge text={summary.country ?? country.short} tone="invalid" /></View> :
              <Text style={s.summaryLine}>{summary.country ?? "Country not available"}</Text>}
            {summary.position && <>
              <Text style={s.summaryLine}>{summary.position.dms}</Text>
              <Text style={s.summaryLine}>{summary.position.decimal}</Text>
            </>}
          </View>
          {summary.position && <Pressable accessibilityRole="button" accessibilityLabel="Copy coordinates"
            style={({ pressed }) => [s.locationCopy, pressed && { opacity: .7 }]}
            onPress={() => { setCopyError(""); setCopyOpen(true); }}><Copy size={23} color="#3fe6e6" /></Pressable>}
        </View>
        {copyError !== "" && <Text accessibilityRole="alert" style={s.errorText}>{copyError}</Text>}
        {copyOpen && summary.position && <ActionPopup title="Copy coordinates" close={() => setCopyOpen(false)}
          qrValues={[summary.position.decimal, summary.position.dms, ...(summary.position.locator ? [summary.position.locator] : [])]}
          actions={[summary.position.decimal, summary.position.dms, ...(summary.position.locator ? [summary.position.locator] : [])]
            .map(value => ({ label: value, icon: Copy, run: () => { void copyText(value).catch(reason => setCopyError(String(reason))); } }))} />}
        {!!summary.emergency.length && <Text style={s.summaryLine}><Text style={[s.summaryLabel, s.emergencyLabel]}>Emergency: </Text>{formatFieldFrequencies(summary.emergency.join(" · "))}</Text>}
      </View>
      {columns[0].map(index => <View key={index}>{extra(index)}</View>)}
      <View style={s.summaryMeasure} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {summary.extraFields.map((_, index) => <View key={index} onLayout={event => {
          const value = event.nativeEvent.layout.height;
          setFieldHeights(previous => {
            if (previous[index] === value) return previous;
            const next = [...previous]; next[index] = value; return next;
          });
        }}>{extra(index)}</View>)}
      </View>
    </View>
    <View style={s.summaryColumn}>
      <View style={s.summaryBase} onLayout={event => recordBase(1, event.nativeEvent.layout.height)}>
        <View style={s.summaryControl}><Text style={s.summaryLabel}>Control:</Text>{bchBadges(entry.frame, true)}{headerBadge(entry.frame)}</View>
        <Text style={s.summaryLine}><Text style={s.summaryLabel}>Hex ID: </Text>{summary.hexId ?? "Not available"}</Text>
        {entry.frame.generation === 1 && <View>
          <Text style={s.summaryLabel}>Data:</Text>
          <Text selectable style={[s.summaryLine, s.mono]}>{entry.frame.correctedHex}</Text>
        </View>}
        {summary.serial && <Text style={s.summaryLine}><Text style={s.summaryLabel}>Serial#: </Text>{summary.serial}</Text>}
        <Text style={s.summaryLine}><Text style={s.summaryLabel}>Main location device: </Text>{formatFieldFrequencies(summary.mainDevice ?? "Not available")}</Text>
        <Text style={s.summaryLine}><Text style={s.summaryLabel}>Aux. location device: </Text>{formatFieldFrequencies(summary.auxDevice ?? "Not available")}</Text>
        {summary.homingDevice && <Text style={s.summaryLine}><Text style={s.summaryLabel}>Homing device: </Text>{summary.homingDevice}</Text>}
      </View>
      {columns[1].map(index => <View key={index}>{extra(index)}</View>)}
    </View>
  </View>;
}
const FrameDetail = memo(function FrameDetail({ entry, compact = false }: { entry: Entry | undefined; compact?: boolean }) {
  const fields = entry?.frame.fields ?? [];
  const sections = [...new Set(fields.map(field => field.section))];
  const content = <>
    {!entry ? <><Text style={s.h3}>CURRENT FRAME</Text><Text style={s.empty}>No frame selected.</Text></> : <>
      <View style={s.frameHeader}>
        <Text style={[s.h3, s.frameHeaderTitle]}>CURRENT FRAME</Text>
        <View style={s.frameHeaderMode}>
          <Text style={s.frameHeaderText}>{entry.frame.generation === 1 ? "FGB" : "SGB"} · </Text>
          <Text style={s.frameHeaderText}>{entry.frame.beaconType} · {frameMhz(entry)} MHz · </Text>
          <ModeIcon mode={entry.frame.mode} />
        </View>
        <Text style={[s.frameHeaderTime, s.mono]}>{receivedTime(entry.received)}</Text>
      </View>
      {compact ? <CompactFrameDetails key={entry.id} entry={entry} /> : <>
      <View style={s.metadataGrid}>
        <View style={s.metadataColumn}>
          <View style={s.summaryControl}>
            <Text style={s.detail}>Mode: {modeLabel(entry.frame.mode)}</Text>
            <ModeIcon mode={entry.frame.mode} />
          </View>
          <Text style={s.detail}>{entry.source}</Text>
          <Text style={[s.detail, s.mono]}>{frameMhz(entry)} MHz · {entry.frame.timeSeconds.toFixed(6)} s</Text>
        </View>
        <View style={s.metadataColumn}>
          <Text style={s.detail}>Received: {receivedTime(entry.received)}{"\n"}Δf: {entry.frame.frequencyOffsetHz.toFixed(3)} Hz</Text>
          {entry.frame.correctionLimit !== undefined && <Text style={s.detail}>{entry.frame.generation === 1 ? "BCH-1" : "BCH"} correction limit: {entry.frame.correctionLimit}
            {entry.frame.bch.length > 1 && entry.frame.bch2Limit !== undefined ? ` · BCH-2: ${entry.frame.bch2Limit}` : ""}</Text>}
          {entry.frame.headerErrors !== undefined && <Text style={s.detail}>Header errors: {entry.frame.headerErrors}</Text>}
        </View>
      </View>
      <Badges>{bchBadges(entry.frame)}{headerBadge(entry.frame)}</Badges>
      <Text style={s.detail}>Raw</Text><Text selectable style={[s.mono, s.code]}>{entry.frame.rawHex}</Text>
      <Text style={s.detail}>Corrected</Text><Text selectable style={[s.mono, s.code]}>{entry.frame.correctedHex}</Text>
      <View style={s.fieldSections}>
        {sections.map(section => <View key={section} style={s.fieldSection}>
          <Text style={[s.fieldSectionTitle, section === "Emergency" && s.emergencyLabel]}>{section}</Text>
          {fields.filter(field => field.section === section).map((field, n) =>
            <View key={n} style={s.fullFieldRow}>
              <Text selectable style={[s.fieldName, section === "Emergency" && s.emergencyLabel]}>{field.name}</Text>
              {field.name === "Country" && countryStatus(field.value).unknown ? <Badge text={field.value} tone="invalid" /> :
                <Text selectable style={s.fieldValue}>{section === "Identification" && field.name === "Type"
                  ? frameDetailType(field.value) : formatFieldFrequencies(field.value)}</Text>}
            </View>)}
          {(section === "Location" || section === "Encoded GNSS Location") && beaconLocator(entry.frame) &&
            <View style={s.fullFieldRow}><Text style={s.fieldName}>Locator</Text>
              <Text selectable style={s.fieldValue}>{beaconLocator(entry.frame)}</Text></View>}
        </View>)}
      </View>
      </>}
    </>}
  </>;
  return compact ? <View style={s.detailPane} accessibilityLabel="Current frame details">{content}</View> :
    <ScrollView key={entry?.id} style={s.fill} contentContainerStyle={s.fullDetail}
      accessibilityLabel="Current frame details" nestedScrollEnabled>{content}</ScrollView>;
});
const MapPanel = memo(function MapPanel({ entry, compact = false }: { entry: Entry | undefined; compact?: boolean }) {
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const [linkError, setLinkError] = useState("");
  const position = entry && beaconPosition(entry.frame);
  async function shareLink(name: string, url: string) {
    await shareContent(url, true);
  }
  const report = (reason: unknown) => {
    if (!(reason instanceof Error && reason.name === "AbortError")) setLinkError(String(reason));
  };
  const mapLink = (name: string, url: string, Icon: LucideIcon, label = name, color?: string) =>
    <Pressable accessibilityRole="link" accessibilityLabel={name} accessibilityHint="Long press to copy or share the URL"
      style={[s.mapLink, color ? { backgroundColor: color } : undefined]}
      onPress={() => { setLinkError(""); void Linking.openURL(url).catch(report); }}
      onLongPress={() => { setLinkError(""); setLink({ name, url }); }}>
      <Icon size={18} color="#fff" /><Text style={s.mapLinkText}>{label}</Text>
    </Pressable>;
  return <View style={s.mapPane} accessibilityLabel="Beacon map">
    <View style={s.mapHeader}>
      <Text style={[s.h3, { marginBottom: 0 }]}>MAP</Text>
      {entry && position && <Text style={[s.detail, s.mono, { flexShrink: 1, marginTop: 0 }]}>
        {position.lat.toFixed(6)}, {position.lon.toFixed(6)}
        {!compact && ` · ${entry.frame.generation === 1 ? "FGB" : "SGB"} · ${entry.frame.correctedHex} · ${entry.frame.timeSeconds.toFixed(3)} s`}
      </Text>}
    </View>
    {linkError !== "" && <Text accessibilityRole="alert" style={s.errorText}>{linkError}</Text>}
    {link && <ActionPopup title={link.name} close={() => setLink(null)} qrValues={[link.url]} actions={[
      { label: "Copy URL", icon: Copy, run: () => { void copyText(link.url).catch(report); } },
      { label: "Share URL", icon: Share2, run: () => { void shareLink(link.name, link.url).catch(report); } },
    ]} />}
    {!entry || !position ? <View style={s.emptyPane}><Text style={s.empty}>No decoded beacon position.</Text></View> : <>
      <View style={s.mapContent}>
        <View style={s.fill}><BeaconMap lat={position.lat} lon={position.lon} /></View>
        <View style={s.mapActions}>
          {mapLink("Google Maps", googleMapsUrl(position.lat, position.lon), MapPin, "Google\nMaps")}
          {mapLink("Waze", wazeUrl(position.lat, position.lon), Navigation, "Waze", "#087899")}
          {mapLink("Geo", geoUrl(position.lat, position.lon), Globe)}
        </View>
      </View>
    </>}
  </View>;
});
function OfficialDetail({ entry }: { entry: Entry | undefined }) {
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState(false);
  if (!entry) return <Text style={s.empty}>No frame selected.</Text>;
  const url = `https://decoder2.herokuapp.com/decoded/${encodeURIComponent(entry.frame.correctedHex)}`;
  const report = (reason: unknown) => {
    if (!(reason instanceof Error && reason.name === "AbortError")) setError(String(reason));
  };
  return <>
    <View style={s.row}>
      <Text style={[s.h3, s.fill]}>OFFICIAL COSPAS-SARSAT DECODER</Text>
      <Button title="Open in browser" icon={ExternalLink} onPress={() => {
        void Linking.openURL(url).catch(reason => setError(String(reason)));
      }} />
      <Button title="Share" icon={Share2} onPress={() => { setError(""); setSharing(true); }} />
    </View>
    {sharing && <ActionPopup title="Share frame" close={() => setSharing(false)} qrValues={[url]} actions={[
      { label: "Copy Data", icon: Copy, run: () => { void copyText(entry.frame.correctedHex).catch(report); } },
      { label: "Copy URL", icon: Copy, run: () => { void copyText(url).catch(report); } },
      { label: "Share Data", icon: Share2, run: () => { void shareContent(entry.frame.correctedHex).catch(report); } },
      { label: "Share URL", icon: Share2, run: () => { void shareContent(url, true).catch(report); } },
    ]} />}
    {error !== "" && <Text accessibilityRole="alert" style={s.errorText}>{error}</Text>}
    <OfficialDecoder url={url} onError={setError} />
  </>;
}
function Readout({ label, children }: { label: string; children: ReactNode }) {
  return <View style={s.readout}><Text style={s.readoutLabel}>{label}</Text><Text style={s.readoutValue} numberOfLines={1}>{children}</Text></View>;
}
function Metric({ title, rows }: { title: string; rows: [string, string][] }) {
  return <View style={s.metric}><Text style={s.h3}>{title}</Text>{rows.map(([name, value]) =>
    <View key={name} style={s.metricRow}><Text style={s.dt}>{name}</Text><Text style={s.dd}>{value}</Text></View>)}</View>;
}
const Led = ({ tone }: { tone?: "green" | "amber" }) =>
  <View style={[s.led, tone === "green" && { backgroundColor: "#00885f" }, tone === "amber" && { backgroundColor: "#ffdd66" }]} />;

export default function App() {
  const [info, setInfo] = useState<Info | null>(null);
  const [tab, setTab] = useState<Tab>("Detection");
  const [status, setStatus] = useState<Info["status"]>("idle");
  const [connected, setConnected] = useState(false);
  const { error, setErrorState, errorLogs, setErrorLogs, logsOpen, setLogsOpen,
    errorAudio, errorAudioSettings, retryMessage, loadLogs, setError, setAudioError } = useErrorLog();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [frequencyFiltersOpen, setFrequencyFiltersOpen] = useState(false);
  const [activeFgbMaxCandidates, setActiveFgbMaxCandidates] = useState(10);
  const [recordingFile, setRecordingFile] = useState<string | null>(null);
  const [lastRecording, setLastRecording] = useState("");
  const [recordingPending, setRecordingPending] = useState(false);
  const [recordingSamples, setRecordingSamples] = useState(0);
  const { preferences: reception, current: receptionRef, ready: receptionReady, change: changeReception,
    replace: replaceReception } = useReceptionPreferences(setError);
  const { preferences: saved, current: savedRef, ready: savedReady, change: changeSaved,
    replace: replaceSaved } = useStoredPreferences("sarsat.app-preferences", appPreferencesSchema, setError, storedAppPreferencesSchema);
  const { settings, center, gain, agc, sample, useSampleProfile, removeDc, preroll, base, range,
    fftAutomatic, waterfallAutomatic, calibrationDb, average, waterfallSpeed } = saved;
  const preferencesReady = receptionReady && savedReady;
  const [confirmDefaults, setConfirmDefaults] = useState<"Audio" | "RTL-SDR" | "Receiver" | "Filtering" | null>(null);
  const inputScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const inputScrollOffset = useRef(0);
  const revealFocusedInput = useCallback(() => {
    if (Platform.OS === "web") return;
    const input = TextInput.State.currentlyFocusedInput();
    const scroll = inputScroll.current;
    if (!input || !scroll) return;
    input.measureInWindow((_x, y, _width, height) => {
      scroll.measureInWindow((_left, top, _viewportWidth, viewportHeight) => {
        const bottom = Math.min(top + viewportHeight, Keyboard.metrics()?.screenY ?? Infinity);
        const delta = y < top + 24 ? y - top - 24 : Math.max(0, y + height + 24 - bottom);
        if (delta) scroll.scrollTo({ y: Math.max(0, inputScrollOffset.current + delta), animated: true });
      });
    });
  }, []);
  useEffect(() => { inputScrollOffset.current = 0; }, [tab]);
  useEffect(() => {
    if (tab !== "Settings" && tab !== "Player") return;
    const listener = Keyboard.addListener("keyboardDidShow", revealFocusedInput);
    return () => listener.remove();
  }, [tab, revealFocusedInput]);
  errorAudioSettings.current = { enabled: reception.errorNotifications, volume: reception.volume };
  const playSound = useReceptionAudio(setAudioError);
  errorAudio.current = playSound;
  const fmAudio = useRef<ReturnType<typeof createFmAudio> | null>(null);
  const playSoundRef = useRef(playSound);
  playSoundRef.current = playSound;
  const [countdownStart, setCountdownStart] = useState<CountdownStart | null>(null);
  const [storedSession, setStoredSession] = useState<FrameSession>(() => ({
    version: 1, date: localSessionDate(new Date()), entries: [],
  }));
  const [history] = useState(() => new FrameSessions(createSessionStorage(), setStoredSession, setError));
  const [historyReady, setHistoryReady] = useState(false);
  const [historyPending, setHistoryPending] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [sessionSummaries, setSessionSummaries] = useState<SessionSummary[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [glyphWidth, setGlyphWidth] = useState<number | null>(null);
  const entries = storedSession.entries;
  const pastSession = storedSession.date !== localSessionDate(new Date());
  useEffect(() => {
    let active = true;
    void history.initialize().then(() => { if (active) setHistoryReady(true); })
      .catch(reason => { if (active) setError(`Could not restore today's session: ${String(reason)}`); });
    return () => { active = false; };
  }, [history]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [line, setLine] = useState<SpectrumEvent | null>(null);
  const spectrumLines = useRef<SpectrumEvent[]>([]);
  const [fftTop, setFftTop] = useState(fftMaxDb);
  const [channels, setChannels] = useState<AcquisitionChannel[]>([]);
  const [sgbDetections, setSgbDetections] = useState(0);
  const previousSgbCandidates = useRef(0);
  const receiverActionPending = useRef(false);
  const [fgbDetections, setFgbDetections] = useState(0);
  const capacityIndicators = useRef(new DecoderCapacityIndicators());
  const [capacityClipped, setCapacityClipped] = useState(capacityIndicators.current.clipped);
  useEffect(() => {
    const next = capacityIndicators.current.nextChangeAt;
    if (next === null) return;
    const timer = setTimeout(() => setCapacityClipped(capacityIndicators.current.tick()), Math.max(0, next - performance.now()));
    return () => clearTimeout(timer);
  }, [capacityClipped]);
  const previousFgbCandidates = useRef(0);
  const [metrics, setMetrics] = useState<{ samples: number; diagnostics: Diagnostics; gainIndex?: number; clippedSamples?: number;
    recordingSamples?: number } | null>(null);
  const [session, setSession] = useState<{ source: "rtl" | "sample"; centerHz: number; sampleRateHz: number; durationSeconds: number | null; noisePrerollMs?: number; startSeconds?: number } | null>(null);
  const [captureDuration, setCaptureDuration] = useState<number | null>(null);
  const [playerPosition, setPlayerPosition] = useState(0);
  const [playerSpeed, setPlayerSpeed] = useState<PlaybackSpeed>(1);
  const playerSpeedRef = useRef<PlaybackSpeed>(1);
  function updatePlayerSpeed(speed: PlaybackSpeed) {
    playerSpeedRef.current = speed;
    setPlayerSpeed(speed);
    if (speed !== 1) fmAudio.current?.reset();
  }
  const [playerSeekPreview, setPlayerSeekPreview] = useState<number | null>(null);
  const [captureRevision, setCaptureRevision] = useState(0);
  const pendingSeek = useRef(false);
  const [epoch, setEpoch] = useState(0);
  const [receiverHeight, setReceiverHeight] = useState(0);
  const [device, setDevice] = useState("");
  const [transport, setTransport] = useState<Transport | null>(null);
  const captureAvailable = !!info?.samples.includes(sample);
  const [frameSource] = useState({ label: null as string | null, centerHz: 406050000 });
  useEffect(() => { updatePlayerSpeed(1); }, [sample, captureRevision]);
  useEffect(() => {
    let active = true;
    setCaptureDuration(null);
    setPlayerPosition(0);
    setPlayerSeekPreview(null);
    if (savedReady && transport && captureAvailable) void transport.captureDuration(sample).then(duration => {
      if (active) setCaptureDuration(duration);
    }).catch(reason => { if (active) setError(`Could not read capture: ${String(reason)}`); });
    return () => { active = false; };
  }, [savedReady, transport, sample, captureAvailable, captureRevision]);

  async function refresh(target = transport) {
    if (!target) return;
    const parsed = await target.info();
    setInfo(parsed);
  }
  useEffect(() => {
    if (savedReady && info && !savedRef.current.settings) changeSaved("settings", info.settings);
  }, [savedReady, info, changeSaved]);
  const devices = info?.devices;
  const selectedDevice = devices?.some(value => `${value.bus}:${value.address}` === device) ? device : "";
  useEffect(() => {
    if (!devices) return;
    const addresses = devices.map(({ bus, address }) => `${bus}:${address}`);
    setDevice(previous => addresses.includes(previous) ? previous : addresses[0] ?? "");
  }, [devices]);

  useEffect(() => {
    if (!historyReady) return;
    let active = true;
    const fm = createFmAudio(setError);
    fmAudio.current = fm;
    let unwatchDevices: (() => void) | undefined;
    let events = Promise.resolve();
    const handle = async (message: ServerEvent) => {
      if (!active) return;
      try {
        if (message.type === "status") {
          if (message.status === "stopping" || message.status === "retrying") fm.reset();
          if (message.status === "running" || message.status === "idle") receiverActionPending.current = false;
          setStatus(message.status);
          if (message.status !== "running") setCountdownStart(null);
          if (message.status === "idle") {
            pendingSeek.current = false;
            history.end(); setChannels([]); setSgbDetections(0); setFgbDetections(0);
          }
        }
        else if (message.type === "error") {
          pendingSeek.current = false;
          if (receiverActionPending.current && !frameSource.label) { history.end(); setStatus("idle"); }
          receiverActionPending.current = false;
          setError(message.message);
          if (message.message.includes("Retrying RTL-SDR acquisition (")) retryMessage.current = message.message;
        }
        else if (message.type === "recording") {
          setRecordingFile(message.file);
          if (message.file) setRecordingSamples(0);
          if (message.saved) setLastRecording(message.saved);
        }
        else if (message.type === "playbackSpeed") updatePlayerSpeed(message.speed);
        else if (message.type === "session") {
          if (message.source === "rtl" && retryMessage.current) {
            const recovered = retryMessage.current;
            retryMessage.current = null;
            setErrorState(previous => previous === recovered ? "" : previous);
          }
          if (!history.acquisitionDate) await history.begin(message.startedAt ? new Date(message.startedAt) : new Date());
          fm.reset();
          setCountdownStart(null);
          frameSource.label = message.label ?? (message.source === "rtl" ? "RTL-SDR" : "WAV I/Q");
          frameSource.centerHz = message.centerHz;
          previousSgbCandidates.current = 0;
          previousFgbCandidates.current = 0;
          capacityIndicators.current.beginSession();
          if (message.source === "sample") {
            updatePlayerSpeed(message.playbackSpeed ?? 1);
            pendingSeek.current = false;
            setPlayerPosition(message.startSeconds ?? 0);
            setCaptureDuration(message.durationSeconds);
          }
          setSgbDetections(0);
          setFgbDetections(0);
          spectrumLines.current.length = 0;
          setSession(message); setLine(null); setChannels([]); setMetrics(null); setEpoch(value => value + 1);
        } else if (message.type === "fmAudio") {
          const prefs = receptionRef.current;
          if (prefs.fgbFm && prefs.fgbFmVolume > 0 &&
              (frameSource.label === "RTL-SDR" || playerSpeedRef.current === 1))
            fm.write(message.pcm, prefs.fgbFmVolume);
        } else if (message.type === "spectrum") {
          spectrumLines.current.push(message);
          if (spectrumLines.current.length > waterfallRows) spectrumLines.current.shift();
          setLine(message);
        }
        else if (message.type === "acquisition") {
          setChannels(message.channels);
          setCapacityClipped(capacityIndicators.current.update(message.fgbCapacityRejections, message.sgbCapacityExceedances));
        }
        else if (message.type === "metrics") {
          if (message.recordingSamples !== undefined) setRecordingSamples(message.recordingSamples);
          const candidates = message.diagnostics.sgbCandidates;
          setSgbDetections(Math.max(0, candidates - previousSgbCandidates.current));
          previousSgbCandidates.current = candidates;
          const fgbCandidates = message.diagnostics.fgbCandidates;
          setFgbDetections(Math.max(0, fgbCandidates - previousFgbCandidates.current));
          previousFgbCandidates.current = fgbCandidates;
          setMetrics(message);
        }
        else if (message.type === "complete") { setChannels([]); setSgbDetections(0); setFgbDetections(0); setMetrics(previous => ({
          ...(previous ?? {}), samples: message.result.dspSamples ?? previous?.samples ?? 0,
          diagnostics: message.result.diagnostics,
        })); }
        else if (message.type === "frame") {
          if (!frameSource.label) throw new Error("Frame received before its source was identified");
          const entry = history.append(message.frame, frameSource.label, frameSource.centerHz);
          const preferences = receptionRef.current;
          if (!isFrameFiltered(entry.frame, preferences)) {
            setSelected(entry.id);
            if (startsFgbCountdown(entry.frame, preferences))
              setCountdownStart({ id: entry.id, at: Date.now() });
          }
          const sound = frameNotification(entry.frame, preferences);
          if (sound) playSoundRef.current(sound, preferences.volume);
        }
      } catch (reason) { setError(`Invalid UI event: ${reason instanceof Error ? reason.message : String(reason)}`); }
    };
    const created = createTransport({ event: message => { events = events.then(() => handle(message)); }, connection: (value, reason) => {
      if (!active) return;
      setConnected(value);
      if (!value) { fm.reset(); receiverActionPending.current = false; setCountdownStart(null); setChannels([]); setSgbDetections(0); setFgbDetections(0); if (reason) setError(reason); }
    } });
    setTransport(created);
    void refresh(created).then(() => {
      if (!active) return;
      unwatchDevices = created.watchDevices?.(next => setInfo(previous => previous && { ...previous, devices: next }));
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; fmAudio.current = null; fm.close(); unwatchDevices?.(); created.close(); };
  }, [historyReady, history]);
  useEffect(() => {
    if (!reception.fgbFm || reception.fgbFmVolume === 0) fmAudio.current?.reset();
    else fmAudio.current?.setVolume(reception.fgbFmVolume);
  }, [reception.fgbFm, reception.fgbFmVolume]);

  const busy = status !== "idle";
  const sampleProfile = info?.sampleProfiles[sample];
  const playback = info && sampleProfile ? playbackConfiguration({ ...info.settings,
    fgbMaxCandidates: settings?.fgbMaxCandidates ?? info.settings.fgbMaxCandidates }, sampleProfile) : null;
  const playerSettings = useSampleProfile ? playback?.settings : settings;
  const displayedSettings = tab === "Player" ? playerSettings : settings;
  async function start(source: "rtl" | "sample") {
    if (busy || historyPending || !historyReady || receiverActionPending.current) return false;
    receiverActionPending.current = true;
    setError("");
    if (source === "sample" && useSampleProfile && !playback) {
      setError("No validated profile for this capture. Select manual mode to use Settings.");
      receiverActionPending.current = false;
      return false;
    }
    const location = selectedDevice.split(":").map(Number);
    const parsed = startSchema.safeParse({ type: "start", source, centerHz: Math.round(center * 1e6),
      gainIndex: gain, agc, sample, removeDc, noisePrerollMs: preroll, fgbFm: receptionRef.current.fgbFm,
      ...(source === "sample" ? { startSeconds: playbackStart(playerPosition, captureDuration) } : {}),
      playbackSpeed: source === "sample" ? playerSpeed : 1,
      ...(source === "sample" && useSampleProfile ? playback : {}),
      settings: { ...(source === "sample" && useSampleProfile ? playback?.settings : settings),
        fgbExcludedBands: receptionRef.current.fgbFrequencyFilters.filter(filter => filter.enabled && filter.preDecoder)
          .map(({ offsetHz, deviationHz }) => ({ offsetHz, deviationHz })) },
      ...(selectedDevice ? { bus: location[0], address: location[1] } : {}) });
    if (!parsed.success) {
      setError(parsed.error.issues.map(issue => issue.message).join(" · "));
      receiverActionPending.current = false;
      return false;
    }
    setHistoryPending(true);
    try {
      if (!transport || !connected) throw new Error("The native engine is disconnected");
      await history.begin();
      frameSource.label = null;
      setSelected(null);
      if (source === "sample") setPlayerPosition(parsed.data.startSeconds ?? 0);
      setSession(null);
      setStatus("starting");
      setActiveFgbMaxCandidates(parsed.data.settings.fgbMaxCandidates);
      if (parsed.data.fgbFm && parsed.data.settings.fgb && parsed.data.playbackSpeed === 1) fmAudio.current?.activate();
      transport.send(parsed.data);
      return true;
    } catch (reason) {
      history.end();
      setStatus("idle");
      receiverActionPending.current = false;
      setError(`Could not start acquisition: ${String(reason)}`);
      return false;
    } finally { setHistoryPending(false); }
  }
  function stop() { transport?.send({ type: "stop" }); }
  function playCapture() {
    if (status === "running" && session?.source === "sample") {
      const speed = nextPlaybackSpeed(playerSpeed);
      if (speed === 1 && receptionRef.current.fgbFm) fmAudio.current?.activate();
      transport?.send({ type: "playbackSpeed", speed });
    } else if (!busy) void start("sample");
  }
  async function changeRecording(active: boolean) {
    setError("");
    setRecordingPending(true);
    try {
      const action = active ? transport?.startRecording : transport?.stopRecording;
      if (!action) throw new Error("I/Q recording is available in the Android application only.");
      await action();
    } catch (reason) { setError(`I/Q recording: ${String(reason)}`); }
    finally { setRecordingPending(false); }
  }
  function tuneCenter(mhz: number) {
    setError("");
    if (mhz === center) return;
    changeSaved("center", mhz);
    if (busy) transport?.send({ type: "retune", centerHz: Math.round(mhz * 1e6) });
    else { setSession(null); setLine(null); setChannels([]); setEpoch(value => value + 1); }
  }
  function toggleReceiver() {
    if (receiverActionPending.current) return;
    if (busy) { receiverActionPending.current = true; stop(); }
    else void start("rtl");
  }
  function change<K extends keyof Settings>(key: K, value: Settings[K]) {
    const old = savedRef.current.settings;
    if (old) changeSaved("settings", { ...old, [key]: value });
  }
  async function pick() {
    try {
      const name = await transport?.pickFile?.();
      if (!name) return;
      await refresh();
      replaceSaved({ sample: name, useSampleProfile: false });
      setCaptureRevision(value => value + 1);
    } catch (reason) { setError(String(reason)); }
  }
  async function exportJson(date = history.current.date) {
    const file = date === history.current.date ? sessionExport(history.current) : await history.export(date);
    await saveJson(file.name, file.json);
  }
  async function historyAction(action: () => Promise<void>) {
    setError("");
    setHistoryPending(true);
    try { await action(); }
    catch (reason) { setError(`Sessions: ${String(reason)}`); }
    finally { setHistoryPending(false); }
  }
  function openSessions() {
    setSessionsOpen(true);
    void historyAction(async () => setSessionSummaries(await history.list()));
  }
  const visibleEntries = useMemo(() => entries.filter(entry => !isFrameFiltered(entry.frame, reception)),
    [entries, reception.filterInvalid, reception.filterOrbitographic, reception.fgbFrequencyFilters]);
  const activeFrame = visibleEntries.find(entry => entry.id === selected) ?? visibleEntries.at(-1);
  const progress = session ? playbackProgress(metrics?.samples ?? 0, session.sampleRateHz,
    session.noisePrerollMs ?? 0, session.startSeconds ?? 0) : null;
  const elapsed = progress?.elapsedSeconds ?? 0;
  useEffect(() => {
    if (session?.source === "sample" && progress && !pendingSeek.current)
      setPlayerPosition(progress.elapsedSeconds);
  }, [session, metrics, status]);
  const playerSeconds = session?.source === "rtl" && busy ? recordingSamples / session.sampleRateHz : playerPosition;
  const playbackActive = busy && session?.source === "sample";
  const prerollRemaining = playbackActive ? progress?.remainingMs ?? 0 : null;
  const d = metrics?.diagnostics;
  const decoderLocked = busy || !displayedSettings || (tab === "Player" && useSampleProfile);
  const receiving = connected && status === "running";
  const rtlAcquisition = busy && session?.source === "rtl";
  const activeIndex = activeFrame ? visibleEntries.findIndex(entry => entry.id === activeFrame.id) : -1;
  const frameCount = visibleEntries.length === entries.length ? String(entries.length) : `${visibleEntries.length}/${entries.length}`;
  const resetCapacityIndicator = (generation: "fgb" | "sgb") => {
    setCapacityClipped(capacityIndicators.current.clear(generation));
    playSound("filtered", receptionRef.current.volume);
  };
  const spectrum = (compact = false) => <Spectrum line={line} pendingLines={spectrumLines.current}
    playbackSpeed={session?.source === "sample" ? playerSpeed : 1}
    channels={channels} centerHz={session?.centerHz ?? center * 1e6}
    fftTop={fftTop} fftAutomatic={fftAutomatic} onFftTopChange={setFftTop}
    fgbClipped={capacityClipped.fgb} sgbClipped={capacityClipped.sgb}
    onFgbClipReset={() => resetCapacityIndicator("fgb")}
    onSgbClipReset={() => resetCapacityIndicator("sgb")}
    epoch={epoch} floor={base} range={range} average={average} speed={waterfallSpeed}
    sgbDetections={sgbDetections} fgbDetections={fgbDetections} fgbMaxCandidates={busy ? activeFgbMaxCandidates : settings?.fgbMaxCandidates ?? 10} compact={compact}
    automatic={waterfallAutomatic} calibrationDb={session?.source === "rtl" ? calibrationDb : 0} relative={session?.source === "sample"} />;
  const frameActions = <View style={[s.row, { padding: 8 }]}>
    <View style={s.fill}><Text style={[s.h3, { marginBottom: 0 }]}>FRAMES ({frameCount})</Text>
      {pastSession && <View style={[s.row, { gap: 4, marginTop: 4 }]}>
        <FolderClock size={12} color="#99baba" /><Text style={s.detail}>{formatSessionDate(storedSession.date)}</Text>
      </View>}
    </View>
    <Button iconOnly icon={FolderClock} title="Saved sessions" disabled={busy || historyPending || !historyReady} onPress={openSessions} />
    <Button iconOnly icon={Eraser} title="Clear frames" disabled={!entries.length || pastSession || historyPending} onPress={() => setConfirmClear(true)} />
    <Button iconOnly icon={Download} title="Export JSON" disabled={!entries.length || historyPending}
      onPress={() => { void exportJson().catch(reason => setError(`JSON export: ${String(reason)}`)); }} />
  </View>;

  return <View style={s.main}>
    {aboutOpen && <AboutPopup close={() => setAboutOpen(false)} onError={setError} />}
    {logsOpen && <Modal transparent animationType="fade" onRequestClose={() => setLogsOpen(false)}>
      <View style={s.popupBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setLogsOpen(false)} accessible={false} />
        <View style={[s.popup, { width: 750, maxHeight: "85%" }]} accessibilityViewIsModal>
          <View style={s.popupHeader}>
            <Text style={[s.h3, { marginBottom: 0 }]}>Error logs</Text>
            <Button iconOnly title="Close logs" icon={X} onPress={() => setLogsOpen(false)} />
          </View>
          <ScrollView style={{ flexShrink: 1 }}>
            {errorLogs.length ? [...errorLogs].reverse().map((entry, index) =>
              <Text key={index} style={s.p}>{new Date(entry.time).toLocaleString()} · {entry.message}</Text>)
              : <Text style={s.p}>No errors logged.</Text>}
          </ScrollView>
          <Button title="Download logs" icon={Download} onPress={() => {
            void loadLogs().then(entries => saveJson("sarsatsdr-error-logs.json", JSON.stringify(entries, null, 2)))
              .catch(reason => setError(`Could not export logs: ${String(reason)}`));
          }} />
        </View>
      </View>
    </Modal>}
    {frequencyFiltersOpen && <FrequencyFiltersPopup filters={reception.fgbFrequencyFilters} centerHz={Math.round(center * 1e6)}
      save={filters => changeReception("fgbFrequencyFilters", filters)} close={() => setFrequencyFiltersOpen(false)} />}
    <Text aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={s.tableMeasure} onLayout={event => {
        // Layout measurements can round down to whole pixels.
        setGlyphWidth((event.nativeEvent.layout.width + 1) / 10);
      }}>0000000000</Text>
    {confirmDefaults && <ActionPopup title={`Restore ${confirmDefaults} default settings?`} close={() => setConfirmDefaults(null)} actions={[
      { label: "Cancel", icon: X, run: () => {} },
      { label: "Restore default settings", icon: RefreshCw, kind: "stop", run: () => {
        if (confirmDefaults === "Audio") {
          const { filterInvalid: _invalid, filterOrbitographic: _system, fgbFrequencyFilters: _frequencies, ...audio } = receptionPreferencesSchema.parse({});
          replaceReception(audio);
        } else if (confirmDefaults === "Filtering") {
          const { filterInvalid, filterOrbitographic, fgbFrequencyFilters } = receptionPreferencesSchema.parse({});
          replaceReception({ filterInvalid, filterOrbitographic, ...(busy ? {} : { fgbFrequencyFilters }) });
        } else if (confirmDefaults === "Receiver" && info && settings) {
          const { center: defaultCenter, base, range, average, fftAutomatic, waterfallAutomatic, waterfallSpeed } = appPreferencesSchema.parse({});
          const { fgb, sgb, fgbNormal, fgbSelfTest, normalPrn, testPrn } = info.settings;
          replaceSaved({ base, range, average, fftAutomatic, waterfallAutomatic, waterfallSpeed,
            settings: { ...settings, fgb, sgb, fgbNormal, fgbSelfTest, normalPrn, testPrn } });
          tuneCenter(defaultCenter);
        } else if (info) {
          replaceSaved({ settings: info.settings, gain: 8, agc: true, calibrationDb: 0 });
        }
      } },
    ]} />}
    {confirmClear && <ActionPopup title="Clear all received frames?" close={() => setConfirmClear(false)} actions={[
      { label: "Cancel", icon: X, run: () => {} },
      { label: "Clear all frames", icon: Eraser, kind: "stop", run: () => {
        void history.clear().then(() => setSelected(null)).catch(reason => setError(`Could not clear frames: ${String(reason)}`));
      } },
    ]} />}
    {confirmDelete && <ActionPopup title={`Delete session ${formatSessionDate(confirmDelete)}?`} close={() => setConfirmDelete(null)} actions={[
      { label: "Cancel", icon: X, run: () => {} },
      { label: "Delete session", icon: Trash2, kind: "stop", run: () => {
        const date = confirmDelete;
        void historyAction(async () => {
          const wasLoaded = history.current.date === date;
          await history.remove(date);
          if (wasLoaded) { await history.initialize(); setSelected(null); }
          setSessionSummaries(await history.list());
        });
      } },
    ]} />}
    {sessionsOpen && !confirmDelete && <Modal transparent animationType="fade" onRequestClose={() => setSessionsOpen(false)}>
      <View style={s.popupBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setSessionsOpen(false)} accessible={false} />
        <View style={[s.popup, { width: 650, maxHeight: "85%" }]} accessibilityViewIsModal>
          <View style={s.popupHeader}><Text style={s.h3}>Saved sessions</Text>
            <Button iconOnly title="Close sessions" icon={X} onPress={() => setSessionsOpen(false)} />
          </View>
          {!!error && <Text accessibilityRole="alert" style={s.errorText}>{error}</Text>}
          {historyPending && <Text style={s.p}>Loading…</Text>}
          <ScrollView>
            {!sessionSummaries.length && !historyPending && <Text style={s.p}>No saved sessions.</Text>}
            {sessionSummaries.map(item => <View key={item.date} style={[s.row, { flexWrap: "nowrap", paddingVertical: 8 }]}>
              <View style={s.fill}><Text style={s.small}>{formatSessionDate(item.date)}</Text>
                <Text style={s.p}>{item.count} frame{item.count === 1 ? "" : "s"}</Text></View>
              <Button iconOnly title={`Load session ${formatSessionDate(item.date)}`} icon={FolderOpen} disabled={historyPending || busy}
                onPress={() => { void historyAction(async () => {
                  await history.load(item.date); setSelected(null); setSessionsOpen(false);
                }); }} />
              <Button iconOnly title={`Export session ${formatSessionDate(item.date)}`} icon={Download} disabled={historyPending || busy}
                onPress={() => { void historyAction(() => exportJson(item.date)); }} />
              <Button iconOnly title={`Delete session ${formatSessionDate(item.date)}`} icon={Trash2} kind="stop" disabled={historyPending || busy}
                onPress={() => setConfirmDelete(item.date)} />
            </View>)}
          </ScrollView>
        </View>
      </View>
    </Modal>}
    <View style={s.titlebar}><View style={s.brand}><RadioTower size={28} color="#3fe6e6" /><Text style={s.brandStrong}>SarsatSDR</Text>
      <Text style={s.brandSpan}>COSPAS-SARSAT · {((session?.centerHz ?? center * 1e6) / 1e6).toFixed(3)} MHz · FGB / SGB</Text></View>
      <View style={s.row}>
        <View style={s.row}><Led tone={connected ? "green" : undefined} /><Text style={s.connection}>
          {connected ? Platform.OS === "web" ? "CONNECTED" : "ONLINE" : "OFFLINE"} · RTL-SDR</Text></View>
        <View style={s.row}><Led tone={receiving ? "green" : undefined} />
          <Text numberOfLines={1} style={[s.connection, s.receivingLabel]}>{receiving ? "RECEIVING" : status === "retrying" ? "RETRYING" : "STOPPED"}</Text></View>
        <View style={s.activitySlot}>
          {recordingFile ? <View style={s.recordingBadge} accessibilityLabel="Recording">
            <Circle size={12} color="#ff4444" fill="#ff4444" />
            <RecordingProgress miniature />
          </View> : !rtlAcquisition && (session?.source === "sample" || playerSpeed !== 1) ? <View style={s.speedBadge}
              accessibilityLabel={`Playback speed ${playbackSpeedLabel(playerSpeed)}`}>
            <View style={[s.row, { gap: 4 }]}>{playerSpeed === 1 ? <Play size={13} color="#3fe6e6" /> : <FastForward size={13} color="#3fe6e6" />}
              {playerSpeed !== 1 && <Text style={s.speedText}>{playbackSpeedLabel(playerSpeed)}</Text>}</View>
            <View accessibilityLabel="Playback progress" accessibilityRole="progressbar"
              accessibilityValue={captureDuration ? { min: 0, max: captureDuration, now: Math.min(captureDuration, playerPosition) } : undefined}
              style={[s.progress, { width: 42, height: 3, marginTop: 0 }]}>
              <View style={[s.progressBar, { width: `${captureDuration ? clamp((playerSeekPreview ?? playerPosition) / captureDuration, 0, 1) * 100 : 0}%` }]} />
            </View>
          </View> : null}
        </View>
        <AcquisitionSpinner running={receiving} start={countdownStart} preferences={reception} play={playSound} />
        <Button iconOnly kind={busy ? "stop" : "primary"} icon={busy ? Square : Play}
          backgroundColor={busy ? "#4a1616" : undefined} title={busy ? "Stop reception" : "Start reception"}
          disabled={!connected || !preferencesReady || !historyReady || historyPending || recordingPending || status === "starting" || status === "stopping" || (!busy && (!settings || !info?.devices.length))}
          onPress={toggleReceiver} />
      </View></View>
    {!!error && <View accessibilityRole="alert" style={s.error}><Text style={s.errorText}><Text style={{ fontWeight: "bold" }}>ERROR </Text>{error}</Text>
      <Pressable accessibilityLabel="Dismiss error" onPress={() => setError("")}><Text style={[s.errorText, { fontSize: 22 }]}>×</Text></Pressable></View>}
    {tab === "Detection" && <View style={s.dashboard}>
      <View style={s.dashboardColumn}>
        <View style={s.dashboardTop} accessibilityLabel="Detection spectrum">{spectrum(true)}</View>
        <View style={s.dashboardBottom}>
          <View style={[s.row, { padding: 8, flexWrap: "nowrap" }]}>
            <Text style={[s.h3, { marginBottom: 0 }]}>FRAMES ({frameCount})</Text>
            {pastSession && <View style={[s.row, { gap: 4, flexWrap: "nowrap" }]}>
              <FolderClock size={12} color="#99baba" />
              <Text numberOfLines={1} style={[s.h3, { marginBottom: 0, color: "#99baba", letterSpacing: 0 }]}>
                {formatSessionDate(storedSession.date)}
              </Text>
            </View>}
          </View>
          <FrameTable entries={visibleEntries} active={activeFrame} select={setSelected} glyphWidth={glyphWidth} filtered={entries.length > 0} compact />
        </View>
      </View>
      <View style={s.dashboardColumn}>
        <View style={s.dashboardTop}><FrameDetail entry={activeFrame} compact /></View>
        <View style={s.dashboardBottom}><MapPanel entry={activeFrame} compact /></View>
      </View>
    </View>}
    {tab === "Frames" && <View style={s.split}>
      <View style={[s.splitColumn, { flex: 2 }]}>{frameActions}<FrameTable entries={visibleEntries} active={activeFrame} select={setSelected} glyphWidth={glyphWidth} filtered={entries.length > 0} /></View>
      <View style={[s.splitColumn, { flex: 3 }]}><FrameDetail entry={activeFrame} /></View>
    </View>}
    {tab === "Map" && <View style={s.fixedPage}><MapPanel entry={activeFrame} /></View>}
    {tab === "Detail" && <View style={s.fixedPage}><OfficialDetail key={activeFrame?.id} entry={activeFrame} /></View>}
    {tab === "Player" && <KeyboardAvoidingView style={s.fixedPage} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={[s.split, { padding: 0 }]}>
        <View style={{ flex: 3, minWidth: 0 }}>{spectrum(true)}</View>
        <View style={s.sideControls}>
          <ScrollView ref={inputScroll} style={s.fill} contentContainerStyle={{ gap: 6 }} keyboardShouldPersistTaps="handled"
            scrollEventThrottle={16} onScroll={event => { inputScrollOffset.current = event.nativeEvent.contentOffset.y; }}
            onLayout={revealFocusedInput}>
            <Select narrow label="WAV capture" disabled={busy || !savedReady} value={sample} onChange={value => changeSaved("sample", value)}
              items={(info?.samples ?? []).map(name => ({ label: name, value: name }))} />
            {transport?.pickFile && <Button icon={FolderOpen} title="OPEN WAV…" disabled={busy} onPress={() => { void pick(); }} />}
            <Check label="Validated capture profile" value={useSampleProfile} disabled={busy || !savedReady} onChange={value => changeSaved("useSampleProfile", value)} />
            <Check label="Explicit DC removal" value={useSampleProfile ? playback?.removeDc ?? false : removeDc}
              disabled={busy || !savedReady || useSampleProfile} onChange={value => changeSaved("removeDc", value)} />
            <NumberField style={{ flexShrink: 1 }} label="Noise preroll · ms" disabled={busy || useSampleProfile}
              value={prerollRemaining ?? (useSampleProfile ? playback?.noisePrerollMs ?? 0 : preroll)}
              onFocus={revealFocusedInput} onChange={value => changeSaved("preroll", value)} />
            <View style={s.row}>
              <View style={s.fill}>{rtlAcquisition
                ? <Button kind="primary" backgroundColor="#b71c1c" icon={Circle} title={recordingFile ? "RECORDING" : "RECORD"}
                    style={{ paddingHorizontal: 8 }}
                    disabled={status !== "running" || !!recordingFile || recordingPending || !transport?.startRecording}
                    onPress={() => { void changeRecording(true); }} />
                : <Button kind="primary" icon={playerSpeed === 1 ? Play : FastForward}
                    title={playerSpeed !== 1 ? playbackSpeedLabel(playerSpeed) : playbackActive ? prerollRemaining ? "PREROLL" : "PLAYING" : "PLAY"}
                    disabled={(busy && !(status === "running" && session?.source === "sample")) ||
                      historyPending || !historyReady || !connected || !info || !settings || !preferencesReady || !captureAvailable}
                    onPress={playCapture} />}</View>
              <View style={s.fill}><Button icon={Square} title="STOP"
                disabled={recordingPending || status === "stopping" || (!busy && playerPosition === 0 && playerSpeed === 1)}
                onPress={() => {
                  if (recordingFile) void changeRecording(false);
                  else if (busy) stop();
                  else { setPlayerPosition(0); updatePlayerSpeed(1); }
                }} /></View>
            </View>
          <PlayerTimestamp seconds={playerSeekPreview ?? playerSeconds}
            recording={!!recordingFile} prerollMs={playerSeekPreview === null ? prerollRemaining ?? 0 : 0} />
          {rtlAcquisition ? <Text style={[s.p, recordingFile && { color: "#ff8484" }]}>
            {recordingFile ? `${status === "retrying" || status === "starting" ? "RECORDING · waiting for acquisition recovery" : "RECORDING"}\n${recordingFile}\nSTOP saves the WAV without stopping reception.`
              : lastRecording ? `Saved: ${lastRecording}` : "Stereo I/Q WAV · PCM 16-bit\nDownload/SarsatSDR"}
            {!transport?.startRecording && "\nRecording requires the Android application."}
            </Text>
          : useSampleProfile ? playback ? <Text style={[s.p, { fontSize: 10, lineHeight: 14, marginTop: 4 }]}>
            Active profile: {playback.settings.fgb ? "FGB" : ""}{playback.settings.fgb && playback.settings.sgb ? " + " : ""}{playback.settings.sgb ? "SGB" : ""}
            {playback.settings.fgb && `\nOverPeak ${formatDecoderNumber(playback.settings.fgbOverPeakDb)} dB · Avg ${formatDecoderNumber(playback.settings.fgbAverage)}` +
              `\nRunTime ${playback.settings.fgbRuntimeMs} ms · Candidates ${playback.settings.fgbMaxCandidates}` +
              `\nPLL Alpha ${formatDecoderNumber(playback.settings.fgbAlpha)} · Beta ${formatDecoderNumber(playback.settings.fgbBeta)} · Zeta ${formatDecoderNumber(playback.settings.fgbZeta)}` +
              `\nMax corrections: BCH-1 ${playback.settings.fgbMaxErrors} · BCH-2 ${playback.settings.fgbBch2MaxErrors} · Header ${playback.settings.fgbHeaderErrors}`}
            </Text>
            : info ? <Text style={[s.p, { color: "#ff8484" }]}>No validated profile. Select manual mode.</Text>
            : <Text style={s.p}>Loading capture profiles...</Text>
            : <Text numberOfLines={2} style={s.p}>Manual mode: DSP settings from Settings.</Text>}
          </ScrollView>
        </View>
      </View>
      <CaptureProgress current={playerSeconds} duration={rtlAcquisition ? null : captureDuration} recording={!!recordingFile}
        preview={playerSeekPreview} onPreview={setPlayerSeekPreview}
        seekable={connected && !rtlAcquisition && (status === "idle" || (status === "running" && session?.source === "sample"))}
        onSeek={seconds => {
          setPlayerPosition(seconds);
          if (playbackActive) {
            pendingSeek.current = true;
            transport?.send({ type: "seek", seconds });
          }
        }} />
    </KeyboardAvoidingView>}
    {(tab === "Receiver" || tab === "Signal" || tab === "Settings") &&
    <KeyboardAvoidingView style={s.fill} enabled={tab === "Settings"} behavior={Platform.OS === "ios" ? "padding" : "height"}>
    <ScrollView ref={inputScroll} key={tab} style={s.fill} contentContainerStyle={{ paddingBottom: 12 }} keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16} onScroll={event => { inputScrollOffset.current = event.nativeEvent.contentOffset.y; }}
      onLayout={event => {
        if (tab === "Receiver") setReceiverHeight(event.nativeEvent.layout.height);
        if (tab === "Settings") revealFocusedInput();
      }}>
      {tab === "Receiver" && <>
        <View style={[s.split, { flex: undefined, height: receiverHeight || 500 }]}>
          <View style={{ flex: 3, minWidth: 0 }}>{spectrum(true)}</View>
          <View style={[s.sideControls, s.receiverControls]}>
          <CenterFrequency value={center} onChange={tuneCenter}
            disabled={!settings || (busy && (session?.source !== "rtl" || status !== "running"))} />
          <View style={[s.fieldset, { flexGrow: 1 }, decoderLocked && { opacity: .6 }]}><Text style={s.legend}>DECODERS</Text>
            <View style={s.decoderRow}>
              <Check compact label="FGB" value={displayedSettings?.fgb ?? false} disabled={decoderLocked} onChange={value => change("fgb", value)} />
              <View style={s.decoderModes}>
                <Check compact label="Normal" value={displayedSettings?.fgbNormal ?? true} disabled={decoderLocked || !displayedSettings?.fgb} onChange={value => change("fgbNormal", value)} />
                <Check compact label="Self Test" value={displayedSettings?.fgbSelfTest ?? true} disabled={decoderLocked || !displayedSettings?.fgb} onChange={value => change("fgbSelfTest", value)} />
              </View>
            </View>
            <View style={s.decoderRow}>
              <Check compact label="SGB" value={displayedSettings?.sgb ?? false} disabled={decoderLocked} onChange={value => change("sgb", value)} />
              <View style={s.decoderModes}>
                <Check compact label="Normal PRN" value={displayedSettings?.normalPrn ?? false} disabled={decoderLocked || !displayedSettings?.sgb} onChange={value => change("normalPrn", value)} />
                <Check compact label="Self Test PRN" value={displayedSettings?.testPrn ?? false} disabled={decoderLocked || !displayedSettings?.sgb} onChange={value => change("testPrn", value)} />
              </View>
            </View>
          </View>
          <Range stacked label="FFT Average" value={average} min={.01} max={.99} step={.01} onChange={value => changeSaved("average", value)} digits={2} />
          <View style={s.row}>
            <Check label="FFT Auto" value={fftAutomatic} onChange={value => changeSaved("fftAutomatic", value)} />
            <Check label="WF Auto" value={waterfallAutomatic} onChange={value => changeSaved("waterfallAutomatic", value)} />
          </View>
          <Range stacked label="WF Base" value={base} min={0} max={100} step={1} onChange={value => changeSaved("base", value)} disabled={waterfallAutomatic} />
          <Range stacked label="WF Range" value={range} min={0} max={100} step={1} onChange={value => changeSaved("range", value)} disabled={waterfallAutomatic} />
          <Range stacked label="WF Speed" value={waterfallSpeed} min={.25} max={4} step={.25}
            onChange={value => changeSaved("waterfallSpeed", value)} digits={2} />
          <View style={s.receiverFooter}>
            <Text style={[s.small, { flexShrink: 1 }]}>WF Duration: {(7 / waterfallSpeed).toFixed(1)} s</Text>
            <Button title={"Default\nSettings"} icon={RefreshCw} style={s.receiverDefaults}
              disabled={busy || !info || !settings || !preferencesReady} onPress={() => setConfirmDefaults("Receiver")} />
          </View>
          </View>
        </View>
      <View style={s.readouts}>
        <Readout label="RECEIVER STATUS">{status.toUpperCase()}</Readout>
        <Readout label="SOURCE">{session ? session.source === "rtl" ? "RTL-SDR · USB" : "WAV I/Q" : "—"}</Readout>
        <Readout label="I/Q RATE">{session ? `${(session.sampleRateHz / 1000).toFixed(1)} kS/s` : "—"}</Readout>
        <Readout label="PROCESSED SAMPLES">{metrics ? metrics.samples.toLocaleString("en-US") : "—"}</Readout>
        <Readout label="SOURCE TIME">{elapsed.toFixed(1)} s</Readout>
        <Readout label="STORED FRAMES">{entries.length} / 200</Readout>
      </View>
        <View style={s.metrics}>
          <Metric title="FGB ACQUISITION" rows={[["Peak / mean", `${d?.fgbMaxPeakDb.toFixed(2) ?? "—"} dB`],
            ["Candidates", String(d?.fgbCandidates ?? "—")], ["Sync votes", `${d?.fgbMaxSyncVotes ?? "—"} / 16`]]} />
          <Metric title="SGB ACQUISITION" rows={[["Max detection", d?.sgbMaxDetectionLevel.toFixed(2) ?? "—"],
            ["Candidates", String(d?.sgbCandidates ?? "—")], ["Quality / BCH rejects", d ? `${d.sgbQualityRejections} / ${d.sgbBchRejections}` : "—"]]} />
          <Metric title="RF FRONTEND" rows={[["Active preset", String(metrics?.gainIndex ?? "—")],
            ["Clipped I samples", String(metrics?.clippedSamples ?? "—")],
            ["Full BW", line?.fullBandwidthDbm == null ? "—" : `${(line.fullBandwidthDbm + calibrationDb).toFixed(1)} dBm`],
            ["RTL calibration", `${calibrationDb.toFixed(1)} dB`]]} />
        </View>
      </>}

      {tab === "Signal" && <Signal entry={activeFrame} />}

      {tab === "Settings" && <View style={s.settingsPage}>
        <View style={[s.fieldset, s.row, { flexWrap: "nowrap", paddingVertical: 12 }]}>
          <Text style={[s.h2, { marginBottom: 0 }]}>Version</Text><Text style={s.small}>{appConfig.expo.version}</Text>
          <View style={s.fill} />
          <Button iconOnly title="About SarsatSDR" icon={CircleHelp} onPress={() => setAboutOpen(true)} />
          <Button iconOnly title="Error logs" icon={ScrollText} onPress={() => {
            setLogsOpen(true);
            void loadLogs().then(setErrorLogs).catch(reason => setError(`Could not load error logs: ${String(reason)}`));
          }} />
          <Button title="Support the project" icon={Coffee} onPress={() => {
            setError("");
            void Linking.openURL("https://www.paypal.com/paypalme/fredericborry")
              .catch(reason => setError(`Could not open support link: ${String(reason)}`));
          }} />
        </View>
        <View style={s.fieldset}>
          <View style={[s.row, { justifyContent: "space-between" }]}><Text style={s.h2}>Filtering</Text>
            <Button title="Default Settings" icon={RefreshCw} disabled={!preferencesReady || busy} onPress={() => setConfirmDefaults("Filtering")} />
          </View>
          <View style={s.settingsGrid}>
            <Check label="Filter invalid frames" value={reception.filterInvalid} disabled={!preferencesReady}
              onChange={value => changeReception("filterInvalid", value)} />
            <Check label="Filter system frames" value={reception.filterOrbitographic} disabled={!preferencesReady}
              onChange={value => changeReception("filterOrbitographic", value)} />
          </View>
          <View style={[s.row, { marginTop: 8 }]}>
            <View style={[s.row, s.fill]}>
              {reception.fgbFrequencyFilters.map((filter, index) => <View key={index} style={[s.row, { gap: 4, flexWrap: "nowrap" }]}>
                <Check label={`${(((session && busy ? session.centerHz : center * 1e6) + filter.offsetHz) / 1e6).toFixed(3)} ±${filter.deviationHz / 1000} kHz`}
                  value={filter.enabled} disabled={!preferencesReady || (busy && filter.preDecoder)}
                  onChange={enabled => changeReception("fgbFrequencyFilters",
                    reception.fgbFrequencyFilters.map((row, n) => n === index ? { ...row, enabled } : row))} />
                {filter.preDecoder && <Badge text="PRE" tone="corrected" accessibilityLabel="Pre-decoder filter" />}
              </View>)}
            </View>
            <Button iconOnly title="Edit FGB frequency filters" icon={Pencil} disabled={!preferencesReady || busy}
              onPress={() => setFrequencyFiltersOpen(true)} />
          </View>
        </View>
        <View style={[s.fieldset, s.settingsBlock]}>
          <View style={[s.row, { justifyContent: "space-between" }]}><Text style={s.h2}>Audio</Text>
            <Button title="Default settings" icon={RefreshCw} disabled={!preferencesReady} onPress={() => setConfirmDefaults("Audio")} />
          </View>
          <View style={s.fieldset}><Text style={s.legend}>FGB FM demodulation</Text>
            <View style={s.settingsGrid}>
              <Check label="FGB FM audio (next start)" value={reception.fgbFm} disabled={!preferencesReady}
                onChange={value => changeReception("fgbFm", value)} />
              <Range label="FGB FM volume · %" value={Math.round(reception.fgbFmVolume * 100)} min={0} max={100} step={1}
                disabled={!preferencesReady || !reception.fgbFm} onChange={value => changeReception("fgbFmVolume", value / 100)} />
            </View>
          </View>
          <View style={s.fieldset}><Text style={s.legend}>Notifications</Text>
          <View style={s.settingsGrid}>
            <Check label="Valid frames" value={reception.notifications} disabled={!preferencesReady}
              onChange={value => changeReception("notifications", value)} />
            <Check label="Invalid frames" value={reception.invalidNotifications} disabled={!preferencesReady}
              onChange={value => changeReception("invalidNotifications", value)} />
            <Check label="Filtered frames" value={reception.filteredNotifications} disabled={!preferencesReady}
              onChange={value => changeReception("filteredNotifications", value)} />
            <Check label="Error message" value={reception.errorNotifications} disabled={!preferencesReady}
              onChange={value => changeReception("errorNotifications", value)} />
            <Range label="Notification volume · %" value={Math.round(reception.volume * 100)} min={0} max={100} step={1}
              disabled={!preferencesReady} onChange={value => changeReception("volume", value / 100)} />
          </View>
          </View>
          <View style={s.fieldset}><Text style={s.legend}>Countdown</Text>
          <View style={s.settingsGrid}>
            <Check label="FGB countdown" value={reception.countdown} disabled={!preferencesReady}
              onChange={value => changeReception("countdown", value)} />
            <NumberField label="Countdown duration · seconds" value={reception.countdownSeconds} disabled={!preferencesReady}
              onFocus={revealFocusedInput}
              onChange={value => changeReception("countdownSeconds", value)} />
            <Check label="Countdown beep" value={reception.countdownBeep} disabled={!preferencesReady}
              onChange={value => changeReception("countdownBeep", value)} />
            <Check label="Auto reload countdown" value={reception.autoReloadCountdown} disabled={!preferencesReady}
              onChange={value => changeReception("autoReloadCountdown", value)} />
            <Check label="Orbito countdown" value={reception.orbitoCountdown} disabled={!preferencesReady}
              onChange={value => changeReception("orbitoCountdown", value)} />
            <Check label="Invalid frames countdown" value={reception.invalidFramesCountdown} disabled={!preferencesReady}
              onChange={value => changeReception("invalidFramesCountdown", value)} />
          </View>
          </View>
        </View>
        <View style={[s.fieldset, s.settingsBlock]}>
          <View style={[s.row, { justifyContent: "space-between" }]}>
            <View style={s.row}>
              <Text style={[s.h2, { marginBottom: 0 }]}>RTL-SDR</Text>
              <Text style={[s.p, { marginTop: 0 }]}>921600 complex samples/s · Bias-T OFF</Text>
            </View>
            <Button title="Default settings" icon={RefreshCw} disabled={busy || !info || !preferencesReady} onPress={() => setConfirmDefaults("RTL-SDR")} />
          </View>
          <View style={s.fieldset}><Text style={s.legend}>USB</Text>
          <View style={s.settingsGrid}>
            <Select label="USB device" value={selectedDevice}
              onChange={setDevice} disabled={busy || !settings}
              items={[{ label: info?.devices.length ? "Select a device" : "No device detected", value: "" },
                ...(info?.devices ?? []).map(value => ({ value: `${value.bus}:${value.address}`,
                  label: `${value.vendorId.toString(16).padStart(4, "0")}:${value.productId.toString(16).padStart(4, "0")} · bus ${value.bus}, address ${value.address}` }))]} />
            <Button icon={Usb} title="REFRESH USB" disabled={busy} onPress={() => { void refresh().catch(reason => setError(String(reason))); }} />
            <NumberField style={s.setting} label="Initial gain preset · 0–11" value={gain} disabled={busy || !savedReady} onFocus={revealFocusedInput} onChange={value => changeSaved("gain", value)} />
            <View style={s.setting}><Check label="Front-End AGC" value={agc} disabled={busy || !savedReady} onChange={value => changeSaved("agc", value)} /></View>
            <NumberField style={s.setting} label="RTL calibration · dB" value={calibrationDb} disabled={!savedReady} onFocus={revealFocusedInput} onChange={value => changeSaved("calibrationDb", value)} />
          </View>
          </View>
          <View style={s.fieldset}><Text style={s.legend}>FGB</Text>
            <View style={s.settingsGrid}>
              {[0, 3, 6, 9].map(offset => <View key={offset} style={[s.row, { width: "100%", gap: 20 }]}>
                {numericSettings.slice(offset, Math.min(offset + 3, 10)).map(field => <NumberField key={field.key} style={s.setting} label={field.label} disabled={busy || !settings}
                  onFocus={revealFocusedInput} min={field.min ?? 0} max={field.max} formatValue={formatDecoderNumber}
                  value={settings?.[field.key]} onChange={value => change(field.key, value)} />)}
              </View>)}
            </View>
          </View>
          <View style={s.fieldset}><Text style={s.legend}>SGB</Text>
          <View style={s.settingsGrid}>
            {numericSettings.filter(field => !field.key.startsWith("fgb")).map(field => <NumberField key={field.key} style={s.setting} label={field.label} disabled={busy || !settings}
              onFocus={revealFocusedInput} min={field.min ?? 0} max={field.max} formatValue={formatDecoderNumber}
              value={settings?.[field.key]} onChange={value => change(field.key, value)} />)}
            <Select label="PRN alignment" value={String(settings?.prnAlignment ?? 2)} disabled={busy || !settings}
              onChange={value => change("prnAlignment", Number(value))}
              items={[{ label: "Early", value: "0" }, { label: "Norm", value: "1" }, { label: "Late", value: "2" }]} />
            <View style={s.setting}><Check label="SGB Quality Check" value={settings?.qualityCheck ?? true} disabled={busy || !settings} onChange={value => change("qualityCheck", value)} /></View>
            <View style={s.setting}><Check label="Show invalid / over-limit SGB BCH" value={settings?.showBchFailures ?? false} disabled={busy || !settings} onChange={value => change("showBchFailures", value)} /></View>
          </View>
          <Text style={s.p}>Search Depth: ±{((settings?.searchDepth ?? 9) * 1.2 / 9).toFixed(3)} kHz.</Text>
          </View>
        </View>
      </View>}
    </ScrollView></KeyboardAvoidingView>}
    <View style={s.nav}>
      {tabs.map(name => {
        const Icon = tabIcons[name];
        const arrow = (direction: -1 | 1) => <Pressable key={direction} accessibilityRole="button"
          accessibilityLabel={direction === -1 ? "Previous frame" : "Next frame"}
          disabled={activeIndex < 0 || activeIndex + direction < 0 || activeIndex + direction >= visibleEntries.length}
          onPress={() => setSelected(visibleEntries[activeIndex + direction].id)}
          style={[s.navArrow, (activeIndex < 0 || activeIndex + direction < 0 || activeIndex + direction >= visibleEntries.length) && { opacity: .3 }]}>
          {direction === -1 ? <ArrowBigLeft size={22} color="#00ffff" /> : <ArrowBigRight size={22} color="#00ffff" />}
        </Pressable>;
        return <View key={name} style={[s.navItem, name === "Frames" && { flex: 1.8 }]}>
          {name === "Frames" && arrow(-1)}
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: tab === name }}
            accessibilityLabel={name === "Frames" ? `Frames (${activeIndex + 1}/${visibleEntries.length})` : name}
            onPress={() => setTab(name)} style={[s.navTab, tab === name && s.navSelected]}>
            <Icon size={22} color={tab === name ? "#00ffff" : "#98a3a3"} />
            <Text style={[s.navLabel, tab === name && { color: "#00ffff" }]} numberOfLines={1}>
              {name === "Frames" ? `Frames (${activeIndex + 1}/${visibleEntries.length})` : name}</Text>
          </Pressable>
          {name === "Frames" && arrow(1)}
        </View>;
      })}
    </View>
  </View>;
}

const mono = Platform.select({ web: "Consolas,monospace", default: "monospace" });
const s = StyleSheet.create({
  popupBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.65)", justifyContent: "center", alignItems: "center" },
  popup: { minWidth: 250, maxWidth: "90%", gap: 8, padding: 16, borderRadius: 10, borderWidth: 1,
    borderColor: "#335555", backgroundColor: "#002222" },
  popupHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 },
  qrPopupContent: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 },
  qrActionRow: { flexDirection: "row", alignItems: "center" },
  qrRadio: { width: 44, minHeight: 44, marginLeft: 24, alignItems: "center", justifyContent: "center" },
  qrRadioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#3fe6e6" },
  main: { flex: 1, backgroundColor: "#001000" },
  titlebar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: "#002222", minHeight: 58, paddingVertical: 5, paddingHorizontal: 20 },
  brand: { flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "center", flexShrink: 1 },
  brandStrong: { fontSize: 20, letterSpacing: 1, color: "#3fe6e6", fontWeight: "700" },
  brandSpan: { fontSize: 10, letterSpacing: 1.3, color: "#99baba" },
  connection: { fontSize: 10, color: "#ffffff", letterSpacing: .5 },
  receivingLabel: { width: 74, flexShrink: 0 },
  activitySlot: { width: 64, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  speedBadge: { alignItems: "center", gap: 4, paddingHorizontal: 5, paddingVertical: 4,
    borderRadius: 4, borderWidth: 1, borderColor: "#3fe6e6", backgroundColor: "#003333" },
  speedText: { fontSize: 11, fontWeight: "700", color: "#3fe6e6" },
  recordingBadge: { alignItems: "center", gap: 5, padding: 4, borderWidth: 1, borderColor: "#ff4444", borderRadius: 4 },
  fill: { flex: 1, minHeight: 0, minWidth: 0 },
  dashboard: { flex: 1, minHeight: 0, flexDirection: "row", padding: 6, gap: 6 },
  dashboardColumn: { flex: 1, minWidth: 0, minHeight: 0, gap: 6 },
  dashboardTop: { flex: 1.08, minHeight: 0, overflow: "hidden", borderWidth: 1, borderColor: "#003333", borderRadius: 8 },
  dashboardBottom: { flex: 1, minHeight: 0, overflow: "hidden", borderWidth: 1, borderColor: "#003333", borderRadius: 8 },
  split: { flex: 1, minHeight: 0, flexDirection: "row", padding: 8, gap: 8 },
  splitColumn: { flex: 1, minWidth: 0, minHeight: 0, borderWidth: 1, borderColor: "#003333", borderRadius: 8, overflow: "hidden" },
  fixedPage: { flex: 1, minHeight: 0, padding: 8 },
  sideControls: { flex: 1, minWidth: 0, minHeight: 0, padding: 10, gap: 6, backgroundColor: "#001a1a",
    borderWidth: 1, borderColor: "#003333", borderRadius: 8 },
  receiverControls: { padding: 8, gap: 2 },
  receiverFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4 },
  receiverDefaults: { paddingHorizontal: 8, paddingVertical: 4, gap: 6 },
  detailPane: { flex: 1, minHeight: 0, padding: 10, backgroundColor: "#001a1a", overflow: "hidden" },
  fullDetail: { padding: 10, backgroundColor: "#001a1a" },
  frameHeader: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
  frameHeaderTitle: { flex: 1, marginBottom: 0 },
  frameHeaderTime: { flex: 1.1, textAlign: "right", fontSize: 10, color: "#ffffff" },
  frameHeaderMode: { flex: 1.4, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center" },
  frameHeaderText: { fontSize: 10, color: "#ffffff" },
  summaryColumns: { flex: 1, minHeight: 0, flexDirection: "row", gap: 12 },
  summaryColumn: { flex: 1, minWidth: 0, gap: 3 },
  summaryBase: { gap: 3 },
  locationRow: { flexDirection: "row", alignItems: "stretch", gap: 6 },
  locationCopy: { width: 44, minHeight: 44, justifyContent: "center", alignItems: "center", borderWidth: 1,
    borderColor: "#335555", borderRadius: 6, backgroundColor: "#002222" },
  summaryControl: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 },
  summaryMeasure: { position: "absolute", left: 0, right: 0, top: 0, opacity: 0 },
  summaryLine: { fontSize: 11, lineHeight: 15, color: "#ffffff" },
  summaryLabel: { fontSize: 11, color: "#00ffff", fontWeight: "bold" },
  emergencyLabel: { color: "#ff4444" },
  metadataGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  metadataColumn: { flexBasis: 250, flexGrow: 1, minWidth: 0 },
  fieldSections: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 10, marginTop: 12 },
  fieldSection: { flexBasis: 300, flexGrow: 1, minWidth: 0, borderWidth: 1, borderColor: "#003333", padding: 8 },
  fieldSectionTitle: { fontSize: 11, fontWeight: "bold", color: "#00ffff", marginBottom: 6 },
  fullFieldRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 2, borderBottomWidth: 1, borderBottomColor: "#003333" },
  mapPane: { flex: 1, minHeight: 0, padding: 10, backgroundColor: "#001a1a" },
  mapHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  mapContent: { flex: 1, minHeight: 0, flexDirection: "row", gap: 8 },
  mapActions: { width: 64, gap: 6 },
  emptyPane: { flex: 1, padding: 12, alignItems: "center", justifyContent: "center", gap: 8 },
  mapLink: { flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 8, backgroundColor: "#245cad" },
  mapLinkText: { fontSize: 10, color: "#fff", textAlign: "center" },
  nav: { flexDirection: "row", flexShrink: 0, backgroundColor: "#001a1a", borderTopWidth: 1, borderTopColor: "#335555", paddingVertical: 5, paddingHorizontal: 4, gap: 2 },
  navItem: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center" },
  navTab: { flex: 1, minWidth: 0, minHeight: 52, alignItems: "center", justifyContent: "center", gap: 3, borderRadius: 12 },
  navSelected: { backgroundColor: "#004444" },
  navLabel: { fontSize: 10, color: "#98a3a3" },
  navArrow: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  button: { flexDirection: "row", gap: 8, borderWidth: 1, borderColor: "#335555", borderRadius: 12, paddingVertical: 10, paddingHorizontal: 16, backgroundColor: "#003333", minHeight: 48, justifyContent: "center", alignItems: "center" },
  buttonText: { color: "#ffffff", fontSize: 13, flexShrink: 1 },
  iconButton: { width: 48, height: 48, minHeight: 48, borderRadius: 8, paddingHorizontal: 0, paddingVertical: 0 },
  primary: { backgroundColor: "#00885f", borderColor: "#00885f" },
  check: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 40 },
  box: { width: 20, height: 20, borderWidth: 1, borderColor: "#557777", borderRadius: 3, backgroundColor: "#001a1a", alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: "#00885f", borderColor: "#00885f" },
  tick: { color: "#fff", fontSize: 14, lineHeight: 16 },
  small: { fontSize: 12, color: "#ffffff" },
  field: { gap: 5 },
  label: { fontSize: 11, fontWeight: "bold", color: "#00ffff" },
  input: { borderWidth: 1, borderColor: "#335555", borderRadius: 6, backgroundColor: "#001a1a", color: "#ffffff", paddingVertical: 6, paddingHorizontal: 8, minWidth: 118, fontSize: 14 },
  bigInput: { fontFamily: mono, fontSize: 20, color: "#00ffff", width: 170 },
  picker: { borderWidth: 1, borderColor: "#335555", backgroundColor: "#001a1a", borderRadius: 2 },
  range: { flexDirection: "row", alignItems: "center", gap: 6 },
  toolbar: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 14, alignItems: "center", padding: 15, paddingHorizontal: 18, backgroundColor: "#001a1a", borderBottomWidth: 1, borderBottomColor: "#003333" },
  fieldset: { borderWidth: 1, borderColor: "#335555", borderRadius: 12, paddingVertical: 6, paddingHorizontal: 12, backgroundColor: "#001a1a" },
  legend: { fontSize: 10, color: "#99baba", letterSpacing: 1, marginBottom: 2 },
  readouts: { flexDirection: "row", flexWrap: "wrap", gap: 1, backgroundColor: "#003333", margin: 15, marginHorizontal: 18, borderWidth: 1, borderColor: "#003333", borderRadius: 3, overflow: "hidden" },
  readout: { flexGrow: 1, flexBasis: 150, backgroundColor: "#001a1a", paddingVertical: 11, paddingHorizontal: 13 },
  readoutLabel: { color: "#99baba", fontSize: 9, letterSpacing: .8, marginBottom: 8 },
  readoutValue: { fontFamily: mono, fontSize: 14, color: "#ffffff" },
  displayControls: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", gap: 12, paddingVertical: 12, paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: "#003333" },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 13, paddingVertical: 15, paddingHorizontal: 18 },
  metric: { flexGrow: 1, flexBasis: 260, backgroundColor: "#001a1a", borderWidth: 1, borderColor: "#003333", borderRadius: 12, paddingVertical: 12, paddingHorizontal: 15 },
  metricRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  h3: { fontSize: 10, letterSpacing: 1, marginBottom: 12, color: "#00ffff", fontWeight: "bold" },
  dt: { color: "#99baba", fontSize: 12 },
  dd: { fontFamily: mono, fontSize: 12, color: "#ffffff" },
  panel: { margin: 15, marginHorizontal: 18, backgroundColor: "#001a1a", borderWidth: 1, borderColor: "#003333", borderRadius: 12, padding: 17 },
  h2: { fontSize: 12, letterSpacing: 1, marginBottom: 18, color: "#00ffff", fontWeight: "bold" },
  h2Small: { fontSize: 11, fontWeight: "normal", letterSpacing: 0, color: "#99baba" },
  p: { fontSize: 11, color: "#99baba", lineHeight: 19, marginTop: 8 },
  progress: { height: 7, backgroundColor: "#003333", borderRadius: 3, marginTop: 10, overflow: "hidden" },
  progressBar: { height: 7, backgroundColor: "#00ffff" },
  progressTime: { fontFamily: mono, fontSize: 11, color: "#3fe6e6", minWidth: 42 },
  empty: { color: "#99baba", textAlign: "center", fontSize: 13 },
  emptyStrong: { fontSize: 18, color: "#00ffff" },
  tr: { flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: "#003333" },
  th: { backgroundColor: "#003333", borderBottomColor: "#335555" },
  thText: { color: "#99baba", fontSize: frameTableFontSize, paddingVertical: 11, paddingHorizontal: 9 },
  td: { fontSize: frameTableFontSize, paddingVertical: 10, paddingHorizontal: 9, color: "#ffffff" },
  tableMeasure: { position: "absolute", opacity: 0, fontFamily: mono, fontSize: frameTableFontSize },
  tableBadges: { alignItems: "flex-start", gap: 2, paddingHorizontal: 9 },
  tableModeIcon: { paddingVertical: 10 },
  cell: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", paddingHorizontal: 4 },
  link: { color: "#00ffff", textDecorationLine: "underline" },
  mono: { fontFamily: mono },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginVertical: 4 },
  badge: { borderWidth: 1, paddingVertical: 2, paddingHorizontal: 5, borderRadius: 2, fontFamily: mono, fontSize: frameBadgeFontSize, overflow: "hidden" },
  valid: { color: "#00ff00", backgroundColor: "#003000", borderColor: "#00885f" },
  invalid: { color: "#ff8484", backgroundColor: "#330f0f", borderColor: "#883333" },
  corrected: { color: "#ffdd66", backgroundColor: "#332600", borderColor: "#998500" },
  detail: { fontSize: 11, color: "#99baba", marginTop: 4 },
  code: { fontSize: 12, color: "#ffffff" },
  fieldName: { flexBasis: "45%", color: "#99baba", fontSize: 12 },
  fieldValue: { flex: 1, fontSize: 12, color: "#ffffff" },
  trace: { backgroundColor: "#001000", borderWidth: 1, borderColor: "#335555", marginVertical: 15 },
  traceHeader: { paddingVertical: 9, paddingHorizontal: 12, backgroundColor: "#002222", flexDirection: "row", justifyContent: "space-between" },
  traceText: { color: "#99baba", fontSize: 11 },
  settingsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 20, paddingVertical: 16 },
  settingsPage: { padding: 18, gap: 24 },
  settingsBlock: { gap: 16, paddingVertical: 12 },
  decoderRow: { flexDirection: "row", alignItems: "center", gap: 12, flexGrow: 1 },
  decoderModes: { flex: 1, alignSelf: "stretch", justifyContent: "space-around" },
  setting: { flexBasis: 260, flexGrow: 1 },
  statusbar: { borderTopWidth: 1, borderTopColor: "#003333", backgroundColor: "#003333", flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 10, paddingVertical: 9, paddingHorizontal: 18 },
  status: { fontSize: 10, color: "#99baba" },
  led: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#555555" },
  error: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#330f0f", borderBottomWidth: 1, borderBottomColor: "#883333", paddingVertical: 12, paddingHorizontal: 18 },
  errorText: { color: "#ff8484", fontSize: 12, flexShrink: 1 },
});
