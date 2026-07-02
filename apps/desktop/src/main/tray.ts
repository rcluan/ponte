import { Tray, Menu, nativeImage } from 'electron';
import { t } from './i18n.js';

// 16x16 dark square — replace with a proper icon asset before shipping
const TRAY_ICON_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGOQIxEwjGoY1TB8NQAA2xdaAfXQglkAAAAASUVORK5CYII=';

let tray: Tray | null = null;

interface TrayHandlers {
  onShowQrCode: () => void;
  onToggleSleepBlocker: (enabled: boolean) => void;
  onSignOut: () => void;
  onClose: () => void;
}

export function setupTray(handlers: TrayHandlers): void {
  const icon = nativeImage.createFromDataURL(`data:image/png;base64,${TRAY_ICON_B64}`);
  tray = new Tray(icon);
  tray.setToolTip('Ponte');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t('tray.showQrCode'), click: handlers.onShowQrCode },
      { type: 'separator' },
      {
        label: t('tray.preventSleep'),
        type: 'checkbox',
        checked: false,
        click: (item) => handlers.onToggleSleepBlocker(item.checked),
      },
      { type: 'separator' },
      { label: t('tray.signOut'), click: handlers.onSignOut },
      { type: 'separator' },
      { label: t('tray.close'), click: handlers.onClose },
    ]),
  );
}

export function destroyTray(): void {
  tray?.destroy();
  tray = null;
}
