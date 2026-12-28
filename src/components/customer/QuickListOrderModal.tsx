import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardList,
  LocateFixed,
  MapPin,
  Mic,
  MicOff,
  Send,
  ShoppingCart,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type { CartItem, Order, OrderItem, QuickOrderRequest, SavedAddress } from '../../types';
import { compressImageToDataUrl } from '../../utils/commerce';
import { generateOrderNumber } from '../../utils/bengali';
import {
  encodeQuickOrderListText,
  isMissingColumnError,
  mapOrderRow,
  mapQuickOrderRow,
  supabase,
} from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { DEFAULT_LAT, DEFAULT_LNG, LocationMap } from '../LocationMap';
import { VoiceNotePlayer } from '../VoiceNotePlayer';

interface QuickListOrderModalProps {
  addresses: SavedAddress[];
  onAddToCart?: (item: CartItem) => void;
  onOrderPlaced?: (order: Order) => void;
  onGoToOrders?: () => void;
  onGoToCart?: () => void;
  onToast: (text: string, tone?: 'success' | 'error' | 'info') => void;
  onClose: () => void;
}

const LOCAL_KEY_PREFIX = 'sobjiwala_quick_orders_local_';
const MAX_VOICE_SECONDS = 90;
const MAX_AUDIO_FILE_BYTES = 1.5 * 1024 * 1024; // ~1.5 MB limit for fast mobile upload

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function pickAudioMimeType(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      // ignore
    }
  }
  return '';
}

function normalizeAudioMime(raw: string): string {
  const m = (raw || '').toLowerCase();
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'audio/mp4';
  if (m.includes('ogg')) return 'audio/ogg';
  if (m.includes('mpeg') || m.includes('mp3')) return 'audio/mpeg';
  if (m.includes('wav')) return 'audio/wav';
  return 'audio/webm';
}

