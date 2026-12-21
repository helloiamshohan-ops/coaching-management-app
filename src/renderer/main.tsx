import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { LanguageProvider } from './i18n';
// Bundled offline via @fontsource — no CDN, no network at runtime.
// Hind Siliguri (Bengali), Source Serif 4 (English body) and
// Playfair Display (English headings / Merqo CM lockup).
import '@fontsource/hind-siliguri/400.css';
import '@fontsource/hind-siliguri/500.css';
import '@fontsource/hind-siliguri/600.css';
import '@fontsource/hind-siliguri/700.css';
import '@fontsource/source-serif-4/400.css';
import '@fontsource/source-serif-4/600.css';
import '@fontsource/source-serif-4/700.css';
import '@fontsource/playfair-display/600.css';
import '@fontsource/playfair-display/700.css';
import '@fontsource/playfair-display/800.css';
import './styles.css';

// Light-only premium palette: drop any stored appearance preference
// from older builds so it can never re-apply.
try { localStorage.removeItem('merqo-cm.theme'); } catch { /* ignore */ }

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </React.StrictMode>,
);
