export type AppPortal = 'customer' | 'rider' | 'admin';

const PUBLIC_BASE_URL_STORAGE_KEY = 'sobjiwala_public_base_url';

export function detectAppPortal(pathname?: string, search?: string): AppPortal {
  const rawPath =
    typeof pathname === 'string'
      ? pathname
      : typeof window !== 'undefined'
      ? window.location.pathname
      : '/';
  const rawSearch =
    typeof search === 'string'
      ? search
      : typeof window !== 'undefined'
      ? window.location.search
      : '';

  const normalized = rawPath.toLowerCase().replace(/\/+$/, '') || '/';
  if (normalized === '/admin' || normalized.startsWith('/admin/')) {
    return 'admin';
  }
  if (normalized === '/rider' || normalized.startsWith('/rider/')) {
    return 'rider';
  }

  if (rawSearch) {
    try {
      const appParam = new URLSearchParams(rawSearch).get('app')?.toLowerCase().trim();
      if (appParam === 'admin') return 'admin';
      if (appParam === 'rider') return 'rider';
    } catch {
      // Ignore malformed query strings
    }
  }

  return 'customer';
}

export function getPortalPath(portal: AppPortal): string {
  if (portal === 'admin') return '/admin';
  if (portal === 'rider') return '/rider';
  return '/customer';
}

export interface PortalPwaConfig {
  title: string;
  shortTitle: string;
  description: string;
  manifestHref: string;
  appleIconHref: string;
  faviconHref: string;
  themeColor: string;
}

export const PORTAL_PWA_CONFIG: Record<AppPortal, PortalPwaConfig> = {
  customer: {
    title: 'সবজিওয়ালা — তাজা সবজি ও অর্ডার ম্যানেজমেন্ট',
    shortTitle: 'সবজিওয়ালা',
    description: 'হাইপারলোকাল তাজা শাকসবজি ডেলিভারি ও নেইবারহুড শপ',
    manifestHref: '/manifest-customer.json',
    appleIconHref: '/apple-touch-icon.png',
    faviconHref: '/pwa-192x192.png',
    themeColor: '#16a34a',
  },
  rider: {
    title: 'সবজিওয়ালা রাইডার',
    shortTitle: 'সবজিওয়ালা Rider',
    description: 'ডেলিভারি রাইডার অ্যাপ — লাইভ জিপিএস ও অর্ডার ট্র্যাকিং',
    manifestHref: '/manifest-rider.json',
    appleIconHref: '/rider-apple-touch-icon.png',
    faviconHref: '/rider-192x192.png',
    themeColor: '#0f766e',
  },
  admin: {
    title: 'সবজিওয়ালা অ্যাডমিন',
    shortTitle: 'সবজিওয়ালা Admin',
    description: 'স্টোর ম্যানেজমেন্ট, ইনভেন্টরি ও থার্মাল রিসিট প্যানেল',
    manifestHref: '/manifest-admin.json',
    appleIconHref: '/admin-apple-touch-icon.png',
    faviconHref: '/admin-192x192.png',
    themeColor: '#1e293b',
  },
};

export function applyPortalPwaMeta(portal: AppPortal): void {
  if (typeof document === 'undefined') return;
  const config = PORTAL_PWA_CONFIG[portal];

  document.title = config.title;

  const manifest = document.getElementById('pwa-manifest-link');
  const appleIcon = document.getElementById('pwa-apple-icon');
  const favicon = document.getElementById('pwa-favicon');
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const titleMeta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  const descMeta = document.querySelector('meta[name="description"]');
  const ogTitleMeta = document.querySelector('meta[property="og:title"]');
  const ogDescMeta = document.querySelector('meta[property="og:description"]');

  manifest?.setAttribute('href', config.manifestHref);
  appleIcon?.setAttribute('href', config.appleIconHref);
  favicon?.setAttribute('href', config.faviconHref);
  themeMeta?.setAttribute('content', config.themeColor);
  titleMeta?.setAttribute('content', config.shortTitle);
  descMeta?.setAttribute('content', config.description);
  ogTitleMeta?.setAttribute('content', config.title);
  ogDescMeta?.setAttribute('content', config.description);
}

export function getSavedPublicBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(PUBLIC_BASE_URL_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function savePublicBaseUrl(url: string): void {
  if (typeof window === 'undefined') return;
  try {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (cleaned) {
      window.localStorage.setItem(PUBLIC_BASE_URL_STORAGE_KEY, cleaned);
    } else {
      window.localStorage.removeItem(PUBLIC_BASE_URL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function getDefaultPublicBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  const saved = getSavedPublicBaseUrl();
  if (saved) return saved;
  return window.location.origin.replace(/\/+$/, '');
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return typeof window !== 'undefined' ? window.location.origin.replace(/\/+$/, '') : '';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function getPortalUrl(portal: AppPortal, baseUrl?: string): string {
  const origin = normalizeBaseUrl(baseUrl ?? getDefaultPublicBaseUrl());
  const path = getPortalPath(portal);
  return path === '/' ? `${origin}/` : `${origin}${path}`;
}

export function isDevPreviewOrigin(origin?: string): boolean {
  const value = (origin ?? (typeof window !== 'undefined' ? window.location.origin : '')).toLowerCase();
  return value.includes('ais-dev-') || value.includes('localhost') || value.includes('127.0.0.1');
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}
