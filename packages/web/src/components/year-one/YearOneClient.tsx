'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Wordmark } from '@/components/brand/Wordmark';
import { SiteFooter } from '@/components/SiteFooter';
import {
  CHAPTER_NAV,
  CLOSING_QUOTE,
  CLOSING_SUPPORT_CTA,
  EARLY_CONCEPT_ASSETS,
  GRANT_AND_QVAC,
  HARDWARE_FEATURES,
  HEADLINE_STATS,
  MAJOR_HIGHLIGHTS,
  ORIGINAL_MAY_PITCH_SLIDES,
  PILOT_SITES,
  PLATFORMS_SHOWCASE,
  PRERELEASE_SCREENSHOTS,
  SCHOOL_REPORT_CARDS,
  SEP_PITCH_SLIDES,
  SUPPORT_RIBBON,
  VOICE_MODELS_SECTION,
  YEAR_ONE_HERO,
  type HardwareFeatureItem,
  type VoiceSample,
} from '@/data/year-one';
import { EvidenceLightbox, type LightboxItem } from './EvidenceLightbox';
import styles from './YearOne.module.css';

type DeckEdition = 'may30' | 'sep21';

function HardwareFeatureIcon({ icon }: { icon: HardwareFeatureItem['icon'] }) {
  if (icon === 'wifi-off') {
    return (
      <svg
        viewBox="0 0 32 32"
        width="28"
        height="28"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M3.8 12.2a17.2 17.2 0 0 1 24.4 0" />
        <path d="M7.9 16.4a11.5 11.5 0 0 1 16.2 0" />
        <path d="M12.1 20.6a5.6 5.6 0 0 1 7.8 0" />
        <circle cx="16" cy="24.5" r="1.55" fill="currentColor" stroke="none" />
        <path d="M5.5 5.5L26.5 26.5" stroke="#EFE0B7" strokeWidth="4.6" />
        <path d="M5.5 5.5L26.5 26.5" strokeWidth="2.2" />
      </svg>
    );
  }
  if (icon === 'shared-phones') {
    return (
      <svg
        viewBox="0 0 32 32"
        width="28"
        height="28"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="7.2" cy="11" r="2.9" />
        <path d="M2.5 22c0-2.8 2.1-4.7 4.9-4.7 1.5 0 2.7.5 3.6 1.3" />
        <circle cx="24.8" cy="11" r="2.9" />
        <path d="M29.5 22c0-2.8-2.1-4.7-4.9-4.7-1.5 0-2.7.5-3.6 1.3" />
        <rect x="11" y="6" width="10" height="20" rx="2.3" fill="#EFE0B7" />
        <path d="M14.6 9h2.8" />
        <circle cx="16" cy="22.8" r="0.95" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 32 32"
      width="28"
      height="28"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.05"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M7.5 4.5h11.3L24.5 10v16a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2Z" fill="#EFE0B7" />
      <path d="M18.8 4.5V10h5.7" />
      <path d="M9.6 15.2l1.6 1.6 3.2-3.4" />
      <path d="M16.8 15.2h4.6" />
      <path d="M9.6 21.5l1.6 1.6 3.2-3.4" />
      <path d="M16.8 21.5h4.6" />
    </svg>
  );
}

export function YearOneClient() {
  const [deckEdition, setDeckEdition] = useState<DeckEdition>('may30');
  const [slideIdx, setSlideIdx] = useState(0);
  const [activeChapter, setActiveChapter] = useState<string>('highlights');
  const [scrollPct, setScrollPct] = useState(0);
  const [lightboxItem, setLightboxItem] = useState<LightboxItem | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  // Voice sample player state (click-to-play only; zero autoplay)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioErrorId, setAudioErrorId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  const toggleVoiceSample = useCallback((sample: VoiceSample) => {
    if (audioRef.current && playingId === sample.id) {
      audioRef.current.pause();
      audioRef.current = null;
      setPlayingId(null);
      setAudioProgress(0);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(sample.src);
    audioRef.current = audio;
    setAudioErrorId(null);
    setAudioProgress(0);
    setPlayingId(sample.id);
    audio.ontimeupdate = () => {
      if (audio.duration > 0) setAudioProgress(audio.currentTime / audio.duration);
    };
    audio.onended = () => {
      if (audioRef.current === audio) {
        setPlayingId(null);
        setAudioProgress(0);
      }
    };
    audio.onerror = () => {
      if (audioRef.current === audio) {
        setPlayingId(null);
        setAudioErrorId(sample.id);
      }
    };
    audio.play().catch(() => {
      if (audioRef.current === audio) {
        setPlayingId(null);
        setAudioErrorId(sample.id);
      }
    });
  }, [playingId]);

  const openLightbox = useCallback((item: LightboxItem, trigger: HTMLElement | null) => {
    triggerRef.current = trigger;
    setLightboxItem(item);
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxItem(null);
    requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  }, []);

  const currentSlides = deckEdition === 'may30' ? ORIGINAL_MAY_PITCH_SLIDES : SEP_PITCH_SLIDES;
  const activeSlide = currentSlides[slideIdx] ?? currentSlides[0]!;

  const selectDeckEdition = useCallback((edition: DeckEdition) => {
    setDeckEdition(edition);
    setSlideIdx(0);
  }, []);

  const stepSlide = useCallback(
    (delta: number) => {
      const len = deckEdition === 'may30' ? ORIGINAL_MAY_PITCH_SLIDES.length : SEP_PITCH_SLIDES.length;
      setSlideIdx((prev) => (prev + delta + len) % len);
    },
    [deckEdition],
  );

  // Reading progress ribbon
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        setScrollPct(Math.min(100, Math.max(0, (window.scrollY / max) * 100)));
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Track active chapter pill
  useEffect(() => {
    const sections = CHAPTER_NAV.map((c) => document.getElementById(c.id)).filter(
      (el): el is HTMLElement => Boolean(el),
    );
    if (!sections.length || typeof IntersectionObserver === 'undefined') return;

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveChapter(visible[0].target.id);
        }
      },
      { rootMargin: '-18% 0px -65% 0px', threshold: 0 },
    );
    sections.forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  // Progressive scroll reveal for below-the-fold elements only
  useEffect(() => {
    if (
      typeof IntersectionObserver === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal-target]'));
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute('data-reveal', 'visible');
            io.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.06 },
    );

    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.95) {
        node.setAttribute('data-reveal', 'hidden');
        io.observe(node);
      } else {
        node.setAttribute('data-reveal', 'visible');
      }
    }
    return () => io.disconnect();
  }, []);

  return (
    <div className={`mc ${styles.page}`}>
      <a href="#year-one-main" className={styles.skipLink}>
        Skip to content
      </a>

      <a
        href={SUPPORT_RIBBON.href}
        className={`mc-support ${styles.supportRibbon}`}
        aria-label={SUPPORT_RIBBON.ariaLabel}
      >
        <span>{SUPPORT_RIBBON.label}</span>
      </a>

      <div className={styles.progressTrack} aria-hidden="true">
        <div className={styles.progressFill} style={{ width: `${scrollPct}%` }} />
      </div>

      {/* HERO + FOUR HEADLINE STATS + TOP 5 MAJOR HIGHLIGHTS */}
      <section id="highlights" className={`mc-hero ${styles.heroSection}`} aria-label="Hiraia Year One">
        <div className="mc-hero-photo" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={YEAR_ONE_HERO.heroImage.src}
            width={YEAR_ONE_HERO.heroImage.width}
            height={YEAR_ONE_HERO.heroImage.height}
            alt=""
            fetchPriority="high"
          />
        </div>
        <div className="mc-hero-pixels" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={YEAR_ONE_HERO.heroImage.src} alt="" />
        </div>
        <div className={styles.heroScrim} aria-hidden="true" />
        <div className="mc-hero-fade" aria-hidden="true" />

        <header className={styles.topBar}>
          <a href="/" className={styles.brandLink} aria-label="Hiraia homepage">
            <span className="font-slab text-3xl sm:text-4xl">
              <Wordmark />
            </span>
            <span className={styles.yearBadge}>Year One</span>
          </a>
          <a href="/" className={styles.backHome}>
            Back to hiraia.org <span aria-hidden="true">↗</span>
          </a>
        </header>

        <div className={styles.heroInner}>
          {/* Left: Laminated Classroom Title Card with 4 Headline Statistics */}
          <div className={styles.heroCard}>
            <div className="mc-keyline" aria-hidden="true" />
            <div className="mc-hole mc-hole-a" aria-hidden="true" />
            <div className="mc-hole mc-hole-b" aria-hidden="true" />

            <span className={styles.heroEyebrow}>{YEAR_ONE_HERO.eyebrow}</span>
            <h1 className={styles.heroTitle}>{YEAR_ONE_HERO.title}</h1>
            <p className={styles.heroSubtitle}>{YEAR_ONE_HERO.subtitle}</p>
            <div className="mc-divider my-4" aria-hidden="true">
              <span />
              <i />
              <span />
            </div>
            <p className={styles.heroLead}>
              {YEAR_ONE_HERO.leadPrefix}
              <a href={YEAR_ONE_HERO.leadGrantHref} className={styles.heroLeadGrantLink}>
                {YEAR_ONE_HERO.leadGrantLinkLabel}
              </a>
              {YEAR_ONE_HERO.leadSuffix}
            </p>

            <dl className={styles.heroStatsGrid} aria-label="Year One headline statistics">
              {HEADLINE_STATS.map((st) => (
                <div key={st.label} className={styles.heroStatTile}>
                  <dt className={styles.heroStatValue}>{st.value}</dt>
                  <dd className={styles.heroStatLabel}>{st.label}</dd>
                </div>
              ))}
            </dl>
            <p className={styles.heroStatFootnote}>{YEAR_ONE_HERO.statFootnote}</p>

            <div className={styles.heroActions}>
              <a href="#pilot-results" className={styles.primaryTicket}>
                <span>Read school reports</span>
                <span aria-hidden="true">↓</span>
              </a>
              <a href="#voice-models" className={styles.secondaryTicket}>
                <span>Hear our voice models</span>
                <span aria-hidden="true">↓</span>
              </a>
            </div>
          </div>

          {/* Right: Major Highlights Board */}
          <aside className={styles.highlightsPanel} aria-label="Highlights">
            <div className={styles.highlightsHeader}>
              <h2>Highlights</h2>
              <span className={styles.eyebrowGold}>2026</span>
            </div>
            <ol className={styles.highlightsList}>
              {MAJOR_HIGHLIGHTS.map((item) => (
                <li key={item.number} className={styles.highlightItem}>
                  <a href={item.href}>
                    <span className={styles.highlightNum} aria-hidden="true">
                      {item.number}
                    </span>
                    <span>
                      <span className={styles.highlightCategory}>{item.category}</span>
                      <span className={styles.highlightHeadline}>{item.headline}</span>
                      <span className={styles.highlightDetail}>{item.detail}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ol>
          </aside>
        </div>
      </section>

      {/* STICKY CHAPTER JUMP BAR */}
      <div className={styles.chapterNavWrap}>
        <nav className={styles.chapterNav} aria-label="Year One sections">
          {CHAPTER_NAV.map((ch) => (
            <a
              key={ch.id}
              href={`#${ch.id}`}
              className={styles.chapterPill}
              data-active={activeChapter === ch.id ? 'true' : 'false'}
              aria-current={activeChapter === ch.id ? 'true' : undefined}
            >
              {ch.label}
            </a>
          ))}
        </nav>
      </div>

      <main id="year-one-main">
        {/* CHAPTER 01 · TETHER RESEARCH GRANT, QVAC SDK & ORIGINAL PITCH DECK */}
        <section id="grant-qvac" className={`${styles.band} ${styles.bandBoard}`}>
          <div className={`${styles.container} ${styles.revealBlock}`} data-reveal-target>
            <div className={styles.grantTopRow}>
              <div className={styles.sectionHeader} style={{ marginBottom: 0 }}>
                <p className={styles.eyebrowGold}>{GRANT_AND_QVAC.eyebrow}</p>
                <h2 className={styles.sectionTitle}>{GRANT_AND_QVAC.title}</h2>
                <p className={styles.sectionIntro}>{GRANT_AND_QVAC.intro}</p>
              </div>
              <a
                href="https://qvac.tether.io"
                target="_blank"
                rel="noopener noreferrer"
                className={styles.qvacBadgeCard}
                aria-label="Built with QVAC SDK"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/built-with-qvac-sdk.png" alt="Built with QVAC SDK" width={675} height={200} />
              </a>
            </div>

            <div className={styles.grantPillarGrid}>
              {GRANT_AND_QVAC.pillars.map((pillar) => (
                <article key={pillar.title} className={styles.grantPillar}>
                  <h3>{pillar.title}</h3>
                  <p>{pillar.body}</p>
                </article>
              ))}
            </div>

            <h3 className={styles.deckSubhead}>Our original pitch deck</h3>
            <p className={styles.deckSubcopy}>{GRANT_AND_QVAC.deckIntro}</p>

            <div className={styles.filterRow} role="group" aria-label="Choose pitch deck edition">
              <button
                type="button"
                className={styles.filterBtn}
                aria-pressed={deckEdition === 'may30'}
                onClick={() => selectDeckEdition('may30')}
              >
                Original Pitch Deck · May 2026 (5 slides)
              </button>
              <button
                type="button"
                className={styles.filterBtn}
                aria-pressed={deckEdition === 'sep21'}
                onClick={() => selectDeckEdition('sep21')}
              >
                Public Launch Deck · Sep 2026 (6 slides)
              </button>
            </div>

            <div className={styles.deckShowcase}>
              <div className={styles.deckStageCard}>
                <button
                  type="button"
                  className={styles.deckStageButton}
                  onClick={(e) =>
                    openLightbox(
                      {
                        ...activeSlide,
                        badge: `${deckEdition === 'may30' ? 'Original Deck (May 2026)' : 'Launch Deck (Sep 2026)'} · ${activeSlide.slideNumber}`,
                      },
                      e.currentTarget,
                    )
                  }
                  aria-label={`Inspect ${activeSlide.label} slide full-screen`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeSlide.src}
                    width={activeSlide.width}
                    height={activeSlide.height}
                    alt={activeSlide.alt}
                    loading="lazy"
                    decoding="async"
                  />
                  <span className={styles.zoomPill}>Inspect slide ↗</span>
                </button>

                <div className={styles.deckControls}>
                  <span className={styles.deckCounter}>
                    SLIDE {activeSlide.slideNumber} · {activeSlide.date}
                  </span>
                  <div className={styles.deckNavBtns}>
                    <button
                      type="button"
                      className={styles.deckBtn}
                      onClick={() => stepSlide(-1)}
                      aria-label="Previous pitch deck slide"
                    >
                      ← Prev
                    </button>
                    <button
                      type="button"
                      className={styles.deckBtn}
                      onClick={() => stepSlide(1)}
                      aria-label="Next pitch deck slide"
                    >
                      Next →
                    </button>
                  </div>
                </div>
              </div>

              <div className={styles.deckSidebar}>
                <div className={styles.deckInfoCard}>
                  <span className={styles.eyebrowAccent}>{activeSlide.slideNumber}</span>
                  <h3>{activeSlide.label}</h3>
                  <p>{activeSlide.summary}</p>
                </div>

                <div className={styles.deckThumbGrid} role="group" aria-label="Choose a pitch deck slide">
                  {currentSlides.map((slide, idx) => (
                    <button
                      key={slide.id}
                      type="button"
                      className={styles.deckThumb}
                      aria-pressed={idx === slideIdx}
                      onClick={() => setSlideIdx(idx)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={slide.src}
                        width={slide.width}
                        height={slide.height}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                      <span>
                        {idx + 1}. {slide.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* CHAPTER 02 · EARLY CONCEPT & AUG 2026 PRERELEASE SCREENSHOTS */}
        <section id="early-builds" className={`${styles.band} ${styles.bandStock}`}>
          <div className={styles.container}>
            <div className={`${styles.sectionHeader} ${styles.revealBlock}`} data-reveal-target>
              <p className={styles.eyebrowAccent}>Chapter 02 · From First Concept to Prerelease App</p>
              <h2 className={styles.sectionTitle}>Early screens on the road to classrooms</h2>
              <p className={styles.sectionIntro}>
                Our design evolved rapidly from our first notebook-paper sketches in June 2026 to a tactile,
                illustrated flash-card science app tested ahead of our September school launches.
              </p>
            </div>

            <div className={styles.alphaStack}>
              <article className={`${styles.alphaCard} ${styles.revealBlock}`} data-reveal-target>
                <div>
                  <span className={styles.alphaEraTag}>Jun 2026 · Early Concept</span>
                  <h3>Initial concept mockup &amp; notebook mark</h3>
                  <p className={styles.alphaDesc}>
                    Our earliest visual mockups explored how a friendly Tagalog science companion could explain topics
                    like photosynthesis with hand-drawn classroom diagrams and a ruled-notebook “hi” icon.
                  </p>
                </div>
                <div className={styles.conceptGrid}>
                  {EARLY_CONCEPT_ASSETS.map((asset) => (
                    <figure key={asset.src} className={styles.artifactFigure}>
                      <button
                        type="button"
                        className={styles.artifactBtn}
                        onClick={(e) => openLightbox({ ...asset, badge: 'Jun 2026 Concept' }, e.currentTarget)}
                        aria-label={`Inspect ${asset.caption}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={asset.src}
                          width={asset.width}
                          height={asset.height}
                          alt={asset.alt}
                          loading="lazy"
                          decoding="async"
                        />
                      </button>
                      <figcaption className={styles.artifactCaption}>{asset.caption}</figcaption>
                    </figure>
                  ))}
                </div>
              </article>

              <article className={`${styles.alphaCard} ${styles.revealBlock}`} data-reveal-target>
                <div>
                  <span className={styles.alphaEraTag}>Aug 2026 · Prerelease App</span>
                  <h3>Early screenshots from prerelease versions</h3>
                  <p className={styles.alphaDesc}>
                    By August 2026, Hiraia’s mid-century classroom flash-card interface had come together: one science
                    fact and one pen-and-ink illustration per card, interject quizzes, periodic recaps, and offline
                    search in Tagalog.
                  </p>
                </div>
                <div className={styles.prereleaseGrid}>
                  {PRERELEASE_SCREENSHOTS.map((shot) => (
                    <figure key={shot.src} className={styles.artifactFigure}>
                      <button
                        type="button"
                        className={styles.artifactBtn}
                        onClick={(e) => openLightbox({ ...shot, badge: 'Aug 2026 · Prerelease' }, e.currentTarget)}
                        aria-label={`Inspect ${shot.caption}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={shot.src}
                          width={shot.width}
                          height={shot.height}
                          alt={shot.alt}
                          loading="lazy"
                          decoding="async"
                        />
                      </button>
                      <figcaption className={styles.artifactCaption}>{shot.caption}</figcaption>
                    </figure>
                  ))}
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* CHAPTER 03 · CUSTOM OFFLINE VOICE MODELS */}
        <section id="voice-models" className={`${styles.band} ${styles.bandTeal}`}>
          <div className={`${styles.container} ${styles.revealBlock}`} data-reveal-target>
            <div className={styles.sectionHeader}>
              <p className={styles.eyebrowGold}>{VOICE_MODELS_SECTION.eyebrow}</p>
              <h2 className={styles.sectionTitle}>{VOICE_MODELS_SECTION.title}</h2>
              <p className={styles.sectionIntro}>{VOICE_MODELS_SECTION.intro}</p>
            </div>

            <div className={styles.voiceLayout}>
              <div>
                <div className={styles.voiceSpecCard}>
                  <span className={styles.eyebrowGold}>On-Device Speech Engine</span>
                  <h3>A warm Filipina teacher voice — bundled right inside the APK</h3>
                  <p>
                    Instead of relying on cloud text-to-speech or Android’s online-only Filipino voice, we trained
                    compact character-level neural voices on Hiraia’s own Grade 3–10 science facts, quizzes, and
                    recaps.
                  </p>
                  <div className={styles.voiceWaveBars} aria-hidden="true">
                    {[28, 52, 78, 44, 90, 62, 36, 84, 58, 96, 48, 70, 38, 82, 54, 66, 40, 74, 50, 32].map(
                      (h, idx) => (
                        <span key={idx} style={{ height: `${h}%` }} />
                      ),
                    )}
                  </div>
                </div>
                <div className={styles.voiceHighlights}>
                  {VOICE_MODELS_SECTION.highlights.map((item) => (
                    <div key={item.label} className={styles.voiceStatCard}>
                      <strong>{item.stat}</strong>
                      <span>{item.label}</span>
                      <p>{item.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className={styles.voicePlayerPanel}>
                <span className={styles.eyebrowAccent}>Listen to Hiraia Voices</span>
                <h3>Unedited clips from our bundled voice models</h3>
                <p>
                  Press play to hear how Hiraia reads Taglish, Tagalog, and English science cards aloud on the phone —
                  with zero internet connection.
                </p>

                <div className={styles.sampleStack}>
                  {VOICE_MODELS_SECTION.samples.map((sample) => {
                    const isPlaying = playingId === sample.id;
                    return (
                      <div
                        key={sample.id}
                        className={styles.sampleCard}
                        data-playing={isPlaying ? 'true' : 'false'}
                      >
                        <div className={styles.sampleTop}>
                          <span className={styles.sampleMeta}>
                            <span className={styles.sampleTag}>{sample.tag}</span>
                            <span className={styles.sampleVoiceName}>{sample.voice}</span>
                          </span>
                          <button
                            type="button"
                            className={styles.playBtn}
                            onClick={() => toggleVoiceSample(sample)}
                            aria-pressed={isPlaying}
                            aria-label={`${isPlaying ? 'Stop' : 'Play'} ${sample.tag} voice sample`}
                          >
                            <span aria-hidden="true">{isPlaying ? '■' : '▶'}</span>
                            <span>{isPlaying ? 'Stop' : 'Listen'}</span>
                          </button>
                        </div>
                        <p className={styles.sampleQuote}>“{sample.text}”</p>
                        <div className={styles.sampleBarTrack} aria-hidden="true">
                          <div
                            className={styles.sampleBarFill}
                            style={{ width: `${isPlaying ? Math.round(audioProgress * 100) : 0}%` }}
                          />
                        </div>
                        {audioErrorId === sample.id && (
                          <audio className={styles.sampleFallbackAudio} controls src={sample.src} preload="none" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* CHAPTER 04 · 150 DONATED PHONES, THREE PLATFORMS & FIVE PILOT SCHOOLS */}
        <section id="hardware-pilots" className={`${styles.band} ${styles.bandGold}`}>
          <div className={`${styles.container} ${styles.revealBlock}`} data-reveal-target>
            <div className={styles.hardwareHero}>
              <div>
                <p className={styles.eyebrowInk}>Chapter 04 · Hardware, Platforms &amp; Rollout</p>
                <h2 className={styles.sectionTitle}>150 donated phones put offline science into classrooms</h2>
                <p className={styles.sectionIntro}>
                  A donation of 150 mobile phones from <strong>Yield Guild Games</strong> powered our five-school
                  Philippine rollout, letting teachers distribute preloaded offline handsets directly in class and
                  collect anonymized progress locally with our <strong>Tala</strong> teacher companion app.
                </p>
              </div>
              <div className={styles.hardwareCalloutCard}>
                <ul className={styles.hardwareFeatureList}>
                  {HARDWARE_FEATURES.map((feature) => (
                    <li key={feature.id} className={styles.hardwareFeatureItem}>
                      <div className={styles.hardwareFeatureHead}>
                        <span className={styles.hardwareFeatureIcon} aria-hidden="true">
                          <HardwareFeatureIcon icon={feature.icon} />
                        </span>
                        <h3 className={styles.hardwareFeatureTitle}>{feature.title}</h3>
                      </div>
                      <p className={styles.hardwareFeatureBody}>{feature.description}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className={`${styles.band} ${styles.bandBoard}`} aria-label="Supported platforms and five pilot sites">
          <div className={styles.container}>
            <div className={`${styles.sectionHeader} ${styles.revealBlock}`} data-reveal-target>
              <p className={styles.eyebrowGold}>Pre-1.0 Multi-Platform Release</p>
              <h2 className={styles.sectionTitle}>Android 10+, ChromeOS, and Windows</h2>
              <p className={styles.sectionIntro}>
                One shared offline science library across student smartphones, school Chromebooks, and Windows lab PCs.
              </p>
            </div>

            <div className={`${styles.platformGrid} ${styles.revealBlock}`} data-reveal-target>
              {PLATFORMS_SHOWCASE.map((plat) => (
                <a
                  key={plat.id}
                  href={plat.downloadHref}
                  className={styles.platformCard}
                  aria-label={`${plat.downloadCta} (${plat.status})`}
                >
                  <div className={styles.platformHead}>
                    <h3>{plat.name}</h3>
                    <span className={plat.status === 'Available' ? styles.statusAvail : styles.statusPreview}>
                      {plat.status}
                    </span>
                  </div>
                  <p className={styles.platformAudience}>{plat.audience}</p>
                  <div className={styles.platformFrame}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={plat.image.src}
                      width={plat.image.width}
                      height={plat.image.height}
                      alt={plat.image.alt}
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  <p className={styles.platformSummary}>{plat.summary}</p>
                  <ul className={styles.platformBullets}>
                    {plat.highlights.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                  <span className={styles.platformCta}>
                    <span>{plat.downloadCta}</span>
                    <span aria-hidden="true">→</span>
                  </span>
                </a>
              ))}
            </div>

            <div className={`${styles.sectionHeader} ${styles.revealBlock}`} data-reveal-target>
              <p className={styles.eyebrowGold}>Five Philippine Pilot Sites · Sep–Nov 2026</p>
              <h2 className={styles.sectionTitle}>From Zambales to Zamboanga Sibugay</h2>
            </div>

            <div className={`${styles.pilotGrid} ${styles.revealBlock}`} data-reveal-target>
              {PILOT_SITES.map((site) => (
                <article key={site.id} className={styles.pilotCard}>
                  {site.photo ? (
                    <button
                      type="button"
                      className={styles.pilotPhotoBtn}
                      onClick={(e) => openLightbox({ ...site.photo!, badge: site.province }, e.currentTarget)}
                      aria-label={`Inspect launch photo from ${site.schoolName}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={site.photo.src}
                        width={site.photo.width}
                        height={site.photo.height}
                        alt={site.photo.alt}
                        loading="lazy"
                        decoding="async"
                      />
                    </button>
                  ) : (
                    <div className={styles.pilotTypoPlate} aria-label={`${site.schoolName} pilot summary card`}>
                      <span className={styles.pilotPlateRegion}>{site.province}</span>
                      <strong>{site.phonesDeployed} phones</strong>
                      <span>{site.plateNote ?? site.location}</span>
                    </div>
                  )}
                  <div className={styles.pilotBody}>
                    <span className={site.reportStatus === 'reported' ? styles.pillReported : styles.pillPending}>
                      {site.reportStatus === 'reported' ? 'Report received' : 'Results pending'}
                    </span>
                    <h3>{site.schoolName}</h3>
                    <p className={styles.pilotLocation}>{site.location}</p>
                    <p className={styles.pilotMetaSmall}>
                      {site.launchDate} · {site.phonesDeployed} phones
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* CHAPTER 05 · SIMPLIFIED, HOMOGENEOUS SCHOOL REPORT CARDS */}
        <section id="pilot-results" className={`${styles.band} ${styles.bandStock}`}>
          <div className={styles.container}>
            <div className={`${styles.sectionHeader} ${styles.revealBlock}`} data-reveal-target>
              <p className={styles.eyebrowAccent}>Chapter 05 · Pilot School Reports</p>
              <h2 className={styles.sectionTitle}>Early results from our participating schools</h2>
              <p className={styles.sectionIntro}>
                Four of our five pilot sites have submitted their pre- and post-test evaluation reports. Open any
                card below to read the redacted school report directly.
              </p>
            </div>

            <div className={`${styles.schoolCardsGrid} ${styles.revealBlock}`} data-reveal-target>
              {SCHOOL_REPORT_CARDS.map((card) => (
                <article key={card.id} className={styles.schoolCard}>
                  <div className={styles.schoolCardHead}>
                    <p className={styles.schoolCardGrade}>{card.gradeLabel}</p>
                    <h3>{card.schoolName}</h3>
                    <p className={styles.schoolCardLoc}>{card.location}</p>
                  </div>

                  <div className={styles.schoolCardBody}>
                    <span className={styles.learnerPill}>{card.learnerSummary}</span>
                    <p className={styles.timingCopy}>{card.timingCopy}</p>

                    <div className={styles.cohortMiniList}>
                      {card.cohorts.map((cohort) => (
                        <div key={cohort.label} className={styles.cohortMiniBox}>
                          <p className={styles.cohortMiniTitle}>{cohort.label}</p>
                          <div className={styles.barGroup}>
                            <div className={styles.barRow}>
                              <span className={styles.barLabel}>Pre-test</span>
                              <div className={styles.barTrack}>
                                <div className={styles.barPre} style={{ width: `${cohort.prePct}%` }} />
                              </div>
                              <span className={styles.barVal}>{cohort.prePct.toFixed(1)}%</span>
                            </div>
                            <div className={styles.barRow}>
                              <span className={styles.barLabel}>Post-test</span>
                              <div className={styles.barTrack}>
                                <div className={styles.barPost} style={{ width: `${cohort.postPct}%` }} />
                              </div>
                              <span className={styles.barVal}>{cohort.postPct.toFixed(1)}%</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className={styles.excerptBox}>
                      <div className={styles.excerptHeader}>
                        <span className={styles.excerptTitle}>Redacted report excerpt</span>
                        <span className={styles.excerptZoomTag}>Click to zoom ↗</span>
                      </div>
                      <button
                        type="button"
                        className={styles.excerptBtn}
                        onClick={(e) =>
                          openLightbox(
                            { ...card.excerpt, badge: `${card.schoolName} · Redacted Report` },
                            e.currentTarget,
                          )
                        }
                        aria-label={`Inspect redacted report excerpt from ${card.schoolName}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={card.excerpt.src}
                          width={card.excerpt.width}
                          height={card.excerpt.height}
                          alt={card.excerpt.alt}
                          loading="lazy"
                          decoding="async"
                        />
                      </button>
                      <a
                        href={card.reportUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={styles.reportLinkBtn}
                      >
                        <span>{card.reportLabel}</span>
                        <span aria-hidden="true">↗</span>
                      </a>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <p className={styles.resultsFootnote}>
              These are early school-reported pre/post results from 4 of our 5 pilot sites (report from Better World
              Smokey Mountain in Manila is pending). All linked reports have student identifiers, signatures, personal
              staff contacts, and pupil photos removed.
            </p>
          </div>
        </section>

        {/* CLOSING FINALE · BIG BLOCKQUOTE FROM ANN REA S. GLORIOSO */}
        <section id="closing-quote" className={styles.quoteSection} aria-label="Educator testimonial">
          <div className={`${styles.quoteCard} ${styles.revealBlock}`} data-reveal-target>
            <span className={styles.quoteMark} aria-hidden="true">
              “
            </span>
            <blockquote className={styles.quoteText}>{CLOSING_QUOTE.quote}</blockquote>
            <div className={styles.quoteFooter}>
              <div>
                <cite className={styles.quoteAuthor}>{CLOSING_QUOTE.author}</cite>
                <span className={styles.quoteRole}>{CLOSING_QUOTE.role}</span>
              </div>
            </div>
          </div>
        </section>

        {/* FULL-WIDTH CLICKABLE GOLD CTA STRIP · SUPPORT HIRAIA YEAR TWO */}
        <section className={styles.supportBandSection} aria-label="Support Hiraia Year Two">
          <a href={CLOSING_SUPPORT_CTA.href} className={styles.supportBandLink}>
            <span className={`${styles.supportBandInner} ${styles.revealBlock}`} data-reveal-target>
              <span className={styles.supportBandCopy}>
                <strong className={styles.supportBandLead}>{CLOSING_SUPPORT_CTA.lead}</strong>{' '}
                <span className={styles.supportBandBody}>{CLOSING_SUPPORT_CTA.body}</span>
              </span>
              <span className={styles.supportBandArrow} aria-hidden="true">
                <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14" />
                  <path d="m13 6 6 6-6 6" />
                </svg>
              </span>
            </span>
          </a>
        </section>
      </main>

      <SiteFooter />

      {lightboxItem && <EvidenceLightbox item={lightboxItem} onClose={closeLightbox} />}
    </div>
  );
}
