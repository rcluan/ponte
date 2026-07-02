import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import pt from './locales/pt.json';
import es from './locales/es.json';

const SUPPORTED = ['en', 'pt', 'es'] as const;

function detectLanguage(): string {
  const lang = navigator.language.split('-')[0].toLowerCase();
  return (SUPPORTED as readonly string[]).includes(lang) ? lang : 'en';
}

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    pt: { translation: pt },
    es: { translation: es },
  },
  lng: detectLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export default i18n;
