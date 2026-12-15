/**
 * Data for https://hiraia.org/year-one (revised editorial showcase).
 *
 * Headline exam improvement (+79% relative gain) is computed reproducibly from
 * the seven eligible cohorts across the four reporting schools (N = 241 matched/
 * cohort learners; learner-weighted pre-test average 46.68% -> post-test average
 * 83.76%, +37.08 percentage points, +79.43% relative increase -> +79%).
 * Detailed methodology, denominators, and source provenance live in private
 * release review records (CALCULATION-LEDGER.md / RELEASE-REVIEW-NOTES.md).
 */

export interface MediaAsset {
  src: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
  date: string;
}

export interface HeadlineStat {
  value: string;
  label: string;
}

export interface YearOneHighlight {
  number: string;
  category: string;
  headline: string;
  detail: string;
  href: string;
}

export interface PitchSlide extends MediaAsset {
  id: string;
  slideNumber: string;
  label: string;
  summary: string;
}

export interface VoiceSample {
  id: string;
  tag: string;
  voice: string;
  text: string;
  src: string;
}

export interface HardwareFeatureItem {
  id: string;
  icon: 'wifi-off' | 'shared-phones' | 'tala-sync';
  title: string;
  description: string;
}

export interface PlatformShowcaseItem {
  id: 'android' | 'chromeos' | 'windows';
  name: string;
  status: 'Available' | 'Preview';
  audience: string;
  summary: string;
  highlights: string[];
  downloadHref: string;
  downloadCta: string;
  image: MediaAsset;
}

export interface PilotSite {
  id: string;
  schoolName: string;
  location: string;
  province: string;
  launchDate: string;
  phonesDeployed: number;
  reportStatus: 'reported' | 'pending';
  photo?: MediaAsset;
  plateNote?: string;
}

export interface SchoolCohortBar {
  label: string;
  learners: number;
  prePct: number;
  postPct: number;
}

export interface SchoolReportCard {
  id: string;
  schoolName: string;
  location: string;
  gradeLabel: string;
  learnerSummary: string;
  timingCopy: string;
  cohorts: SchoolCohortBar[];
  reportUrl: string;
  reportLabel: string;
  excerpt: MediaAsset & {
    textEquivalent: string;
  };
}

export const SUPPORT_RIBBON = {
  href: '/support',
  label: 'Support Hiraia!',
  ariaLabel: 'Support Hiraia',
} as const;

export const YEAR_ONE_HERO = {
  eyebrow: '2026 Retrospective',
  title: 'Hiraia Year One',
  subtitle: 'Offline AI science tutor for Filipino public schools',
  leadPrefix: 'With a research grant from ',
  leadGrantLinkLabel: 'Tether and the QVAC Foundation',
  leadGrantHref: '#grant-qvac',
  leadSuffix:
    ', we took Hiraia from an early prototype to classrooms across the Philippines, complete with our own Filipino and English offline voice models.',
  lead: 'With a research grant from Tether and the QVAC Foundation, we took Hiraia from an early prototype to classrooms across the Philippines, complete with our own Filipino and English offline voice models.',
  heroImage: {
    src: '/landing.jpeg',
    width: 2048,
    height: 1152,
    alt: 'Filipino public school students gathered outdoors looking together at a Hiraia science lesson on a smartphone',
  },
  statFootnote:
    'Relative score improvement computed across 241 learners in the 4 reporting pilot schools (weighted average rising from 46.7% pre-test to 83.8% post-test, +37.1 percentage points; school-reported pre/post results, 1 pilot school pending).',
} as const;

export const HEADLINE_STATS: HeadlineStat[] = [
  { value: '300', label: 'Participating students' },
  { value: '150', label: 'Mobile phones donated by YGG' },
  { value: '5', label: 'Philippine pilot schools' },
  { value: '+79%', label: 'Average improvement in student exam scores' },
];

