import type { offlineEn } from './offline.en';

/** Draft Filipino copy for offline materials. */
export const offlineFil = {
  'offline.title': 'Mga materyales na magagamit offline',
  'offline.onlineOnly': 'Online lang',
  'offline.downloading': 'Dina-download',
  'offline.saved': 'Naka-save sa device na ito',
  'offline.failed': 'Hindi natuloy ang pag-download',
  'offline.partial': 'May kulang pang file',
  'offline.updateAvailable': 'May bagong bersyon',
  'offline.paused': 'Naka-pause',
  'offline.retry': 'I-download ulit ang mga kulang na file',
  'offline.pause': 'I-pause',
  'offline.resume': 'Ituloy',
  'offline.cancel': 'Kanselahin ang pag-download',
  'offline.cancelled': 'Kinansela ang pag-download. Nasa device pa rin ang mga file na na-save.',
  'offline.saveOpen': 'I-save at buksan',
  'offline.open': 'Buksan ang naka-save na kopya',
  'offline.present': 'I-present ang naka-save na slides',
  'offline.remove': 'Alisin sa device na ito',
  'offline.removeHelp':
    'Kopya lang sa device na ito ang aalisin. Mananatiling gaya ng dati ang account mo at mga file sa cloud.',
  'offline.updateHelp':
    'Magagamit mo pa rin ang naka-save mong kopya hanggang matapos ang pag-download ng kapalit at makapasa ito sa mga pagsusuri.',
  'offline.pdf': 'I-download ang PDF',
  'offline.pptx': 'I-download ang PowerPoint',
  'offline.exportSeparate':
    'Magkahiwalay na kopya ang slides na naka-save sa Tala at ang mga na-export na PowerPoint file.',
  'offline.exportSaved': 'Naka-save ang file sa Tala. Pumili ng lokasyon para mag-save ng hiwalay na kopya.',
  'offline.exportCopy': 'Mag-save bilang hiwalay na file',
  'offline.exportHelp':
    'Mag-save ng hiwalay na kopya. Bigyan ito ng bagong pangalan para mapanatili ang file na in-edit mo.',
  'offline.aiOnline': 'Kailangan ng internet para gamitin ang AI sa paggawa ng draft o pagsulat ulit.',
  'offline.accountLocked': 'Mag-sign in muna sa account na ito para mabuksan ang mga naka-save nitong materyales.',
  'offline.empty': 'Wala pang naka-save na materyales sa device na ito.',
  'offline.inventory':
    '{saved} kumpletong na-save · {partial} bahagyang na-save · {available} available na edisyon ayon sa wika para sa mga lingguhang pack',
  'offline.coverage':
    'Sa bawat lingguhang pack na inilabas na, hiwalay na binibilang ang bawat available na edisyon ayon sa wika. Kasama ang mga edisyong may label na draft. May mga baitang, term, asignatura at edisyon ayon sa wika na wala pang pack.',
  'offline.bytes': '{bytes} ang naka-save sa device',
  'offline.runtime': 'Bukod sa mga naka-save na materyales, may storage na ginagamit ang app at runtime.',
  'offline.freeSpace': 'May {bytes} pang espasyo para sa pag-save sa device na ito',
  'offline.browserSpace': 'Tinatayang may {bytes} pang espasyo sa storage ng browser',
  'offline.storageUnknown': 'Hindi matukoy rito ang natitirang espasyo.',
  'offline.storageFull':
    'Kulang ang espasyo sa storage. Magbakante ng espasyo, saka subukan ulit. Nakatabi pa rin ang mga naka-save mong materyales.',
  'offline.storageUnavailable':
    'Hindi magamit ang local storage. Tingnan muna kung may natitirang espasyo. Pagkatapos, i-restart ang app o browser at subukan ulit.',
  'offline.networkFailed': 'Naputol ang koneksyon. Subukan ulit. Mga kulang na file lang ang ida-download.',
  'offline.integrityFailed':
    'May file na hindi nakapasa sa pagsusuri. Kung may naka-save ka nang kopya, nakatabi pa rin iyon.',
  'offline.browserLimit':
    'Puwedeng alisin ng browser ang mga naka-save na materyales. Mabubura rin ang mga ito kapag binura ang data ng site na ito. Para may hiwalay kang kopya, i-save ang mga PDF at PowerPoint sa mga file mo.',
  'offline.persist': 'Hilingin sa browser na itabi ang mga naka-save na materyales',
  'offline.persistGranted':
    'Pinayagan ng browser ang persistent storage. Mabubura pa rin ang mga naka-save na materyales kapag binura ang data ng site.',
  'offline.persistNotGranted': 'Hindi pa pinapayagan ng browser ang persistent storage.',
  'offline.grade': 'Baitang',
  'offline.term': 'Term',
  'offline.subject': 'Asignatura',
  'offline.language': 'Edisyon ayon sa wika',
  'offline.all': 'Lahat ng available',
  'offline.selection': '{count} edisyon ayon sa wika ang napili',
  'offline.estimate':
    'Hanggang {transfer} pa ang ida-download · {storage} ang kabuuang laki ng napiling nilalaman para sa device',
  'offline.includes':
    'Kasama ang mga lesson plan, teacher guide, slides, notes, larawan at font para mabasa sa app. I-download nang hiwalay ang mga PDF at PowerPoint export.',
  'offline.downloadSelection': 'I-download ang mga napiling pack',
  'offline.progress': '{done} sa {total} bytes ang na-save',
  'offline.checkUpdates': 'Tingnan kung may update',
  'offline.savedLibrary': 'Buksan ang mga naka-save na materyales',
} satisfies Record<keyof typeof offlineEn, string>;
