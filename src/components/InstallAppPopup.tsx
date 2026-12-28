import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Copy,
  Download,
  Gift,
  Share2,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useLanguage } from '../context/LanguageContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { getPortalUrl, isRunningInIframe, type AppPortal } from '../utils/appRoute';
import { useCustomerAppIcon } from '../utils/customerIcon';
import { getPendingReferralCode } from '../utils/referral';

interface InstallAppPopupProps {
  portal: AppPortal;
  disabled?: boolean;
}

export const InstallAppPopup: React.FC<InstallAppPopupProps> = ({
  portal,
  disabled = false,
}) => {
  const { isInstallable, isInstalled, inWrongStandalone, isIOS, install } =
    usePWAInstall(portal);
  const { tr } = useLanguage();
  const customCustomerIcon = useCustomerAppIcon(portal === 'customer');
  const [dismissed, setDismissed] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [hasReferral, setHasReferral] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (portal === 'customer') {
      const params = new URLSearchParams(window.location.search);
      const urlRef = (params.get('ref') || params.get('referral') || '').trim();
      setHasReferral(Boolean(urlRef || getPendingReferralCode()));
    } else {
      setHasReferral(false);
    }
  }, [portal]);

  const shouldShow = !disabled && !isInstalled && !inWrongStandalone && !dismissed;

  useBodyScrollLock(shouldShow);

  if (!shouldShow) {
    return null;
  }

  const portalName =
    portal === 'admin'
      ? tr('সবজিওয়ালা অ্যাডমিন', 'Sobjiwala Admin')
      : portal === 'rider'
      ? tr('সবজিওয়ালা রাইডার', 'Sobjiwala Rider')
      : tr('সবজিওয়ালা', 'Sobjiwala');

  const portalTagline =
    portal === 'admin'
      ? tr(
          'দ্রুত অর্ডার ও স্টোর ম্যানেজমেন্টের জন্য অ্যাপটি ইনস্টল করুন।',
          'Install the app for faster order and store management.'
        )
      : portal === 'rider'
      ? tr(
          'দ্রুত ডেলিভারি ও লাইভ অর্ডার পেতে অ্যাপটি ইনস্টল করুন।',
          'Install the app for faster deliveries and live order alerts.'
        )
      : hasReferral
      ? tr(
          'বন্ধুর রেফারেল লিংকে এসেছেন! এক ক্লিকে অ্যাপটি ইনস্টল করুন অথবা এই পেজেই থাকুন।',
          'Invited via referral link! Install the app in one tap or stay on this page.'
        )
      : tr(
          'এক ক্লিকে তাজা শাকসবজি অর্ডার করতে অ্যাপটি ফোনে ইনস্টল করুন অথবা এই পেজেই থাকুন।',
          'Install the app for 1-tap fresh grocery ordering, or stay on this page.'
        );

  const iconSrc =
    portal === 'admin'
      ? '/admin-192x192.png'
      : portal === 'rider'
      ? '/rider-192x192.png'
      : customCustomerIcon || '/pwa-192x192.png';

  const inIframe = isRunningInIframe();

  const handleStay = () => {
    setShowGuide(false);
    setDismissed(true);
  };

  const handleInstallClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        const accepted = await install();
        if (accepted) {
          setDismissed(true);
        }
      } finally {
        setInstalling(false);
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyLink = async () => {
    const url = getPortalUrl(portal);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const popup = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr('অ্যাপ ইনস্টল করুন', 'Install App')}
      className="fixed inset-0 z-[140] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4 animate-fade-in"
      onClick={handleStay}
    >
      <div
        className="w-full max-w-[350px] bg-white rounded-3xl shadow-2xl overflow-hidden text-center"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Ad-style Hero Header */}
        <div className="relative bg-gradient-to-br from-[#075E54] via-[#0b7265] to-[#128C7E] text-white px-5 pt-7 pb-5">
          <button
            type="button"
            onClick={handleStay}
            aria-label={tr('বন্ধ করুন', 'Close')}
            className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <img
            src={iconSrc}
            alt={portalName}
            className="w-20 h-20 mx-auto rounded-2xl border-2 border-white/40 shadow-lg bg-[#075E54] object-cover"
          />

          {hasReferral && portal === 'customer' ? (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#DCF8C6] text-[#075E54] px-3 py-1 text-[11px] font-bold shadow-sm">
              <Gift className="w-3.5 h-3.5 shrink-0" />
              <span>{tr('রেফারেল ইনভাইট', 'Referral Invite')}</span>
            </div>
          ) : (
            <div className="mt-3 inline-flex items-center gap-1 rounded-full bg-white/15 text-[#DCF8C6] px-3 py-1 text-[11px] font-bold">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{tr('ফ্রি অ্যাপ · দ্রুত লোড', 'Free App · Fast Access')}</span>
            </div>
          )}

          <h2 className="mt-2.5 text-2xl font-extrabold tracking-tight leading-tight">
            {portalName}
          </h2>
          <p className="mt-1.5 text-xs sm:text-sm text-white/90 leading-relaxed">
            {portalTagline}
          </p>
        </div>

        {/* Popup Body */}
        <div className="p-5 space-y-3">
          {!showGuide ? (
            <>
              <div className="grid grid-cols-3 gap-2 text-[11px] font-semibold text-[#075E54]">
                <div className="rounded-2xl bg-[#E8F5E9] py-2 px-1.5">
                  {tr('এক ক্লিকে খুলুন', '1-Tap Open')}
                </div>
                <div className="rounded-2xl bg-[#E8F5E9] py-2 px-1.5">
                  {tr('কম ডেটা খরচ', 'Light & Fast')}
                </div>
                <div className="rounded-2xl bg-[#E8F5E9] py-2 px-1.5">
                  {tr('অফার আপডেট', 'Offer Alerts')}
                </div>
              </div>

              <button
                type="button"
                disabled={installing}
                onClick={handleInstallClick}
                className="w-full min-h-[52px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-extrabold text-base flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.98] disabled:opacity-70"
              >
                <Download className="w-5 h-5 shrink-0" />
                <span>
                  {installing
                    ? tr('ইনস্টল হচ্ছে...', 'Installing...')
                    : tr('ইনস্টল করুন', 'Install Now')}
                </span>
              </button>

              <button
                type="button"
                onClick={handleStay}
                className="w-full min-h-[46px] rounded-2xl bg-slate-100 hover:bg-slate-200 text-[#111B21] font-bold text-sm transition-colors"
              >
                {tr('এই পেজেই থাকুন', 'Stay on this page')}
              </button>
            </>
          ) : (
            <div className="space-y-3.5 text-left text-sm text-[#111B21]">
              <p className="font-bold text-[#075E54] flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 shrink-0" />
                {isIOS
                  ? tr('iPhone / iPad-এ ইনস্টল করুন', 'Install on iPhone / iPad')
                  : tr('ফোনের হোম স্ক্রিনে ইনস্টল করুন', 'Install to Home Screen')}
              </p>

              {isIOS ? (
                <ol className="space-y-2 text-xs leading-relaxed list-decimal list-inside text-[#111B21]">
                  <li>
                    {tr('Safari-র নিচে ', 'In Safari, tap the ')}
                    <strong className="inline-flex items-center gap-0.5">
                      <Share2 className="w-3.5 h-3.5 inline text-[#075E54]" />
                      Share
                    </strong>
                    {tr(' বাটনে চাপ দিন।', ' button.')}
                  </li>
                  <li>
                    {tr('“', 'Tap “')}
                    <strong>Add to Home Screen</strong>
                    {tr('” সিলেক্ট করুন।', '”.')}
                  </li>
                  <li>
                    {tr('উপরে ডানে ', 'Tap ')}
                    <strong>Add</strong>
                    {tr(' চাপলেই ইনস্টল হয়ে যাবে।', ' to finish installing.')}
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2 text-xs leading-relaxed list-decimal list-inside text-[#111B21]">
                  {inIframe && (
                    <li>
                      {tr('নিচে থেকে লিংক কপি করে ', 'Copy the link below and open it in ')}
                      <strong>Chrome</strong>
                      {tr('-এ খুলুন।', '.')}
                    </li>
                  )}
                  <li>
                    {tr('ব্রাউজারের উপরে ডানে ', 'Tap the top-right ')}
                    <strong>⋮</strong>
                    {tr(' মেনুতে চাপ দিন।', ' menu.')}
                  </li>
                  <li>
                    <strong>{tr('“Install app”', '“Install app”')}</strong>
                    {tr(' বা ', ' or ')}
                    <strong>{tr('“Add to Home screen”', '“Add to Home screen”')}</strong>
                    {tr(' চাপুন।', '.')}
                  </li>
                </ol>
              )}

              <div className="flex items-center gap-2 pt-1">
                {inIframe && (
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="flex-1 min-h-[44px] rounded-2xl bg-[#E8F5E9] hover:bg-[#DCF8C6] text-[#075E54] font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    {copied ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copied ? tr('কপি হয়েছে!', 'Copied!') : tr('লিংক কপি', 'Copy Link')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleStay}
                  className={`${inIframe ? 'px-5' : 'w-full'} min-h-[44px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-xs`}
                >
                  {tr('এই পেজেই থাকুন', 'Stay on this page')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(popup, document.body) : popup;
};
