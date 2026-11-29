'use client';
/**
 * `/download#desktop`: the approved desktop previews in full (each build, its size, version, SHA-256 and source
 * commit), from the whole-set manifest only. Cautions and open checks come before the links. Renders nothing
 * without a valid manifest; the Android part of the page does not depend on it. Reviewed with the desktop owner
 * (b11-002:648960f2) as docs/tala/desktop/download-section-proposal.tsx.
 */
import { useT } from '@/i18n';
import { Icon } from '@/components/icons';
import { megabytes, type DesktopManifest } from './desktop-manifest';

export function DesktopDownloads({ manifest }: { manifest: DesktopManifest | null }) {
  const { t } = useT();
  if (!manifest) return null;
  return (
    <section id="desktop" aria-labelledby="desktop-title" className="scroll-mt-4 flex flex-col gap-4 border-t border-hairline pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="desktop-title" className="font-display text-[1.75rem] leading-tight break-words [overflow-wrap:anywhere]">
          {t('download.desktop.title')}
        </h2>
        <span className="inline-flex items-center rounded-full bg-yellow/40 px-2.5 py-0.5 text-small font-medium text-forest">
          {t('download.badgePreview')}
        </span>
      </div>
      <p>{t('download.desktop.online')}</p>
      <div className="flex flex-col gap-2 rounded border border-yellow bg-yellow/10 p-4 text-small">
        <p className="flex items-start gap-2 font-medium">
          <Icon name="shield" size={18} strokeWidth={2} className="mt-0.5 shrink-0" />
          <span>{t('download.desktop.unsigned')}</span>
        </p>
        <p>{t('download.desktop.windowsHelp')}</p>
        <p>{t('download.desktop.macHelp')}</p>
        <p className="text-forestMuted">{t('download.desktop.limits')}</p>
      </div>
      <div className="grid gap-4">
        {manifest.artifacts.map((a) => (
          <div key={a.file} className="rounded border border-hairline bg-white p-4">
            <a
              href={a.url}
              download
              className="inline-flex min-h-touch items-center gap-2 font-medium text-talaTealText underline underline-offset-2 break-words [overflow-wrap:anywhere]"
            >
              <Icon name="download" size={18} strokeWidth={2} className="shrink-0" />
              <span>
                {t(a.platform === 'win32' ? 'download.desktop.windows' : a.arch === 'arm64' ? 'download.desktop.macArm' : 'download.desktop.macIntel')}
                {' · '}
                {megabytes(a.bytes)}
              </span>
            </a>
            <details className="mt-2 text-small">
              <summary className="cursor-pointer py-3">{t('download.desktop.verify')}</summary>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
                <dt className="text-forestMuted">{t('download.version')}</dt>
                <dd>{manifest.version}</dd>
                <dt className="text-forestMuted">{t('download.sha')}</dt>
                <dd className="font-mono break-all">{a.sha256}</dd>
                <dt className="text-forestMuted">{t('download.desktop.sourceCommit')}</dt>
                <dd className="font-mono break-all">{manifest.sourceCommit}</dd>
              </dl>
            </details>
          </div>
        ))}
      </div>
      <p className="text-small text-forestMuted">{t('download.desktop.updates')}</p>
    </section>
  );
}
