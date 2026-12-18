import { Pressable, type PressableProps } from 'react-native';

/**
 * A kiosk button: pressed by touch only. It never takes the key focus, so a
 * key can never press it. The iMin's scanner types each code as key events
 * and Enter; Android leaves touch mode at the first key and would hand the
 * focus to a button (the outlet run of 15 Nov 2026 showed Start over
 * highlighted after a scan), where an Enter would press it and wipe the order.
 * Every station button is a Touch, never a bare Pressable.
 */
export function Touch(props: PressableProps) {
  // On Android `focusable` leaves no click listener for a key to reach, and
  // MakanKeyWedge blocks the focus itself; the browser build reads `tabIndex`.
  // A tap still focuses a button in a browser, where Enter or Space would then
  // press it: the focus is given straight back.
  return (
    <Pressable
      {...props}
      focusable={false}
      tabIndex={-1}
      onFocus={(event) => {
        if (typeof event.currentTarget !== 'number') event.currentTarget.blur();
        props.onFocus?.(event);
      }}
    />
  );
}
