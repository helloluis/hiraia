'use client';
/**
 * Homepage Download section (`/#download`), adapted from hiraia.org's edition tabs to Tala's design: one tab per
 * operating system Tala is actually available for, each opening one card. Android is the genuine Tala V1 build
 * (com.hiraia.tala.next, the same file /download offers); Windows and Mac are the approved desktop previews from
 * the whole-set manifest. On the preview cards the cautions and the open checks come BEFORE the download buttons.
 * A missing or invalid desktop set hides the Windows and Mac tabs entirely; Android stays. No Linux or other
 * systems are offered because none exist. Strings only (download.* keys); no literal colours.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useT } from '@/i18n';
import { Icon } from '@/components/icons';
import { cx } from '@/components/ui';
import type { ApkManifest } from '../download/apk-manifest';
import { megabytes, type DesktopArtifact, type DesktopManifest } from '../download/desktop-manifest';

type Edition = 'android' | 'windows' | 'mac';
const NAMES: Record<Edition, string> = { android: 'Android', windows: 'Windows', mac: 'Mac' };

function DeviceIcon({ edition, size = 22 }: { edition: Edition; size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      {edition === 'android' ? (
        <>
          <rect x="9" y="3" width="14" height="26" rx="3" />
          <path d="M13 7h6M14 25h4" />
        </>
      ) : edition === 'mac' ? (
        <>
          <rect x="5" y="5" width="22" height="17" rx="2" />
          <path d="M5 22 2 27h28l-3-5M12 25h8" />
        </>
      ) : (
        <>
          <rect x="3" y="4" width="26" height="18" rx="2" />
          <path d="M16 22v6M10 28h12" />
        </>
      )}
    </svg>
  );
}

const CARD = 'flex min-w-0 flex-col gap-4 rounded-[1.25rem] border border-hairline bg-white p-5 shadow-card wide:p-8';
const BUTTON =
  'inline-flex min-h-touch w-full items-center justify-between gap-3 rounded bg-talaTeal px-5 py-3 text-left font-medium text-white wide:w-auto wide:min-w-[22rem]';
// Text links keep a full touch target (the walk measures every link at 44 px or more).
const TEXT_LINK = 'inline-flex min-h-touch items-center self-start text-small font-medium text-talaTealText underline underline-offset-2';

function PreviewBadge() {
  const { t } = useT();
  return (
    <span className="inline-flex items-center rounded-full bg-yellow/40 px-2.5 py-0.5 text-small font-medium text-forest">
      {t('download.badgePreview')}
    </span>
  );
}

function CardHead({ edition, preview }: { edition: Edition; preview?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-talaTeal/15 text-talaTeal">
        <DeviceIcon edition={edition} />
      </span>
      <h3 id={`download-name-${edition}`} className="font-display text-[1.75rem] leading-tight text-forest">
        {NAMES[edition]}
      </h3>
      {preview && <PreviewBadge />}
    </div>
  );
}

function DownloadLink({ href, label, meta }: { href: string; label: string; meta: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <a href={href} download className={BUTTON}>
        <span className="min-w-0 break-words [overflow-wrap:anywhere]">{label}</span>
        <Icon name="download" size={20} strokeWidth={2} />
      </a>
      <p className="text-small text-forestMuted">{meta}</p>
    </div>
  );
}

/** What a preview needs said before anyone downloads it: unsigned, how to open it, what is still unchecked. */
function Cautions({ help }: { help: string }) {
  const { t } = useT();
  return (
    <div className="flex flex-col gap-2 rounded border border-yellow bg-yellow/10 p-4 text-small">
      <p className="flex items-start gap-2 font-medium text-forest">
        <Icon name="shield" size={18} strokeWidth={2} className="mt-0.5 shrink-0" />
        <span>{t('download.desktop.unsigned')}</span>
      </p>
      <p>{help}</p>
      <p className="text-forestMuted">{t('download.desktop.limits')}</p>
    </div>
  );
}

function desktopMeta(version: string, a: DesktopArtifact): string {
  return `v${version} · ${megabytes(a.bytes)} · ${a.platform === 'win32' ? 'EXE' : 'DMG'}`;
}

function AndroidCard({ android }: { android: ApkManifest }) {
  const { t } = useT();
  return (
    <article className={CARD} aria-labelledby="download-name-android">
      <CardHead edition="android" />
      <p className="max-w-[40rem] text-body text-forestMuted">{t('download.intro')}</p>
      {android.minAndroid && (
        <p className="text-small text-forestMuted">
          {t('download.minAndroid')} {android.minAndroid}
        </p>
      )}
      <DownloadLink href={android.file} label={t('download.button', { size: megabytes(android.bytes) })} meta={`v${android.version} · APK`} />
      <details className="text-small">
        <summary className="cursor-pointer py-3 font-medium text-forest">{t('download.installTitle')}</summary>
        <p className="mt-2 max-w-[40rem]">{t('download.installBody')}</p>
      </details>
      <a href="/download" className={TEXT_LINK}>
        {t('download.desktop.verify')}
      </a>
    </article>
  );
}