export const MAJOR_HIGHLIGHTS: YearOneHighlight[] = [
  {
    number: '01',
    category: 'Research Grant',
    headline: 'Applied for (and received!) research grant from Tether and QVAC Foundation',
    detail: 'Funded offline AI science tutoring research and QVAC SDK integration built to prepare Hiraia for future decentralized inference.',
    href: '#grant-qvac',
  },
  {
    number: '02',
    category: 'Classroom Hardware',
    headline: 'Received donation of 150 mobile phones from Yield Guild Games',
    detail: 'Put preloaded offline smartphones directly into classrooms across the Philippines.',
    href: '#hardware-pilots',
  },
  {
    number: '03',
    category: 'Multi-Platform App',
    headline: 'Released pre-1.0 Hiraia app for Android 10+ (as well as ChromeOS and Windows)',
    detail: 'Offline Revised K-12 Science card feed, quizzes, illustrations, and custom Filipino & English read-aloud voices.',
    href: '#hardware-pilots',
  },
  {
    number: '04',
    category: 'Philippine Rollout',
    headline: 'Launched pilots in 5 participating public schools across the Philippines (Zambales, Manila, Navotas, Mindoro, Zamboanga Sibugay)',
    detail: 'Rolled out from September to November 2026 across four DepEd public schools and Better World Smokey Mountain in Manila.',
    href: '#hardware-pilots',
  },
  {
    number: '05',
    category: 'Early Pilot Results',
    headline: 'Initial pilot results from 4 reporting schools show exam averages rising from 46.7% pre-test to 83.8% post-test (+79% relative gain)',
    detail: 'Across 241 learners in Cornelio Lintawagin MES, Calapacuan ES, Daanghari ES, and Siay NHS (report from 1 pilot site still pending).',
    href: '#pilot-results',
  },
];

export const CHAPTER_NAV = [
  { id: 'highlights', label: 'Highlights' },
  { id: 'grant-qvac', label: 'Grant & Pitch' },
  { id: 'early-builds', label: 'Early Builds' },
  { id: 'voice-models', label: 'Voice Models' },
  { id: 'hardware-pilots', label: 'Hardware & Pilots' },
  { id: 'pilot-results', label: 'School Reports' },
  { id: 'closing-quote', label: 'In Their Words' },
] as const;

export const GRANT_AND_QVAC = {
  eyebrow: 'Chapter 01 · Tether Research Grant & QVAC SDK',
  title: 'Built with Tether’s research grant and QVAC SDK',
  intro:
    'Hiraia’s first year was made possible by a research grant from Tether and the QVAC Foundation. From day one, we built on the QVAC SDK so every essential science lesson runs locally on a student’s phone — while laying the technical groundwork for future decentralized inference.',
  pillars: [
    {
      title: 'Zero cloud cost per student',
      body: 'Every science card, illustration, quiz, and voice runs locally on the device. Schools never face recurring API bills or data plans.',
    },
    {
      title: 'QVAC SDK native worker stack',
      body: 'We integrated QVAC’s Bare worker and native inference engines across Android ARM64 and desktop builds for local semantic search and optional on-device card generation.',
    },
    {
      title: 'Prepared for future decentralized inference',
      body: 'Building on QVAC SDK puts Hiraia on an open, peer-ready runtime so future releases can tap into decentralized inference without rewriting the classroom app.',
    },
  ],
  deckIntro:
    'Look back at our original May 2026 pitch deck alongside the September 2026 public deck published just as school pilots began.',
} as const;

