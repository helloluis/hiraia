// Pilot sites and the results each school has reported. Data only; rendered by /pilots and
// /pilots/[slug]. Add a site, a photo or a report here and the pages follow.
//
// Rules for this file (they are what makes the pages trustworthy):
// - Only sites where Hiraia was actually piloted. Planned deployments do not belong here.
// - Every fact carries its source. Dates are launch dates from the Dev Diary; do not invent
//   test, report or study dates the source does not state.
// - Results come only from a report the school supplied. Copy the numbers exactly as
//   reported (do not recompute the mean percentage score from rounded means), keep each class
//   or cohort separate, and never add a pooled headline figure.
// - Photos must already be public Hiraia project photos of THAT site, with the same alt text
//   and caption. Never use another school's photos, stock or generated images.

export type PilotPhoto = {
  src: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
  /** Where the photo was first published. */
  source: string;
};

export type TestSnapshot = {
  mean: number;
  /** Mean percentage score exactly as the school reported it (percent of the test items). */
  mps: number;
  highest: number;
  lowest: number;
};

export type Cohort = {
  id: string;
  /** Class or section name as it appears in the report. */
  section: string;
  grade: number;
  subject: string;
  learners: number;
  testItems: number;
  weeksOfUse: number;
  pre: TestSnapshot;
  post: TestSnapshot;
  /** The gain row exactly as reported: raw-score points and percentage points of MPS. */
  reportedGain: { meanPoints: number; mpsPoints: number };
  /** 1-based pages of the report this cohort's figures appear on. */
  sourcePages: number[];
};

export type PilotReport = {
  title: string;
  href: string;
  filename: string;
  bytes: number;
  sha256: string;
  pages: number;
  preparedBy: { name: string; role: string };
  notedBy?: { name: string; role: string };
  /** The date Hiraia received the report. Not the test date. */
  received: string;
  /** Set when the public file differs from the school's original. */
  webCopyNote?: string;
};

export type PilotResults = {
  /** One plain sentence saying what was measured and how. */
  framing: string;
  cohorts: Cohort[];
  report: PilotReport;
  limitations: string[];
};

export type PilotSite = {
  slug: string;
  name: string;
  shortName: string;
  kind: 'public elementary school' | 'public high school' | 'learning centre';
  location: {
    /** Most specific line we can source, e.g. "Barangay Paitan, Naujan". */
    locality: string;
    province: string;
    /** Extra administrative context from the source, if any. */
    detail?: string;
  };
  depedSchoolId?: string;
  launched: { date: string; source: string };
  phonesDonated: number | null;
  photos: PilotPhoto[];
  results: PilotResults | null;
  /** Shown when results is null. Must not imply any outcome. */
  pendingNote?: string;
};

const DEV_DIARY = 'Hiraia Dev Diary, hiraia.org';

