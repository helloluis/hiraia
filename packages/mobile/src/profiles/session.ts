import { requireOptionalNativeModule } from 'expo-modules-core';

// Confirmation is deliberately not written to AsyncStorage/the profile database.
// Android retains it across an intentional JS reload, but clears it on process death
// or when MainActivity finishes. Merely backgrounding the activity keeps it intact.
const native = requireOptionalNativeModule<{
  selectedProfileForSession(): string | null;
  confirmProfileForSession(id: string): void;
}>('HiraiaManagedConfig');
const WEB_KEY = 'hiraia.confirmed-profile-session';
export function selectedProfileForSession(): string | null {
  if (native?.selectedProfileForSession) return native.selectedProfileForSession();
  try { return globalThis.sessionStorage?.getItem(WEB_KEY) ?? null; } catch { return null; }
}
export function confirmProfileForSession(id: string): void {
  if (native?.confirmProfileForSession) native.confirmProfileForSession(id);
  else globalThis.sessionStorage?.setItem(WEB_KEY, id);
}