export const ORIGINAL_MAY_PITCH_SLIDES: PitchSlide[] = [
  {
    id: 'may30-1',
    slideNumber: '01 / 05',
    label: 'Original Cover',
    src: '/year-one/pitch-may30-slide-1.webp',
    width: 1440,
    height: 812,
    alt: 'Title slide of the May 2026 Hiraia pitch deck reading "hiraia — Decentralized AI tutoring for the global south"',
    caption: 'Original May 2026 pitch deck — Title slide.',
    summary: 'Our first pitch introduced Hiraia’s mission: decentralized, offline-first AI tutoring built for learners beyond reliable broadband.',
    date: 'May 2026',
  },
  {
    id: 'may30-2',
    slideNumber: '02 / 05',
    label: 'Learning Gaps',
    src: '/year-one/pitch-may30-slide-2.webp',
    width: 1440,
    height: 812,
    alt: 'Slide 2 of the May 2026 pitch deck showing Philippine student population, classroom shortfall, teacher shortfall, and learning poverty figures',
    caption: 'Original May 2026 pitch deck — Framing Philippine classroom and learning gaps.',
    summary: 'Highlighted why individualised science support cannot wait for physical classrooms and teacher hiring alone.',
    date: 'May 2026',
  },
  {
    id: 'may30-3',
    slideNumber: '03 / 05',
    label: 'Beyond the Cloud',
    src: '/year-one/pitch-may30-slide-3.webp',
    width: 1440,
    height: 812,
    alt: 'Slide 3 of the May 2026 pitch deck titled "Cloud-based education provides only half of the solution"',
    caption: 'Original May 2026 pitch deck — Why cloud-only education leaves out most families.',
    summary: 'Smartphones are widespread while fixed household internet is not — making offline-first design non-negotiable.',
    date: 'May 2026',
  },
  {
    id: 'may30-4',
    slideNumber: '04 / 05',
    label: 'Tutor in Your Pocket',
    src: '/year-one/pitch-may30-slide-4.webp',
    width: 1440,
    height: 812,
    alt: 'Slide 4 of the May 2026 pitch deck titled "hiraia is a personal tutor in your pocket" with a drawn phone concept',
    caption: 'Original May 2026 pitch deck — Early "tutor in your pocket" concept.',
    summary: 'Sketched our earliest vision of a Tagalog, Bisaya, and English science tutor designed for affordable phones.',
    date: 'May 2026',
  },
  {
    id: 'may30-5',
    slideNumber: '05 / 05',
    label: 'Research Roadmap',
    src: '/year-one/pitch-may30-slide-5.webp',
    width: 1440,
    height: 812,
    alt: 'Slide 5 of the May 2026 pitch deck showing the QVAC fine-tuning research pitch and 12-week school pilot roadmap',
    caption: 'Original May 2026 pitch deck — QVAC fine-tuning pitch and initial 12-week roadmap.',
    summary: 'Laid out language research, QVAC fine-tuning, and live public-school testing that launched Year One.',
    date: 'May 2026',
  },
];

export const SEP_PITCH_SLIDES: PitchSlide[] = [
  {
    id: 'pitch-cover',
    slideNumber: '01 / 06',
    label: 'Public Cover',
    src: '/year-one/pitch-sep21-cover.webp',
    width: 1440,
    height: 810,
    alt: 'Cover of the September 2026 Hiraia pitch deck reading "hiraia — Free on-device AI science tutor for public schools"',
    caption: 'September 2026 public deck — Cover with the new mid-century classroom brand.',
    summary: 'Launched alongside hiraia.org as our first public-school pilot prepared to open.',
    date: 'Sep 2026',
  },
  {
    id: 'pitch-context',
    slideNumber: '02 / 06',
    label: 'Ang Konteksto',
    src: '/year-one/pitch-sep21-context.webp',
    width: 1440,
    height: 810,
    alt: 'Slide 2 of the September 2026 deck titled "Learning Poverty in the Philippines" in classroom card format',
    caption: 'September 2026 public deck — Ang Konteksto.',
    summary: 'Set the case for public-school science support in our signature flash-card visual language.',
    date: 'Sep 2026',
  },
  {
    id: 'pitch-problem',
    slideNumber: '03 / 06',
    label: 'Ang Problema',
    src: '/year-one/pitch-sep21-problem.webp',
    width: 1440,
    height: 810,
    alt: 'Slide 3 of the September 2026 deck titled "The Biggest Gaps"',
    caption: 'September 2026 public deck — Ang Problema.',
    summary: 'Reaffirmed that any cloud-dependent tutor misses two-thirds of Filipino households.',
    date: 'Sep 2026',
  },
  {
    id: 'pitch-solution',
    slideNumber: '04 / 06',
    label: 'Ang Solusyon',
    src: '/year-one/pitch-sep21-solution.webp',
    width: 1440,
    height: 810,
    alt: 'Slide 4 of the September 2026 deck titled "The Hiraia Solution" detailing 50k science facts, 30k illustrations, and 20k mini-quizzes',
    caption: 'September 2026 public deck — On-device, offline, bilingual, and free forever.',
    summary: 'Combined a curated science card bank, pen-and-ink illustrations, quizzes, and a fine-tuned local model.',
    date: 'Sep 2026',
  },
  {
    id: 'pitch-app',
    slideNumber: '05 / 06',
    label: 'Inside the App',
    src: '/year-one/pitch-sep21-app.webp',
    width: 1440,
    height: 810,
    alt: 'Slide 5 of the September 2026 deck showing four Hiraia app screens alongside custom AI voice narration',
    caption: 'September 2026 public deck — Inside the App & custom voice narration.',
    summary: 'Showed the bite-sized card feed, quizzes, recaps, and custom Tagalog/English read-aloud.',
    date: 'Sep 2026',
  },
  {
    id: 'pitch-timeline',
    slideNumber: '06 / 06',
    label: 'Original Plan',
    src: '/year-one/pitch-sep21-timeline.webp',
    width: 1440,
    height: 810,
    alt: 'Slide 6 of the September 2026 deck showing the timeline originally targeting 3 pilot classrooms',
    caption: 'September 2026 public deck — Original target: 3 classrooms (Year One reached 5 sites).',
    summary: 'We aimed for 3 classrooms by November 2026 — and expanded to 5 participating sites across the country.',
    date: 'Sep 2026',
  },
];

