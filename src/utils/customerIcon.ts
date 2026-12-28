import { useEffect, useState } from 'react';

export const INTRO_CACHE_STORAGE_KEY = 'sobjiwala_customer_intro_cache_v1';
export const CUSTOMER_ICON_UPDATED_EVENT = 'sobjiwala-customer-icon-updated';
export const DEFAULT_CUSTOMER_ICON_URL = '/pwa-192x192.png';
export const DEFAULT_CUSTOMER_APPLE_ICON_URL = '/apple-touch-icon.png';

const DATA_IMAGE_ICON_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const MAX_DATA_ICON_LEN = 220_000;
const MAX_URL_ICON_LEN = 2_000;

let activeManifestBlobUrl: string | null = null;

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Strictly validate customer app icon URLs (allows safe raster data URIs or http/https URLs). */
export function sanitizeCustomerIconUrl(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  if (value.startsWith('data:')) {
    if (value.length > MAX_DATA_ICON_LEN) return '';
    return DATA_IMAGE_ICON_RE.test(value) ? value : '';
  }
  if (value.length > MAX_URL_ICON_LEN) return '';
  if (isValidHttpUrl(value)) return value;
  return '';
}

/** Read cached customer app icon URL from localStorage for instant paint on startup. */
export function getCachedCustomerIconUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(INTRO_CACHE_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as { appIconUrl?: unknown };
    return sanitizeCustomerIconUrl(parsed?.appIconUrl);
  } catch {
    return '';
  }
}

export function dispatchCustomerIconUpdated(iconUrl: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(CUSTOMER_ICON_UPDATED_EVENT, {
        detail: { iconUrl: sanitizeCustomerIconUrl(iconUrl) },
      })
    );
  } catch {
    // Ignore CustomEvent failures in legacy environments
  }
}

/**
 * Center-crop and resize an uploaded image into a crisp square icon preserving PNG transparency.
 * Falls back to WebP/JPEG if a PNG exceeds the safe inline storage limit.
 */
export async function compressIconToSquareDataUrl(
  file: File,
  size = 256
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('আইকন ফাইল পড়া যায়নি'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('আইকন ছবি লোড করা যায়নি'));
      img.onload = () => {
        const tryEncode = (targetSize: number, mime: string, quality?: number): string => {
          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          if (!ctx) return '';
          if (mime === 'image/jpeg') {
            ctx.fillStyle = '#075E54';
            ctx.fillRect(0, 0, targetSize, targetSize);
          } else {
            ctx.clearRect(0, 0, targetSize, targetSize);
          }
          const side = Math.min(img.width, img.height);
          const sx = Math.max(0, Math.round((img.width - side) / 2));
          const sy = Math.max(0, Math.round((img.height - side) / 2));
          ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);
          return canvas.toDataURL(mime, quality);
        };

        const attempts: Array<() => string> = [
          () => tryEncode(size, 'image/png'),
          () => tryEncode(192, 'image/png'),
          () => tryEncode(size, 'image/webp', 0.86),
          () => tryEncode(192, 'image/webp', 0.78),
          () => tryEncode(192, 'image/jpeg', 0.82),
          () => tryEncode(128, 'image/jpeg', 0.75),
        ];

        for (const make of attempts) {
          const out = make();
          if (out && out.length <= MAX_DATA_ICON_LEN && DATA_IMAGE_ICON_RE.test(out)) {
            resolve(out);
            return;
          }
        }
        reject(new Error('আইকন ছবির সাইজ অনেক বড় — ছোট PNG বা JPG ব্যবহার করুন।'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Update favicon, apple-touch-icon, and (when a custom icon is configured)
 * a dynamic Web App Manifest blob URL for the Customer portal.
 */
export function applyCustomerDynamicIcons(rawIconUrl?: string | null): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const cleanUrl = sanitizeCustomerIconUrl(rawIconUrl);
  const favicon = document.getElementById('pwa-favicon');
  const appleIcon = document.getElementById('pwa-apple-icon');
  const manifestLink = document.getElementById('pwa-manifest-link');

  if (!cleanUrl) {
    favicon?.setAttribute('href', DEFAULT_CUSTOMER_ICON_URL);
    appleIcon?.setAttribute('href', DEFAULT_CUSTOMER_APPLE_ICON_URL);
    if (manifestLink && manifestLink.getAttribute('href') !== '/manifest-customer.json') {
      manifestLink.setAttribute('href', '/manifest-customer.json');
    }
    if (activeManifestBlobUrl) {
      URL.revokeObjectURL(activeManifestBlobUrl);
      activeManifestBlobUrl = null;
    }
    return;
  }

  favicon?.setAttribute('href', cleanUrl);
  appleIcon?.setAttribute('href', cleanUrl);

  // Build dynamic manifest so newly installed shortcuts pick up the custom icon
  try {
    const absoluteIcon = cleanUrl.startsWith('data:')
      ? cleanUrl
      : new URL(cleanUrl, window.location.origin).toString();
    const mimeMatch = cleanUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
    const mimeType = mimeMatch ? mimeMatch[1].toLowerCase() : 'image/png';
    const dynamicManifest = {
      id: '/',
      name: 'সবজিওয়ালা',
      short_name: 'সবজিওয়ালা',
      description: 'হাইপারলোকাল তাজা শাকসবজি ডেলিভারি ও নেইবারহুড শপ',
      start_url: `${window.location.origin}/`,
      scope: `${window.location.origin}/`,
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#075E54',
      theme_color: '#16a34a',
      lang: 'bn',
      icons: [
        { src: absoluteIcon, sizes: '192x192', type: mimeType, purpose: 'any' },
        { src: absoluteIcon, sizes: '512x512', type: mimeType, purpose: 'any' },
        { src: absoluteIcon, sizes: '512x512', type: mimeType, purpose: 'maskable' },
      ],
    };

    const blob = new Blob([JSON.stringify(dynamicManifest)], {
      type: 'application/manifest+json',
    });
    const nextBlobUrl = URL.createObjectURL(blob);
    if (activeManifestBlobUrl) {
      URL.revokeObjectURL(activeManifestBlobUrl);
    }
    activeManifestBlobUrl = nextBlobUrl;
    manifestLink?.setAttribute('href', nextBlobUrl);
  } catch {
    // Keep static manifest if Blob manifest fails
  }
}

/** React hook returning the latest customer app icon URL (empty string if using default). */
export function useCustomerAppIcon(enabled = true): string {
  const [iconUrl, setIconUrl] = useState<string>(() =>
    enabled ? getCachedCustomerIconUrl() : ''
  );

  useEffect(() => {
    if (!enabled) {
      setIconUrl('');
      return;
    }
    setIconUrl(getCachedCustomerIconUrl());
    const handleUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ iconUrl?: string }>).detail;
      if (detail && typeof detail.iconUrl === 'string') {
        setIconUrl(sanitizeCustomerIconUrl(detail.iconUrl));
      } else {
        setIconUrl(getCachedCustomerIconUrl());
      }
    };
    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === INTRO_CACHE_STORAGE_KEY) {
        setIconUrl(getCachedCustomerIconUrl());
      }
    };
    window.addEventListener(CUSTOMER_ICON_UPDATED_EVENT, handleUpdate);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(CUSTOMER_ICON_UPDATED_EVENT, handleUpdate);
      window.removeEventListener('storage', handleStorage);
    };
  }, [enabled]);

  return iconUrl;
}
