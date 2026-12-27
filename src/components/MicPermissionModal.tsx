import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Lock,
  Mic,
  MicOff,
  RefreshCw,
  Settings,
  Smartphone,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

export type MicPermissionState = 'prompt' | 'denied' | 'granted' | 'unknown';

interface MicPermissionModalProps {
  initialState?: MicPermissionState;
  reason?: 'outgoing' | 'incoming';
  onGranted: () => void;
  onClose: () => void;
}

function detectDeviceGuide() {
  if (typeof navigator === 'undefined') {
    return { platform: 'desktop' as const, isStandalone: false };
  }
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isStandalone =
    (typeof window !== 'undefined' &&
      window.matchMedia?.('(display-mode: standalone)').matches) ||
    Boolean((navigator as unknown as { standalone?: boolean }).standalone);

  if (isIOS) return { platform: 'ios' as const, isStandalone };
  if (isAndroid) return { platform: 'android' as const, isStandalone };
  return { platform: 'desktop' as const, isStandalone };
}

export const MicPermissionModal: React.FC<MicPermissionModalProps> = ({
  initialState = 'unknown',
  reason = 'outgoing',
  onGranted,
  onClose,
}) => {
  const { tr } = useLanguage();
  const [permState, setPermState] = useState<MicPermissionState>(initialState);
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState('');
  const { platform, isStandalone } = detectDeviceGuide();

  useBodyScrollLock(true);

  useEffect(() => {
    let active = true;
    let statusObj: PermissionStatus | null = null;

    const inspect = async () => {
      try {
        if (!navigator.permissions?.query) return;
        const status = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (!active) return;
        statusObj = status;
        setPermState(status.state as MicPermissionState);
        if (status.state === 'granted') {
          onGranted();
        }
        status.onchange = () => {
          if (!active) return;
          const next = status.state as MicPermissionState;
          setPermState(next);
          if (next === 'granted') {
            onGranted();
          }
        };
      } catch {
        // Safari/older browsers may not support microphone permission query
      }
    };

    void inspect();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void inspect();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      if (statusObj) statusObj.onchange = null;
    };
  }, [onGranted]);

  const handleRequestMic = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setFeedback(
        tr(
          'এই ব্রাউজারে মাইক্রোফোন সাপোর্ট নেই। অনুগ্রহ করে ফোনে সাধারণ কল বা অর্ডার চ্যাট ব্যবহার করুন।',
          'Microphone is not supported on this browser.'
        )
      );
      return;
    }

    setChecking(true);
    setFeedback('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setPermState('granted');
      onGranted();
    } catch (err) {
      const errName = (err as { name?: string } | null)?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setPermState('denied');
        setFeedback(
          tr(
            'মাইক্রোফোন এখনও ব্লক করা আছে। নিচের ধাপ দেখে Allow করে আবার চেষ্টা করুন।',
            'Microphone is still blocked. Follow the steps below to allow it and try again.'
          )
        );
      } else if (errName === 'NotFoundError') {
        setFeedback(
          tr('কোনো মাইক্রোফোন পাওয়া যায়নি।', 'No microphone device was found.')
        );
      } else {
        setFeedback(
          tr(
            'মাইক্রোফোন চালু করা যায়নি। অনুগ্রহ করে নিচের সেটিংস দেখে Allow করুন।',
            'Could not enable microphone. Please check the settings steps below.'
          )
        );
      }
    } finally {
      setChecking(false);
    }
  };

  const steps: Array<{ icon: React.ReactNode; bn: string; en: string }> =
    platform === 'android' && isStandalone
      ? [
          {
            icon: <Smartphone className="w-4 h-4 text-[#075E54]" />,
            bn: 'ফোনের হোম স্ক্রিনে সবজিওয়ালা অ্যাপ আইকনটি চেপে ধরুন → "App info" (তথ্য) খুলুন।',
            en: 'Press and hold the Sobjiwala app icon on your home screen → tap "App info".',
          },
          {
            icon: <Settings className="w-4 h-4 text-[#075E54]" />,
            bn: '"Permissions" (অনুমতি) → "Microphone" অপশনে ট্যাপ করুন।',
            en: 'Tap "Permissions" → "Microphone".',
          },
          {
            icon: <CheckCircle2 className="w-4 h-4 text-[#075E54]" />,
            bn: '"Allow only while using the app" সিলেক্ট করে ফিরে এসে নিচের বাটনে ট্যাপ করুন।',
            en: 'Select "Allow only while using the app", return here, and tap Retry.',
          },
        ]
      : platform === 'android'
      ? [
          {
            icon: <Lock className="w-4 h-4 text-[#075E54]" />,
            bn: 'ব্রাউজারের উপরের অ্যাড্রেস বারের বাম পাশে তালা (🔒) বা সেটিংস আইকনে ট্যাপ করুন।',
            en: 'Tap the lock (🔒) or settings icon on the left side of the browser address bar.',
          },
          {
            icon: <Settings className="w-4 h-4 text-[#075E54]" />,
            bn: '"Permissions" (অনুমতি) → "Microphone" চালু (Allow) করুন।',
            en: 'Tap "Permissions" → turn ON / "Allow" Microphone.',
          },
          {
            icon: <CheckCircle2 className="w-4 h-4 text-[#075E54]" />,
            bn: 'সেটিংস বন্ধ করে নিচের "আবার চেষ্টা করুন" বাটনে ক্লিক করুন (দরকার হলে পেজ রিফ্রেশ করুন)।',
            en: 'Close settings and tap "Try Again" below (refresh if needed).',
          },
        ]
      : platform === 'ios'
      ? [
          {
            icon: <Settings className="w-4 h-4 text-[#075E54]" />,
            bn: 'ফোনের "Settings" অ্যাপ খুলুন → "Safari" (অথবা সবজিওয়ালা / ব্রাউজার) এ যান।',
            en: 'Open iPhone "Settings" → scroll to "Safari" (or your browser).',
          },
          {
            icon: <Mic className="w-4 h-4 text-[#075E54]" />,
            bn: '"Microphone" অপশনে ট্যাপ করে "Allow" নির্বাচন করুন।',
            en: 'Tap "Microphone" and choose "Allow".',
          },
          {
            icon: <CheckCircle2 className="w-4 h-4 text-[#075E54]" />,
            bn: 'অথবা Safari-এর অ্যাড্রেস বারের বাম পাশে "AA" / সেটিংস → Website Settings → Microphone → Allow করুন।',
            en: 'Or tap "AA" / Page Menu in Safari → Website Settings → Microphone → Allow.',
          },
        ]
      : [
          {
            icon: <Lock className="w-4 h-4 text-[#075E54]" />,
            bn: 'ব্রাউজারের উপরের অ্যাড্রেস বারের বাম দিকের তালা (🔒) বা স্লাইডার আইকনে ক্লিক করুন।',
            en: 'Click the lock (🔒) or sliders icon on the left side of the address bar.',
          },
          {
            icon: <Mic className="w-4 h-4 text-[#075E54]" />,
            bn: '"Microphone" সুইচটি Allow / On করুন।',
            en: 'Switch "Microphone" to Allow / On.',
          },
          {
            icon: <CheckCircle2 className="w-4 h-4 text-[#075E54]" />,
            bn: 'তারপর নিচের "আবার চেষ্টা করুন" বাটনে ক্লিক করুন (দরকার হলে পেজ রিফ্রেশ করুন)।',
            en: 'Then click "Try Again" below (refresh the page if prompted).',
          },
        ];

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[145] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto overscroll-contain"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mic-perm-title"
        className="w-full max-w-sm bg-white rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl border border-slate-100 animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center shrink-0">
              <MicOff className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="mic-perm-title" className="text-base sm:text-lg font-bold text-[#111B21] leading-snug">
                {tr('মাইক্রোফোন অনুমতি চালু করুন', 'Enable Microphone Access')}
              </h3>
              <p className="text-xs text-[#54656F]">
                {reason === 'incoming'
                  ? tr('কল রিসিভ করে কথা বলতে মাইক্রোফোন চালু থাকা দরকার।', 'Allow mic access to answer and talk.')
                  : tr('অ্যাপ থেকে ফ্রি কল করতে মাইক্রোফোন চালু থাকা দরকার।', 'Allow mic access for free in-app calls.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('বন্ধ করুন', 'Close')}
            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#111B21] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Direct one-tap Allow button when not permanently blocked */}
        {permState !== 'denied' && (
          <button
            type="button"
            disabled={checking}
            onClick={handleRequestMic}
            className="w-full min-h-[50px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 transition"
          >
            <Mic className="w-4 h-4" />
            {checking
              ? tr('যাচাই হচ্ছে...', 'Requesting...')
              : tr('এখনই মাইক্রোফোন Allow করুন', 'Allow Microphone Now')}
          </button>
        )}

        {/* Device-specific exact Settings steps (browsers block direct OS Settings deep-links) */}
        <div className="rounded-2xl bg-[#F6F8F7] border border-slate-200 p-4 space-y-2.5">
          <p className="text-xs font-bold text-[#111B21] flex items-center gap-1.5">
            <Settings className="w-3.5 h-3.5 text-[#075E54]" />
            {permState === 'denied'
              ? tr('মাইক্রোফোন ব্লক আছে — যেভাবে চালু করবেন:', 'Microphone is blocked — how to turn it on:')
              : tr('পপআপ না আসলে যেভাবে চালু করবেন:', 'If the popup does not appear:')}
          </p>

          <div className="space-y-2">
            {steps.map((step, i) => (
              <div key={i} className="flex items-start gap-2.5 text-xs text-[#111B21] leading-snug">
                <span className="w-6 h-6 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                  {step.icon}
                </span>
                <p className="pt-0.5">{tr(step.bn, step.en)}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="text-[11px] text-[#54656F] leading-snug">
          {tr(
            'নিরাপত্তার কারণে ব্রাউজার বা PWA অ্যাপ থেকে সরাসরি ফোনের সেটিংস পেজে অটোমেটিক যাওয়া যায় না; উপরের ধাপ অনুসরণ করে Allow করলেই সাথে সাথে কল চালু হবে।',
            'For security, mobile browsers do not let web apps jump directly to phone Settings; once you allow Microphone above, calls work immediately.'
          )}
        </p>

        {feedback && (
          <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            {feedback}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-2xl bg-slate-100 hover:bg-slate-200 text-[#111B21] text-sm font-semibold"
          >
            {tr('পরে করব', 'Later')}
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={handleRequestMic}
            className="min-h-[44px] rounded-2xl bg-[#E8F5E9] hover:bg-[#DCF8C6] border border-[#128C7E]/25 text-[#075E54] text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            {tr('আবার চেষ্টা করুন', 'Try Again')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