export const EARLY_CONCEPT_ASSETS: MediaAsset[] = [
  {
    src: '/year-one/alpha-jun03-chat-hand.webp',
    width: 900,
    height: 1032,
    alt: 'Early June 2026 Hiraia concept design held in a hand showing a Tagalog science question about photosynthesis with a hand-drawn diagram',
    caption: 'June 2026 concept mockup — our earliest visual direction before building the flash-card feed.',
    date: 'Jun 2026',
  },
  {
    src: '/year-one/alpha-jun05-notebook-logo.webp',
    width: 512,
    height: 512,
    alt: 'Early June 2026 Hiraia app icon showing a hand-drawn lowercase "hi" on ruled notebook paper',
    caption: 'June 2026 — the original ruled-notebook “hi” icon.',
    date: 'Jun 2026',
  },
];

export const PRERELEASE_SCREENSHOTS: MediaAsset[] = [
  {
    src: '/year-one/alpha-aug28-engraving-card.webp',
    width: 640,
    height: 1373,
    alt: 'Early prerelease Android screenshot from Aug 2026 showing a science card titled "BUTIKING LAYAG" with an engraving of a Philippine sailfin lizard',
    caption: 'Fact card — Butiking Layag engraving card.',
    date: 'Aug 2026',
  },
  {
    src: '/year-one/alpha-aug28-quiz-card.webp',
    width: 640,
    height: 1373,
    alt: 'Early prerelease Android screenshot from Aug 2026 showing a Tagalog multiple-choice quiz card inside the science feed',
    caption: 'Interject quiz — instant comprehension check.',
    date: 'Aug 2026',
  },
  {
    src: '/year-one/alpha-aug28-reward-card.webp',
    width: 640,
    height: 1373,
    alt: 'Early prerelease Android screenshot from Aug 2026 showing a "NATUTUNAN MO" recap card celebrating 8 completed pages',
    caption: 'Recap card — reinforcing topics just read.',
    date: 'Aug 2026',
  },
  {
    src: '/year-one/alpha-aug28-search-card.webp',
    width: 640,
    height: 1373,
    alt: 'Early prerelease Android screenshot from Aug 2026 showing an offline search for "bulkan" opening a volcano science card',
    caption: 'Offline search — finding grounded cards on-device.',
    date: 'Aug 2026',
  },
];

