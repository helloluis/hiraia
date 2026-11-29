/** The Android build's manifest as the deploy writes it next to the APK (`tala-apk.json`). */
export interface ApkManifest {
  file: string;
  version: string;
  versionCode: number;
  buildDate: string;
  sha256: string;
  bytes: number;
  minAndroid: string;
  applicationId: string;
  /** Experimental build only: what it is and what it needs, in the deployer's words. */
  note?: string;
  requires?: string;
}
