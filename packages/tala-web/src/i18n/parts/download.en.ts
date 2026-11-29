/**
 * English strings: Tala's download section (homepage `#download` and `/download`), Android and the desktop previews.
 * Same keys as download.fil.ts. The download.desktop.* lines are the desktop owner's reviewed English
 * (docs/tala/desktop/download-strings-en.json); the Filipino owner reviewed every Filipino line (28-29 Nov 2026).
 */
export const downloadEn = {
  'download.desktop.title': 'Tala for Windows and Mac',
  'download.desktop.pageTitle': 'Download Tala',
  'download.desktop.online': 'Use the same Tala account and lessons on your computer. An internet connection is required.',
  'download.desktop.windows': 'Download for Windows (64-bit)',
  'download.desktop.macArm': 'Download for Mac (Apple silicon)',
  'download.desktop.macIntel': 'Download for Mac (Intel)',
  'download.desktop.verify': 'Version and file verification',
  'download.desktop.sourceCommit': 'Source commit',
  'download.desktop.unsigned': 'These early desktop builds are unsigned on Windows, and the Mac builds are not approved or notarized by Apple. Your computer may show a warning before opening them.',
  'download.desktop.windowsHelp': 'Windows: after checking the download source, use More info → Run anyway if offered and allowed on your computer.',
  'download.desktop.macHelp': 'Mac: drag Tala to Applications. If blocked, check this download and use Open Anyway for Tala in System Settings → Privacy & Security if allowed on your computer.',
  'download.desktop.updates': 'Tala’s online features update with the website. To update the desktop app itself, download and install the newer version here. Your cloud lessons stay in your account.',
  'download.badgePreview': 'Preview',
  'download.chooseDevice': 'Choose your device',
  'download.desktop.limits': 'Preview: tested automatically on Windows and Mac, but not yet by hand. Still to be checked: the warning screens when you first open the app, saving and printing, opening links in your browser, opening exported files in Word or PowerPoint, screen readers, an AI rewrite of Learning Resources, and presenting multigrade slides.',
} as const;
