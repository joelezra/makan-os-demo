package my.makan.hardware.usbserial

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * USB lines through Android's USB host API, one per vendor:product, each
 * named by that pair in its events. A `ch340` line is a WCH CH340/CH341 cable
 * (the Aclas OS2 scale's): the kernel's ch341 driver holds /dev/ttyUSB0, but
 * SELinux keeps an app off that node, so the app claims the USB interface
 * itself (detaching the kernel driver) and sets the line up the way Linux's
 * drivers/usb/serial/ch341.c does: read the chip version, serial init, the
 * divisor and prescaler for the baud rate, 8N1, DTR and RTS on. A `none` line
 * is a device that speaks over plain bulk endpoints with no set-up (the X990
 * card terminal, 33d9:9a05, on its interface 0).
 *
 * It opens only the vendor:product it is asked for, never another device (the
 * iMin's built-in scanner is a USB UART its own service owns). Bytes go to JS
 * as `onBytes` events; a pulled cable or a failed read closes the line and
 * sends `onClosed`. JS tries `open` again every couple of seconds. `write`
 * answers how many bytes the device took, or -1 when the line is not open or
 * the write failed.
 *
 * Permission: Android grants USB access per plugged-in device, so a pulled and
 * replugged cable is a new device with no permission. Each new device (its
 * /dev/bus/usb name) is asked for once; a refusal is not asked again until the
 * cable is replugged. With the station set as the default app for the cable
 * at set-up ("use by default", the manifest's USB_DEVICE_ATTACHED filter that
 * app.plugin.js adds), Android grants it on every replug and nobody is asked.
 * The match is by vendor:product only, never by USB path: the path changes
 * between plugs (3-1.2.4, then 3-1.2.3 on the iMin).
 */
class UsbSerialModule : Module() {
  /** The open lines, by vendor:product. */
  private val lines = mutableMapOf<Pair<Int, Int>, Line>()
  /** The devices already asked for permission, by their /dev/bus/usb name: a replugged cable gets a new name and is asked again. */
  private val askedFor = mutableSetOf<String>()

  override fun definition() = ModuleDefinition {
    Name("MakanUsbSerial")
    Events("onBytes", "onClosed")

    // interfaceIndex -1: the first interface with a bulk IN endpoint. setup: "ch340" or "none".
    AsyncFunction("open") { vendorId: Int, productId: Int, interfaceIndex: Int, setup: String, baudRate: Int ->
      synchronized(this@UsbSerialModule) { open(vendorId, productId, interfaceIndex, setup, baudRate) }
    }

    AsyncFunction("write") { vendorId: Int, productId: Int, bytes: List<Int> ->
      val line = synchronized(this@UsbSerialModule) { lines[vendorId to productId] }
      line?.write(ByteArray(bytes.size) { bytes[it].toByte() }) ?: -1
    }

    Function("close") { vendorId: Int, productId: Int ->
      synchronized(this@UsbSerialModule) { closeLine(vendorId to productId, tell = false) }
    }

    OnDestroy {
      synchronized(this@UsbSerialModule) { lines.keys.toList().forEach { closeLine(it, tell = false) } }
    }
  }

  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("no Android context")

  private fun open(vendorId: Int, productId: Int, interfaceIndex: Int, setup: String, baudRate: Int): String {
    if (setup != "ch340" && setup != "none") return "failed"
    if (lines.containsKey(vendorId to productId)) return "open"
    val usb = context.getSystemService(Context.USB_SERVICE) as UsbManager
    val device = usb.deviceList.values.firstOrNull { it.vendorId == vendorId && it.productId == productId } ?: return "absent"
    if (!usb.hasPermission(device)) {
      if (askedFor.add(device.deviceName)) {
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        val intent = Intent(ACTION_PERMISSION).setPackage(context.packageName)
        usb.requestPermission(device, PendingIntent.getBroadcast(context, 0, intent, flags))
      }
      return "no-permission"
    }
    val connection = usb.openDevice(device) ?: return "failed"
    val iface = when {
      interfaceIndex < 0 -> (0 until device.interfaceCount).map { device.getInterface(it) }.firstOrNull { bulk(it, UsbConstants.USB_DIR_IN) != null }
      interfaceIndex < device.interfaceCount -> device.getInterface(interfaceIndex)
      else -> null
    }
    val input = iface?.let { bulk(it, UsbConstants.USB_DIR_IN) }
    if (iface == null || input == null || !connection.claimInterface(iface, true)) {
      connection.close()
      return "failed"
    }
    if (setup == "ch340" && !Ch34x.configure(connection, baudRate)) {
      connection.releaseInterface(iface)
      connection.close()
      return "failed"
    }
    val opened = Line(vendorId to productId, device, connection, iface, input, bulk(iface, UsbConstants.USB_DIR_OUT))
    lines[vendorId to productId] = opened
    opened.start()
    return "open"
  }

  private fun closeLine(key: Pair<Int, Int>, tell: Boolean) {
    val closing = lines.remove(key) ?: return
    closing.stop()
    if (tell) sendEvent("onClosed", mapOf("vendorId" to key.first, "productId" to key.second))
  }

  private fun bulk(iface: UsbInterface, direction: Int): UsbEndpoint? =
    (0 until iface.endpointCount).map { iface.getEndpoint(it) }.firstOrNull { it.type == UsbConstants.USB_ENDPOINT_XFER_BULK && it.direction == direction }

  /** An open line: a reader thread on the bulk IN endpoint, the bulk OUT endpoint when it has one, and a receiver for the cable being pulled. */
  private inner class Line(val key: Pair<Int, Int>, val device: UsbDevice, val connection: UsbDeviceConnection, val iface: UsbInterface, val input: UsbEndpoint, val output: UsbEndpoint?) {
    @Volatile private var running = true
    private val reader = Thread({ read() }, "makan-usb-serial")
    private val detached = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        @Suppress("DEPRECATION")
        val gone: UsbDevice? = intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
        if (gone?.deviceName == device.deviceName) lost()
      }
    }

    fun start() {
      val filter = IntentFilter(UsbManager.ACTION_USB_DEVICE_DETACHED)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        context.registerReceiver(detached, filter, Context.RECEIVER_EXPORTED)
      } else {
        context.registerReceiver(detached, filter)
      }
      reader.start()
    }

    fun stop() {
      running = false
      try {
        context.unregisterReceiver(detached)
      } catch (_: IllegalArgumentException) {
        // Not registered: nothing to undo.
      }
      connection.releaseInterface(iface)
      connection.close()
    }

    /** One bulk write of the whole frame: the bytes the device took, or -1. Never retried here: a request is written once (payments T2). */
    fun write(bytes: ByteArray): Int {
      val out = output ?: return -1
      if (!running) return -1
      return connection.bulkTransfer(out, bytes, bytes.size, WRITE_TIMEOUT_MS)
    }

    private fun lost() {
      synchronized(this@UsbSerialModule) {
        if (lines[key] === this) closeLine(key, tell = true)
      }
    }

    private fun read() {
      val buffer = ByteArray(maxOf(input.maxPacketSize, 64))
      var failures = 0
      while (running) {
        // bulkTransfer answers -1 on a timeout as well as on a failure: only a run of answers well under the timeout reads as a dead line.
        val started = System.nanoTime()
        val count = connection.bulkTransfer(input, buffer, buffer.size, READ_TIMEOUT_MS)
        if (!running) return
        if (count > 0) {
          failures = 0
          val bytes = IntArray(count) { buffer[it].toInt() and 0xff }
          sendEvent("onBytes", mapOf("vendorId" to key.first, "productId" to key.second, "bytes" to bytes.toList()))
        } else if (count < 0 && System.nanoTime() - started < READ_TIMEOUT_MS * 1_000_000L / 2) {
          failures += 1
          if (failures >= DEAD_AFTER) return lost()
        }
      }
    }
  }

  private companion object {
    const val ACTION_PERMISSION = "my.makan.hardware.USB_PERMISSION"
    const val READ_TIMEOUT_MS = 200
    const val WRITE_TIMEOUT_MS = 1000
    const val DEAD_AFTER = 20
  }
}

