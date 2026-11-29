'use client';
/** The same pack text/layout/presenter as the online app, with local resource URLs. */
import { useMemo, useRef, useState } from 'react';
import type { PackDetail } from '@hiraia/tala-core/contracts';
import { useT } from '@/i18n';
import { PackLessons } from '@/features/library/PackLessons';
import { PackGuide } from '@/features/library/PackGuide';
import { viewOfPack } from '@/features/slides/deck-model';
import { SlideThumb } from '@/features/slides/SlideThumb';
import { Lightbox } from '@/features/slides/Lightbox';
import { Presenter, type PresenterHandle } from '@/features/slides/Presenter';
import { useOfflineT } from './copy';

export function PackReader({ detail, resources, initial = 'plan' }: {
  detail: PackDetail;
  /** Every key is an original resource URL; every value is an app-local verified resource URL. */
  resources: Record<string, string>;
  initial?: 'plan' | 'guide' | 'slides';
}) {
  const { t } = useT();
  const o = useOfflineT();
  const [which, setWhich] = useState(initial), [day, setDay] = useState(1), [open, setOpen] = useState<number | null>(null);
  const presenter = useRef<PresenterHandle>(null);
  const resolve = (path: string) => {
    const local = resources[path];
    if (!local) throw new Error('missing_offline_dependency');
    return local;
  };
  // The online helper memoizes by detail identity. A distinct wrapper prevents a
  // previously online view from reusing its network resolver in this local reader.
  const view = useMemo(() => viewOfPack({ ...detail },
    slug => resolve(`/api/v1/packs/${detail.content.packId}/media/${encodeURIComponent(slug)}?lang=${detail.language}`),
    detail.content.learningAreaId === 'mathematics'
      ? index => resolve(`/api/v1/packs/${detail.content.packId}/previews/${index + 1}?lang=${detail.language}`) : undefined), [detail, resources]);
  const strip = (ids: string[], label: string) => <div aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
    {view.layouts.filter(l => ids.includes(l.id)).map(layout => <SlideThumb key={layout.id} view={view} layout={layout} onOpen={setOpen} />)}
  </div>;
  return <article className="mx-auto max-w-[80rem] p-4 wide:p-8" data-offline-reader>
    <header className="mb-6">
      <p className="kicker text-talaTeal">{o('offline.saved')}</p>
      <h1 className="mt-2 text-hero">{detail.content.title}</h1>
      <p className="mt-3 text-small text-forestMuted">{o('offline.aiOnline')}</p>
      {detail.review.publication !== 'approved' && <div className="mt-3 rounded border border-brick p-3 text-brick">
        <p>{t(detail.entry.variants[detail.language].status === 'needs_work' ? 'pk.status.fix' : detail.content.learningAreaId === 'mathematics' ? 'pk.status.pilot' : 'pk.status.draft')}</p>
        <p className="mt-2 text-small">{t(detail.entry.variants[detail.language].status === 'needs_work' ? 'pk.fixNote' : detail.content.learningAreaId === 'mathematics' ? 'pk.pilotNote' : 'pk.draftNote')}</p>
      </div>}
      <nav className="mt-5 flex flex-wrap gap-2" aria-label={t('lib.pack.tabs')}>
        {(['plan', 'guide', 'slides'] as const).map(kind => <button key={kind} type="button" aria-pressed={kind === which}
          className={`min-h-touch rounded border px-4 ${kind === which ? 'bg-forest text-cream' : 'bg-white text-forest'}`}
          onClick={() => setWhich(kind)}>{t(kind === 'plan' ? 'pk.tab.lessons' : kind === 'guide' ? 'pk.tab.guide' : 'pk.tab.slides')}</button>)}
      </nav>
    </header>
    {which === 'plan' && <PackLessons detail={detail} day={day} onDay={setDay} renderSlideStrip={strip}
      onSlides={id => setOpen(Math.max(0, view.layouts.findIndex(l => l.id === id)))} />}
    {which === 'guide' && <PackGuide detail={detail} />}
    {which === 'slides' && <section>
      <button type="button" className="mb-5 min-h-touch rounded bg-forest px-4 text-cream" onClick={() => presenter.current?.start(0)}>{o('offline.present')}</button>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 wide:grid-cols-4">{view.layouts.map(layout =>
        <SlideThumb key={layout.id} view={view} layout={layout} onOpen={setOpen} />)}</div>
    </section>}
    {open !== null && <Lightbox view={view} index={open} onIndex={setOpen} onClose={() => setOpen(null)}
      action={<button type="button" className="min-h-touch rounded bg-forest px-4 text-cream" onClick={() => presenter.current?.start(open)}>{o('offline.present')}</button>} />}
    <Presenter ref={presenter} view={view} />
  </article>;
}
