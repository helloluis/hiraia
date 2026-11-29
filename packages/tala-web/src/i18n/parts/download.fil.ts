import type { downloadEn } from './download.en';

/**
 * Filipino strings: ang download section ng Tala (homepage `#download` at `/download`).
 * REVIEWED: every line is the Filipino owner's (b11-002:7964278f), copied unchanged from bridge replies 3dc6f330,
 * 56356722 and c6a9a57a (28-29 Nov 2026). Do not edit by ear; new or changed lines go back to the Filipino owner.
 */
export const downloadFil = {
  'download.desktop.title': 'Tala para sa Windows at Mac',
  'download.desktop.pageTitle': 'I-download ang Tala',
  'download.desktop.online': 'Magagamit mo rin sa computer ang Tala account at mga aralin mo. Kailangan ng koneksyon sa internet.',
  'download.desktop.windows': 'I-download para sa Windows (64-bit)',
  'download.desktop.macArm': 'I-download para sa Mac (Apple silicon)',
  'download.desktop.macIntel': 'I-download para sa Mac (Intel)',
  'download.desktop.verify': 'Bersyon at pag-verify ng file',
  'download.desktop.sourceCommit': 'Git commit',
  'download.desktop.unsigned': 'Mga paunang bersyon ito ng desktop app. Walang digital signature ang mga bersyon para sa Windows. Walang approval o notarization mula sa Apple ang mga bersyon para sa Mac. Maaaring magpakita ng babala ang computer mo bago buksan ang app.',
  'download.desktop.windowsHelp': 'Sa Windows, suriin muna kung saan galing ang download. Pagkatapos, piliin ang More info → Run anyway kung lumabas ang mga opsyong ito at pinapayagan sa computer mo.',
  'download.desktop.macHelp': 'Sa Mac, i-drag ang Tala papunta sa Applications. Kung na-block ang pagbukas ng app, suriin muna ang download. Kung pinapayagan sa computer mo, piliin ang Open Anyway para sa Tala sa System Settings → Privacy & Security.',
  'download.desktop.updates': 'Naa-update ang mga online na feature ng Tala kasabay ng website. Para i-update ang desktop app, i-download dito ang mas bagong bersyon at i-install ito. Mananatili sa account mo ang mga araling naka-save sa cloud.',
  'download.badgePreview': 'Preview',
  'download.chooseDevice': 'Piliin ang device mo',
  'download.desktop.limits': 'Preview pa ito. Nasubukan na sa Windows at Mac gamit ang automated tests. Wala pang mano-manong pagsubok. Kailangan pang subukan ang mga screen na may babala sa unang pagbukas ng app, ang pag-save at pag-print, at ang pagbukas ng mga link sa browser. Kailangan ding subukan ang pagbukas ng mga na-export na file sa Word o PowerPoint, paggamit ng mga screen reader, pagsulat ulit ng seksyong Mga Kagamitan gamit ang AI, at pag-present ng multigrade slides.',
} satisfies Record<keyof typeof downloadEn, string>;
