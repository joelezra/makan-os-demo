import { Text as NativeText, type TextProps } from 'react-native';

/**
 * The kit's text: drawn at the size the kit sets, whatever the device's font
 * size setting says (Joel 2026-11-17, "B"). A kiosk is laid out to the pixel
 * for one screen; a device left at 110% wrapped "Start over" onto two lines
 * and soup names onto four. Every kit part takes its Text from here, never
 * from react-native (E11 holds that).
 */
export function Text(props: TextProps) {
  return <NativeText allowFontScaling={false} {...props} />;
}