export const VOICE_MODELS_SECTION = {
  eyebrow: 'Chapter 03 · Custom Offline Voice Models',
  title: 'We trained our own Filipino and English voices so every card speaks offline',
  intro:
    'For young learners still building reading confidence, hearing science explained in a warm, familiar voice makes all the difference. Early on, we hit a wall: Android’s built-in Filipino speech engine only works with an internet connection — offline, it fails silently. So we built and bundled our own.',
  highlights: [
    {
      stat: '95.4 MB',
      label: 'Per voice model',
      detail: 'Compact enough to bundle directly inside the app and run locally without internet.',
    },
    {
      stat: '2 Voices',
      label: 'Filipino & English',
      detail: 'Trained for natural Tagalog, Taglish, and English classroom science phrasing, with punctuation-guided pauses.',
    },
    {
      stat: '100% Offline',
      label: 'Zero cloud TTS',
      detail: 'Trained on our own Revised K-12 science script to capture a patient, warm Filipina elementary-school teacher voice.',
    },
  ],
  samples: [
    {
      id: 'taglish',
      tag: 'Taglish',
      voice: 'Filipino voice',
      text: 'Alam mo ba? Ang photosynthesis ay paraan ng mga halaman para gumawa ng sariling pagkain gamit ang sunlight, water, at carbon dioxide.',
      src: '/voices/sample-taglish-1.b38dc6a659.mp3',
    },
    {
      id: 'tagalog',
      tag: 'Tagalog',
      voice: 'Filipino voice',
      text: 'Ang paniki lang ang mammal sa buong mundo na talagang nakakalipad gamit ang sarili niyang mga pakpak.',
      src: '/voices/sample-tl-1.3466200062.mp3',
    },
    {
      id: 'english',
      tag: 'English',
      voice: 'English voice',
      text: 'Your heart is a strong muscle that pumps blood all around your body, every single day.',
      src: '/voices/sample-en-2.1904db264b.mp3',
    },
  ] as VoiceSample[],
} as const;

export const HARDWARE_FEATURES: HardwareFeatureItem[] = [
  {
    id: 'zero-wifi',
    icon: 'wifi-off',
    title: 'Zero classroom Wi-Fi needed',
    description:
      'Science cards, illustrations, quizzes, and offline voices come preloaded on every handset, so students study smoothly without school internet or mobile data.',
  },
  {
    id: 'shared-sets',
    icon: 'shared-phones',
    title: 'Shared classroom sets',
    description:
      'Schools rotate donated handsets across science classes and remediation blocks, while local student profiles keep each learner’s reading and quiz progress separate.',
  },
  {
    id: 'tala-sync',
    icon: 'tala-sync',
    title: 'Offline Tala sync',
    description:
      'Teachers run the Tala companion app on a separate Android phone to collect student card views and quiz activity through local Nearby transfers.',
  },
];

