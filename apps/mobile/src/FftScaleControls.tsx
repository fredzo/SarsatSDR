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

import { Pressable, StyleSheet, View } from "react-native";
import { Minus, Plus } from "lucide-react-native";
import { adjustFftMaxDb, fftMaxDb, fftMaxLimitDb, fftMinDb } from "@sarsat/shared/spectrum-display";

export function FftScaleControls({ top, onChange }: { top: number; onChange: (top: number) => void }) {
  return <View style={styles.controls} accessibilityLabel={`FFT scale ${fftMinDb} to ${top} dB`}>
    {([1, -1] as const).map(direction => {
      const Icon = direction === 1 ? Plus : Minus;
      const disabled = direction === 1 ? top >= fftMaxLimitDb : top <= fftMaxDb;
      return <Pressable key={direction} accessibilityRole="button"
        accessibilityLabel={direction === 1 ? "Increase FFT upper limit by 10 dB" : "Decrease FFT upper limit by 10 dB"}
        accessibilityState={{ disabled }} disabled={disabled} hitSlop={4}
        onPress={() => onChange(adjustFftMaxDb(top, direction))}
        style={({ pressed }) => [styles.button, (disabled || pressed) && { opacity: disabled ? .4 : .7 }]}>
        <Icon size={20} color="#ffffff" />
      </Pressable>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  controls: { position: "absolute", top: 4, right: 4, gap: 8 },
  button: { width: 36, height: 36, alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: "#335555", borderRadius: 6, backgroundColor: "#003333" },
});