/** The CH340/CH341 vendor requests, after Linux's drivers/usb/serial/ch341.c. */
internal object Ch34x {
  private const val OUT = 0x40 // vendor, device, host to device
  private const val IN = 0xc0 // vendor, device, device to host
  private const val READ_VERSION = 0x5f
  private const val WRITE_REG = 0x9a
  private const val SERIAL_INIT = 0xa1
  private const val MODEM_CTRL = 0xa4
  private const val REG_DIVISOR_PRESCALER = 0x1312
  private const val REG_LCR2_LCR = 0x2518
  /** Receive and transmit on, 8 data bits, no parity, 1 stop bit. */
  private const val LCR_8N1 = 0xc3
  private const val DTR = 1 shl 5
  private const val RTS = 1 shl 6
  private const val TIMEOUT_MS = 1000
  private const val CLOCK = 48_000_000L

  fun configure(connection: UsbDeviceConnection, baudRate: Int): Boolean {
    val version = ByteArray(2)
    if (connection.controlTransfer(IN, READ_VERSION, 0, 0, version, 2, TIMEOUT_MS) < 0) return false
    val chip = version[0].toInt() and 0xff
    if (!out(connection, SERIAL_INIT, 0, 0)) return false
    var divisor = divisor(baudRate) ?: return false
    // Version 0x30 and later buffer up to a full 32-byte packet unless bit 7 is set.
    if (chip > 0x27) divisor = divisor or 0x80
    if (!out(connection, WRITE_REG, REG_DIVISOR_PRESCALER, divisor)) return false
    // Before version 0x30 the line control sat in other registers, which serial init leaves at 8N1.
    if (chip >= 0x30 && !out(connection, WRITE_REG, REG_LCR2_LCR, LCR_8N1)) return false
    return out(connection, MODEM_CTRL, (DTR or RTS).inv() and 0xffff, 0)
  }

  /** ch341_get_divisor: the prescaler and divisor for a baud rate, as one register value (9600 is 0xb202). */
  fun divisor(speed: Int): Int? {
    fun clockDivisor(ps: Int, fact: Int) = 1L shl (12 - 3 * ps - fact)
    val minRates = (0..3).map { CLOCK / (clockDivisor(it, 1) * 512) }
    val maxRate = CLOCK / (clockDivisor(3, 0) * 2)
    val rate = speed.toLong().coerceIn(minRates[0], maxRate)
    val ps = (3 downTo 0).firstOrNull { rate > minRates[it] } ?: return null
    var fact = 1
    var clockDiv = clockDivisor(ps, fact)
    var div = CLOCK / (clockDiv * rate)
    if (div < 9 || div > 255) {
      div /= 2
      clockDiv *= 2
      fact = 0
    }
    if (div < 2) return null
    if (16 * CLOCK / (clockDiv * div) - 16 * rate >= 16 * rate - 16 * CLOCK / (clockDiv * (div + 1))) div += 1
    if (fact == 1 && div % 2 == 0L) {
      div /= 2
      fact = 0
    }
    return ((0x100 - div.toInt()) shl 8) or (fact shl 2) or ps
  }

  private fun out(connection: UsbDeviceConnection, request: Int, value: Int, index: Int): Boolean =
    connection.controlTransfer(OUT, request, value, index, null, 0, TIMEOUT_MS) >= 0
}
