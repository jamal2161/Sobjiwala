import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Camera,
  Check,
  Clapperboard,
  Image as ImageIcon,
  Play,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DEFAULT_CUSTOMER_INTRO,
  type CustomerIntroConfig,
  type CustomerIntroFitMode,
  type CustomerIntroMode,
} from '../../types';
import { compressImageToDataUrl } from '../../utils/bengali';
import {
  DEFAULT_CUSTOMER_ICON_URL,
  compressIconToSquareDataUrl,
  sanitizeCustomerIconUrl,
} from '../../utils/customerIcon';
import { buildCustomerIntroPayload, supabase } from '../../lib/supabase';
import { useLanguage } from '../../context/LanguageContext';
import { CustomerSplashIntro, extractYouTubeId } from '../customer/CustomerSplashIntro';

interface AdminIntroViewProps {
  intro: CustomerIntroConfig;
  shopName: string;
  onSaved: (next: CustomerIntroConfig) => void;
  onBack: () => void;
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const SKIP_DELAY_OPTIONS = [0, 2, 3, 5] as const;
const AUTO_CLOSE_OPTIONS = [4, 6, 8, 10, 15] as const;

export const AdminIntroView: React.FC<AdminIntroViewProps> = ({
  intro,
  shopName,
  onSaved,
  onBack,
  onToast,
}) => {
  const { tr, num, time } = useLanguage();

  const [mode, setMode] = useState<CustomerIntroMode>(intro.mode || 'cartoon');
  const [mediaUrl, setMediaUrl] = useState(intro.mediaUrl || '');
  const [fitMode, setFitMode] = useState<CustomerIntroFitMode>(intro.fitMode || 'contain');
  const [title, setTitle] = useState(intro.title || '');
  const [subtitle, setSubtitle] = useState(intro.subtitle || '');
  const [skipAfterSeconds, setSkipAfterSeconds] = useState<number>(intro.skipAfterSeconds ?? 2);
  const [autoCloseSeconds, setAutoCloseSeconds] = useState<number>(intro.autoCloseSeconds ?? 6);
  const [muted, setMuted] = useState<boolean>(intro.muted !== false);
  const [appIconUrl, setAppIconUrl] = useState<string>(sanitizeCustomerIconUrl(intro.appIconUrl));
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    setMode(intro.mode || 'cartoon');
    setMediaUrl(intro.mediaUrl || '');
    setFitMode(intro.fitMode || 'contain');
    setTitle(intro.title || '');
    setSubtitle(intro.subtitle || '');
    setSkipAfterSeconds(intro.skipAfterSeconds ?? 2);
    setAutoCloseSeconds(intro.autoCloseSeconds ?? 6);
    setMuted(intro.muted !== false);
    setAppIconUrl(sanitizeCustomerIconUrl(intro.appIconUrl));
  }, [intro]);

  const draftConfig: CustomerIntroConfig = {
    mode,
    mediaUrl: mediaUrl.trim(),
    fitMode,
    title: title.trim(),
    subtitle: subtitle.trim(),
    skipAfterSeconds,
    autoCloseSeconds: Math.max(autoCloseSeconds, skipAfterSeconds + 1, 3),
    muted,
    appIconUrl: sanitizeCustomerIconUrl(appIconUrl),
    updatedAt: intro.updatedAt ?? null,
  };

  const detectedYouTubeId = mode === 'video' ? extractYouTubeId(mediaUrl) : null;

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await compressImageToDataUrl(file, 1080, 1920, 0.78);
      if (dataUrl.length > 410000) {
        const smaller = await compressImageToDataUrl(file, 820, 1460, 0.65);
        setMediaUrl(smaller);
      } else {
        setMediaUrl(dataUrl);
      }
      setMode('image');
      onToast(
        tr('পোস্টার / ব্যানার ছবি প্রস্তুত হয়েছে! এখন সেভ করুন।', 'Poster / banner photo ready! Save to apply.'),
        'success'
      );
    } catch {
      onToast(
        tr(
          'ছবি যোগ করা যায়নি। ছোট আকারের ছবি দিয়ে চেষ্টা করুন।',
          'Could not add image. Please try a smaller photo.'
        ),
        'error'
      );
    } finally {
      setUploading(false);
    }
  };

  const handlePickAppIcon = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingIcon(true);
    try {
      const squareDataUrl = await compressIconToSquareDataUrl(file, 256);
      setAppIconUrl(squareDataUrl);
      onToast(
        tr(
          'নতুন অ্যাপ আইকন প্রস্তুত হয়েছে! চালু করতে নিচে "সেভ ও চালু করুন" বাটনে ক্লিক করুন।',
          'New app icon ready! Tap "Save & Publish Intro" to apply.'
        ),
        'success'
      );
    } catch (err) {
      onToast(
        (err as Error)?.message ||
          tr('আইকন তৈরি করা যায়নি। ছোট PNG বা JPG ছবি দিন।', 'Could not process icon. Please use a smaller PNG or JPG.'),
        'error'
      );
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((mode === 'image' || mode === 'video') && !mediaUrl.trim()) {
      onToast(
        mode === 'image'
          ? tr('একটি পোস্টার/ব্যানার ছবি আপলোড করুন অথবা লিংক দিন।', 'Upload a poster/banner image or paste a URL.')
          : tr('একটি ভিডিও লিংক (MP4 / WebM / YouTube) দিন।', 'Paste a video URL (MP4 / WebM / YouTube).'),
        'error'
      );
      return;
    }
    if (appIconUrl.trim() && !sanitizeCustomerIconUrl(appIconUrl)) {
      onToast(
        tr('সঠিক আইকন ছবির HTTPS লিংক দিন অথবা ফোন থেকে ছবি বাছুন।', 'Enter a valid HTTPS icon URL or upload an image.'),
        'error'
      );
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const next: CustomerIntroConfig = {
        ...draftConfig,
        updatedAt: nowIso,
      };
      const { error } = await supabase
        .from('settings')
        .upsert(buildCustomerIntroPayload(next));
      if (error) throw error;

      onSaved(next);
      onToast(
        tr(
          'কাস্টমার ইন্ট্রো আপডেট হয়েছে! কাস্টমাররা এখন নতুন ইন্ট্রো দেখবে।',
          'Customer intro updated! Customers will now see the new intro.'
        ),
        'success'
      );
    } catch (err) {
      onToast(
        (err as Error)?.message || tr('ইন্ট্রো সেভ করা যায়নি।', 'Could not save intro settings.'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = () => {
    setMode(DEFAULT_CUSTOMER_INTRO.mode);
    setMediaUrl('');
    setFitMode('contain');
    setTitle('');
    setSubtitle('');
    setSkipAfterSeconds(2);
    setAutoCloseSeconds(6);
    setMuted(true);
    onToast(
      tr('ডিফল্ট কার্টুন ইন্ট্রো সেট হয়েছে — সেভ বাটনে ক্লিক করুন।', 'Reset to default cartoon intro — tap Save to apply.'),
      'info'
    );
  };

  const modeCards: Array<{
    key: CustomerIntroMode;
    title: string;
    desc: string;
    icon: React.ReactNode;
    accent: string;
  }> = [
    {
      key: 'cartoon',
      title: tr('কার্টুন সবজিওয়ালা', 'Cartoon Seller'),
      desc: tr('লুঙ্গি ও গেঞ্জি পরা অ্যানিমেটেড ইন্ট্রো (ডিফল্ট)', 'Fast animated Bengali seller intro'),
      icon: <Sparkles className="w-6 h-6" />,
      accent: 'bg-emerald-50 text-[#075E54] border-emerald-200',
    },
    {
      key: 'image',
      title: tr('ব্যানার / পোস্টার', 'Banner / Poster'),
      desc: tr('ফোন থেকে ছবি আপলোড বা ইমেজ লিংক দিন', 'Upload poster or paste image URL'),
      icon: <ImageIcon className="w-6 h-6" />,
      accent: 'bg-amber-50 text-amber-800 border-amber-200',
    },
    {
      key: 'video',
      title: tr('ভিডিও ইন্ট্রো', 'Video Intro'),
      desc: tr('MP4 / WebM বা YouTube লিংক দিন', 'Direct MP4/WebM or YouTube link'),
      icon: <Clapperboard className="w-6 h-6" />,
      accent: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    },
    {
      key: 'off',
      title: tr('ইন্ট্রো বন্ধ', 'Disabled'),
      desc: tr('সরাসরি বাজার পেজ খুলে যাবে', 'Open shop immediately without intro'),
      icon: <Ban className="w-6 h-6" />,
      accent: 'bg-slate-100 text-slate-700 border-slate-200',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="min-w-[44px] min-h-[44px] rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-[#111B21] shrink-0"
            aria-label={tr('পেছনে', 'Back')}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-[#111B21] truncate">
              {tr('কাস্টমার ইন্ট্রো (ভিডিও / পোস্টার)', 'Customer Intro (Video / Poster)')}
            </h1>
            <p className="text-xs sm:text-sm text-[#54656F]">
              {tr(
                'অ্যাপ খোলার শুরুতে ভিডিও, ব্যানার, পোস্টার বা কার্টুন দেখান — ২–৩ সেকেন্ড পর কাস্টমার স্কিপ করতে পারবে।',
                'Show a video, banner, poster or cartoon on entry — customers can skip after 2–3 seconds.'
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowPreview(true)}
          className="min-h-[42px] px-4 rounded-2xl bg-[#E8F5E9] hover:bg-[#DCF8C6] text-[#075E54] text-sm font-bold flex items-center gap-2 shrink-0 transition"
        >
          <Play className="w-4 h-4 fill-current" />
          {tr('লাইভ প্রিভিউ', 'Live Preview')}
        </button>
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        {/* Customer App Icon & Launch Logo Section (works even when intro mode is off) */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#111B21]">
                {tr('কাস্টমার অ্যাপ আইকন ও চালু হওয়ার লোগো', 'Customer App Icon & Launch Logo')}
              </h2>
              <p className="text-xs text-[#54656F] mt-0.5 leading-snug">
                {tr(
                  'অ্যাপ চালু হওয়ার লোডিং স্ক্রিন, ইন্ট্রো স্ক্রিন, হেডার, লগইন পেজ ও ব্রাউজার ট্যাবে এই আইকনটি দেখাবে।',
                  'Used on the startup splash, intro screen, header, login page, browser tab, and new installs.'
                )}
              </p>
            </div>
            {appIconUrl && (
              <button
                type="button"
                onClick={() => setAppIconUrl('')}
                className="min-h-[38px] px-3 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {tr('ডিফল্ট আইকন ফিরান', 'Reset to Default')}
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            {/* Live Preview of app icon + header badge */}
            <div className="flex items-center gap-3.5 shrink-0">
              <div className="w-20 h-20 rounded-3xl border-2 border-[#075E54]/20 bg-[#075E54] overflow-hidden shadow-sm flex items-center justify-center p-1">
                <img
                  src={sanitizeCustomerIconUrl(appIconUrl) || DEFAULT_CUSTOMER_ICON_URL}
                  alt={tr('অ্যাপ আইকন প্রিভিউ', 'App icon preview')}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = DEFAULT_CUSTOMER_ICON_URL;
                  }}
                  className="w-full h-full object-cover rounded-2xl bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 rounded-xl bg-[#075E54] text-white px-3 py-1.5 shadow-sm">
                  <img
                    src={sanitizeCustomerIconUrl(appIconUrl) || DEFAULT_CUSTOMER_ICON_URL}
                    alt=""
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = DEFAULT_CUSTOMER_ICON_URL;
                    }}
                    className="w-5 h-5 rounded-md object-cover bg-white shrink-0"
                  />
                  <span className="text-xs font-bold truncate max-w-[110px]">
                    {shopName || tr('সবজিওয়ালা', 'Sobjiwala')}
                  </span>
                </div>
                <p className="text-[11px] text-[#54656F]">
                  {appIconUrl
                    ? tr('কাস্টম আইকন সক্রিয়', 'Custom icon active')
                    : tr('ডিফল্ট সবজিওয়ালা আইকন', 'Default Sobjiwala icon')}
                </p>
              </div>
            </div>

            <div className="flex-1 min-w-0 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <label className="min-h-[44px] px-4 rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer transition">
                  <Camera className="w-4 h-4 shrink-0" />
                  {uploadingIcon
                    ? tr('প্রস্তুত হচ্ছে...', 'Processing...')
                    : tr('ফোন থেকে আইকন বাছুন', 'Upload Icon')}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handlePickAppIcon}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[#54656F]">
                  {tr('অথবা সরাসরি আইকনের HTTPS লিংক দিন (বর্গাকার ছবি ভালো)', 'Or paste a square HTTPS icon URL')}
                </label>
                <input
                  type="url"
                  value={appIconUrl.startsWith('data:') ? '' : appIconUrl}
                  onChange={(e) => setAppIconUrl(e.target.value)}
                  placeholder="https://example.com/icon-512.png"
                  className="w-full min-h-[42px] px-3.5 rounded-2xl border border-slate-300 text-xs sm:text-sm"
                />
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#F6F8F7] border border-slate-200 px-3.5 py-2.5 text-[11px] text-[#54656F] leading-relaxed">
            {tr(
              'নোট: সেভ করার সাথে সাথেই কাস্টমার অ্যাপ চালু হওয়ার স্ক্রিন, ইন্ট্রো, হেডার, লগইন পেজ ও ব্রাউজার আইকন বদলে যাবে। তবে যেসব ফোনে অ্যাপটি আগেই হোম-স্ক্রিনে ইনস্টল করা আছে, সেখানে হোম-স্ক্রিনের শর্টকাট আইকন আপডেট করতে অ্যাপটি একবার আনইনস্টল করে পুনরায় ইনস্টল করতে হবে।',
              'Note: Changes apply immediately to the launch screen, intro, header, login page, and browser tab. Already-installed phone home-screen icons refresh after reinstalling.'
            )}
          </div>
        </section>

        {/* Mode Selector */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#111B21]">
              {tr('১. ইন্ট্রোর ধরন নির্বাচন করুন', '1. Choose intro type')}
            </h2>
            {intro.updatedAt && (
              <span className="text-[11px] font-medium text-[#54656F]">
                {tr('সর্বশেষ আপডেট:', 'Last updated:')} {time(intro.updatedAt)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {modeCards.map((card) => {
              const selected = mode === card.key;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => setMode(card.key)}
                  className={`p-4 rounded-2xl border-2 text-left flex items-start gap-3.5 transition ${
                    selected
                      ? 'border-[#075E54] bg-[#E8F5E9]/45 shadow-sm'
                      : 'border-slate-200 bg-white hover:bg-[#F6F8F7]'
                  }`}
                >
                  <span
                    className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${card.accent}`}
                  >
                    {card.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#111B21]">{card.title}</p>
                      {selected && (
                        <span className="w-5 h-5 rounded-full bg-[#075E54] text-white flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#54656F] mt-0.5 leading-snug">{card.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Image / Poster Controls */}
        {mode === 'image' && (
          <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-base font-bold text-[#111B21]">
              {tr('২. ব্যানার বা পোস্টার ছবি দিন', '2. Upload banner or poster')}
            </h2>

            <div className="flex flex-wrap items-center gap-3">
              <label className="min-h-[46px] px-4 rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white text-sm font-bold flex items-center gap-2 cursor-pointer transition">
                <Camera className="w-4 h-4" />
                {uploading
                  ? tr('প্রস্তুত হচ্ছে...', 'Processing...')
                  : tr('ফোন থেকে ছবি বাছুন', 'Pick Photo')}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePickImage}
                  className="hidden"
                />
              </label>

              {mediaUrl && (
                <button
                  type="button"
                  onClick={() => setMediaUrl('')}
                  className="min-h-[46px] px-3.5 rounded-2xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" />
                  {tr('ছবি সরান', 'Remove')}
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#54656F]">
                {tr('অথবা সরাসরি ছবির লিংক (URL) দিন', 'Or paste direct image URL')}
              </label>
              <input
                type="url"
                value={mediaUrl.startsWith('data:') ? '' : mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="https://example.com/banner.jpg"
                className="w-full min-h-[44px] px-4 rounded-2xl border border-slate-300 text-sm"
              />
            </div>

            {mediaUrl && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#111B21]">
                    {tr('ছবি দেখানোর ধরন', 'Display fit')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { key: 'contain' as const, label: tr('পুরো পোস্টার', 'Full poster') },
                        { key: 'cover' as const, label: tr('পুরো স্ক্রিন জুড়ে', 'Fill screen') },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setFitMode(opt.key)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                          fitMode === opt.key
                            ? 'bg-[#075E54] text-white border-[#075E54]'
                            : 'bg-white text-[#54656F] border-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl overflow-hidden border border-slate-200 bg-[#063d36] h-52 flex items-center justify-center">
                  <img
                    src={mediaUrl}
                    alt={tr('ইন্ট্রো ছবি প্রিভিউ', 'Intro image preview')}
                    className={
                      fitMode === 'cover'
                        ? 'w-full h-full object-cover'
                        : 'max-w-full max-h-full object-contain'
                    }
                  />
                </div>
              </div>
            )}
          </section>
        )}

        {/* Video Controls */}
        {mode === 'video' && (
          <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-base font-bold text-[#111B21]">
              {tr('২. ভিডিওর লিংক দিন', '2. Paste intro video link')}
            </h2>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#54656F]">
                {tr('MP4 / WebM ভিডিও লিংক অথবা YouTube / Shorts লিংক', 'Direct MP4/WebM URL or YouTube/Shorts link')}
              </label>
              <input
                type="url"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="https://...intro.mp4 বা https://youtu.be/..."
                className="w-full min-h-[46px] px-4 rounded-2xl border border-slate-300 text-sm"
              />
              <p className="text-[11px] text-[#54656F] leading-relaxed">
                {tr(
                  'টিপস: Supabase Storage, Cloudinary অথবা YouTube Shorts-এর সংক্ষিপ্ত (৫–১০ সেকেন্ড) ভিডিও লিংক ব্যবহার করলে কাস্টমারদের ফোনে দ্রুত চালু হবে এবং বোরিং লাগবে না।',
                  'Tip: Use a short (5–10s) video hosted on Supabase Storage, Cloudinary, or YouTube Shorts for fast mobile playback.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => setMuted((prev) => !prev)}
                className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition ${
                  muted
                    ? 'bg-slate-100 text-[#111B21] border-slate-200'
                    : 'bg-[#E8F5E9] text-[#075E54] border-[#075E54]/30'
                }`}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                {muted
                  ? tr('ডিফল্ট মিউট (দ্রুত অটোপ্লে)', 'Start muted (recommended for autoplay)')
                  : tr('সাউন্ড চালু রাখার চেষ্টা করবে', 'Try starting with sound')}
              </button>

              <div className="flex items-center gap-1.5">
                {(
                  [
                    { key: 'contain' as const, label: tr('পুরো ভিডিও', 'Fit') },
                    { key: 'cover' as const, label: tr('ফুল স্ক্রিন', 'Fill') },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setFitMode(opt.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                      fitMode === opt.key
                        ? 'bg-[#075E54] text-white border-[#075E54]'
                        : 'bg-white text-[#54656F] border-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {mediaUrl.trim() && (
              <div className="rounded-2xl overflow-hidden border border-slate-200 bg-black h-52 flex items-center justify-center">
                {detectedYouTubeId ? (
                  <iframe
                    title="Intro preview"
                    src={`https://www.youtube-nocookie.com/embed/${detectedYouTubeId}?rel=0&modestbranding=1`}
                    className="w-full h-full border-0"
                  />
                ) : (
                  <video
                    src={mediaUrl.trim()}
                    controls
                    muted
                    playsInline
                    className="max-w-full max-h-full"
                  />
                )}
              </div>
            )}
          </section>
        )}

        {/* Skip Timing & Optional Caption (for cartoon, image, video) */}
        {mode !== 'off' && (
          <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-5">
            <h2 className="text-base font-bold text-[#111B21]">
              {tr(
                mode === 'cartoon' ? '২. লেখা ও সময় নিয়ন্ত্রণ' : '৩. স্কিপ সময় ও লেখা (ঐচ্ছিক)',
                mode === 'cartoon' ? '2. Text & timing' : '3. Skip timer & optional caption'
              )}
            </h2>

            {(mode === 'image' || mode === 'video') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-[#111B21] block">
                    {tr('কত সেকেন্ড পর কাস্টমার স্কিপ করতে পারবে?', 'Allow Skip after how many seconds?')}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {SKIP_DELAY_OPTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => {
                          setSkipAfterSeconds(sec);
                          if (autoCloseSeconds <= sec) {
                            setAutoCloseSeconds(Math.min(15, Math.max(4, sec + 3)));
                          }
                        }}
                        className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold border transition ${
                          skipAfterSeconds === sec
                            ? 'bg-[#075E54] text-white border-[#075E54]'
                            : 'bg-white text-[#111B21] border-slate-200 hover:bg-[#F6F8F7]'
                        }`}
                      >
                        {sec === 0
                          ? tr('তাৎক্ষণিক (০ সে.)', 'Instant (0s)')
                          : tr(`${num(sec)} সেকেন্ড`, `${num(sec)}s`)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-[#111B21] block">
                    {tr('সর্বোচ্চ কত সেকেন্ড পর নিজে থেকেই বন্ধ হবে?', 'Auto-close after (seconds)')}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {AUTO_CLOSE_OPTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setAutoCloseSeconds(sec)}
                        className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold border transition ${
                          autoCloseSeconds === sec
                            ? 'bg-[#075E54] text-white border-[#075E54]'
                            : 'bg-white text-[#111B21] border-slate-200 hover:bg-[#F6F8F7]'
                        }`}
                      >
                        {tr(`${num(sec)} সে.`, `${num(sec)}s`)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#54656F]">
                  {tr('শিরোনাম (ঐচ্ছিক)', 'Headline (optional)')}
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={tr('যেমন: ঈদ মোবারক! বা আজকের বিশেষ অফার', 'e.g. Today’s Special Offer')}
                  className="w-full min-h-[44px] px-4 rounded-2xl border border-slate-300 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#54656F]">
                  {tr('ছোট লেখা (ঐচ্ছিক)', 'Short caption (optional)')}
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder={tr('যেমন: টাটকা বাজার এখন মাত্র ১ ঘণ্টায়', 'e.g. Fresh groceries in 1 hour')}
                  className="w-full min-h-[44px] px-4 rounded-2xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="rounded-2xl bg-[#E8F5E9]/60 border border-[#075E54]/15 px-4 py-3 text-xs text-[#075E54] font-medium leading-relaxed">
              {tr(
                'কাস্টমারের সুবিধার জন্য স্ক্রিনের উপরে স্পষ্টভাবে "স্কিপ করুন" কাউন্টডাউন বাটন ও নিচে প্রগ্রেস বার দেখানো হবে — যাতে কাস্টমার কখনোই বিরক্ত না হয়।',
                'For a smooth experience, customers always see a clear countdown Skip button at the top and a progress bar at the bottom.'
              )}
            </div>
          </section>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-3 pb-6">
          <button
            type="submit"
            disabled={saving || uploading || uploadingIcon}
            className="flex-1 min-w-[200px] min-h-[50px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-base shadow-sm disabled:opacity-60 transition"
          >
            {saving
              ? tr('সেভ হচ্ছে...', 'Saving...')
              : tr('সেভ ও চালু করুন', 'Save & Publish Intro')}
          </button>

          <button
            type="button"
            onClick={handleResetDefault}
            className="min-h-[50px] px-4 rounded-2xl bg-white border border-slate-200 hover:bg-[#F6F8F7] text-[#54656F] font-semibold text-sm"
          >
            {tr('ডিফল্ট কার্টুন', 'Reset to Cartoon')}
          </button>
        </div>
      </form>

      {/* Fullscreen Live Preview */}
      {showPreview && (
        <CustomerSplashIntro
          config={draftConfig}
          shopName={shopName}
          isPreview
          onFinish={() => setShowPreview(false)}
        />
      )}
    </div>
  );
};
