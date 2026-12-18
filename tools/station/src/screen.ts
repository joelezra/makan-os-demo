/**
 * Where Chrome draws the page on the station's screen, from a `uiautomator
 * dump`: Chrome's own views are native, so uiautomator sees them, and the page
 * starts below Chrome's toolbar (the control container), which a tablet never hides. page.ts gives a control's place
 * in the page; this turns it into screen pixels for `adb shell input tap`.
 */
const TOOLBAR = 'com.android.chrome:id/control_container';

export function pageOrigin(dump: string): { readonly left: number; readonly top: number } {
  for (const [, attributes = ''] of dump.matchAll(/<node\b([^>]*?)\/?>/g)) {
    if (!attributes.includes(`resource-id="${TOOLBAR}"`)) continue;
    const box = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(attributes);
    if (box !== null) return { left: Number(box[1]), top: Number(box[4]) };
  }
  throw new Error("Chrome is not in front on the station's screen");
}
