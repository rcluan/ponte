import { app } from 'electron';

const SUPPORTED = ['en', 'pt', 'es'] as const;
type Lang = (typeof SUPPORTED)[number];

const translations: Record<Lang, Record<string, string>> = {
  en: {
    'tray.showQrCode': 'Show QR Code',
    'tray.preventSleep': 'Prevent Sleep',
    'tray.signOut': 'Sign Out',
    'tray.close': 'Close',
  },
  pt: {
    'tray.showQrCode': 'Mostrar QR Code',
    'tray.preventSleep': 'Evitar hibernação',
    'tray.signOut': 'Sair',
    'tray.close': 'Fechar',
  },
  es: {
    'tray.showQrCode': 'Mostrar código QR',
    'tray.preventSleep': 'Evitar suspensión',
    'tray.signOut': 'Cerrar sesión',
    'tray.close': 'Cerrar',
  },
};

function detectLang(): Lang {
  const code = app.getLocale().split('-')[0].toLowerCase();
  return (SUPPORTED as readonly string[]).includes(code) ? (code as Lang) : 'en';
}

const lang = detectLang();

export function t(key: string): string {
  return translations[lang][key] ?? key;
}