export const PLATFORMS_SHOWCASE: PlatformShowcaseItem[] = [
  {
    id: 'android',
    name: 'Android 10+',
    status: 'Available',
    audience: 'Primary classroom & student handset edition',
    summary:
      'Vertical card feed built for entry-level 64-bit ARM Android smartphones. Runs offline after install with shared student profiles and local Tala teacher sync.',
    highlights: [
      'Android 10 or newer · 64-bit ARM',
      'Bundled science cards, quizzes, illustrations & voices',
      'Offline Nearby sync with the Tala companion app',
    ],
    downloadHref: '/#download-android',
    downloadCta: 'Download for Android 10+',
    image: {
      src: '/screens/download-android.png',
      width: 720,
      height: 1600,
      alt: 'Hiraia Android screenshot showing a vertical illustrated science card in Tagalog',
      caption: 'Hiraia for Android 10+ — vertical card stream with illustrations and offline voice.',
      date: 'Pre-1.0 Release',
    },
  },
  {
    id: 'chromeos',
    name: 'ChromeOS',
    status: 'Preview',
    audience: 'School Chromebooks & larger screens',
    summary:
      'Wide horizontal layout showing multiple science cards side by side for keyboard, trackpad, mouse, or touch navigation.',
    highlights: [
      'Chromebooks with Android 10+ app support (ARM64 or x86_64)',
      'Multi-card side-by-side browsing layout',
      'School Chromebook field testing pending',
    ],
    downloadHref: '/#download-chromeos',
    downloadCta: 'Download ChromeOS preview',
    image: {
      src: '/screens/download-chromeos.png',
      width: 1366,
      height: 768,
      alt: 'Hiraia ChromeOS preview screenshot displaying three science cards side by side',
      caption: 'Hiraia for ChromeOS preview — multi-card landscape layout.',
      date: 'Pre-1.0 Preview',
    },
  },
  {
    id: 'windows',
    name: 'Windows',
    status: 'Preview',
    audience: 'School computer labs & home PCs',
    summary:
      'Portable x64 desktop build carrying the same offline science library, read-aloud voices, and 12-question exam carousel.',
    highlights: [
      'Windows 10 / 11 · Intel or AMD 64-bit (x64)',
      'Full 12-question offline exam carousel',
      'No dedicated graphics card or account required',
    ],
    downloadHref: '/#download-windows',
    downloadCta: 'Download Windows preview',
    image: {
      src: '/screens/download-windows-exam-carousel.png',
      width: 1350,
      height: 811,
      alt: 'Hiraia Windows preview screenshot showing the 12-question science exam carousel',
      caption: 'Hiraia for Windows preview — 12-question offline exam carousel.',
      date: 'Pre-1.0 Preview',
    },
  },
];

export const PILOT_SITES: PilotSite[] = [
  {
    id: 'calapacuan',
    schoolName: 'Calapacuan Elementary School',
    location: 'Subic, Zambales',
    province: 'Zambales',
    launchDate: '23 September 2026',
    phonesDeployed: 36,
    reportStatus: 'reported',
    photo: {
      src: '/dev-diary/calapacuan-launch.jpg',
      width: 1200,
      height: 1173,
      alt: 'Presenting Hiraia to a seated audience at Calapacuan Elementary School in Subic, Zambales',
      caption: 'Calapacuan Elementary School, Subic, Zambales — launched 23 Sep 2026.',
      date: '23 Sep 2026',
    },
  },
  {
    id: 'smokey-mountain',
    schoolName: 'Better World Smokey Mountain',
    location: 'Smokey Mountain, Manila',
    province: 'Manila',
    launchDate: '29 September 2026',
    phonesDeployed: 40,
    reportStatus: 'pending',
    photo: {
      src: '/dev-diary/smokey-mountain-launch.jpg',
      width: 4096,
      height: 3072,
      alt: 'Participants trying Hiraia on smartphones at Better World Smokey Mountain in Manila',
      caption: 'Better World Smokey Mountain, Manila — launched 29 Sep 2026.',
      date: '29 Sep 2026',
    },
  },
  {
    id: 'daanghari',
    schoolName: 'Daanghari Elementary School',
    location: 'Daanghari, Navotas City',
    province: 'Navotas',
    launchDate: '14 October 2026',
    phonesDeployed: 50,
    reportStatus: 'reported',
    photo: {
      src: '/dev-diary/daanghari-launch.jpg',
      width: 2048,
      height: 1152,
      alt: 'School staff and Hiraia collaborators gathered at Daanghari Elementary School in Navotas',
      caption: 'Daanghari Elementary School, Navotas — launched 14 Oct 2026.',
      date: '14 Oct 2026',
    },
  },
  {
    id: 'clmes',
    schoolName: 'Cornelio Lintawagin Memorial Elementary School',
    location: 'Naujan, Oriental Mindoro',
    province: 'Mindoro',
    launchDate: '26 October 2026',
    phonesDeployed: 36,
    reportStatus: 'reported',
    photo: {
      src: '/dev-diary/cornelio-lintawagin-launch.jpg',
      width: 1600,
      height: 1202,
      alt: 'Students, teachers, and Hiraia collaborators standing together holding up Hiraia phones at Cornelio Lintawagin Memorial Elementary School in Naujan, Oriental Mindoro, with the Philippine flag and forested mountains behind them',
      caption: 'Cornelio Lintawagin Memorial Elementary School, Naujan, Oriental Mindoro — launched 26 Oct 2026.',
      date: '26 Oct 2026',
    },
  },
  {
    id: 'siay',
    schoolName: 'Siay National High School',
    location: 'Siay, Zamboanga Sibugay',
    province: 'Zamboanga Sibugay',
    launchDate: '6 November 2026',
    phonesDeployed: 15,
    reportStatus: 'reported',
    photo: {
      src: '/year-one/pilot-siay.webp',
      width: 1440,
      height: 824,
      alt: 'Teachers at Siay National High School examining smartphones, chargers, and cables at launch',
      caption: 'Siay National High School, Zamboanga Sibugay — launched 6 Nov 2026.',
      date: '6 Nov 2026',
    },
  },
];

