import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  LogOut,
  Mail,
  Phone,
  Shield,
  Truck,
  User,
  X,
} from 'lucide-react';
import type { PolicyKey, ShopSettings } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { ProfileAvatarPicker } from '../ProfileAvatarPicker';
import { ProfileAlarmToggleCard } from '../ProfileAlarmToggleCard';
import { PWAInstallButton } from '../PWAInstallButton';
import { PoliciesModal } from '../customer/PoliciesModal';
import {
  DEFAULT_ALARM_SETTINGS,
  type AppAlarmSettings,
} from '../../hooks/useAlarmSettings';

interface RiderProfileViewProps {
  settings: ShopSettings;
  alarmSettings?: AppAlarmSettings;
  onBack: () => void;
  onCallShop: () => void;
  onRequestLogout: () => void;
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const RIDER_GUIDELINES: Array<{ titleBn: string; titleEn: string; bodyBn: string; bodyEn: string }> = [
  {
    titleBn: '১. সময়মতো ও নিরাপদ ডেলিভারি',
    titleEn: '1. Timely & Safe Delivery',
    bodyBn:
      'অর্ডার অ্যাসাইন হওয়ার পর দ্রুত পণ্য বুঝে নিয়ে "পণ্য নিয়ে বের হয়েছি" বাটনে চাপ দিন। শাকসবজি ও কাঁচাপণ্য যাতে নষ্ট না হয়, সেদিকে বিশেষ খেয়াল রাখুন।',
    bodyEn:
      'Once an order is assigned, pick up the items promptly and tap "Start Delivery". Handle fresh produce carefully so items stay undamaged.',
  },
  {
    titleBn: '২. কাস্টমারের সাথে সৌজন্যমূলক আচরণ',
    titleEn: '2. Courteous Customer Communication',
    bodyBn:
      'পৌঁছানোর আগে প্রয়োজনে কাস্টমারকে কল বা হোয়াটসঅ্যাপ করুন। কোনো ঠিকানা খুঁজে না পেলে বা দেরি হলে আগে থেকেই কাস্টমার ও দোকানদারকে জানান।',
    bodyEn:
      'Call or message the customer on WhatsApp if needed before arriving. Inform both the customer and the shop promptly if you face delays or cannot locate an address.',
  },
  {
    titleBn: '৩. পণ্য ও বিল মিলিয়ে নেওয়া',
    titleEn: '3. Verify Items & Bill Amount',
    bodyBn:
      'কাস্টমারের কাছে পণ্য হস্তান্তরের সময় অর্ডারের আইটেম সংখ্যা ও মোট বিল মিলিয়ে দেখুন। ক্যাশ অন ডেলিভারি (COD) অর্ডারে সঠিক টাকা বুঝে নেওয়ার পরেই "ডেলিভারি সম্পন্ন করুন" চাপুন।',
    bodyEn:
      'Double-check item count and bill total when handing over an order. For Cash on Delivery (COD) orders, tap "Mark as Delivered" only after collecting the exact cash.',
  },
  {
    titleBn: '৪. ক্যাশ জমার হিসাব ও স্বচ্ছতা',
    titleEn: '4. Cash Handover & Transparency',
    bodyBn:
      'দিন শেষে বা হাতে বেশি ক্যাশ জমলে "ক্যাশ বুঝিয়ে দিলাম" বাটনের মাধ্যমে সঠিক পরিমাণ জমা দিয়ে অ্যাডমিনকে অনুরোধ পাঠান। পেন্ডিং হিসাব অ্যাডমিন যাচাই করে এক্সেপ্ট করবেন।',
    bodyEn:
      'At the end of the day or whenever cash accumulates, submit the exact amount via "Cash Handed Over" for admin verification and approval.',
  },
  {
    titleBn: '৫. অর্ডার বাতিল বা সমস্যা',
    titleEn: '5. Cancellations & Issues',
    bodyBn:
      'কাস্টমার ফোন না ধরলে, অর্ডার নিতে অস্বীকার করলে বা কোনো পণ্যে সমস্যা থাকলে তাৎক্ষণিকভাবে দোকানে কল করে জানান। নিজের ইচ্ছামতো কোনো অর্ডার বাতিল বা পরিবর্তন করবেন না।',
    bodyEn:
      'If a customer is unreachable, refuses delivery, or reports an item issue, call the shop immediately rather than altering or abandoning the order.',
  },
  {
    titleBn: '৬. অ্যাকাউন্ট ও তথ্যের গোপনীয়তা',
    titleEn: '6. Account & Data Privacy',
    bodyBn:
      'কাস্টমারের ফোন নম্বর, ঠিকানা ও অর্ডার তথ্য শুধু ডেলিভারির কাজেই ব্যবহার করুন। নিজের লগইন পাসওয়ার্ড কারো সাথে শেয়ার করবেন না।',
    bodyEn:
      'Use customer phone numbers, addresses, and order details strictly for delivery purposes. Never share your rider account credentials.',
  },
];

const RiderGuidelinesModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { tr } = useLanguage();
  useBodyScrollLock(true);