function DesktopCard({ edition, desktop }: { edition: 'windows' | 'mac'; desktop: DesktopManifest }) {
  const { t } = useT();
  const builds = desktop.artifacts.filter((a) => (edition === 'windows' ? a.platform === 'win32' : a.platform === 'darwin'));
  return (
    <article className={CARD} aria-labelledby={`download-name-${edition}`}>
      <CardHead edition={edition} preview />
      <p className="max-w-[40rem] text-body text-forestMuted">{t('download.desktop.online')}</p>
      {edition === 'mac' && <p className="text-small text-forestMuted">macOS 13+</p>}
      <Cautions help={t(edition === 'windows' ? 'download.desktop.windowsHelp' : 'download.desktop.macHelp')} />
      <div className="flex flex-col gap-4 wide:flex-row wide:flex-wrap">
        {builds.map((a) => (
          <DownloadLink
            key={a.file}
            href={a.url}
            label={t(a.platform === 'win32' ? 'download.desktop.windows' : a.arch === 'arm64' ? 'download.desktop.macArm' : 'download.desktop.macIntel')}
            meta={desktopMeta(desktop.version, a)}
          />
        ))}
      </div>
      <p className="max-w-[40rem] text-small text-forestMuted">{t('download.desktop.updates')}</p>
      <a href="/download#desktop" className={TEXT_LINK}>
        {t('download.desktop.verify')}
      </a>
    </article>
  );
}

export function DownloadSection({ android, desktop }: { android: ApkManifest | null; desktop: DesktopManifest | null }) {
  const { t } = useT();
  const editions: Edition[] = [...(android ? (['android'] as const) : []), ...(desktop ? (['windows', 'mac'] as const) : [])];
  const key = editions.join(',');
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  // Deep links, as on hiraia.org: /#download-windows opens that edition (the browser scrolls to its anchor below).
  useEffect(() => {
    const list = key ? (key.split(',') as Edition[]) : [];
    const fromHash = () => {
      if (!location.hash.startsWith('#download-')) return;
      const index = list.indexOf(location.hash.slice('#download-'.length) as Edition);
      if (index < 0) return;
      setActive(index);
      // The browser scrolls to the anchor, but pictures and the curriculum map above can still change height while the
      // page settles: keep the section in place for a moment, until the visitor scrolls or touches anything.
      const target = document.getElementById(location.hash.slice(1));
      if (!target) return;
      let settled = false;
      const align = () => { if (!settled) target.scrollIntoView({ block: 'start' }); };
      const stop = () => { settled = true; observer.disconnect(); };
      const observer = new ResizeObserver(align);
      observer.observe(document.body);
      for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const) window.addEventListener(type, stop, { once: true, passive: true });
      requestAnimationFrame(align);
      window.setTimeout(stop, 2500);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, [key]);

  if (!editions.length) return null;
  const current = Math.min(active, editions.length - 1);

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = editions.length - 1;
    const next =
      event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  };

  const panel = (edition: Edition): ReactNode =>
    edition === 'android' && android ? <AndroidCard android={android} />
    : edition !== 'android' && desktop ? <DesktopCard edition={edition} desktop={desktop} />
    : null;

  return (
    <section id="download" aria-labelledby="home-download" className="scroll-mt-4 border-t border-hairline px-4 py-14 wide:px-8 wide:py-20">
      {/* Real targets for /#download-<edition>, so the browser itself scrolls here (and keeps the place while the page
          above settles); the effect above only picks the tab. Found missing by the desktop owner's review, 29 Nov. */}
      {editions.map((edition) => (
        <span key={edition} id={`download-${edition}`} aria-hidden="true" className="block h-0 scroll-mt-4" />
      ))}
      <div className="mx-auto flex max-w-6xl flex-col gap-6 wide:gap-8">
        <h2
          id="home-download"
          className="font-display text-[clamp(1.75rem,1.15rem+2.6vw,2.75rem)] leading-[1.08] text-forest break-words [overflow-wrap:anywhere]"
        >
          {t('download.desktop.pageTitle')}
        </h2>
        <div
          role="tablist"
          aria-label={t('download.chooseDevice')}
          className="grid w-full max-w-xl gap-1 rounded-[1.25rem] border border-hairline bg-white p-1"
          style={{ gridTemplateColumns: `repeat(${editions.length}, minmax(0, 1fr))` }}
        >
          {editions.map((edition, index) => (
            <button
              key={edition}
              ref={(element) => {
                tabs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`download-tab-${edition}`}
              aria-selected={current === index}
              aria-controls={`download-panel-${edition}`}
              tabIndex={current === index ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={(event) => onKey(event, index)}
              className={cx(
                'flex min-h-touch min-w-0 flex-col items-center justify-center gap-0.5 rounded-[1rem] px-2 py-2 wide:flex-row wide:gap-2',
                // The text colour lives only in each state: with both present, CSS order (not class order) decides.
                current === index ? 'bg-forest text-cream' : 'text-forest hover:bg-talaTeal/10'
              )}
            >
              <DeviceIcon edition={edition} size={20} />
              <span className="font-medium">{NAMES[edition]}</span>
              {edition !== 'android' && (
                <small className={cx('text-[0.75rem] leading-none', current === index ? 'text-cream/80' : 'text-forestMuted')}>
                  {t('download.badgePreview')}
                </small>
              )}
            </button>
          ))}
        </div>
        {editions.map((edition, index) => (
          <div
            key={edition}
            id={`download-panel-${edition}`}
            role="tabpanel"
            aria-labelledby={`download-tab-${edition}`}
            hidden={current !== index}
          >
            {panel(edition)}
          </div>
        ))}
      </div>
    </section>
  );
}
