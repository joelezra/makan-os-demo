import { crewPassKey as key } from '../../crew/domain/values.ts';

/** The crew pass this phone keeps for the group, if it signed in. */
export function storedCrewPass(groupId: string): string | null {
  try {
    return localStorage.getItem(key(groupId));
  } catch {
    return null;
  }
}

export function keepCrewPass(groupId: string, pass: string): void {
  try {
    localStorage.setItem(key(groupId), pass);
  } catch {
    return;
  }
}

export function forgetCrewPass(groupId: string): void {
  try {
    localStorage.removeItem(key(groupId));
  } catch {
    return;
  }
}
