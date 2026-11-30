import { createRoot } from 'react-dom/client';
import { HiraiaGlyph } from '../../../../tala-web/src/components/Brand';
import { androidPortalStyle, wordmark } from './android-portal';
import { LangProvider } from '../../../../tala-web/src/i18n';
import { OfflineMaterials } from '../../../../tala-web/src/features/offline/OfflineMaterials';
import { themeCss } from '../../../../tala-web/src/theme/css';
import { offlineFil } from '../../../../tala-web/src/i18n/parts/offline.fil';
import { androidClient } from './bridge-client';
const style = document.createElement('style');
style.textContent = themeCss() + androidPortalStyle;
document.head.append(style);
void androidClient()
  .then(({ client, language }) => {
    window.talaOffline = client;
    createRoot(document.getElementById('app')!).render(
      <LangProvider initial={language}>
        <header className="android-brand">
          <span>
            <HiraiaGlyph size={24} />
            <img src={wordmark} alt="Tala" />
          </span>
          <button type="button" onClick={() => void client.openOnline()}>
            {language === 'fil' ? 'Bumalik sa Tala' : 'Back to Tala'}
          </button>
        </header>
        <OfflineMaterials nativeLocal />
      </LangProvider>
    );
  })
  .catch(() => {
    document.getElementById('app')!.textContent = offlineFil['offline.storageUnavailable'];
  });
