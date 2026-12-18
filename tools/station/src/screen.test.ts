import { describe, expect, it } from 'vitest';
import { onScreen } from './page.ts';
import { pageOrigin } from './screen.ts';

/** Chrome on the 1280x800 station tablet, as `uiautomator dump` printed it (trimmed to the nodes around the page). */
const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="com.android.chrome:id/compositor_view_holder" class="android.widget.FrameLayout" bounds="[0,24][1280,768]">
<node index="0" text="" resource-id="com.android.chrome:id/control_container" class="android.view.ViewGroup" bounds="[0,24][1280,121]">
<node index="0" text="10.0.2.2:4174/sign-in" resource-id="com.android.chrome:id/url_bar" class="android.widget.EditText" bounds="[240,68][1080,116]" />
</node></node></hierarchy>`;

describe('where the walk taps', () => {
  it("puts the page right below Chrome's toolbar", () => {
    expect(pageOrigin(DUMP)).toEqual({ left: 0, top: 121 });
  });

  it("taps a control's centre: the sign-in button the walk saw at 361,361 (CSS px, 558x48) is at 640,506 on screen", () => {
    const button = { rect: { left: 361, top: 361, width: 558, height: 48 }, devicePixelRatio: 1 };
    expect(onScreen(button, pageOrigin(DUMP))).toEqual({ x: 640, y: 506 });
  });

  it('scales by the device pixel ratio', () => {
    expect(onScreen({ rect: { left: 10, top: 20, width: 20, height: 10 }, devicePixelRatio: 2 }, { left: 0, top: 100 })).toEqual({ x: 40, y: 150 });
  });

  it('refuses a screen with no Chrome toolbar, so a walk never taps blind', () => {
    expect(() => pageOrigin('<hierarchy><node resource-id="com.android.launcher3:id/workspace" bounds="[0,0][1280,800]" /></hierarchy>')).toThrow(/not in front/);
  });
});
