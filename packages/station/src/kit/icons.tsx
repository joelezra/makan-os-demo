import Svg, { Circle, Defs, Line, Path, Pattern } from 'react-native-svg';
import { colour } from './tokens.ts';

/** The kiosk's line icons, drawn as the board draws them (24-unit boxes). */

export function CameraIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={1.8}>
      <Path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <Circle cx={12} cy={13} r={3.5} />
    </Svg>
  );
}

export function PersonIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2}>
      <Circle cx={12} cy={8} r={4} />
      <Path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </Svg>
  );
}

export function TickIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={3}>
      <Path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  );
}

export function DownIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2}>
      <Path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />
    </Svg>
  );
}

export function AlertIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2}>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M12 7.5v5.5M12 16.5v.5" />
    </Svg>
  );
}

export function ChilliIcon({ size }: { readonly size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M6.5 21.5c6.5-.6 11.5-5.6 11.5-12 0-1.9-1-3.2-2.6-3.2-1.5 0-2.4 1.1-2.7 2.8C12 13.6 9.8 17 5.6 18.8c-1.6.7-1.1 2.8.9 2.7z" fill={colour.chilli} />
      <Path d="M15.6 6.3c0-1.9.9-3.2 2.6-3.8" fill="none" stroke={colour.stem} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

export function NoChilliIcon({ size }: { readonly size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M6.5 21.5c6.5-.6 11.5-5.6 11.5-12 0-1.9-1-3.2-2.6-3.2-1.5 0-2.4 1.1-2.7 2.8C12 13.6 9.8 17 5.6 18.8c-1.6.7-1.1 2.8.9 2.7z" fill="none" stroke={colour.noChilli} strokeWidth={1.6} />
      <Path d="M3 3l18 18" stroke={colour.noChilli} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

export function BackspaceIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round">
      <Path d="M8.5 5H20a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H8.5L3 12z" />
      <Path d="M11 9l6 6M17 9l-6 6" />
    </Svg>
  );
}

/** Start over: an arrow round to its start. */
export function RestartIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 12a8 8 0 1 0 3-6.2" />
      <Path d="M4 4v5h5" />
    </Svg>
  );
}

/** One answer for the other: two arrows, one each way. */
export function SwapIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 8h14l-3.500-3.500" />
      <Path d="M20 16H6l3.500 3.500" />
    </Svg>
  );
}

/** Close: a cross. */
export function CloseIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2.4} strokeLinecap="round">
      <Path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

export function CardIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={1.8} strokeLinejoin="round">
      <Path d="M3 6h18v12H3z" />
      <Path d="M3 10h18M6 15h4" />
    </Svg>
  );
}

export function QrIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={1.8}>
      <Path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" />
      <Path d="M14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z" fill={tint} stroke="none" />
    </Svg>
  );
}

/** The diagonal hatch of a photo placeholder: stripes at 135 degrees, `band` wide, every `2 x band`. */
export function Hatch({ id, stripe, band }: { readonly id: string; readonly stripe: string; readonly band: number }) {
  return (
    <Svg width="100%" height="100%" style={{ position: 'absolute', top: 0, left: 0 }}>
      <Defs>
        <Pattern id={id} patternUnits="userSpaceOnUse" width={band * 2} height={band * 2} patternTransform="rotate(45)">
          <Line x1={band / 2} y1={0} x2={band / 2} y2={band * 2} stroke={stripe} strokeWidth={band} />
        </Pattern>
      </Defs>
      <Path d="M0 0h4000v4000H0z" fill={`url(#${id})`} />
    </Svg>
  );
}