export const PILOT_SITES: PilotSite[] = [
  {
    slug: 'calapacuan',
    name: 'Calapacuan Elementary School',
    shortName: 'Calapacuan',
    kind: 'public elementary school',
    location: { locality: 'Subic', province: 'Zambales' },
    depedSchoolId: '107006',
    launched: { date: '2026-09-23', source: DEV_DIARY },
    phonesDonated: 36,
    photos: [
      {
        src: '/dev-diary/calapacuan-launch.jpg',
        width: 1200,
        height: 1173,
        alt: 'A speaker presenting Hiraia to a seated audience at Calapacuan Elementary School',
        caption: 'Introducing Hiraia at Calapacuan Elementary School, Zambales.',
        source: `${DEV_DIARY}, 23 September 2026`,
      },
      {
        src: '/dev-diary/calapacuan-demo.jpg',
        width: 2064,
        height: 1253,
        alt: 'A Hiraia phone demonstration with a group following along on their own phones',
        caption: 'A hands-on Hiraia demonstration during the pilot launch.',
        source: `${DEV_DIARY}, 23 September 2026`,
      },
      {
        src: '/dev-diary/calapacuan-science-classes.png',
        width: 1576,
        height: 1176,
        alt: 'Students using Hiraia on mobile phones during a science class at Calapacuan Elementary School in Subic, Zambales',
        caption: 'Calapacuan Elementary School incorporates Hiraia app directly into its science classes',
        source: `${DEV_DIARY}, 19 October 2026`,
      },
    ],
    results: null,
    pendingNote: 'No results report has been received from the school yet. Results will be added here when one is shared.',
  },
  {
    slug: 'better-world-smokey-mountain',
    name: 'Better World Smokey Mountain',
    shortName: 'Better World',
    kind: 'learning centre',
    location: { locality: 'Smokey Mountain', province: 'Manila' },
    launched: { date: '2026-09-29', source: DEV_DIARY },
    phonesDonated: 40,
    photos: [
      {
        src: '/dev-diary/smokey-mountain-launch.jpg',
        width: 4096,
        height: 3072,
        alt: 'Participants trying Hiraia on their phones at Better World Smokey Mountain, Manila',
        caption: 'Trying Hiraia together at Better World Smokey Mountain, Manila.',
        source: `${DEV_DIARY}, 29 September 2026`,
      },
    ],
    results: null,
    pendingNote: 'No results report has been received from the centre yet. Results will be added here when one is shared.',
  },
  {
    slug: 'daanghari',
    name: 'DaangHari Elementary School',
    shortName: 'DaangHari',
    kind: 'public elementary school',
    location: { locality: 'Navotas', province: 'Metro Manila' },
    depedSchoolId: '136865',
    launched: { date: '2026-10-14', source: DEV_DIARY },
    phonesDonated: 50,
    photos: [
      {
        src: '/dev-diary/daanghari-launch.jpg',
        width: 2048,
        height: 1152,
        alt: 'School staff and Hiraia collaborators gathered at DaangHari Elementary School in Navotas',
        caption: 'The DaangHari Elementary School team at the Hiraia pilot launch in Navotas.',
        source: `${DEV_DIARY}, 14 October 2026`,
      },
    ],
    results: null,
    pendingNote: 'No results report has been received from the school yet. Results will be added here when one is shared.',
  },
  {
    slug: 'cornelio-lintawagin',
    name: 'Cornelio Lintawagin Memorial Elementary School',
    shortName: 'Cornelio Lintawagin',
    kind: 'public elementary school',
    location: {
      locality: 'Barangay Paitan, Naujan',
      province: 'Oriental Mindoro',
      detail: 'Naujan South District, Schools Division Office of Oriental Mindoro',
    },
    depedSchoolId: '110522',
    launched: { date: '2026-10-26', source: DEV_DIARY },
    phonesDonated: 36,
    photos: [
      {
        src: '/dev-diary/cornelio-lintawagin-launch.jpg',
        width: 1600,
        height: 1202,
        alt: 'Students and teachers of Cornelio Lintawagin Memorial Elementary School holding up their Hiraia phones in front of the school buildings, with the Philippine flag and forested mountains behind them',
        caption: 'Students and staff with their Hiraia phones at the pilot launch, Cornelio Lintawagin Memorial Elementary School, Naujan, Oriental Mindoro.',
        source: `${DEV_DIARY}, 26 October 2026`,
      },
    ],
    // Source: the school's two-page report, received 1 December 2026 (original SHA-256
    // 4123f149…0a10, kept private; docs/pilots/README.md). Bukayagan is on page 1;
    // Binlawan's table is on page 1 and its summary continues on page 2.
    results: {
      framing:
        'School-reported pre-/post-test results after four weeks of Hiraia use: two Grade 4 classes each took a 25-item Science pre-test and post-test.',
      cohorts: [
        {
          id: 'bukayagan',
          section: 'Bukayagan',
          grade: 4,
          subject: 'Science',
          learners: 29,
          testItems: 25,
          weeksOfUse: 4,
          pre: { mean: 6.66, mps: 26.62, highest: 12, lowest: 0 },
          post: { mean: 21.59, mps: 86.34, highest: 25, lowest: 18 },
          reportedGain: { meanPoints: 14.93, mpsPoints: 59.72 },
          sourcePages: [1],
        },
        {
          id: 'binlawan',
          section: 'Binlawan',
          grade: 4,
          subject: 'Science',
          learners: 28,
          testItems: 25,
          weeksOfUse: 4,
          pre: { mean: 12.29, mps: 49.14, highest: 18, lowest: 4 },
          post: { mean: 20.04, mps: 80.14, highest: 25, lowest: 15 },
          reportedGain: { meanPoints: 7.75, mpsPoints: 31.0 },
          sourcePages: [1, 2],
        },
      ],
      report: {
        title: 'Assessing the Effectiveness of HIRAIA in Improving Grade 4 Pupils’ Academic Achievement in Science',
        href: '/pilots/reports/cornelio-lintawagin-grade-4-science-pre-post-test-results-web-copy.pdf',
        filename: 'cornelio-lintawagin-grade-4-science-pre-post-test-results-web-copy.pdf',
        bytes: 329517,
        sha256: 'a8546b0f281b658335a539a541c5dc64d790285412fc29095f0e72b12eea0356',
        pages: 2,
        preparedBy: { name: 'Emmanuel D. Guarde', role: 'Instructional Supervisor' },
        notedBy: { name: 'Juanito D. Guarde Jr.', role: 'Principal I' },
        received: '2026-12-01',
        webCopyNote:
          'Web copy: the two handwritten signatures on page 2 were removed before publication. All other content is unchanged.',
      },
      limitations: [
        'These are before-and-after scores for the same two classes, reported by the school. The report has no comparison group and no individual scores, spread or statistical tests, so these results cannot separate Hiraia’s contribution from other teaching and practice during those four weeks.',
        'The report’s conclusions are the school’s own; this was not a controlled evaluation.',
        'Mean percentage scores are shown exactly as reported. Recomputing them from the rounded means can differ by a few hundredths of a point.',
      ],
    },
  },
  {
    slug: 'siay',
    name: 'Siay National High School',
    shortName: 'Siay',
    kind: 'public high school',
    location: { locality: 'Siay', province: 'Zamboanga Sibugay' },
    depedSchoolId: '303864',
    launched: { date: '2026-11-06', source: DEV_DIARY },
    phonesDonated: 15,
    photos: [
      {
        src: '/dev-diary/siay-nhs-phones.jpg',
        width: 2048,
        height: 1448,
        alt: 'Three people at a table at Siay National High School examining smartphones, with chargers and cables laid out beside them',
        caption: 'Examining smartphones and charging accessories at Siay National High School, Siay, Zamboanga Sibugay.',
        source: `${DEV_DIARY}, 6 November 2026`,
      },
    ],
    results: null,
    pendingNote: 'No results report has been received from the school yet. Results will be added here when one is shared.',
  },
];

export function pilotBySlug(slug: string): PilotSite | undefined {
  return PILOT_SITES.find((site) => site.slug === slug);
}

export function formatPilotDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatPdfSize(bytes: number): string {
  return `${Math.round(bytes / 1000)} KB`;
}

export function placeLine(site: PilotSite): string {
  return `${site.location.locality}, ${site.location.province}`;
}

export const PILOTS_BASE_URL = 'https://hiraia.org';
