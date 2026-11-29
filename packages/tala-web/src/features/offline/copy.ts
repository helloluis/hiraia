'use client';
import { useT, format, type Vars } from '@/i18n';
import { offlineEn } from '@/i18n/parts/offline.en';
import { offlineFil } from '@/i18n/parts/offline.fil';
export type OfflineKey = keyof typeof offlineEn;
export function useOfflineT() {
  const {lang} = useT();
  return (key: OfflineKey, vars?: Vars) => format((lang === 'fil' ? offlineFil : offlineEn)[key], vars);
}
