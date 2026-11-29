/**
 * Server-only: the download manifests read from `${TALA_DOWNLOAD_DIR}` at request time. nginx serves the files
 * themselves; Next only reads these small JSON manifests. Used by `/` (the homepage Download section) and `/download`.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { ApkManifest } from './apk-manifest';
import { desktopManifest, type DesktopManifest } from './desktop-manifest';

/** The Android build's manifest (`tala-apk.json`), exactly as /download has read it since demo.1. */
export async function readApkManifest(name: string): Promise<ApkManifest | null> {
  const dir = process.env.TALA_DOWNLOAD_DIR;
  if (!dir) return null;
  try {
    const raw = await fs.readFile(path.join(dir, name), 'utf8');
    const m = JSON.parse(raw) as Partial<ApkManifest>;
    if (
      typeof m.file !== 'string' ||
      typeof m.version !== 'string' ||
      typeof m.sha256 !== 'string' ||
      typeof m.bytes !== 'number'
    )
      return null;
    return {
      file: m.file,
      version: m.version,
      versionCode: typeof m.versionCode === 'number' ? m.versionCode : 0,
      buildDate: typeof m.buildDate === 'string' ? m.buildDate : '',
      sha256: m.sha256,
      bytes: m.bytes,
      minAndroid: typeof m.minAndroid === 'string' ? m.minAndroid : '',
      applicationId: typeof m.applicationId === 'string' ? m.applicationId : '',
      note: typeof m.note === 'string' ? m.note : undefined,
      requires: typeof m.requires === 'string' ? m.requires : undefined,
    };
  } catch {
    return null;
  }
}

/** The whole-set desktop pointer, validated; null (section hidden) on anything missing or doubtful. */
export async function readDesktopManifest(): Promise<DesktopManifest | null> {
  const dir = process.env.TALA_DOWNLOAD_DIR;
  if (!dir) return null;
  try {
    const raw = await fs.readFile(path.join(dir, 'desktop', 'desktop-latest.json'), 'utf8');
    if (raw.length > 65536) return null;
    return desktopManifest(JSON.parse(raw));
  } catch {
    return null;
  }
}
