import type { Metadata } from 'next';
import { Wordmark } from '@/components/brand/Wordmark';
import { SiteFooter } from '@/components/SiteFooter';
import shared from '@/components/PilotApplication.module.css';
import styles from '@/components/pilots/Pilots.module.css';
import { PILOT_SITES, PILOTS_BASE_URL, formatPilotDate, placeLine } from '@/data/pilots';

// Unlinked while it is being assembled: nothing on the site links here, and search engines are
// asked not to index it (see also the X-Robots-Tag header in next.config.js). This is not
// access control; anyone with the URL can open it.
export const metadata: Metadata = {
  metadataBase: new URL(PILOTS_BASE_URL),
  title: 'Pilots — Hiraia',
  description: 'Schools and learning centres where Hiraia has been piloted, with the results each has reported.',
  alternates: { canonical: '/pilots' },
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export default function PilotsPage() {
  const sites = [...PILOT_SITES].sort((a, b) => a.launched.date.localeCompare(b.launched.date));
  return (
    <div className={`mc min-h-screen ${shared.page}`}>
      <a href="#pilots-main" className={shared.skipLink}>
        Skip to content
      </a>
      <header className={shared.header}>
        <a href="/" aria-label="Hiraia homepage" className="font-slab text-3xl">
          <Wordmark />
        </a>
        <a href="/">
          Back to Hiraia <span aria-hidden="true">↗</span>
        </a>
      </header>
      <main id="pilots-main" className={styles.main}>
        <section className={styles.hero}>
          <p className={`mc-label ${shared.eyebrow}`}>Pilots</p>
          <h1>Where Hiraia is being piloted</h1>
          <p className={styles.lead}>
            Each school or learning centre received phones with Hiraia installed. Open a pilot for its
            location, photos and any results the school has reported.
          </p>
        </section>

        <ul className={styles.siteGrid} aria-label="Pilot sites">
          {sites.map((site) => {
            const photo = site.photos[0];
            return (
              <li key={site.slug} className={styles.siteCard}>
                {photo ? (
                  <div className={styles.siteThumb}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.src} alt="" width={photo.width} height={photo.height} loading="lazy" decoding="async" />
                  </div>
                ) : null}
                <div className={styles.siteBody}>
                  <h2>
                    <a href={`/pilots/${site.slug}`} className={styles.siteLink}>
                      {site.name}
                    </a>
                  </h2>
                  <p className={styles.sitePlace}>{placeLine(site)}</p>
                  <p className={styles.siteDate}>
                    Launched <time dateTime={site.launched.date}>{formatPilotDate(site.launched.date)}</time>
                  </p>
                  <p className={site.results ? styles.statusReported : styles.statusPending}>
                    {site.results ? 'Results reported' : 'Results pending'}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </main>
      <SiteFooter />
    </div>
  );
}
