import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Face } from './brand.tsx';

/**
 * The group's name and logo, as the one feature that owns them reads them
 * (its binding's `groupFace`, routes.tsx): null when the group set none. The
 * shell composes it (`composeRoutes`) and hands it to the frame, which draws
 * it at the sidebar's head on every staff page, so no page reads it.
 */
export type GroupFaceRead = (groupId: string) => Promise<Face | null>;

const GroupFaceContext = createContext<GroupFaceRead>(() => Promise.resolve(null));

/** The shell hands the composed group-face read to the frame under it. */
export function GroupFaceProvider({ read, children }: { readonly read: GroupFaceRead; readonly children: ReactNode }) {
  return <GroupFaceContext.Provider value={read}>{children}</GroupFaceContext.Provider>;
}

/** The group's face, read when the frame first draws for a group, and again on the next page move (`path`) only after a read failed: null until read, while a read fails, or when the group set none. */
export function useGroupFace(groupId: string, path: string): Face | null {
  const read = useContext(GroupFaceContext);
  const [shown, setShown] = useState<{ readonly groupId: string; readonly face: Face | null } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [movedTo, setMovedTo] = useState(path);
  if (path !== movedTo) {
    setMovedTo(path);
    if (failed === groupId) {
      setFailed(null);
      setAttempt((n) => n + 1);
    }
  }
  useEffect(() => {
    let live = true;
    read(groupId).then(
      (face) => {
        if (live) setShown({ groupId, face });
      },
      () => {
        if (live) setFailed(groupId);
      },
    );
    return () => {
      live = false;
    };
  }, [read, groupId, attempt]);
  return shown?.groupId === groupId ? shown.face : null;
}
