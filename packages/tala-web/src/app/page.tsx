import { LandingPage } from '@/features/landing/LandingPage';
import { readApkManifest, readDesktopManifest } from '@/features/download/read-manifests';

// The Download section reads the deploy's manifests at request time (like /download), so a newly published or
// withdrawn build shows without a rebuild.
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Tala — lesson planning for teachers, by Hiraia',
  description:
    'Free lesson planning for Filipino teachers: curriculum-aware pacing, AI drafts you check and lock, PDFs, and an Android app that works offline.',
};

/** Public homepage (server-rendered shell; the signed-in CTA swaps in on the client). */
export default async function Home() {
  const [android, desktop] = await Promise.all([readApkManifest('tala-apk.json'), readDesktopManifest()]);
  return <LandingPage android={android} desktop={desktop} />;
}
