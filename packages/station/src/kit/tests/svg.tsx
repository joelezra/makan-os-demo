import type { ReactNode } from 'react';

/** react-native-svg in the rendered tests (vitest.config.ts): its web build needs Metro's asset registry, and an icon says no word. */
const Drawn = ({ children }: { readonly children?: ReactNode }) => <>{children}</>;
export default Drawn;
export const Circle = Drawn;
export const Defs = Drawn;
export const Line = Drawn;
export const Path = Drawn;
export const Pattern = Drawn;
export const Ellipse = Drawn;
export const G = Drawn;
export const Rect = Drawn;
/** Words inside a drawing (the scan demo's little screen) are part of the picture: the tests read none of them. */
export const Text = () => null;
