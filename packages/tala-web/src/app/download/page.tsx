import { DownloadScreen } from '@/features/landing/DownloadScreen';
import { readApkManifest, readDesktopManifest } from '@/features/download/read-manifests';

export const dynamic = 'force-dynamic';

/** The tab title follows the page: "Download Tala" once the desktop previews are published, as the heading does. */
export async function generateMetadata() {
  return { title: (await readDesktopManifest()) ? 'Download Tala · Tala' : 'Download the Android app · Tala' };
}

/** Reads the manifests from `${TALA_DOWNLOAD_DIR}` at request time; the files themselves are served by nginx, not Next. */
export default async function Page() {
  const [manifest, experimental, desktop] = await Promise.all([
    readApkManifest('tala-apk.json'),
    readApkManifest('tala-with-qvac-apk.json'),
    readDesktopManifest(),
  ]);
  return <DownloadScreen manifest={manifest} experimental={experimental} desktop={desktop} />;
}