function blobToCleanDataUrl(blob: Blob, forcedMime: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const cleanBlob = blob.type === forcedMime ? blob : new Blob([blob], { type: forcedMime });
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      if (!res) {
        reject(new Error('Empty audio data'));
        return;
      }
      // Strip ";codecs=..." parameter if present so every browser <audio> plays cleanly
      const fixed = res.replace(/^data:[^;,]+(?:;[^;,]+)*;base64,/, `data:${forcedMime};base64,`);
      resolve(fixed);
    };
    reader.onerror = () => reject(new Error('Could not read audio file'));
    reader.readAsDataURL(cleanBlob);
  });
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const QuickListOrderModal: React.FC<QuickListOrderModalProps> = ({
  addresses,
  onAddToCart,
  onOrderPlaced,
  onGoToOrders,
  onGoToCart,
  onToast,
  onClose,
}) => {
  const { firebaseUser, profile } = useAuth();
  const { tr, time, isEn, num } = useLanguage();
  useBodyScrollLock(true);

  const defaultAddrObj = addresses.find((a) => a.isDefault) || addresses[0];
  const [listText, setListText] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [voiceDataUrl, setVoiceDataUrl] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [addressText, setAddressText] = useState(defaultAddrObj?.addressText || '');
  const [lat, setLat] = useState<number | null>(defaultAddrObj?.lat ?? null);
  const [lng, setLng] = useState<number | null>(defaultAddrObj?.lng ?? null);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');

  const [preferredTime, setPreferredTime] = useState('সকাল / সুবিধামতো');
  const [submitting, setSubmitting] = useState(false);
  const [listening, setListening] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [meterLevels, setMeterLevels] = useState<number[]>([18, 28, 22, 32, 20]);
  const [history, setHistory] = useState<QuickOrderRequest[]>([]);
  const [submittedOk, setSubmittedOk] = useState(false);
  const [placedOrderNumber, setPlacedOrderNumber] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const recordMimeRef = useRef<string>('audio/webm');
  const uid = firebaseUser?.id || '';

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  const micRecordSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') &&
    typeof MediaRecorder !== 'undefined';

  const stopMeter = () => {
    if (meterRafRef.current !== null) {
      window.cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
  };

  const cleanupStreamsAndTimers = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    stopMeter();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    setRecording(false);
  };

  const forceAbortRecording = () => {
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    recorderRef.current = null;
    cleanupStreamsAndTimers();
  };

  useEffect(() => {
    const loadHistory = async () => {
      if (!uid) return;
      try {
        const { data, error } = await supabase
          .from('quick_orders')
          .select('*')
          .eq('user_id', uid)
          .order('created_at', { ascending: false })
          .limit(10);
        if (!error && data) {
          setHistory(data.map((r) => mapQuickOrderRow(r as Record<string, unknown>)));
          return;
        }
      } catch {
        // fallback below
      }
      try {
        const raw = window.localStorage.getItem(LOCAL_KEY_PREFIX + uid);
        if (raw) setHistory(JSON.parse(raw) as QuickOrderRequest[]);
      } catch {
        // ignore
      }
    };
    void loadHistory();
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      forceAbortRecording();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const reverseGeocode = async (newLat: number, newLng: number): Promise<string | undefined> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${newLat}&lon=${newLng}&accept-language=${isEn ? 'en,bn' : 'bn,en'}`,
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (!res.ok) return undefined;
      const data = await res.json();
      return typeof data?.display_name === 'string'
        ? data.display_name.split(',').slice(0, 4).join(', ')
        : undefined;
    } catch {
      return undefined;
    }
  };

  const handleUseGps = () => {
    setGpsStatus('');
    if (!navigator.geolocation) {
      setGpsStatus(
        tr(
          'আপনার ডিভাইসে GPS সাপোর্ট নেই। অনুগ্রহ করে নিচে হাতে ঠিকানা লিখুন।',
          'GPS is not supported on this device. Please type your address manually.'
        )
      );
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const newLat = Number(pos.coords.latitude.toFixed(6));
        const newLng = Number(pos.coords.longitude.toFixed(6));
        setLat(newLat);
        setLng(newLng);
        const addr = await reverseGeocode(newLat, newLng);
        if (addr) {
          setAddressText(addr);
        }
        setGpsStatus(
          addr
            ? tr('GPS থেকে ঠিকানা পাওয়া গেছে! চাইলে নিচে এডিট করতে পারেন।', 'Address detected from GPS! You can edit it below.')
            : tr('GPS পিন সেট হয়েছে! নিচে বাসা/রোড নম্বর লিখে দিন।', 'GPS pin saved! Please add house/road details below.')
        );
        setLocatingGps(false);
        setShowMapPicker(true);
      },
      (err) => {
        setLocatingGps(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsStatus(
            tr(
              'লোকেশন অনুমতি দেওয়া হয়নি। ব্রাউজার সেটিংস থেকে GPS চালু করুন অথবা নিচে ম্যানুয়ালি ঠিকানা লিখুন।',
              'Location permission denied. Enable GPS or type your address manually below.'
            )
          );
        } else {
          setGpsStatus(
            tr(
              'GPS চালু নেই বা সিগন্যাল পাওয়া যায়নি। ম্যাপে পিন দিন বা হাতে ঠিকানা লিখুন।',
              'GPS unavailable. Pin on the map or type your address manually.'
            )
          );
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  };

  // Speech-to-text dictation helper
  const handleToggleSpeechToText = () => {
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecCtor) {
      onToast(
        tr(
          'এই ব্রাউজারে ভয়েস টাইপিং সাপোর্ট করে না—ভয়েস রেকর্ড বাটন ব্যবহার করুন।',
          'Speech typing is unavailable here—use Voice Record instead.'
        ),
        'info'
      );
      return;
    }
    try {
      const rec = new RecCtor();
      rec.lang = isEn ? 'en-US' : 'bn-BD';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (ev) => {
        const parts: string[] = [];
        for (let i = 0; i < ev.results.length; i++) {
          parts.push(ev.results[i][0].transcript);
        }
        const spoken = parts.join(' ').trim();
        if (spoken) {
          setListText((prev) => (prev.trim() ? `${prev.trim()}\n${spoken}` : spoken));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  // Audio file upload fallback (lets users pick/record with native phone recorder if live mic is blocked)
  const handleAudioFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVoiceError('');
    try {
      if (file.size > MAX_AUDIO_FILE_BYTES) {
        setVoiceError(
          tr(
            'অডিও ফাইলটি বড় হয়ে গেছে (সর্বোচ্চ ১.৫ MB)। ছোট ভয়েস রেকর্ড দিন।',
            'Audio file is too large (max 1.5 MB). Please attach a shorter clip.'
          )
        );
        return;
      }
      const cleanMime = normalizeAudioMime(file.type || file.name);
      const dataUrl = await blobToCleanDataUrl(file, cleanMime);
      setVoiceDataUrl(dataUrl);
      onToast(tr('ভয়েস অডিও যুক্ত হয়েছে! প্লে করে শুনে নিন।', 'Voice audio attached!'), 'success');
    } catch {
      setVoiceError(tr('অডিও ফাইল পড়া যায়নি।', 'Could not read the audio file.'));
    } finally {
      if (audioInputRef.current) audioInputRef.current.value = '';
    }
  };

  // Start rock-solid MediaRecorder with 250ms timeslice + live waveform meter
  const handleStartVoiceRecord = async () => {
    setVoiceError('');
    if (!micRecordSupported) {
      setVoiceError(
        tr(
          'এই ব্রাউজারে সরাসরি ভয়েস রেকর্ড সাপোর্ট করে না। নিচের “অডিও ফাইল দিন” বাটন ব্যবহার করুন।',
          'Direct recording is unsupported in this browser. Use "Attach Audio" below.'
        )
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      chunksRef.current = [];

      // Live sound level visualizer (best effort, never blocks recording if unsupported)
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          audioCtxRef.current = ctx;
          const dataArr = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (!audioCtxRef.current) return;
            analyser.getByteFrequencyData(dataArr);
            const bars = [0, 3, 6, 9, 12].map((idx) => {
              const v = dataArr[idx] || 0;
              return Math.max(16, Math.min(100, Math.round((v / 255) * 100) + 14));
            });
            setMeterLevels(bars);
            meterRafRef.current = window.requestAnimationFrame(tick);
          };
          meterRafRef.current = window.requestAnimationFrame(tick);
        }
      } catch {
        // Ignore visualizer errors
      }

      const preferredMime = pickAudioMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 24000 })
          : new MediaRecorder(stream);
      } catch {
        try {
          recorder = new MediaRecorder(stream);
        } catch (err) {
          cleanupStreamsAndTimers();
          setVoiceError(
            (err as Error)?.message ||
              tr('রেকর্ডার চালু করা যায়নি। নিচে থেকে অডিও ফাইল দিন।', 'Could not start recorder.')
          );
          return;
        }
      }

      recordMimeRef.current = normalizeAudioMime(recorder.mimeType || preferredMime || 'audio/webm');

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        cleanupStreamsAndTimers();
        setVoiceError(
          tr('ভয়েস রেকর্ডে সমস্যা হয়েছে। আবার চেষ্টা করুন বা অডিও ফাইল দিন।', 'Recording failed. Please retry or attach an audio file.')
        );
      };

      recorder.onstop = async () => {
        const cleanMime = normalizeAudioMime(recorder.mimeType || recordMimeRef.current);
        const collectedChunks = [...chunksRef.current];
        chunksRef.current = [];
        recorderRef.current = null;
        cleanupStreamsAndTimers();

        if (collectedChunks.length === 0) {
          setVoiceError(
            tr(
              'কোনো ভয়েস ধরা পড়েনি। মাইক্রোফোনের কাছে অন্তত ১–২ সেকেন্ড কথা বলে থামান।',
              'No audio captured. Please speak for at least 1–2 seconds and try again.'
            )
          );
          return;
        }

        const blob = new Blob(collectedChunks, { type: cleanMime });
        if (blob.size < 100) {
          setVoiceError(
            tr(
              'রেকর্ডিংটি খুব ছোট ছিল। আবার ভালোভাবে বলে রেকর্ড করুন।',
              'Recording was too short. Please try again.'
            )
          );
          return;
        }

        try {
          const dataUrl = await blobToCleanDataUrl(blob, cleanMime);
          setVoiceDataUrl(dataUrl);
          setVoiceError('');
          onToast(
            tr('ভয়েস রেকর্ড হয়েছে! প্লে করে শুনে নিন অথবা পাঠিয়ে দিন।', 'Voice recorded! Preview it or send.'),
            'success'
          );
        } catch {
          setVoiceError(tr('ভয়েস সেভ করতে সমস্যা হয়েছে।', 'Could not save voice recording.'));
        }
      };

      recorderRef.current = recorder;
      setRecordSeconds(0);
      setRecording(true);
      // Timeslice of 250ms guarantees continuous chunks on Android Chrome, iOS Safari & Desktop
      recorder.start(250);

      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_VOICE_SECONDS) {
            try {
              if (recorderRef.current && recorderRef.current.state === 'recording') {
                recorderRef.current.stop();
              }
            } catch {
              // ignore
            }
            return MAX_VOICE_SECONDS;
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      cleanupStreamsAndTimers();
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setVoiceError(
          tr(
            'মাইক্রোফোন অনুমতি বন্ধ আছে। ব্রাউজার/ফোনের সেটিংস থেকে Microphone Allow করুন অথবা নিচের “অডিও ফাইল দিন” বাটন ব্যবহার করুন।',
            'Microphone permission denied. Allow mic access in browser settings or use "Attach Audio" below.'
          )
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setVoiceError(
          tr(
            'এই ডিভাইসে কোনো মাইক্রোফোন পাওয়া যায়নি। লিখে বা ছবি তুলে অর্ডার দিন।',
            'No microphone found on this device.'
          )
        );
      } else if (name === 'NotReadableError') {
        setVoiceError(
          tr(
            'অন্য কোনো অ্যাপ মাইক্রোফোন ব্যবহার করছে। সেটি বন্ধ করে আবার চেষ্টা করুন।',
            'Microphone is in use by another app. Close it and try again.'
          )
        );
      } else {
        setVoiceError(
          tr(
            'ভয়েস চালু করা যায়নি। HTTPS লিংকে খুলুন অথবা নিচের “অডিও ফাইল দিন” বাটন ব্যবহার করুন।',
            'Could not start voice recording. Try opening in Chrome/Safari or use "Attach Audio" below.'
          )
        );
      }
    }
  };

  const handleStopVoiceRecord = () => {
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.requestData();
        } catch {
          // ignore
        }
        recorderRef.current.stop();
      } else {
        cleanupStreamsAndTimers();
      }
    } catch {
      cleanupStreamsAndTimers();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setImageDataUrl(compressed);
    } catch (err) {
      onToast((err as Error)?.message || tr('ছবি যোগ করা যায়নি।', 'Could not attach image.'), 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddToCartClick = () => {
    if (recording) {
      onToast(tr('প্রথমে ভয়েস রেকর্ডিং থামান।', 'Stop voice recording first.'), 'info');
      return;
    }
    if (!listText.trim() && !imageDataUrl && !voiceDataUrl) {
      onToast(
        tr(
          'বাজারের লিস্ট লিখুন, ভয়েস রেকর্ড করুন অথবা খাতার লিস্টের ছবি দিন।',
          'Write your list, record a voice note, or attach a photo.'
        ),
        'error'
      );
      return;
    }
    const idSuffix = `${Date.now()}`;
    const item: CartItem = {
      productId: `quick_list_${idSuffix}`,
      name: tr('কুইক লিস্ট অর্ডার', 'Quick List Order'),
      unit: 'piece',
      qty: 1,
      price: 0,
      imageUrl: imageDataUrl || '',
      iconKey: 'potato',
      prepNote: listText.trim().slice(0, 140) || (voiceDataUrl ? tr('ভয়েস নোট যুক্ত আছে', 'Voice note attached') : tr('লিস্টের ছবি যুক্ত আছে', 'List photo attached')),
      isQuickList: true,
      quickListText: listText.trim(),
      quickListVoiceUrl: voiceDataUrl || '',
      quickListImageUrl: imageDataUrl || '',
      quickListPreferredTime: preferredTime.trim(),
      quickOrderId: `qord_${idSuffix}`,
      quickListLat: lat,
      quickListLng: lng,
      quickListAddressText: addressText.trim(),
    };
    onAddToCart?.(item);
    onClose();
    onGoToCart?.();
    onToast(
      tr(
        'কুইক লিস্ট কার্টে যোগ হয়েছে! এখান থেকে অর্ডার নিশ্চিত করুন।',
        'Quick List added to cart! Confirm your order from checkout.'
      ),
      'success'
    );
  };

  const handleSubmit = async () => {
    if (!uid) return;
    if (recording) {
      onToast(tr('প্রথমে ভয়েস রেকর্ডিং থামান।', 'Stop voice recording first.'), 'info');
      return;
    }
    if (!listText.trim() && !imageDataUrl && !voiceDataUrl) {
      onToast(
        tr(
          'বাজারের লিস্ট লিখুন, ভয়েস রেকর্ড করুন অথবা খাতার লিস্টের ছবি দিন।',
          'Write your list, record a voice note, or attach a photo.'
        ),
        'error'
      );
      return;
    }
    if (phone.replace(/\D/g, '').length < 10) {
      onToast(tr('সঠিক মোবাইল নম্বর দিন।', 'Enter a valid mobile number.'), 'error');
      return;
    }
    setSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const idSuffix = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const newOrderId = `ord_${idSuffix}`;
      const newQuickId = `qord_${idSuffix}`;
      const orderNumber = generateOrderNumber();
      const cleanAddress = addressText.trim() || tr('ঠিকানা নিশ্চিত করতে কল করুন', 'Call to confirm address');
      const finalLat = typeof lat === 'number' && Number.isFinite(lat) ? Number(lat.toFixed(6)) : DEFAULT_LAT;
      const finalLng = typeof lng === 'number' && Number.isFinite(lng) ? Number(lng.toFixed(6)) : DEFAULT_LNG;

      // 1. Place a REAL order into public.orders (same lifecycle as regular orders!)
      const quickOrderItem: OrderItem = {
        productId: `quick_list_${idSuffix}`,
        name: 'কুইক লিস্ট অর্ডার',
        unit: 'piece',
        qty: 1,
        price: 0,
        lineTotal: 0,
        prepNote: listText.trim().slice(0, 140) || undefined,
        isQuickList: true,
        quickListText: listText.trim(),
        quickListVoiceUrl: voiceDataUrl && voiceDataUrl.length <= 350000 ? voiceDataUrl : '',
        quickListImageUrl: imageDataUrl && imageDataUrl.length <= 350000 ? imageDataUrl : '',
        quickListPreferredTime: preferredTime.trim(),
        quickOrderId: newQuickId,
      };

      const noteParts = ['[কুইক লিস্ট অর্ডার]'];
      if (listText.trim()) noteParts.push(listText.trim().slice(0, 260));
      if (voiceDataUrl) noteParts.push('(ভয়েস নোট যুক্ত)');
      if (imageDataUrl) noteParts.push('(লিস্টের ছবি যুক্ত)');
      const orderNote = noteParts.join(' — ').slice(0, 400);

      const { data: insertedOrder, error: orderErr } = await supabase
        .from('orders')
        .insert({
          id: newOrderId,
          order_number: orderNumber,
          user_id: uid,
          customer_name: (profile?.name || 'কাস্টমার').slice(0, 100),
          customer_phone: phone.trim().slice(0, 20),
          items: [quickOrderItem],
          subtotal: 0,
          delivery_type: 'paid',
          delivery_slot: (preferredTime.trim() || 'সুবিধামতো সময়').slice(0, 140),
          delivery_charge: 0,
          total: 0,
          address_text: cleanAddress.slice(0, 400),
          lat: finalLat,
          lng: finalLng,
          note: orderNote,
          payment_method: 'cod',
          status: 'pending',
          cancel_reason: '',
        })
        .select('*')
        .single();

      if (orderErr) {
        onToast(
          orderErr.message || tr('অর্ডার পাঠানো যায়নি। আবার চেষ্টা করুন।', 'Could not place order.'),
          'error'
        );
        return;
      }

      const finalOrder = mapOrderRow(insertedOrder as Record<string, unknown>);
      onOrderPlaced?.(finalOrder);
      setPlacedOrderNumber(finalOrder.orderNumber);

      // 2. Also mirror into public.quick_orders so the dedicated Quick List archive stays complete
      const record: QuickOrderRequest = {
        id: newQuickId,
        userId: uid,
        customerName: profile?.name || 'কাস্টমার',
        customerPhone: phone.trim(),
        addressText: cleanAddress,
        listText: listText.trim(),
        imageDataUrl,
        voiceDataUrl,
        lat: finalLat,
        lng: finalLng,
        preferredTime: preferredTime.trim(),
        status: 'pending',
        adminNote: `অর্ডার #${finalOrder.orderNumber}`,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      let insertRes = await supabase.from('quick_orders').insert({
        id: record.id,
        user_id: record.userId,
        customer_name: record.customerName,
        customer_phone: record.customerPhone,
        address_text: record.addressText,
        list_text: record.listText,
        image_data_url: record.imageDataUrl,
        voice_data_url: record.voiceDataUrl || '',
        lat: record.lat ?? null,
        lng: record.lng ?? null,
        preferred_time: record.preferredTime,
        status: 'pending',
        admin_note: record.adminNote,
      });

      if (insertRes.error && isMissingColumnError(insertRes.error)) {
        const packedListText = encodeQuickOrderListText(
          record.listText,
          record.voiceDataUrl,
          record.lat,
          record.lng
        );
        insertRes = await supabase.from('quick_orders').insert({
          id: record.id,
          user_id: record.userId,
          customer_name: record.customerName,
          customer_phone: record.customerPhone,
          address_text: record.addressText,
          list_text: packedListText,
          image_data_url: record.imageDataUrl,
          preferred_time: record.preferredTime,
          status: 'pending',
          admin_note: record.adminNote,
        });
      }

      if (insertRes.error) {
        const nextLocal = [record, ...history].slice(0, 15);
        try {
          window.localStorage.setItem(LOCAL_KEY_PREFIX + uid, JSON.stringify(nextLocal));
        } catch {
          // ignore
        }
        setHistory(nextLocal);
      } else {
        setHistory((prev) => [record, ...prev]);
      }

      setSubmittedOk(true);
      onToast(
        tr(
          `কুইক লিস্ট অর্ডার (${finalOrder.orderNumber}) সফলভাবে পাঠানো হয়েছে!`,
          `Quick List order (${finalOrder.orderNumber}) placed successfully!`
        ),
        'success'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4 overscroll-contain"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto overscroll-contain bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-12 h-1.5 bg-slate-300 rounded-full mx-auto mt-3" />

        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-xl font-bold text-[#111B21]">
                {tr('কুইক লিস্ট অর্ডার', 'Quick List Order')}
              </h3>
              <p className="text-xs text-[#54656F] mt-0.5">
                {tr(
                  'পণ্য খোঁজার ঝামেলা নেই—বাজারের লিস্ট লিখে, ভয়েস রেকর্ড করে বা ছবি তুলে পাঠিয়ে দিন!',
                  'Skip browsing—write, record a voice note, or snap a photo of your shopping list!'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-[#54656F] hover:bg-slate-100 min-w-[40px] min-h-[40px] flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {submittedOk ? (
            <div className="py-8 text-center space-y-3">
              <div className="w-16 h-16 mx-auto rounded-full bg-[#DCF8C6] text-[#075E54] flex items-center justify-center">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h4 className="text-lg font-bold text-[#111B21]">
                {tr('কুইক লিস্ট অর্ডার সম্পন্ন!', 'Quick List Order Placed!')}
              </h4>
              {placedOrderNumber && (
                <p className="text-sm font-extrabold text-[#075E54] tabular-nums">
                  {tr('অর্ডার নম্বর:', 'Order #')} {placedOrderNumber}
                </p>
              )}
              <p className="text-xs text-[#54656F] max-w-xs mx-auto leading-relaxed">
                {tr(
                  'আপনার অর্ডারটি “আমার অর্ডার” তালিকায় যোগ হয়েছে। দোকানদার দেখে বিল ঠিক করে গ্রহণ করবেন এবং রাইডার পাঠাবেন।',
                  'Your order is now in "My Orders". The shop will confirm the bill, accept it, and assign a rider.'
                )}
              </p>
              <div className="flex flex-col sm:flex-row gap-2 justify-center pt-1">
                {onGoToOrders && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToOrders();
                    }}
                    className="min-h-[46px] px-6 rounded-2xl bg-[#075E54] text-white font-bold text-sm flex items-center justify-center gap-1.5"
                  >
                    <ClipboardList className="w-4 h-4" />
                    {tr('আমার অর্ডার দেখুন', 'View My Orders')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[46px] px-6 rounded-2xl bg-slate-100 text-[#111B21] font-bold text-sm"
                >
                  {tr('ঠিক আছে', 'Done')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* 1. Text list + optional dictation */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-sm font-bold text-[#111B21]">
                    {tr('বাজারের লিস্ট লিখুন', 'Write your list')}
                  </label>
                  {speechSupported && (
                    <button
                      type="button"
                      onClick={handleToggleSpeechToText}
                      className={`min-h-[32px] px-2.5 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-colors ${
                        listening
                          ? 'bg-red-600 text-white animate-pulse'
                          : 'bg-[#E8F5E9] text-[#075E54]'
                      }`}
                    >
                      {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      {listening
                        ? tr('শুনছি... (থামান)', 'Listening...')
                        : tr('মুখে বলে লিখুন', 'Dictate text')}
                    </button>
                  )}
                </div>
                <textarea
                  rows={4}
                  value={listText}
                  onChange={(e) => setListText(e.target.value)}
                  placeholder={tr(
                    'যেমন:\n• আলু ২ কেজি\n• পেঁয়াজ ১ কেজি\n• রুই মাছ ১.৫ কেজি (কেটে দিন)\n• কাঁচামরিচ ২৫০ গ্রাম',
                    'e.g.\n• Potatoes 2 kg\n• Onions 1 kg\n• Rohu fish 1.5 kg (cleaned)'
                  )}
                  className="w-full p-3.5 rounded-2xl border border-slate-300 text-sm focus:border-[#128C7E]"
                />
              </div>

              {/* 2. Upgraded Live Voice Recording + Native Audio File Fallback */}
              <div className="rounded-2xl border border-[#075E54]/20 bg-[#F4FBF6] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#075E54] flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 shrink-0" />
                    {tr('ভয়েস রেকর্ড করে পাঠান', 'Send a Voice Note')}
                  </p>
                  <span className="text-[10.5px] font-semibold text-[#54656F] tabular-nums">
                    {tr(`সর্বোচ্চ ${num(MAX_VOICE_SECONDS)} সে.`, `Max ${MAX_VOICE_SECONDS}s`)}
                  </span>
                </div>

                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={(e) => void handleAudioFileChange(e)}
                  className="hidden"
                />

                {recording ? (
                  <div className="bg-red-50 border border-red-200 rounded-xl px-3.5 py-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-red-700 font-bold text-xs">
                        <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-ping" />
                        <span>
                          {tr('রেকর্ড হচ্ছে...', 'Recording...')} {formatTimer(recordSeconds)} / {formatTimer(MAX_VOICE_SECONDS)}
                        </span>
                      </div>
                      <div className="flex items-end gap-0.5 h-5" aria-hidden="true">
                        {meterLevels.map((h, i) => (
                          <span
                            key={i}
                            style={{ height: `${h}%` }}
                            className="w-1 rounded-full bg-red-500 transition-[height] duration-75"
                          />
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleStopVoiceRecord}
                      className="w-full min-h-[40px] px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <Square className="w-3.5 h-3.5 fill-white" />
                      {tr('রেকর্ডিং থামিয়ে সেভ করুন', 'Stop & Save Voice')}
                    </button>
                  </div>
                ) : voiceDataUrl ? (
                  <div className="space-y-2">
                    <VoiceNotePlayer src={voiceDataUrl} />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => void handleStartVoiceRecord()}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-[#075E54] text-[11px] font-bold flex items-center gap-1"
                      >
                        <Mic className="w-3 h-3" />
                        {tr('আবার রেকর্ড করুন', 'Re-record')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setVoiceDataUrl('')}
                        className="px-3 py-1.5 rounded-lg bg-red-50 text-red-600 text-[11px] font-bold flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        {tr('মুছুন', 'Delete')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={() => void handleStartVoiceRecord()}
                      className="flex-1 min-h-[44px] rounded-xl bg-[#075E54] hover:bg-[#064e46] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-xs"
                    >
                      <Mic className="w-4 h-4" />
                      {tr('ভয়েস রেকর্ড শুরু করুন', 'Start Voice Recording')}
                    </button>
                    <button
                      type="button"
                      onClick={() => audioInputRef.current?.click()}
                      className="sm:w-auto px-3.5 min-h-[44px] rounded-xl bg-white border border-[#128C7E]/35 text-[#075E54] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#E8F5E9]"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {tr('অডিও ফাইল দিন', 'Attach Audio')}
                    </button>
                  </div>
                )}

                {voiceError && (
                  <p className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 leading-relaxed">
                    {voiceError}
                  </p>
                )}

                <p className="text-[10.5px] text-[#54656F] leading-relaxed">
                  {tr(
                    'কিভাবে কাজ করে: বাটনে চাপ দিয়ে আপনার বাজারের তালিকা বলুন → থামিয়ে প্লে করে শুনে নিন → পাঠান। অ্যাডমিন প্যানেলে কুইক লিস্ট অর্ডারের নিচেই সরাসরি প্লে বাটন পাবেন।',
                    'How it works: tap to record → stop & preview → send. Admin gets a direct play button right inside Quick List Orders.'
                  )}
                </p>
              </div>

              {/* 3. Photo attach */}
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />
                {imageDataUrl ? (
                  <div className="relative rounded-2xl overflow-hidden border border-slate-200">
                    <img src={imageDataUrl} alt="list" className="w-full max-h-48 object-cover" />
                    <button
                      type="button"
                      onClick={() => setImageDataUrl('')}
                      className="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/70 text-white flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[50px] rounded-2xl border-2 border-dashed border-[#128C7E]/45 bg-[#F4FBF6] text-[#075E54] text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#E8F5E9]"
                  >
                    <Camera className="w-5 h-5" />
                    {tr('খাতার লিস্টের ছবি তুলুন বা আপলোড করুন', 'Take / Upload List Photo')}
                  </button>
                )}
              </div>

              {/* 4. Mobile & Time */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#111B21]">
                    {tr('মোবাইল নম্বর *', 'Mobile Number *')}
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="017xxxxxxxx"
                    className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#111B21]">
                    {tr('কখন লাগবে?', 'Preferred time')}
                  </label>
                  <input
                    type="text"
                    value={preferredTime}
                    onChange={(e) => setPreferredTime(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              {/* 5. Delivery Address with GPS + Map Pin + Manual Input */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#111B21]">
                    {tr('ডেলিভারি ঠিকানা (GPS বা হাতে লিখুন)', 'Delivery Address (GPS or manual)')}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleUseGps}
                      disabled={locatingGps}
                      className="min-h-[32px] px-2.5 rounded-xl bg-[#075E54] text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-60"
                    >
                      <LocateFixed className={`w-3.5 h-3.5 ${locatingGps ? 'animate-spin' : ''}`} />
                      {locatingGps
                        ? tr('GPS খুঁজছি...', 'Locating...')
                        : tr('GPS চালু করুন', 'Use GPS')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowMapPicker((v) => !v)}
                      className="min-h-[32px] px-2.5 rounded-xl bg-[#E8F5E9] text-[#075E54] text-[11px] font-bold flex items-center gap-1"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      {showMapPicker ? tr('ম্যাপ বন্ধ', 'Hide Map') : tr('ম্যাপ', 'Map')}
                    </button>
                  </div>
                </div>

                {addresses.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                    {addresses.map((addr) => (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => {
                          setAddressText(addr.addressText);
                          if (addr.lat && addr.lng) {
                            setLat(addr.lat);
                            setLng(addr.lng);
                          }
                          setGpsStatus('');
                        }}
                        className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-[#E8F5E9] text-[#111B21] text-[11px] font-semibold whitespace-nowrap shrink-0"
                      >
                        {addr.label || tr('সেভড ঠিকানা', 'Saved')}
                      </button>
                    ))}
                  </div>
                )}

                <input
                  type="text"
                  value={addressText}
                  onChange={(e) => setAddressText(e.target.value)}
                  placeholder={tr('বাসা, রোড, এলাকা ম্যানুয়ালি লিখুন...', 'Type House, Road, Area manually...')}
                  className="w-full min-h-[44px] px-3.5 rounded-2xl border border-slate-300 text-sm focus:border-[#128C7E]"
                />

                {gpsStatus && (
                  <p className="text-[11px] font-medium text-[#075E54] bg-[#E8F5E9]/70 rounded-xl px-3 py-1.5">
                    {gpsStatus}
                  </p>
                )}

                {lat !== null && lng !== null && (
                  <p className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1 tabular-nums">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    {tr('GPS পিন যুক্ত হয়েছে:', 'GPS pin attached:')} {lat.toFixed(5)}, {lng.toFixed(5)}
                  </p>
                )}

                {showMapPicker && (
                  <div className="rounded-2xl overflow-hidden border border-slate-200">
                    <LocationMap
                      lat={lat ?? DEFAULT_LAT}
                      lng={lng ?? DEFAULT_LNG}
                      heightClass="h-48"
                      enableSearch
                      onLocationChange={(newLat, newLng, suggested) => {
                        setLat(newLat);
                        setLng(newLng);
                        if (suggested) setAddressText(suggested);
                      }}
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {onAddToCart && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleAddToCartClick}
                    className="w-full min-h-[50px] rounded-2xl bg-[#E8F5E9] hover:bg-[#DCF8C6] border border-[#075E54]/25 text-[#075E54] font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    {tr('কার্টে যোগ করুন', 'Add to Cart')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                  className={`w-full min-h-[50px] rounded-2xl bg-[#075E54] hover:bg-[#064e46] text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 disabled:opacity-60 ${
                    !onAddToCart ? 'sm:col-span-2' : ''
                  }`}
                >
                  <Send className="w-4 h-4" />
                  {submitting ? tr('অর্ডার যাচ্ছে...', 'Ordering...') : tr('সরাসরি অর্ডার দিন', 'Place Order Now')}
                </button>
              </div>

              {history.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-bold text-[#54656F]">
                    {tr('আগের পাঠানো লিস্টসমূহ', 'Previously sent lists')}
                  </p>
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {history.map((h) => (
                      <div key={h.id} className="p-3 rounded-2xl bg-[#F6F8F7] text-xs space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#111B21]">{time(h.createdAt)}</span>
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            {h.status === 'pending'
                              ? tr('অপেক্ষমাণ', 'Pending')
                              : h.status === 'reviewed'
                              ? tr('দেখা হয়েছে', 'Reviewed')
                              : h.status === 'confirmed'
                              ? tr('কনফার্ম', 'Confirmed')
                              : tr('বাতিল', 'Cancelled')}
                          </span>
                        </div>
                        {h.listText && <p className="text-[#54656F] line-clamp-2">{h.listText}</p>}
                        {h.voiceDataUrl && <VoiceNotePlayer src={h.voiceDataUrl} compact />}
                        {h.adminNote && (
                          <p className="text-[#075E54] font-semibold">
                            {tr('দোকানের উত্তর:', 'Shop reply:')} {h.adminNote}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
