import { Injectable } from '@angular/core';

/**
 * localStorage can throw (private mode, quota, disabled storage). Fall back to memory so the app
 * keeps working for this tab instead of crashing.
 */
@Injectable({ providedIn: 'root' })
export class SafeStorage {
  private readonly memory = new Map<string, string>();

  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return this.memory.get(key) ?? null;
    }
  }

  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      this.memory.set(key, value);
    }
  }

  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      // Storage unavailable: nothing persisted there to remove.
    }
    this.memory.delete(key);
  }
}
