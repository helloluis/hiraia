/**
 * The published desktop download set: one whole-set pointer, `${TALA_DOWNLOAD_DIR}/desktop/desktop-latest.json`,
 * written only by the release owner with packages/tala-desktop/scripts/stage-release.py promote (after a full HTTPS
 * read-back of every installer). Anything missing, partial, mixed, unapproved or hosted elsewhere hides the WHOLE
 * desktop set: the page never shows a partly updated platform set, and Android is unaffected.
 *
 * Reviewed with the desktop owner (b11-002:648960f2) as docs/tala/desktop/desktop-manifest-proposal.ts.
 */
export const DESKTOP_PREFIX = 'https://tala.hiraia.org/download/desktop';

/**
 * Preview sets Luis approved by name, each pinned to the source commit whose installers passed every native check
 * and the labelled production check (29 Nov 2026, rq_vcfhuwyk). Later sets come from the release path's own tags
 * (tala-v1-demo.N) and are promoted by the release owner only after all native jobs and the complete-set check pass.
 * A Map, not an object literal, so a release name such as "constructor" can never match.
 */
const APPROVED_PREVIEWS = new Map<string, string>([
  ['tala-desktop-preview-production-1', 'c8d99c04851ea824877975e7f8503974d3382886'],
]);

const ORDER = ['win32-x64', 'darwin-arm64', 'darwin-x64'] as const;

export interface DesktopArtifact {
  platform: 'win32' | 'darwin';
  arch: 'x64' | 'arm64';
  file: string;
  url: string;
  bytes: number;
  sha256: string;
}

export interface DesktopManifest {
  version: string;
  release: string;
  sourceCommit: string;
  /** Always exactly Windows x64, Mac Apple silicon, Mac Intel, in that order. */
  artifacts: DesktopArtifact[];
}

/** A release the page may show: a release-path tag, or an approved preview with exactly its tested source commit. */
export function releaseApproved(release: string, sourceCommit: string): boolean {
  if (/^tala-v1-demo\.\d+$/.test(release)) return true;
  return APPROVED_PREVIEWS.get(release) === sourceCommit;
}

/** Invalid or partial input returns null, which hides the entire desktop set; never show mixed editions. */
export function desktopManifest(value: unknown, approvedPrefix: string = DESKTOP_PREFIX): DesktopManifest | null {
  try {
    const prefix = new URL(approvedPrefix);
    if (prefix.protocol !== 'https:' || prefix.username || prefix.password || prefix.search || prefix.hash) return null;
    const base = prefix.href.replace(/\/$/, '');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const m = value as Record<string, unknown>;
    if (
      m.schemaVersion !== 1 ||
      m.status !== 'released' ||
      typeof m.version !== 'string' ||
      !/^\d+\.\d+\.\d+$/.test(m.version) ||
      typeof m.release !== 'string' ||
      !/^tala-(?:v1-demo\.\d+|desktop-preview-[A-Za-z0-9.-]+)$/.test(m.release) ||
      typeof m.sourceCommit !== 'string' ||
      !/^[0-9a-f]{40}$/.test(m.sourceCommit) ||
      !releaseApproved(m.release, m.sourceCommit) ||
      m.hostedOrigin !== 'https://tala.hiraia.org' ||
      !Array.isArray(m.artifacts) ||
      m.artifacts.length !== 3
    )
      return null;
    const expected = new Set<string>(ORDER);
    const artifacts: DesktopArtifact[] = [];
    for (const item of m.artifacts as unknown[]) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const a = item as Record<string, unknown>;
      const { platform, arch, bytes, sha256, url } = a;
      if (
        (platform !== 'win32' && platform !== 'darwin') ||
        (arch !== 'x64' && arch !== 'arm64') ||
        !expected.delete(`${platform}-${arch}`) ||
        a.sourceDirty !== false ||
        ['version', 'release', 'sourceCommit', 'electron', 'hostedOrigin'].some((key) => a[key] !== m[key]) ||
        typeof bytes !== 'number' ||
        !Number.isSafeInteger(bytes) ||
        bytes <= 0 ||
        typeof sha256 !== 'string' ||
        !/^[0-9a-f]{64}$/.test(sha256) ||
        typeof url !== 'string'
      )
        return null;
      const file = `Tala-${m.version}-${platform === 'win32' ? 'win' : 'mac'}-${arch}.${platform === 'win32' ? 'exe' : 'dmg'}`;
      if (a.file !== file || url !== `${base}/${m.release}/${m.sourceCommit}/${file}`) return null;
      artifacts.push({ platform, arch, file, url, bytes, sha256 });
    }
    if (expected.size) return null;
    artifacts.sort((x, y) => ORDER.indexOf(`${x.platform}-${x.arch}` as (typeof ORDER)[number]) - ORDER.indexOf(`${y.platform}-${y.arch}` as (typeof ORDER)[number]));
    // Only display fields leave this function; the UI never renders arbitrary manifest text.
    return { version: m.version, release: m.release, sourceCommit: m.sourceCommit, artifacts };
  } catch {
    return null;
  }
}

/** File sizes as the download page already shows them (MiB, one decimal, labelled MB). */
export function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
