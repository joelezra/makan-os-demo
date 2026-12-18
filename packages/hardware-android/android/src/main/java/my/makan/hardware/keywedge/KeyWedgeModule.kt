package my.makan.hardware.keywedge

import android.app.Activity
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.Window
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The iMin Crane 1's built-in scanner types each code it reads into the app in
 * front, then Enter (its system service injects key events). A focused text
 * field would take them, but the soft keyboard (Gboard) then raises itself at
 * every scan (pos-scanner-adapter combo-logcat-boot.txt, 13:04:13.563). So the
 * station holds no text field: this module wraps the activity's
 * Window.Callback and takes every printable key and Enter before any view or
 * input method sees them, and sends them to JS as `onKeys` (Enter as "\n").
 * Other keys (Back, volume) pass on unchanged. The key-wedge scanner adapter
 * (seams/scanner/device) makes one code of the keys up to Enter.
 *
 * Android still leaves touch mode at a scanner key and hands the input focus
 * to a focusable view: the outlet run of 15 Nov 2026 showed Start over
 * highlighted after a scan. React Native keeps a Pressable focusable even with
 * focusable={false} (accessible sets it), so the decor view blocks focus for
 * every view under it. The station never uses a TextInput on Android; number
 * entry is an on-screen keypad (phone, buzzer, clip), so blocking focus for
 * every view is safe (rule E10 fails the lint on a TextInput in station
 * code). TalkBack's accessibility focus is separate and stays.
 */
class KeyWedgeModule : Module() {
  private var wrapped: Activity? = null

  override fun definition() = ModuleDefinition {
    Name("MakanKeyWedge")
    Events("onKeys")

    Function("start") {
      val activity = appContext.currentActivity ?: return@Function false
      activity.runOnUiThread { wrap(activity) }
      true
    }

    OnActivityEntersForeground {
      appContext.currentActivity?.let { activity -> activity.runOnUiThread { wrap(activity) } }
    }
  }

  private fun wrap(activity: Activity) {
    val window = activity.window
    val decor = window.decorView as? ViewGroup
    if (decor != null && decor.descendantFocusability != ViewGroup.FOCUS_BLOCK_DESCENDANTS) {
      decor.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
      decor.findFocus()?.clearFocus()
    }
    val current = window.callback
    if (wrapped === activity && current is Catcher) return
    window.callback = Catcher(current) { text -> sendEvent("onKeys", mapOf("text" to text)) }
    wrapped = activity
  }

  private class Catcher(private val inner: Window.Callback, private val send: (String) -> Unit) : Window.Callback by inner {
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
      val enter = event.keyCode == KeyEvent.KEYCODE_ENTER || event.keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER
      val char = event.unicodeChar
      if (!enter && char == 0) return inner.dispatchKeyEvent(event)
      if (event.action == KeyEvent.ACTION_DOWN) send(if (enter) "\n" else String(Character.toChars(char)))
      return true
    }
  }
}