  const modal = (
    <div
      className="fixed inset-0 z-[130] bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4 overscroll-contain animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[86vh] bg-white rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0 bg-[#F6F8F7]">
          <h3 className="text-lg font-bold text-[#111B21] flex items-center gap-2">
            <Truck className="w-5 h-5 text-[#075E54] shrink-0" />
            {tr('রাইডার ডেলিভারি নির্দেশিকা ও শর্তাবলী', 'Rider Terms & Delivery Guidelines')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('বন্ধ করুন', 'Close')}
            className="min-w-[38px] min-h-[38px] rounded-xl bg-white border border-slate-200 text-[#111B21] flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-3">
          {RIDER_GUIDELINES.map((item, idx) => (
            <div
              key={idx}
              className="p-4 rounded-2xl bg-[#F6F8F7] border border-slate-200 space-y-1.5"
            >
              <h4 className="text-sm font-bold text-[#075E54]">
                {tr(item.titleBn, item.titleEn)}
              </h4>
              <p className="text-sm text-[#111B21] leading-relaxed">
                {tr(item.bodyBn, item.bodyEn)}
              </p>
            </div>
          ))}
        </div>

        <div className="p-4 border-t border-slate-100 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[46px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-sm"
          >
            {tr('বুঝেছি, বন্ধ করুন', 'Got it, Close')}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

export const RiderProfileView: React.FC<RiderProfileViewProps> = ({
  settings,
  alarmSettings,
  onBack,
  onCallShop,
  onRequestLogout,
  onToast,
}) => {
  const { profile, firebaseUser } = useAuth();
  const { tr, shopNameText } = useLanguage();
  const [showRiderTerms, setShowRiderTerms] = useState(false);
  const [policyModalKey, setPolicyModalKey] = useState<PolicyKey | null>(null);

  const displayName = profile?.name || tr('ডেলিভারি রাইডার', 'Delivery Rider');
  const displayPhone = profile?.phone || tr('দেওয়া হয়নি', 'Not provided');
  const displayEmail = profile?.email || firebaseUser?.email || tr('দেওয়া হয়নি', 'Not provided');

  return (
    <div className="space-y-4">
      {/* Top back header */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={tr('হোমে ফিরে যান', 'Back to Home')}
          className="min-w-[42px] min-h-[42px] rounded-2xl bg-white border border-slate-200 text-[#111B21] hover:bg-slate-50 flex items-center justify-center shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-[#111B21] truncate">
            {tr('রাইডার প্রোফাইল', 'Rider Profile')}
          </h2>
          <p className="text-xs text-[#54656F] truncate">
            {shopNameText(settings.shopName)} · {tr('ডেলিভারি প্যানেল', 'Delivery Panel')}
          </p>
        </div>
      </div>

      {/* Avatar Picker Card */}
      <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5">
        <ProfileAvatarPicker fallbackIcon="rider" size="lg" onToast={onToast} />
      </section>

      {/* Rider Details Card */}
      <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#54656F]">
          {tr('রাইডারের তথ্য', 'Rider Information')}
        </h3>
        <div className="divide-y divide-slate-100">
          <div className="py-2.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#E8F5E9] text-[#075E54] flex items-center justify-center shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#54656F]">{tr('নাম', 'Name')}</p>
              <p className="text-sm font-bold text-[#111B21] truncate">{displayName}</p>
            </div>
          </div>

          <div className="py-2.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#E8F5E9] text-[#075E54] flex items-center justify-center shrink-0">
              <Phone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#54656F]">{tr('ফোন নম্বর', 'Phone')}</p>
              <p className="text-sm font-bold text-[#111B21] tabular-nums truncate">
                {displayPhone}
              </p>
            </div>
          </div>

          <div className="py-2.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#E8F5E9] text-[#075E54] flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#54656F]">{tr('ইমেইল', 'Email')}</p>
              <p className="text-sm font-bold text-[#111B21] truncate">{displayEmail}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Persistent Alarm Sound ON/OFF Toggle inside Rider Profile */}
      <ProfileAlarmToggleCard
        role="rider"
        globallyEnabled={Boolean((alarmSettings ?? DEFAULT_ALARM_SETTINGS).riderAlarmEnabled)}
        toneId={(alarmSettings ?? DEFAULT_ALARM_SETTINGS).riderAlarmToneId}
        volume={(alarmSettings ?? DEFAULT_ALARM_SETTINGS).riderAlarmVolume}
        onToast={onToast}
      />

      {/* Rider Install App Card (auto-hides when installed) */}
      <PWAInstallButton portal="rider" variant="card" onToast={onToast} />

      {/* Terms, Policies & Support */}
      <section className="bg-white rounded-3xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
        <button
          type="button"
          onClick={() => setShowRiderTerms(true)}
          className="w-full px-4 sm:px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#075E54] flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#111B21] truncate">
                {tr('রাইডার টার্মস ও ডেলিভারি নির্দেশিকা', 'Rider Terms & Delivery Guidelines')}
              </p>
              <p className="text-xs text-[#54656F] truncate">
                {tr('ডেলিভারি, ক্যাশ জমা ও আচরণবিধি পড়ুন', 'Read delivery, cash & conduct rules')}
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => setPolicyModalKey('terms')}
          className="w-full px-4 sm:px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#E8F5E9] text-[#075E54] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#111B21] truncate">
                {tr('অ্যাপের টার্মস অ্যান্ড কন্ডিশন', 'Terms & Conditions')}
              </p>
              <p className="text-xs text-[#54656F] truncate">
                {tr('শর্তাবলী, রিফান্ড ও ডেলিভারি নীতিমালা', 'Terms, refund & delivery policy')}
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => setPolicyModalKey('privacy')}
          className="w-full px-4 sm:px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#111B21] truncate">
                {tr('প্রাইভেসি পলিসি', 'Privacy Policy')}
              </p>
              <p className="text-xs text-[#54656F] truncate">
                {tr('তথ্য সুরক্ষা ও গোপনীয়তা নীতিমালা', 'Data safety & privacy policy')}
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
        </button>
      </section>

      {/* Call Shop & Logout Actions */}
      <section className="space-y-2.5 pt-1">
        <button
          type="button"
          onClick={onCallShop}
          className="w-full min-h-[50px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
        >
          <Phone className="w-4 h-4" />
          {tr('দোকানে কল করুন', 'Call Shop')}
        </button>

        <button
          type="button"
          onClick={onRequestLogout}
          className="w-full min-h-[50px] rounded-2xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-bold text-sm flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          {tr('লগআউট করুন', 'Log Out')}
        </button>
      </section>

      {showRiderTerms && <RiderGuidelinesModal onClose={() => setShowRiderTerms(false)} />}

      {policyModalKey && (
        <PoliciesModal
          policies={settings.policies}
          initialKey={policyModalKey}
          onClose={() => setPolicyModalKey(null)}
        />
      )}
    </div>
  );
};
