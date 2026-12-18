import { supplierPassKey as key } from '../domain/values.ts';

export function storedPass(groupId: string): string | null {
  try {
    return localStorage.getItem(key(groupId));
  } catch {
    return null;
  }
}

export function keepPass(groupId: string, pass: string): void {
  try {
    localStorage.setItem(key(groupId), pass);
  } catch {
    return;
  }
}

export function forgetPass(groupId: string): void {
  try {
    localStorage.removeItem(key(groupId));
  } catch {
    return;
  }
}
