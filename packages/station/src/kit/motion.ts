import { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing, Platform } from 'react-native';

/** Whether the diner's device asks for reduced motion; undefined until it answers. */
export function useReducedMotion(): boolean | undefined {
  const [reduced, setReduced] = useState<boolean>();
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (answer) => {
        if (live) setReduced(answer);
      },
      () => {
        if (live) setReduced(false);
      },
    );
    return () => {
      live = false;
    };
  }, []);
  return reduced;
}

/** Whether an animation runs on the native driver: everywhere but the web, which has none. */
export const native = Platform.OS !== 'web';

/** Curves as functions of their own, so none is taken off Easing unbound. */
export const quad = (at: number) => Easing.quad(at);
