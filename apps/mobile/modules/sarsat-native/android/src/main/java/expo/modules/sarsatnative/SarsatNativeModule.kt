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

package expo.modules.sarsatnative

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.ContentValues
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.net.Uri
import android.provider.MediaStore
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.concurrent.thread

class SarsatNativeModule : Module() {
  private val context: Context get() = requireNotNull(appContext.reactContext)
  private val usb: UsbManager get() = context.getSystemService(UsbManager::class.java)
  private val samplesDir: File get() = File(context.filesDir, "samples").apply { mkdirs() }
  private var engine: Thread? = null
  private var connection: UsbDeviceConnection? = null
  private var fmTrack: AudioTrack? = null
  @Volatile private var rtlActive = false
  private var rtlCenterHz: String? = null
  private data class ReceiverIdentity(val vendor: Int, val product: Int, val serial: String?)
  private var receiverIdentity: ReceiverIdentity? = null
  private data class Recording(val uri: Uri, val descriptor: ParcelFileDescriptor, val name: String,
                               val centerHz: String?)
  private val recordingLock = Any()
  private var recording: Recording? = null

  private fun startRecording() = synchronized(recordingLock) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q)
      throw CodedException("I/Q recording to shared storage requires Android 10 or later")
    if (!rtlActive || engine == null) throw CodedException("I/Q recording requires a running RTL-SDR acquisition")
    if (recording != null) throw CodedException("An I/Q recording is already active")
    val name = "capture-${SimpleDateFormat("dd-MM-yyyy_HH-mm-ss", Locale.US).format(Date())}.wav"
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, name)
      put(MediaStore.MediaColumns.MIME_TYPE, "audio/wav")
      put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/SarsatSDR")
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val resolver = context.contentResolver
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
      ?: throw CodedException("Could not create I/Q capture in Download/SarsatSDR")
    var descriptor: ParcelFileDescriptor? = null
    try {
      val opened = resolver.openFileDescriptor(uri, "rw")
        ?: throw CodedException("Could not open I/Q WAV output")
      descriptor = opened
      val storedName = resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (!cursor.moveToFirst()) throw CodedException("Could not read the I/Q capture filename")
        cursor.getString(0)
      } ?: throw CodedException("Could not read the I/Q capture filename")
      NativeEngine.startRecording(opened.fd)
      recording = Recording(uri, opened, storedName, rtlCenterHz)
      sendEvent("onRecording", mapOf("file" to storedName))
    } catch (error: Exception) {
      try { descriptor?.close() } catch (cleanup: Exception) { error.addSuppressed(cleanup) }
      try { resolver.delete(uri, null, null) } catch (cleanup: Exception) { error.addSuppressed(cleanup) }
      throw error
    }
  }

  private fun finishRecording() = synchronized(recordingLock) {
    val current = recording ?: return@synchronized
    recording = null
    try {
      current.descriptor.use { NativeEngine.stopRecording() }
      val values = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
      if (context.contentResolver.update(current.uri, values, null, null) != 1)
        throw CodedException("Could not publish the I/Q WAV capture")
      sendEvent("onRecording", mapOf("file" to null, "saved" to "Download/SarsatSDR/${current.name}"))
    } catch (error: Exception) {
      sendEvent("onRecording", mapOf("file" to null))
      throw CodedException("Could not finalize I/Q capture; output retained in Download/SarsatSDR/${current.name}: ${error.message}")
    }
  }

  private fun finishSession() {
    try { finishRecording() }
    finally {
      receiverIdentity = null
      context.stopService(Intent(context, ReceptionService::class.java))
    }
  }

  @Synchronized
  private fun resetFm() {
    fmTrack?.release()
    fmTrack = null
  }

  @Synchronized
  private fun setFmVolume(volume: Double) {
    fmTrack?.setVolume(volume.toFloat())
  }

  @Synchronized
  private fun writeFm(pcm: String, volume: Double) {
    val bytes = Base64.decode(pcm, Base64.NO_WRAP)
    val rate = 12000
    val encoding = AudioFormat.ENCODING_PCM_16BIT
    val channels = AudioFormat.CHANNEL_OUT_MONO
    val track = fmTrack ?: AudioTrack.Builder()
      .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
      .setAudioFormat(AudioFormat.Builder().setSampleRate(rate).setEncoding(encoding).setChannelMask(channels).build())
      .setTransferMode(AudioTrack.MODE_STREAM)
      .setBufferSizeInBytes(maxOf(rate * 2 / 4, AudioTrack.getMinBufferSize(rate, channels, encoding)))
      .build().also {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) it.setStartThresholdInFrames(rate / 50)
        fmTrack = it
      }
    track.setVolume(volume.toFloat())
    val written = track.write(bytes, 0, bytes.size, AudioTrack.WRITE_NON_BLOCKING)
    if (written < 0) {
      resetFm()
      throw CodedException("FM PCM output failed (AudioTrack code $written)")
    }
    if (written > 0 && track.playState != AudioTrack.PLAYSTATE_PLAYING) track.play()
  }

  private fun supported(device: UsbDevice) =
    NativeEngine.supportedIds().contains(device.vendorId shl 16 or device.productId)

  private fun location(device: UsbDevice): Pair<Int, Int> {
    val parts = device.deviceName.split('/')
    return (parts.getOrNull(parts.size - 2)?.toIntOrNull() ?: 0) to (parts.lastOrNull()?.toIntOrNull() ?: 0)
  }

  private fun devices() = usb.deviceList.values.filter(::supported)

  private fun runCapture(arguments: List<String>, promise: Promise, rtl: Boolean,
                         inputDescriptor: ParcelFileDescriptor? = null) {
    rtlActive = rtl
    rtlCenterHz = if (rtl) arguments.getOrNull(arguments.indexOf("--frequency-hz") + 1) else null
    engine = thread(name = "sarsat-engine") {
      val sink = object : NativeEngine.Sink {
        override fun onLine(stream: Int, bytes: ByteArray) {
          sendEvent("onLine", mapOf("stream" to stream, "line" to String(bytes, Charsets.UTF_8)))
        }
      }
      var code = 1
      try {
        code = NativeEngine.run(arguments.toTypedArray(), sink)
      } catch (error: Throwable) {
        sendEvent("onLine", mapOf("stream" to 2, "line" to "cospas-cli: ${error.message}"))
      } finally {
        rtlActive = false
        connection?.close()
        connection = null
        try { inputDescriptor?.close() } catch (error: Exception) {
          code = 1
          sendEvent("onLine", mapOf("stream" to 2, "line" to "WAV input: ${error.message}"))
        }
        engine = null
        sendEvent("onExit", mapOf("code" to code))
      }
    }
    promise.resolve(null)
  }

  private fun withUsbPermission(device: UsbDevice, granted: () -> Unit, denied: () -> Unit) {
    if (usb.hasPermission(device)) return granted()
    val action = "${context.packageName}.USB_PERMISSION"
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(receiverContext: Context, intent: Intent) {
        context.unregisterReceiver(this)
        if (intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)) granted() else denied()
      }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
      context.registerReceiver(receiver, IntentFilter(action), Context.RECEIVER_NOT_EXPORTED)
    else
      context.registerReceiver(receiver, IntentFilter(action))
    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    usb.requestPermission(device, PendingIntent.getBroadcast(context, 0, Intent(action).setPackage(context.packageName), flags))
  }

  override fun definition() = ModuleDefinition {
    Name("SarsatNative")
    Events("onLine", "onExit", "onRecording")

    Function("samplesDirectory") { samplesDir.absolutePath }

    Function("listSamples") {
      val saved = context.getSharedPreferences("picked-captures", Context.MODE_PRIVATE)
      if (saved.all.isNotEmpty() && !saved.edit().clear().commit())
        throw CodedException("Could not clear legacy WAV selections")
      context.assets.list("samples")?.filter { it.endsWith(".wav") }?.sorted() ?: emptyList<String>()
    }

    Function("readAsset") { name: String ->
      context.assets.open("samples/$name").bufferedReader().use { it.readText() }
    }

    Function("devices") {
      devices().map { device ->
        val (bus, address) = location(device)
        mapOf("vendorId" to device.vendorId, "productId" to device.productId, "bus" to bus, "address" to address)
      }
    }

    AsyncFunction("settings") { promise: Promise ->
      thread {
        val lines = StringBuilder()
        val code = NativeEngine.run(arrayOf("settings", "--json"), object : NativeEngine.Sink {
          override fun onLine(stream: Int, bytes: ByteArray) {
            if (stream == 1) lines.append(String(bytes, Charsets.UTF_8))
          }
        })
        if (code == 0) promise.resolve(lines.toString()) else promise.reject(CodedException("Could not read native settings"))
      }
    }

    AsyncFunction("prepareSample") { name: String, promise: Promise ->
      thread {
        try {
          val target = File(samplesDir, name)
          if (!target.exists()) {
            val partial = File(samplesDir, "$name.part")
            context.assets.open("samples/$name").use { input -> partial.outputStream().use { input.copyTo(it, 1 shl 20) } }
            if (!partial.renameTo(target)) throw IllegalStateException("could not rename the file")
          }
          promise.resolve(target.absolutePath)
        } catch (error: Throwable) {
          promise.reject(CodedException("Could not copy the sample: ${error.message}"))
        }
      }
    }

    AsyncFunction("wavDuration") { input: String, promise: Promise ->
      thread {
        try {
          val duration = if (input.startsWith("content://")) {
            val descriptor = context.contentResolver.openFileDescriptor(Uri.parse(input), "r")
              ?: throw IllegalStateException("Could not open the selected WAV capture")
            descriptor.use { NativeEngine.wavDuration("/proc/self/fd/${it.fd}") }
          } else NativeEngine.wavDuration(input)
          promise.resolve(duration)
        } catch (error: Exception) {
          promise.reject(CodedException("Could not read WAV duration: ${error.message}"))
        }
      }
    }

    AsyncFunction("start") { arguments: List<String>, promise: Promise ->
      if (engine != null) return@AsyncFunction promise.reject(CodedException("Session already active"))
      synchronized(recordingLock) {
        val current = recording
        val center = arguments.getOrNull(arguments.indexOf("--frequency-hz") + 1)
        if (current != null && (arguments.firstOrNull() != "receive" || current.centerHz != center))
          finishRecording()
      }
      if (arguments.firstOrNull() != "receive") {
        val inputIndex = arguments.indexOf("--input") + 1
        val input = arguments.getOrNull(inputIndex)
        if (inputIndex > 0 && input?.startsWith("content://") == true) {
          val descriptor = context.contentResolver.openFileDescriptor(Uri.parse(input), "r")
            ?: throw CodedException("Could not open the selected WAV capture")
          try {
            val direct = arguments.toMutableList()
            direct[inputIndex] = "/proc/self/fd/${descriptor.fd}"
            runCapture(direct, promise, false, descriptor)
          } catch (error: Exception) {
            try { descriptor.close() } catch (cleanup: Exception) { error.addSuppressed(cleanup) }
            throw error
          }
        } else runCapture(arguments, promise, false)
        return@AsyncFunction
      }
      val bus = arguments.indexOf("--bus").takeIf { it >= 0 }?.let { arguments[it + 1].toInt() }
      val address = arguments.indexOf("--address").takeIf { it >= 0 }?.let { arguments[it + 1].toInt() }
      var candidates = devices().filter { bus == null || location(it) == (bus to address) }
      val identity = receiverIdentity
      val relocated = candidates.isEmpty() && identity?.serial != null
      if (relocated && identity != null)
        candidates = devices().filter { it.vendorId == identity.vendor && it.productId == identity.product }
      if (candidates.isEmpty())
        return@AsyncFunction promise.reject(CodedException("Selected RTL-SDR USB device is unavailable"))
      val device = candidates.singleOrNull()
        ?: return@AsyncFunction promise.reject(CodedException("Connect a single compatible RTL-SDR device (OTG)"))
      withUsbPermission(device, granted = {
        val serial = device.serialNumber
        if (identity != null && (device.vendorId != identity.vendor || device.productId != identity.product ||
            (identity.serial != null && serial != identity.serial)))
          return@withUsbPermission promise.reject(CodedException("Selected RTL-SDR USB device is unavailable; receiver serial does not match"))
        val opened = usb.openDevice(device)
          ?: return@withUsbPermission promise.reject(CodedException("Could not open the RTL-SDR USB device"))
        connection = opened
        receiverIdentity = ReceiverIdentity(device.vendorId, device.productId, serial)
        val filtered = mutableListOf<String>()
        var n = 0
        while (n < arguments.size) {
          if (arguments[n] == "--bus" || arguments[n] == "--address") n += 2 else filtered += arguments[n++]
        }
        filtered += listOf("--usb-fd", opened.fileDescriptor.toString())
        val service = Intent(context, ReceptionService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(service) else context.startService(service)
        runCapture(filtered, promise, true)
      }, denied = { promise.reject(CodedException("USB permission denied")) })
    }

    Function("stop") { NativeEngine.stop() }
    Function("setPlaybackSpeed") { speed: Int -> NativeEngine.setPlaybackSpeed(speed) }
    AsyncFunction("startRecording") { startRecording() }
    AsyncFunction("stopRecording") { finishRecording() }
    AsyncFunction("finishSession") { finishSession() }
    Function("writeFm") { pcm: String, volume: Double -> writeFm(pcm, volume) }
    Function("setFmVolume") { volume: Double -> setFmVolume(volume) }
    Function("resetFm") { resetFm() }
    OnDestroy {
      resetFm()
      NativeEngine.stop()
      try { finishSession() }
      catch (error: Exception) { android.util.Log.e("SarsatNative", "Could not finalize I/Q capture on shutdown", error) }
    }
  }
}
