import { useEffect, useState } from 'react';
import type { AppPortal } from '../utils/appRoute';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __pwaDeferredPrompt?: BeforeInstallPromptEvent | null;
  }
}

const LAUNCH_PORTAL_KEY = 'sobjiwala_pwa_launch_portal';

function checkIsStandaloneNow(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.matchMedia('(display-mode: fullscreen)').matches) return true;
    if (window.matchMedia('(display-mode: minimal-ui)').matches) return true;
    if ((window.navigator as unknown as { standalone?: boolean }).standalone === true) return true;
    if (document.referrer && document.referrer.startsWith('android-app://')) return true;
  } catch {
    // Ignore matchMedia errors
  }
  return false;
}

function detectStandaloneLaunchPortal(): AppPortal | null {
  if (typeof window === 'undefined') return null;
  try {
    const src = new URLSearchParams(window.location.search).get('source');
    if (src === 'pwa_admin') {
      sessionStorage.setItem(LAUNCH_PORTAL_KEY, 'admin');
      return 'admin';
    }
    if (src === 'pwa_rider') {
      sessionStorage.setItem(LAUNCH_PORTAL_KEY, 'rider');
      return 'rider';
    }
    if (src === 'pwa_customer') {
      sessionStorage.setItem(LAUNCH_PORTAL_KEY, 'customer');
      return 'customer';
    }
    const cached = sessionStorage.getItem(LAUNCH_PORTAL_KEY);
    if (cached === 'admin' || cached === 'rider' || cached === 'customer') {
      return cached;
    }
    const path = window.location.pathname.toLowerCase();
    if (path === '/admin' || path.startsWith('/admin/')) {
      sessionStorage.setItem(LAUNCH_PORTAL_KEY, 'admin');
      return 'admin';
    }
    if (path === '/rider' || path.startsWith('/rider/')) {
      sessionStorage.setItem(LAUNCH_PORTAL_KEY, 'rider');
      return 'rider';
    }
    sessionStorage.setItem(LAUNCH_PORTAL_KEY, 'customer');
    return 'customer';
  } catch {
    // Ignore storage errors
  }
  return null;
}

function getInitialInstallState(portal: AppPortal): { isInstalled: boolean; inWrongStandalone: boolean } {
  if (typeof window === 'undefined') {
    return { isInstalled: false, inWrongStandalone: false };
  }
  if (!checkIsStandaloneNow()) {
    return { isInstalled: false, inWrongStandalone: false };
  }
  const launchPortal = detectStandaloneLaunchPortal();
  if (launchPortal) {
    return {
      isInstalled: launchPortal === portal,
      inWrongStandalone: launchPortal !== portal,
    };
  }
  // Legacy standalone window: treat customer app as matching
  return {
    isInstalled: portal === 'customer',
    inWrongStandalone: portal !== 'customer',
  };
}

export function usePWAInstall(portal: AppPortal = 'customer') {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    if (typeof window !== 'undefined' && window.__pwaDeferredPrompt) {
      return window.__pwaDeferredPrompt;
    }
    return null;
  });
  // Initialize synchronously so installed PWAs NEVER flash the "Install App" popup on first paint
  const [installState, setInstallState] = useState(() => getInitialInstallState(portal));
  const [isIOS, setIsIOS] = useState(() => {
    if (typeof window === 'undefined') return false;
    return /iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase());
  });

  useEffect(() => {
    setInstallState(getInitialInstallState(portal));

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    if (window.__pwaDeferredPrompt) {
      setDeferredPrompt(window.__pwaDeferredPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      window.__pwaDeferredPrompt = e as BeforeInstallPromptEvent;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handlePromptReady = () => {
      if (window.__pwaDeferredPrompt) {
        setDeferredPrompt(window.__pwaDeferredPrompt);
      }
    };

    const handleAppInstalled = () => {
      setInstallState({ isInstalled: true, inWrongStandalone: false });
      setDeferredPrompt(null);
      window.__pwaDeferredPrompt = null;
    };

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayModeChange = () => {
      setInstallState(getInitialInstallState(portal));
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('pwa-prompt-ready', handlePromptReady);
    window.addEventListener('appinstalled', handleAppInstalled);
    if (mq && typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', handleDisplayModeChange);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('pwa-prompt-ready', handlePromptReady);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (mq && typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', handleDisplayModeChange);
      }
    };
  }, [portal]);

  const install = async () => {
    const promptEvent = deferredPrompt || window.__pwaDeferredPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      setInstallState({ isInstalled: true, inWrongStandalone: false });
      setDeferredPrompt(null);
      window.__pwaDeferredPrompt = null;
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled: installState.isInstalled,
    inWrongStandalone: installState.inWrongStandalone,
    isIOS,
    install,
  };
}
