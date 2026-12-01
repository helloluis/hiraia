import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Wordmark } from '@/components/brand/Wordmark';
import { SiteFooter } from '@/components/SiteFooter';
import shared from '@/components/PilotApplication.module.css';
import styles from '@/components/pilots/Pilots.module.css';
import { PilotResults } from '@/components/pilots/PilotResults';
import { PILOT_SITES, PILOTS_BASE_URL, formatPilotDate, pilotBySlug, placeLine } from '@/data/pilots';

type Params = { slug: string };

export const dynamicParams = false;

export function generateStaticParams(): Params[] {
  return PILOT_SITES.map((site) => ({ slug: site.slug }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const site = pilotBySlug((await params).slug);
  if (!site) return {};
  return {
    metadataBase: new URL(PILOTS_BASE_URL),
    title: `${site.name} — Hiraia pilot`,
    description: `Hiraia pilot at ${site.name}, ${placeLine(site)}: location, photos and ${
      site.results ? 'school-reported results' : 'results status'
    }.`,
    alternates: { canonical: `/pilots/${site.slug}` },
    // Unlinked while being assembled; noindex is not access control.
    robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
  };
}

export default async function PilotPage({ params }: { params: Promise<Params> }) {
  const site = pilotBySlug((await params).slug);
  if (!site) notFound();

  return (
    <div className={`mc min-h-screen ${shared.page}`}>
      <a href="#pilot-main" className={shared.skipLink}>
        Skip to content
      </a>
      <header className={shared.header}>
        <a href="/" aria-label="Hiraia homepage" className="font-slab text-3xl">
          <Wordmark />
        </a>
        <a href="/pilots">
          <span aria-hidden="true">←</span> All pilots
        </a>
      </header>
      <main id="pilot-main" className={styles.main}>
        <nav aria-label="Breadcrumb" className={styles.crumbs}>
          <a href="/pilots">Pilots</a> <span aria-hidden="true">/</span> <span aria-current="page">{site.shortName}</span>
        </nav>
        <section className={styles.hero}>
          <p className={`mc-label ${shared.eyebrow}`}>Hiraia pilot</p>
          <h1 className={styles.detailTitle}>{site.name}</h1>
          <p className={site.results ? styles.statusReported : styles.statusPending}>
            {site.results ? 'Results reported by the school' : 'Results pending'}
          </p>
        </section>

        <dl className={styles.facts}>
          <div>
            <dt>Location</dt>
            <dd>
              {placeLine(site)}
              {site.location.detail ? <span className={styles.factSub}>{site.location.detail}</span> : null}
            </dd>
          </div>
          <div>
            <dt>Launched</dt>
            <dd>
              <time dateTime={site.launched.date}>{formatPilotDate(site.launched.date)}</time>
            </dd>
          </div>
          <div>
            <dt>Phones donated</dt>
            <dd>{site.phonesDonated ?? 'Not yet confirmed'}</dd>
          </div>
          {site.depedSchoolId ? (
            <div>
              <dt>DepEd school ID</dt>
              <dd>{site.depedSchoolId}</dd>
            </div>
          ) : (
            <div>
              <dt>Type</dt>
              <dd className={styles.capitalize}>{site.kind}</dd>
            </div>
          )}
        </dl>

        {site.results ? (
          <PilotResults results={site.results} />
        ) : (
          <section className={styles.pending} aria-labelledby="results-heading">
            <h2 id="results-heading">Results</h2>
            <p>{site.pendingNote ?? 'No results report has been received yet.'}</p>
          </section>
        )}

        <section className={styles.gallery} aria-labelledby="photos-heading">
          <h2 id="photos-heading">Photos</h2>
          {site.photos.length ? (
            <div className={styles.photoGrid}>
              {site.photos.map((photo) => (
                <figure key={photo.src}>
                  <a href={photo.src} className={styles.photoFrame}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.src} alt={photo.alt} width={photo.width} height={photo.height} loading="lazy" decoding="async" />
                    <span className={styles.srOnly}> (open full-size photo)</span>
                  </a>
                  <figcaption>
                    {photo.caption}
                    <span className={styles.photoSource}>{photo.source}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <p className={styles.noPhotos}>No photos from this pilot have been published yet.</p>
          )}
        </section>

        <p className={styles.backLine}>
          <a href="/pilots">
            <span aria-hidden="true">←</span> All pilots
          </a>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
