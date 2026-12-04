import type { Metadata } from 'next';
import { YearOneClient } from '@/components/year-one/YearOneClient';

export const metadata: Metadata = {
  title: 'Hiraia Year One — Offline AI science tutor for Filipino public schools',
  description:
    'Hiraia Year One: $18k Tether Foundation research grant, QVAC SDK architecture, custom offline Filipino and English voices, 150 mobile phones donated by YGG, five Philippine pilot schools, and +85% average student exam score improvement across reporting schools.',
  alternates: { canonical: 'https://hiraia.org/year-one' },
  openGraph: {
    title: 'Hiraia Year One — Offline AI science tutor for Filipino public schools',
    description:
      '$18k Tether Foundation grant, 150 mobile phones donated by YGG, custom offline voice models, five Philippine pilot schools, and early school-reported results.',
    url: 'https://hiraia.org/year-one',
    type: 'website',
    images: [
      {
        url: 'https://hiraia.org/landing.jpeg',
        width: 2048,
        height: 1152,
        alt: 'Filipino public school students exploring Hiraia on a smartphone',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Hiraia Year One — Offline AI science tutor for Filipino public schools',
    description:
      '$18k Tether Foundation grant, 150 YGG phones, custom offline voices, five Philippine pilot schools, and early school reports.',
    images: ['https://hiraia.org/landing.jpeg'],
  },
};

export default function YearOnePage() {
  return <YearOneClient />;
}
