/**
 * Scans recorded on the outlet's iMin Crane 1 (Android 13, build
 * 1.0.6.6.29_GMSK_20250729, built-in Totinfo TOT2D reader AF99:8003) on
 * 6 Dec 2026, by a probe app in front that logged every key event and every
 * iMin scanner broadcast (board task 258; raw captures in the chief's
 * evidence/258).
 *
 * What the probe saw, every scan alike: iMin's system service
 * (com.imin.peripherservice) reads the code from the reader's USB serial
 * line, broadcasts it, then types it into the app in front as key events:
 * the code exactly, with no prefix and no CR, LF or tab, then one Enter. The
 * first character comes 3 to 28 ms after the broadcast, characters 2 to 25 ms
 * apart, Enter last. A read that fails (a QR on a phone at low brightness)
 * sends nothing at all, and a code held still under the reader reads once,
 * not again. Untested: Chinese text (iMin types through Android's virtual key
 * map, which has no key for it, so it is likely dropped from the keys), an
 * EAN-13 product code, a 25 mm printed QR.
 *
 * `keys` are what the station's key catcher (MakanKeyWedge) hands JS: one
 * entry per key down that carries a character, Enter as "\n", at the
 * milliseconds after iMin's broadcast. Times and endings are verbatim. The
 * buzzer code is ours; in the other two (a parcel label, a third party's
 * table link) digits, capitals and small letters are swapped for others of
 * their kind (generic words such as https, open, app and table kept) and
 * every other character stays where it was, so their length, the kind of
 * each key and its time are as read (checked against the raw trace position
 * by position).
 */
export interface RecordedScan {
  readonly name: string;
  /** The kiosk clock at iMin's serial read (MYT). */
  readonly at: string;
  /** iMin's `com.imin.scanner.api.label_type`. */
  readonly labelType: string;
  readonly code: string;
  readonly keys: readonly (readonly [atMs: number, text: string])[];
}

export const IMIN_CRANE_1_SCANS: readonly RecordedScan[] = [
  {
    name: 'code128-label',
    at: '12:25:19.165',
    labelType: 'Code 128',
    code: 'WCETP32390653943F',
    keys: [[28, 'W'], [46, 'C'], [66, 'E'], [77, 'T'], [102, 'P'], [112, '3'], [124, '2'], [131, '3'], [139, '9'], [145, '0'], [151, '6'], [160, '5'], [167, '3'], [176, '9'], [182, '4'], [190, '3'], [206, 'F'], [216, '\n']],
  },
  {
    name: 'qr-long-url',
    at: '12:25:27.282',
    labelType: 'QR',
    code: 'https://o.eat.examplepos.zz/open/app/f3to8h91sz4j/table?q=uw5otaq7jgkf',
    keys: [[7, 'h'], [22, 't'], [32, 't'], [46, 'p'], [61, 's'], [85, ':'], [103, '/'], [111, '/'], [125, 'o'], [139, '.'], [154, 'e'], [163, 'a'], [176, 't'], [190, '.'], [204, 'e'], [213, 'x'], [226, 'a'], [239, 'm'], [249, 'p'], [264, 'l'], [277, 'e'], [289, 'p'], [296, 'o'], [305, 's'], [309, '.'], [314, 'z'], [320, 'z'], [338, '/'], [343, 'o'], [356, 'p'], [363, 'e'], [371, 'n'], [378, '/'], [387, 'a'], [393, 'p'], [402, 'p'], [409, '/'], [414, 'f'], [423, '3'], [429, 't'], [439, 'o'], [445, '8'], [454, 'h'], [461, '9'], [470, '1'], [477, 's'], [486, 'z'], [493, '4'], [503, 'j'], [510, '/'], [519, 't'], [526, 'a'], [531, 'b'], [540, 'l'], [547, 'e'], [561, '?'], [573, 'q'], [579, '='], [592, 'u'], [599, 'w'], [609, '5'], [619, 'o'], [626, 't'], [637, 'a'], [643, 'q'], [654, '7'], [661, 'j'], [670, 'g'], [677, 'k'], [688, 'f'], [694, '\n']],
  },
  {
    name: 'qr-buzzer',
    at: '12:25:53.026',
    labelType: 'QR',
    code: 'KM-BZ-001',
    keys: [[7, 'K'], [23, 'M'], [40, '-'], [54, 'B'], [70, 'Z'], [80, '-'], [85, '0'], [93, '0'], [106, '1'], [116, '\n']],
  },
  {
    name: 'qr-long-url-again',
    at: '12:26:07.209',
    labelType: 'QR',
    code: 'https://o.eat.examplepos.zz/open/app/f3to8h91sz4j/table?q=uw5otaq7jgkf',
    keys: [[3, 'h'], [11, 't'], [18, 't'], [26, 'p'], [37, 's'], [43, ':'], [55, '/'], [62, '/'], [67, 'o'], [70, '.'], [77, 'e'], [82, 'a'], [86, 't'], [93, '.'], [99, 'e'], [103, 'x'], [110, 'a'], [116, 'm'], [119, 'p'], [122, 'l'], [130, 'e'], [134, 'p'], [137, 'o'], [144, 's'], [150, '.'], [153, 'z'], [160, 'z'], [165, '/'], [169, 'o'], [172, 'p'], [180, 'e'], [184, 'n'], [188, '/'], [195, 'a'], [199, 'p'], [203, 'p'], [210, '/'], [214, 'f'], [218, '3'], [222, 't'], [229, 'o'], [235, '8'], [239, 'h'], [247, '9'], [251, '1'], [256, 's'], [261, 'z'], [264, '4'], [266, 'j'], [269, '/'], [271, 't'], [276, 'a'], [279, 'b'], [282, 'l'], [285, 'e'], [289, '?'], [294, 'q'], [298, '='], [300, 'u'], [303, 'w'], [306, '5'], [310, 'o'], [313, 't'], [315, 'a'], [318, 'q'], [321, '7'], [325, 'j'], [328, 'g'], [330, 'k'], [333, 'f'], [335, '\n']],
  },
];

/** The same QR shown again at once: the two quickest re-presentations read 1.20 s and 1.08 s apart (12:22:01.238, 12:22:02.440, 12:22:03.520), each a whole read. */
export const QUICKEST_REPEAT_MS = 1080;
