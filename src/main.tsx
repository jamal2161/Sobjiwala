import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let reloadingForSw = false;
  const hadController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const win = window as unknown as { __sobjiwalaInCall?: boolean };
    if (!hadController || reloadingForSw || win.__sobjiwalaInCall) return;
    reloadingForSw = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        const checkUpdate = () => {
          reg.update().catch(() => undefined);
        };
        checkUpdate();
        window.addEventListener('online', checkUpdate);
        window.addEventListener('pageshow', checkUpdate);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkUpdate();
        });
      })
      .catch(() => {
        // Service worker registration is optional in unsupported or restricted environments
      });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