export const SCHOOL_REPORT_CARDS: SchoolReportCard[] = [
  {
    id: 'clmes-card',
    schoolName: 'Cornelio Lintawagin Memorial Elementary School',
    location: 'Naujan, Oriental Mindoro',
    gradeLabel: 'Grade 4 Science · Two sections',
    learnerSummary: '57 learners (29 Bukayagan, 28 Binlawan)',
    timingCopy:
      'A 25-item Science pre-test was given before Hiraia was introduced to each class, and the post-test was given 4 weeks after regular Hiraia usage.',
    cohorts: [
      { label: 'Bukayagan (29 learners)', learners: 29, prePct: 26.62, postPct: 86.34 },
      { label: 'Binlawan (28 learners)', learners: 28, prePct: 49.14, postPct: 80.14 },
    ],
    reportUrl: '/year-one/reports/cornelio-lintawagin-grade-4-science-report-redacted.pdf',
    reportLabel: 'Read redacted CLMES report (PDF)',
    excerpt: {
      src: '/year-one/report-clmes-tables.webp',
      width: 1638,
      height: 1977,
      alt: 'Cropped excerpt from the redacted Cornelio Lintawagin Memorial Elementary School Grade 4 Science report showing Bukayagan (26.62% to 86.34% MPS) and Binlawan (49.14% to 80.14% MPS)',
      caption: 'Redacted excerpt from the school-submitted Grade 4 Science report.',
      date: 'School Report · Redacted',
      textEquivalent:
        'Cornelio Lintawagin Memorial ES, Grade 4 Science (4 weeks): Bukayagan (29 learners) rose from 26.62% to 86.34% MPS; Binlawan (28 learners) rose from 49.14% to 80.14% MPS.',
    },
  },
  {
    id: 'calapacuan-card',
    schoolName: 'Calapacuan Elementary School',
    location: 'Subic, Zambales',
    gradeLabel: 'Grade 6 Science · Term 2',
    learnerSummary: '32 matched learners (34 pre / 33 post)',
    timingCopy:
      'A 40-item Science diagnostic pre-test was given before Hiraia was introduced to the class, compared against the 40-item Term 2 examination after regular classroom Hiraia usage.',
    cohorts: [
      { label: 'Grade 6 – Perseverance (32 matched)', learners: 32, prePct: 49.69, postPct: 72.19 },
    ],
    reportUrl: '/year-one/reports/calapacuan-grade-6-science-report-redacted.pdf',
    reportLabel: 'Read redacted Calapacuan report (PDF)',
    excerpt: {
      src: '/year-one/report-calapacuan-summary.webp',
      width: 1684,
      height: 1925,
      alt: 'Cropped excerpt from the redacted Calapacuan Elementary School Grade 6 Science evaluation report showing Executive Summary and pre/post results',
      caption: 'Redacted excerpt from the school-submitted Grade 6 Science report (full PDF is scores-only with learner names removed).',
      date: 'School Report · Redacted',
      textEquivalent:
        'Calapacuan Elementary School, Grade 6 – Perseverance, Science (Diagnostic Test vs. Term 2 Exam): 32 matched learners rose from 49.69% to 72.19% MPS (full class 47.87% across 34 learners to 71.74% across 33 learners).',
    },
  },
  {
    id: 'daanghari-card',
    schoolName: 'Daanghari Elementary School',
    location: 'Navotas City, Metro Manila',
    gradeLabel: 'Grades 3–6 Science · Remediation',
    learnerSummary: '49 learners (selected for remediation)',
    timingCopy:
      'A 20-item Science pre-test was given before Hiraia was introduced to the remediation group, and the post-test was given 4 weeks after regular Hiraia usage.',
    cohorts: [
      { label: 'Grades 3–6 Remediation (49 learners)', learners: 49, prePct: 46.84, postPct: 83.16 },
    ],
    reportUrl: '/year-one/reports/daanghari-grades-3-6-science-remediation-report-redacted.pdf',
    reportLabel: 'Read redacted Daanghari report (PDF)',
    excerpt: {
      src: '/year-one/report-daanghari-table.webp',
      width: 1637,
      height: 1262,
      alt: 'Cropped excerpt from the redacted Daanghari Elementary School remediation report showing 49 learners rising from 46.84% to 83.16% MPS over 4 weeks',
      caption: 'Redacted excerpt from the school-submitted Grades 3–6 remediation accomplishment report.',
      date: 'School Report · Redacted',
      textEquivalent:
        'Daanghari Elementary School, SDO Navotas City (49 selected Grades 3–6 learners, 4 weeks): rose from 46.84% to 83.16% MPS on a 20-item Science test.',
    },
  },
  {
    id: 'siay-card',
    schoolName: 'Siay National High School',
    location: 'Poblacion, Siay, Zamboanga Sibugay',
    gradeLabel: 'Grade 9 Science · Three sections',
    learnerSummary: '103 learners (32 Narra, 34 Gemelina, 37 Mangrove)',
    timingCopy:
      'A 30-item Grade 9 Science pre-test was given before Hiraia was introduced to all three sections, and the 30-item post-test was given after classroom Hiraia usage.',
    cohorts: [
      { label: 'Grade 9 – Narra (32 learners)', learners: 32, prePct: 57.5, postPct: 93.02 },
      { label: 'Grade 9 – Gemelina (34 learners)', learners: 34, prePct: 45.49, postPct: 87.16 },
      { label: 'Grade 9 – Mangrove (37 learners)', learners: 37, prePct: 49.46, postPct: 84.14 },
    ],
    reportUrl: '/year-one/reports/siay-grade-9-science-report-redacted.pdf',
    reportLabel: 'Read redacted Siay NHS report (PDF)',
    excerpt: {
      src: '/year-one/report-siay-tables.webp',
      width: 1760,
      height: 1781,
      alt: 'Cropped excerpt from the redacted Siay National High School Grade 9 Science report showing Narra (57.50% to 93.02% MPS), Gemelina (45.49% to 87.16% MPS), Mangrove (49.46% to 84.14% MPS), and Overall (50.65% to 87.89% MPS across 103 learners)',
      caption: 'Redacted excerpt from the school-submitted Grade 9 Science pilot testing report.',
      date: 'School Report · Redacted',
      textEquivalent:
        'Siay National High School, Grade 9 Science (30-item pre/post across 103 learners): Narra (32) rose from 57.50% to 93.02% MPS; Gemelina (34) rose from 45.49% to 87.16% MPS; Mangrove (37) rose from 49.46% to 84.14% MPS (reported overall 50.65% to 87.89% MPS).',
    },
  },
];

export const CLOSING_QUOTE = {
  quote:
    'The comparison of pre-test and post-test results revealed notable improvements in learners’ mean scores following the utilization of the HIRAIA application as a supplementary remediation tool. These results suggest that the application contributed positively to addressing learning gaps, reinforcing essential Science concepts, and enhancing learners’ understanding of the subject competencies.',
  author: 'ANN REA S. GLORIOSO',
  role: 'Navotas science coordinator',
} as const;

export const CLOSING_SUPPORT_CTA = {
  href: '/support',
  lead: 'You can support Hiraia Year Two!',
  body: 'Help us grow our library of apps to include Reading, Math, and AI-powered Teaching Assistance, as well as expand our coverage to more schools.',
} as const;
