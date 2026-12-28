import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Clock, Volume2, VolumeX } from 'lucide-react';
import { DEFAULT_CUSTOMER_INTRO, type CustomerIntroConfig } from '../../types';
import { sanitizeCustomerIconUrl } from '../../utils/customerIcon';
import { useLanguage } from '../../context/LanguageContext';

interface CustomerSplashIntroProps {
  config?: CustomerIntroConfig;
  shopName?: string;
  onFinish: () => void;
  isPreview?: boolean;
}

/** Extract YouTube video ID from standard watch, short, shorts, or embed URLs. */
export function extractYouTubeId(rawUrl: string): string | null {
  const url = rawUrl.trim();
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && id.length >= 8 ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const v = parsed.searchParams.get('v');
      if (v && v.length >= 8) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts[0] === 'shorts' || parts[0] === 'embed') {
        return parts[1] && parts[1].length >= 8 ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Customer App Intro Screen.
 * Supports:
 *  - 'cartoon': Fast Bengali vegetable seller (checked lungi + white sando genji + veg basket)
 *  - 'image': Admin-uploaded banner or poster
 *  - 'video': Direct MP4/WebM URL or YouTube link
 *  - 'off': Disabled (skips immediately)
 *
 * Includes an unmistakable countdown -> "স্কিপ করুন →" button and bottom progress bar
 * so customers always see they can skip after 2–3 seconds and never feel stuck or bored.
 */
export const CustomerSplashIntro: React.FC<CustomerSplashIntroProps> = ({
  config,
  shopName,
  onFinish,
  isPreview = false,
}) => {
  const { tr, num } = useLanguage();
  const activeConfig = config ?? DEFAULT_CUSTOMER_INTRO;
  const effectiveMode =
    activeConfig.mode === 'image' && !activeConfig.mediaUrl.trim()
      ? 'cartoon'
      : activeConfig.mode === 'video' && !activeConfig.mediaUrl.trim()
      ? 'cartoon'
      : activeConfig.mode;

  const isCustomMedia = effectiveMode === 'image' || effectiveMode === 'video';
  const skipDelaySec = Math.min(5, Math.max(0, Math.round(activeConfig.skipAfterSeconds ?? 2)));
  const autoCloseSec = isCustomMedia
    ? Math.min(15, Math.max(3, Math.round(activeConfig.autoCloseSeconds ?? 6)))
    : 2.1;

  const [exiting, setExiting] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [muted, setMuted] = useState<boolean>(activeConfig.muted !== false);
  const [mediaFailed, setMediaFailed] = useState(false);
  const doneRef = useRef(false);
  const startedAtRef = useRef<number>(Date.now());
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const youtubeId = useMemo(
    () => (effectiveMode === 'video' ? extractYouTubeId(activeConfig.mediaUrl) : null),
    [effectiveMode, activeConfig.mediaUrl]
  );

  const finishNow = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setExiting(true);
    window.setTimeout(() => onFinishRef.current(), 240);
  };

  useEffect(() => {
    setMuted(activeConfig.muted !== false);
  }, [activeConfig.muted]);

  useEffect(() => {
    setMediaFailed(false);
  }, [activeConfig.mediaUrl, effectiveMode]);

  useEffect(() => {
    if (effectiveMode === 'off' && !isPreview) {
      if (!doneRef.current) {
        doneRef.current = true;
        onFinishRef.current();
      }
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced && !isPreview && effectiveMode === 'cartoon') {
      const quick = window.setTimeout(() => finishNow(), 500);
      return () => window.clearTimeout(quick);
    }

    startedAtRef.current = Date.now();
    setElapsedMs(0);

    const tickId = window.setInterval(() => {
      const delta = Date.now() - startedAtRef.current;
      setElapsedMs(delta);
      if (delta >= autoCloseSec * 1000) {
        window.clearInterval(tickId);
        finishNow();
      }
    }, 100);

    return () => window.clearInterval(tickId);
  }, [effectiveMode, autoCloseSec, isPreview]);

  if (effectiveMode === 'off' && !isPreview) return null;

  const skipRemainingSec = Math.max(0, Math.ceil((skipDelaySec * 1000 - elapsedMs) / 1000));
  const canSkip = !isCustomMedia || skipDelaySec === 0 || elapsedMs >= skipDelaySec * 1000;
  const progressPct = Math.min(100, (elapsedMs / (autoCloseSec * 1000)) * 100);
  const titleText =
    activeConfig.title.trim() || (!isCustomMedia ? shopName || tr('সবজিওয়ালা', 'Sobjiwala') : '');
  const subtitleText =
    activeConfig.subtitle.trim() ||
    (!isCustomMedia ? tr('টাটকা বাজার, সরাসরি আপনার দোরগোড়ায়', 'Fresh market, straight to your doorstep') : '');

  const showCartoonFallback = effectiveMode === 'cartoon' || mediaFailed;
  const customAppIcon = sanitizeCustomerIconUrl(activeConfig.appIconUrl);

  const handleStageClick = () => {
    if (canSkip) {
      finishNow();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr('স্বাগতম ইন্ট্রো', 'Welcome intro')}
      onClick={handleStageClick}
      className={`fixed inset-0 z-[140] flex flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-[#075E54] via-[#0b7265] to-[#064e46] text-white select-none ${
        canSkip ? 'cursor-pointer' : 'cursor-default'
      } ${exiting ? 'sobji-splash-exit' : ''}`}
    >
      {/* Background media layer for poster/banner/video */}
      {!showCartoonFallback && effectiveMode === 'image' && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#063d36]">
          <img
            src={activeConfig.mediaUrl}
            alt={titleText || tr('ইন্ট্রো ব্যানার', 'Intro banner')}
            onError={() => setMediaFailed(true)}
            className={
              activeConfig.fitMode === 'cover'
                ? 'h-full w-full object-cover animate-fade-in'
                : 'max-h-full max-w-full object-contain animate-fade-in'
            }
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/55 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/65 via-black/25 to-transparent" />
        </div>
      )}

      {!showCartoonFallback && effectiveMode === 'video' && (
        <div className="absolute inset-0 flex items-center justify-center bg-black">
          {youtubeId ? (
            <iframe
              title={titleText || tr('ইন্ট্রো ভিডিও', 'Intro video')}
              src={`https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&mute=${muted ? 1 : 0}&controls=0&rel=0&playsinline=1&modestbranding=1`}
              allow="autoplay; encrypted-media; picture-in-picture"
              className="h-full w-full border-0 pointer-events-none"
            />
          ) : (
            <video
              key={activeConfig.mediaUrl}
              src={activeConfig.mediaUrl}
              autoPlay
              playsInline
              muted={muted}
              onEnded={finishNow}
              onError={() => setMediaFailed(true)}
              className={
                activeConfig.fitMode === 'cover'
                  ? 'h-full w-full object-cover'
                  : 'max-h-full max-w-full object-contain'
              }
            />
          )}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/60 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
        </div>
      )}

      {/* Top Controls Bar: Optional custom app icon + Mute toggle (for video) + Clear Countdown/Skip Button */}
      <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-4 pt-4">
        <div className="flex items-center gap-2">
          {!showCartoonFallback && customAppIcon && (
            <img
              src={customAppIcon}
              alt={titleText || tr('অ্যাপ আইকন', 'App icon')}
              className="w-10 h-10 rounded-xl object-cover bg-white/95 border border-white/40 shadow-md shrink-0"
            />
          )}
          {!showCartoonFallback && effectiveMode === 'video' && !youtubeId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMuted((prev) => !prev);
              }}
              aria-label={muted ? tr('সাউন্ড চালু করুন', 'Unmute video') : tr('সাউন্ড বন্ধ করুন', 'Mute video')}
              className="min-h-[40px] px-3 rounded-full bg-black/50 hover:bg-black/70 text-white text-xs font-bold flex items-center gap-1.5 backdrop-blur-md border border-white/25 transition"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              {muted ? tr('সাউন্ড চালু', 'Unmute') : tr('মিউট', 'Mute')}
            </button>
          )}
          {isPreview && (
            <span className="rounded-full bg-amber-400 text-[#111B21] px-3 py-1 text-[11px] font-extrabold shadow">
              {tr('প্রিভিউ মোড', 'Preview')}
            </span>
          )}
        </div>

        {/* Highly visible Skip button with countdown indicator */}
        {canSkip ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              finishNow();
            }}
            className="min-h-[42px] pl-4 pr-3 rounded-full bg-white text-[#075E54] hover:bg-[#DCF8C6] text-sm font-extrabold flex items-center gap-1 shadow-[0_6px_20px_rgba(0,0,0,0.32)] border-2 border-[#DCF8C6] transition active:scale-95 animate-fade-in"
          >
            {tr('স্কিপ করুন', 'Skip')}
            <ChevronRight className="w-4 h-4 stroke-[3]" />
          </button>
        ) : (
          <div
            onClick={(e) => e.stopPropagation()}
            className="min-h-[40px] px-3.5 rounded-full bg-black/55 text-white text-xs font-bold flex items-center gap-1.5 backdrop-blur-md border border-white/30 shadow-md"
          >
            <Clock className="w-3.5 h-3.5 text-[#DCF8C6] shrink-0" />
            <span className="tabular-nums">
              {tr(`${num(skipRemainingSec)} সে. পর স্কিপ`, `Skip in ${num(skipRemainingSec)}s`)}
            </span>
          </div>
        )}
      </div>

      {/* Cartoon Bengali Vegetable Seller Scene */}
      {showCartoonFallback && (
        <>
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(220,248,198,0.22),transparent_58%)]" />
          <svg
            aria-hidden="true"
            viewBox="0 0 400 90"
            preserveAspectRatio="none"
            className="pointer-events-none absolute bottom-[26%] left-0 right-0 h-20 w-full opacity-15"
          >
            <path
              d="M0,90 L0,62 Q35,44 70,58 Q110,30 155,54 Q195,38 238,56 Q285,26 330,52 Q368,38 400,56 L400,90 Z"
              fill="#DCF8C6"
            />
          </svg>

          <div className="relative flex w-full max-w-md flex-col items-center justify-center px-6">
            <div className="relative h-[220px] w-full flex items-end justify-center overflow-visible">
              <div className="absolute bottom-4 left-4 right-4 h-2.5 rounded-full bg-black/20" />
              <div className="absolute bottom-[18px] left-6 right-6 h-[2px] rounded-full bg-[#DCF8C6]/35" />
              <div className="sobji-runner-shadow absolute bottom-3 h-3 w-24 rounded-full bg-black/30 blur-[2px]" />

              <div className="sobji-dust-group pointer-events-none absolute bottom-5 left-1/2 ml-9">
                <span className="sobji-dust-puff sobji-dust-1 absolute h-3.5 w-3.5 rounded-full bg-[#DCF8C6]/55" />
                <span className="sobji-dust-puff sobji-dust-2 absolute left-3 -top-2 h-2.5 w-2.5 rounded-full bg-white/45" />
                <span className="sobji-dust-puff sobji-dust-3 absolute left-6 top-0.5 h-3 w-3 rounded-full bg-[#DCF8C6]/40" />
              </div>

              <div className="sobji-runner-enter relative z-10 mb-3 w-[160px] h-[205px]">
                <svg
                  viewBox="0 0 180 230"
                  className="h-full w-full overflow-visible drop-shadow-[0_10px_14px_rgba(0,0,0,0.22)]"
                  role="img"
                  aria-label={tr('মাথায় সবজির ঝুড়ি নিয়ে দৌড়ে আসা সবজিওয়ালা', 'Vegetable seller carrying a basket on his head')}
                >
                  <defs>
                    <pattern id="sobjiLungiPlaid" width="14" height="14" patternUnits="userSpaceOnUse">
                      <rect width="14" height="14" fill="#0f766e" />
                      <rect x="0" y="0" width="14" height="4" fill="#065f46" opacity="0.72" />
                      <rect x="0" y="0" width="4" height="14" fill="#134e4a" opacity="0.55" />
                      <rect x="8" y="0" width="1.6" height="14" fill="#d1fae5" opacity="0.7" />
                      <rect x="0" y="8" width="14" height="1.6" fill="#fef08a" opacity="0.58" />
                    </pattern>
                    <pattern id="sobjiBasketWeave" width="10" height="8" patternUnits="userSpaceOnUse">
                      <rect width="10" height="8" fill="#d99a4e" />
                      <path d="M0,4 L10,4 M5,0 L5,4 M0,4 L0,8" stroke="#9a6324" strokeWidth="1.2" opacity="0.7" />
                      <path d="M2,1 L8,1 M2,6 L8,6" stroke="#f6c781" strokeWidth="1" opacity="0.55" />
                    </pattern>
                  </defs>

                  <g className="sobji-body-bounce">
                    <g className="sobji-leg-b" style={{ transformOrigin: '92px 168px' }}>
                      <path d="M89 166 L98 205" stroke="#b97a4f" strokeWidth="12" strokeLinecap="round" />
                      <ellipse cx="91" cy="209" rx="13" ry="5.2" fill="#8f5732" />
                      <path d="M78 210 Q92 214 105 210" stroke="#1e293b" strokeWidth="3.5" strokeLinecap="round" />
                    </g>

                    <g className="sobji-leg-a" style={{ transformOrigin: '80px 168px' }}>
                      <path d="M82 166 L74 205" stroke="#c68658" strokeWidth="12.5" strokeLinecap="round" />
                      <ellipse cx="66" cy="209" rx="13.5" ry="5.2" fill="#9c6139" />
                      <path d="M53 210 Q67 214 80 210" stroke="#1e293b" strokeWidth="3.5" strokeLinecap="round" />
                    </g>

                    <g className="sobji-arm-swing" style={{ transformOrigin: '104px 104px' }}>
                      <path d="M104 104 Q120 124 114 142" fill="none" stroke="#b97a4f" strokeWidth="10.5" strokeLinecap="round" />
                      <circle cx="113" cy="144" r="5.5" fill="#b97a4f" />
                    </g>

                    <path d="M66 130 L110 130 L118 179 Q90 186 60 179 Z" fill="url(#sobjiLungiPlaid)" stroke="#042f2e" strokeWidth="2" />
                    <path d="M84 131 Q88 154 83 180" stroke="#042f2e" strokeWidth="2" fill="none" opacity="0.45" />
                    <path d="M64 131 Q88 138 112 131" stroke="#064e3b" strokeWidth="4.5" strokeLinecap="round" fill="none" />
                    <ellipse cx="83" cy="133" rx="7" ry="4.5" fill="#0d9488" stroke="#042f2e" strokeWidth="1.5" />

                    <path d="M69 92 L78 88 L88 100 L98 88 L107 92 L111 131 Q89 136 65 131 Z" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.8" />
                    <path d="M78 88 Q88 105 98 88" fill="#c68658" stroke="#cbd5e1" strokeWidth="1.8" />
                    <path d="M74 102 L72 128 M82 106 L81 130 M90 106 L90 131 M98 106 L99 130 M104 102 L106 128" stroke="#e2e8f0" strokeWidth="1.2" strokeLinecap="round" />
                    <rect x="82" y="80" width="12" height="14" rx="5" fill="#c68658" />

                    <path d="M71 99 Q46 88 53 60" fill="none" stroke="#c68658" strokeWidth="10.5" strokeLinecap="round" />
                    <circle cx="54" cy="57" r="5.5" fill="#c68658" />

                    <g>
                      <circle cx="101" cy="70" r="4.5" fill="#b97a4f" />
                      <circle cx="86" cy="70" r="18" fill="#c68658" stroke="#9a6338" strokeWidth="1.2" />
                      <path d="M70 67 Q71 50 90 50 Q105 51 104 68 Q100 57 86 58 Q74 58 70 67 Z" fill="#1f2937" />
                      <circle cx="77.5" cy="67" r="2.2" fill="#111827" />
                      <circle cx="76.8" cy="66.2" r="0.7" fill="#ffffff" />
                      <circle cx="87.5" cy="67" r="2.2" fill="#111827" />
                      <circle cx="86.8" cy="66.2" r="0.7" fill="#ffffff" />
                      <path d="M73 62 Q77 60 81 62" stroke="#1f2937" strokeWidth="1.8" strokeLinecap="round" fill="none" />
                      <path d="M84 62 Q88 60 92 62" stroke="#1f2937" strokeWidth="1.8" strokeLinecap="round" fill="none" />
                      <path d="M80 70 Q77 73 80 75" stroke="#9a6338" strokeWidth="1.6" strokeLinecap="round" fill="none" />
                      <path d="M73 77 Q79 74 84 77 Q89 74 93 77 Q88 79 84 77.5 Q79 79 73 77 Z" fill="#1f2937" />
                      <path d="M76 79.5 Q83 85 90 79.5" stroke="#7f1d1d" strokeWidth="2.1" strokeLinecap="round" fill="#ffffff" />
                      <circle cx="91" cy="74" r="2.7" fill="#ef4444" opacity="0.22" />
                    </g>

                    <g className="sobji-basket-bob" style={{ transformOrigin: '88px 50px' }}>
                      <rect x="66" y="47" width="44" height="8" rx="4" fill="#dc2626" stroke="#991b1b" strokeWidth="1.2" />
                      <path d="M74 47 L74 55 M82 47 L82 55 M90 47 L90 55 M98 47 L98 55" stroke="#fecaca" strokeWidth="1.4" opacity="0.7" />
                      <path d="M53 28 Q44 10 60 12 Q66 2 76 16 Q68 28 53 28 Z" fill="#16a34a" />
                      <path d="M62 27 Q58 8 71 10 Q78 18 72 28 Z" fill="#22c55e" />
                      <ellipse cx="96" cy="18" rx="18" ry="8.5" transform="rotate(-14 96 18)" fill="#84cc16" stroke="#4d7c0f" strokeWidth="1.2" />
                      <ellipse cx="118" cy="24" rx="10" ry="6.5" transform="rotate(24 118 24)" fill="#7e22ce" stroke="#581c87" strokeWidth="1.2" />
                      <path d="M123 19 L126 16" stroke="#15803d" strokeWidth="2.5" strokeLinecap="round" />
                      <circle cx="72" cy="24" r="7.5" fill="#ef4444" stroke="#b91c1c" strokeWidth="1.1" />
                      <circle cx="70" cy="21.5" r="2" fill="#fca5a5" opacity="0.7" />
                      <circle cx="88" cy="26" r="7" fill="#dc2626" stroke="#991b1b" strokeWidth="1.1" />
                      <path d="M101 25 L117 15 L119 20 L103 28 Z" fill="#f97316" stroke="#c2410c" strokeWidth="1" />
                      <path d="M59 25 Q54 19 63 20" stroke="#bef264" strokeWidth="2.2" fill="none" strokeLinecap="round" />
                      <ellipse cx="107" cy="27" rx="8" ry="6" fill="#f59e0b" stroke="#b45309" strokeWidth="1.1" />
                      <path d="M40 27 L136 27 L122 49 Q88 53 54 49 Z" fill="url(#sobjiBasketWeave)" stroke="#78350f" strokeWidth="2.2" />
                      <rect x="36" y="23" width="104" height="7" rx="3.5" fill="#b46924" stroke="#78350f" strokeWidth="1.8" />
                    </g>
                  </g>
                </svg>
              </div>
            </div>

            <div className="sobji-title-pop mt-1 text-center flex flex-col items-center">
              {customAppIcon && (
                <img
                  src={customAppIcon}
                  alt={titleText || tr('অ্যাপ আইকন', 'App icon')}
                  className="w-16 h-16 rounded-2xl object-cover bg-white border-2 border-[#DCF8C6]/70 shadow-lg mb-2.5"
                />
              )}
              <h1 className="text-3xl font-extrabold tracking-tight text-[#DCF8C6] drop-shadow-sm sm:text-4xl">
                {titleText}
              </h1>
              {subtitleText && (
                <p className="mt-1 text-sm font-medium text-white/90">{subtitleText}</p>
              )}
            </div>
          </div>
        </>
      )}

      {/* Bottom caption + unmistakable skip hint + progress bar */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2.5 px-5 pb-5">
        {!showCartoonFallback && (titleText || subtitleText) && (
          <div className="text-center max-w-md drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]">
            {titleText && (
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {titleText}
              </h1>
            )}
            {subtitleText && (
              <p className="mt-0.5 text-sm font-medium text-white/90">{subtitleText}</p>
            )}
          </div>
        )}

        {isCustomMedia && (
          <span className="rounded-full bg-black/50 px-3.5 py-1 text-[11px] font-semibold text-white/95 backdrop-blur-md border border-white/20">
            {canSkip
              ? tr('স্ক্রিনে ট্যাপ করে বা উপরের বাটনে ক্লিক করে এগিয়ে যান', 'Tap anywhere or press Skip to continue')
              : tr(
                  `ইন্ট্রোটি ${num(skipRemainingSec)} সেকেন্ড পর স্কিপ করতে পারবেন`,
                  `You can skip this intro in ${num(skipRemainingSec)}s`
                )}
          </span>
        )}

        {/* Progress track */}
        <div className="w-full max-w-sm h-1 rounded-full bg-white/25 overflow-hidden">
          <div
            className="h-full rounded-full bg-[#DCF8C6] transition-[width] duration-100 ease-linear"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>
    </div>
  );
};
