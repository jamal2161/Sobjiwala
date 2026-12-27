import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  ShieldCheck,
  Volume1,
  Volume2,
} from 'lucide-react';
import { isMissingColumnError, supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';
import { useLanguage } from './LanguageContext';
import {
  MicPermissionModal,
  type MicPermissionState,
} from '../components/MicPermissionModal';

export interface StartOrderCallInput {
  orderId: string;
  orderNumber: string;
  counterpartName: string;
  counterpartRole: 'customer' | 'rider';
}

type CallPhase = 'idle' | 'preparing' | 'outgoing' | 'incoming' | 'connecting' | 'connected';

interface ActiveCallMeta {
  callId: string;
  orderId: string;
  orderNumber: string;
  peerId: string;
  peerName: string;
  peerRole: 'customer' | 'rider';
}

interface OrderCallContextValue {
  phase: CallPhase;
  startOrderCall: (input: StartOrderCallInput) => Promise<void>;
}

const OrderCallContext = createContext<OrderCallContextValue | null>(null);

export function useOrderCall(): OrderCallContextValue | null {
  return useContext(OrderCallContext);
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

const RING_TIMEOUT_MS = 40_000;
const MAX_CLOCK_SKEW_MS = 10 * 60 * 1000; // 10 minutes tolerance for mobile clocks

interface OrderCallProviderProps {
  role: 'customer' | 'rider';
  onToast?: (text: string, tone?: 'success' | 'error' | 'info') => void;
  children: React.ReactNode;
}

function formatCallDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

type AudioWithSinkId = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

export const OrderCallProvider: React.FC<OrderCallProviderProps> = ({
  role,
  onToast,
  children,
}) => {
  const { firebaseUser, profile } = useAuth();
  const { tr } = useLanguage();
  const uid = firebaseUser?.id;

  const [phase, setPhase] = useState<CallPhase>('idle');
  const [callMeta, setCallMeta] = useState<ActiveCallMeta | null>(null);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [durationSec, setDurationSec] = useState(0);
  const [micModal, setMicModal] = useState<{
    state: MicPermissionState;
    reason: 'outgoing' | 'incoming';
  } | null>(null);
  const [showMicBanner, setShowMicBanner] = useState(false);
  const pendingCallRetryRef = useRef<StartOrderCallInput | null>(null);

  const phaseRef = useRef<CallPhase>('idle');
  const callMetaRef = useRef<ActiveCallMeta | null>(null);
  const speakerOnRef = useRef(true);
  const onToastRef = useRef(onToast);
  const trRef = useRef(tr);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteGainCtxRef = useRef<AudioContext | null>(null);
  const remoteGainNodeRef = useRef<GainNode | null>(null);
  const callChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const callTopicRef = useRef<string | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const inviteIntervalRef = useRef<number | null>(null);
  const readyIntervalRef = useRef<number | null>(null);
  const offerRetryIntervalRef = useRef<number | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const durationTimerRef = useRef<number | null>(null);
  const ringtoneTimerRef = useRef<number | null>(null);
  const notifPulseTimerRef = useRef<number | null>(null);
  const activeNotifCallIdRef = useRef<string | null>(null);
  const ringAudioCtxRef = useRef<AudioContext | null>(null);
  const offerSentRef = useRef(false);
  const seenCallIdsRef = useRef<Set<string>>(new Set());
  const loggedMissedCallIdsRef = useRef<Set<string>>(new Set());
  const activeAttemptRef = useRef(0);
  const [inboxTick, setInboxTick] = useState(0);

  onToastRef.current = onToast;
  trRef.current = tr;
  speakerOnRef.current = speakerOn;

  const setPhaseSync = useCallback((next: CallPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const setCallMetaSync = useCallback((next: ActiveCallMeta | null) => {
    callMetaRef.current = next;
    setCallMeta(next);
  }, []);

  /** Persist a missed-call entry inside the order chat (once per callId) */
  const logMissedCallToChat = useCallback(
    async (orderId: string, callId: string) => {
      if (!uid || !orderId || !callId) return;
      if (loggedMissedCallIdsRef.current.has(callId)) return;
      loggedMissedCallIdsRef.current.add(callId);

      const senderLabel = role === 'rider' ? 'রাইডার' : 'কাস্টমার';
      const senderName = (profile?.name || senderLabel).trim().slice(0, 100);
      const messageText =
        role === 'rider'
          ? '📞 রাইডার কল দিয়েছিল (মিসড কল)'
          : '📞 কাস্টমার কল দিয়েছিল (মিসড কল)';

      const { error } = await supabase.from('order_messages').insert({
        order_id: orderId,
        sender_id: uid,
        sender_role: role,
        sender_name: senderName,
        message: messageText,
        message_type: 'missed_call',
      });

      if (error && isMissingColumnError(error)) {
        // Fallback before read-receipts migration adds message_type column
        await supabase.from('order_messages').insert({
          order_id: orderId,
          sender_id: uid,
          sender_role: role,
          sender_name: senderName,
          message: messageText,
        });
      }
    },
    [profile?.name, role, uid]
  );

  const logMissedCallRef = useRef(logMissedCallToChat);
  logMissedCallRef.current = logMissedCallToChat;

  const closeCallNotification = useCallback((callId?: string | null) => {
    if (notifPulseTimerRef.current !== null) {
      window.clearInterval(notifPulseTimerRef.current);
      notifPulseTimerRef.current = null;
    }
    const targetId = callId || activeNotifCallIdRef.current;
    if (activeNotifCallIdRef.current && (!callId || activeNotifCallIdRef.current === callId)) {
      activeNotifCallIdRef.current = null;
    }
    if (!targetId || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.getNotifications({ tag: `sobjiwala-call-${targetId}` }))
      .then((list) => {
        list.forEach((n) => n.close());
      })
      .catch(() => undefined);
  }, []);

  const showIncomingCallNotification = useCallback(
    (meta: { callId: string; orderNumber: string; displayName: string }) => {
      if (
        typeof window === 'undefined' ||
        !('Notification' in window) ||
        Notification.permission !== 'granted'
      ) {
        return;
      }
      const t = trRef.current;
      const notifTitle = t(
        `ইনকামিং অ্যাপ কল: ${meta.displayName}`,
        `Incoming App Call: ${meta.displayName}`
      );
      const notifBody = t(
        `অর্ডার ${meta.orderNumber || ''} — রিসিভ করতে ট্যাপ করুন।`,
        `Order ${meta.orderNumber || ''} — tap to answer.`
      );
      const tag = `sobjiwala-call-${meta.callId}`;
      const notifOptions: NotificationOptions & {
        vibrate?: number[];
        renotify?: boolean;
        silent?: boolean;
        actions?: Array<{ action: string; title: string }>;
      } = {
        body: notifBody,
        tag,
        requireInteraction: true,
        renotify: true,
        // Use the phone's own native OS notification/ringtone sound (never silenced)
        silent: false,
        icon: role === 'rider' ? '/rider-192x192.png' : '/pwa-192x192.png',
        badge: role === 'rider' ? '/rider-192x192.png' : '/pwa-192x192.png',
        vibrate: [500, 200, 500, 200, 500, 200, 500],
        actions: [
          { action: 'answer', title: t('রিসিভ করুন', 'Answer') },
          { action: 'decline', title: t('কেটে দিন', 'Decline') },
        ],
        data: {
          url: role === 'rider' ? '/rider' : '/',
          callId: meta.callId,
          type: 'incoming_call',
        },
      };

      activeNotifCallIdRef.current = meta.callId;

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then((reg) => reg.showNotification(notifTitle, notifOptions))
          .catch(() => {
            try {
              new Notification(notifTitle, { body: notifBody, tag, silent: false });
            } catch {
              // ignore
            }
          });
      } else {
        try {
          new Notification(notifTitle, { body: notifBody, tag, silent: false });
        } catch {
          // ignore
        }
      }
    },
    [role]
  );

  const stopRingtone = useCallback(() => {
    if (ringtoneTimerRef.current !== null) {
      window.clearInterval(ringtoneTimerRef.current);
      ringtoneTimerRef.current = null;
    }
    if (notifPulseTimerRef.current !== null) {
      window.clearInterval(notifPulseTimerRef.current);
      notifPulseTimerRef.current = null;
    }
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(0);
      }
    } catch {
      // ignore
    }
    if (ringAudioCtxRef.current) {
      ringAudioCtxRef.current.close().catch(() => undefined);
      ringAudioCtxRef.current = null;
    }
  }, []);

  const startRingtone = useCallback(
    (kind: 'incoming' | 'outgoing') => {
      stopRingtone();
      const playBurst = () => {
        // When minimized and OS notification permission is granted, let the phone's own
        // system notification/ringtone sound play cleanly without a competing Web Audio beep.
        if (
          kind === 'incoming' &&
          typeof document !== 'undefined' &&
          document.visibilityState !== 'visible' &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          return;
        }
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AudioCtx) return;
          if (!ringAudioCtxRef.current || ringAudioCtxRef.current.state === 'closed') {
            ringAudioCtxRef.current = new AudioCtx();
          }
          const ctx = ringAudioCtxRef.current;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => undefined);
          }
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = kind === 'incoming' ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(kind === 'incoming' ? 740 : 440, now);
          if (kind === 'incoming') {
            osc.frequency.setValueAtTime(980, now + 0.16);
          }
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(kind === 'incoming' ? 0.2 : 0.08, now + 0.03);
          gain.gain.exponentialRampToValueAtTime(
            0.0001,
            now + (kind === 'incoming' ? 0.48 : 0.55)
          );
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.62);

          if (
            kind === 'incoming' &&
            typeof navigator !== 'undefined' &&
            typeof navigator.vibrate === 'function'
          ) {
            navigator.vibrate([300, 150, 300]);
          }
        } catch {
          // Ignore autoplay restrictions
        }
      };

      playBurst();
      ringtoneTimerRef.current = window.setInterval(playBurst, kind === 'incoming' ? 1800 : 2800);
    },
    [stopRingtone]
  );

  const teardownRemoteGain = useCallback(() => {
    remoteGainNodeRef.current = null;
    if (remoteGainCtxRef.current) {
      remoteGainCtxRef.current.close().catch(() => undefined);
      remoteGainCtxRef.current = null;
    }
  }, []);

  /** Route remote audio volume/sink according to Loudspeaker ON/OFF toggle */
  const applySpeakerOutput = useCallback(async (enableSpeaker: boolean) => {
    const audioEl = remoteAudioRef.current as AudioWithSinkId | null;
    if (audioEl) {
      audioEl.muted = false;
      audioEl.volume = enableSpeaker ? 1.0 : 0.5;
      if (typeof audioEl.setSinkId === 'function' && navigator.mediaDevices?.enumerateDevices) {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const outputs = devices.filter((d) => d.kind === 'audiooutput');
          if (outputs.length > 0) {
            const preferred = enableSpeaker
              ? outputs.find((d) => /speaker|loud|default/i.test(d.label)) ?? outputs[0]
              : outputs.find((d) => /earpiece|handset|receiver|phone/i.test(d.label)) ??
                outputs.find((d) => d.deviceId === 'communications') ??
                null;
            if (preferred?.deviceId) {
              await audioEl.setSinkId(preferred.deviceId).catch(() => undefined);
            }
          }
        } catch {
          // Ignore unsupported sinkId switching
        }
      }
      if (audioEl.srcObject) {
        void audioEl.play().catch(() => undefined);
      }
    }

    if (remoteGainNodeRef.current && remoteGainCtxRef.current) {
      try {
        if (remoteGainCtxRef.current.state === 'suspended') {
          void remoteGainCtxRef.current.resume().catch(() => undefined);
        }
        // Boost cleanly on loudspeaker ON, soften cleanly on normal/earpiece mode
        const targetGain = enableSpeaker ? 1.85 : 0.55;
        remoteGainNodeRef.current.gain.setTargetAtTime(
          targetGain,
          remoteGainCtxRef.current.currentTime,
          0.04
        );
      } catch {
        // ignore
      }
    }
  }, []);

  /** Attach incoming remote MediaStream to both <audio> element & optional Web Audio boost */
  const attachRemoteStream = useCallback(
    (stream: MediaStream) => {
      remoteStreamRef.current = stream;
      const audioEl = remoteAudioRef.current;
      if (audioEl) {
        audioEl.srcObject = stream;
        audioEl.muted = false;
        audioEl.volume = speakerOnRef.current ? 1.0 : 0.5;
        void audioEl.play().catch(() => undefined);
      }

      // Attach gentle Web Audio gain/compressor for true loudspeaker volume boost
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          teardownRemoteGain();
          const ctx = new AudioCtx();
          const src = ctx.createMediaStreamSource(stream);
          const compressor = ctx.createDynamicsCompressor();
          compressor.threshold.setValueAtTime(-16, ctx.currentTime);
          compressor.knee.setValueAtTime(18, ctx.currentTime);
          compressor.ratio.setValueAtTime(4, ctx.currentTime);
          const gain = ctx.createGain();
          gain.gain.setValueAtTime(speakerOnRef.current ? 1.85 : 0.55, ctx.currentTime);
          src.connect(compressor);
          compressor.connect(gain);
          gain.connect(ctx.destination);
          // Mute raw <audio> only after Web Audio graph starts running so audio never doubles or silences
          void ctx
            .resume()
            .then(() => {
              if (remoteAudioRef.current && remoteGainCtxRef.current === ctx && ctx.state === 'running') {
                remoteAudioRef.current.muted = true;
              }
            })
            .catch(() => {
              // Keep <audio> playing normally if Web Audio resume is blocked
            });
          remoteGainCtxRef.current = ctx;
          remoteGainNodeRef.current = gain;
        }
      } catch {
        // Keep raw <audio> playback active
      }

      void applySpeakerOutput(speakerOnRef.current);
    },
    [applySpeakerOutput, teardownRemoteGain]
  );

  const cleanupCall = useCallback(
    (toastText?: string, tone: 'success' | 'error' | 'info' = 'info') => {
      activeAttemptRef.current += 1;
      stopRingtone();
      closeCallNotification(callMetaRef.current?.callId);
      teardownRemoteGain();
      if (inviteIntervalRef.current !== null) {
        window.clearInterval(inviteIntervalRef.current);
        inviteIntervalRef.current = null;
      }
      if (readyIntervalRef.current !== null) {
        window.clearInterval(readyIntervalRef.current);
        readyIntervalRef.current = null;
      }
      if (offerRetryIntervalRef.current !== null) {
        window.clearInterval(offerRetryIntervalRef.current);
        offerRetryIntervalRef.current = null;
      }
      if (ringTimeoutRef.current !== null) {
        window.clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = null;
      }
      if (durationTimerRef.current !== null) {
        window.clearInterval(durationTimerRef.current);
        durationTimerRef.current = null;
      }
      if (pcRef.current) {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
        pcRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      remoteStreamRef.current = null;
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = null;
        remoteAudioRef.current.muted = false;
      }
      if (callChannelRef.current) {
        supabase.removeChannel(callChannelRef.current);
        callChannelRef.current = null;
      }
      callTopicRef.current = null;
      pendingIceRef.current = [];
      offerSentRef.current = false;
      setMuted(false);
      setSpeakerOn(true);
      speakerOnRef.current = true;
      setDurationSec(0);
      setCallMetaSync(null);
      setPhaseSync('idle');
      if (toastText) onToastRef.current?.(toastText, tone);
    },
    [closeCallNotification, setCallMetaSync, setPhaseSync, stopRingtone, teardownRemoteGain]
  );

  const startDurationTimer = useCallback(() => {
    if (durationTimerRef.current !== null) return;
    setDurationSec(0);
    durationTimerRef.current = window.setInterval(() => {
      setDurationSec((s) => s + 1);
    }, 1000);
  }, []);

  /**
   * Reliable Broadcast helper:
   * - Reuses an already-joined WebSocket channel when sending on the active call channel.
   * - Uses a short-lived temporary channel (always removed in `finally`) for REST broadcast
   *   to a peer's inbox (`httpSend` first, legacy `send()` REST fallback for older servers).
   * - Never removes the user's own active `call-inbox-${uid}` or `callChannelRef.current`.
   */
  const sendBroadcastReliable = useCallback(
    async (topic: string, event: string, payload: Record<string, unknown>) => {
      // Never touch our own active inbox channel
      if (uid && topic === `call-inbox-${uid}`) return false;

      const existing =
        typeof supabase.getChannels === 'function'
          ? supabase.getChannels().find((c) => c.topic === `realtime:${topic}`)
          : undefined;

      // If this exact channel is already joined via WebSocket, send immediately over WS
      if (existing && (existing as unknown as { state?: string }).state === 'joined') {
        try {
          const wsRes = await existing.send({ type: 'broadcast', event, payload });
          if (wsRes === 'ok') return true;
        } catch {
          // Fall through to REST below
        }
      }

      const temp =
        existing ??
        supabase.channel(topic, {
          config: { broadcast: { self: false, ack: true } },
        });
      const shouldRemove = !existing;

      try {
        if (typeof temp.httpSend === 'function') {
          try {
            const res = await temp.httpSend(event, payload, { timeout: 6000 });
            if (res.success) return true;
          } catch {
            // Fall through to legacy REST batch endpoint below
          }
        }

        // Legacy REST batch broadcast works on all Supabase Realtime versions when unsubscribed
        if ((temp as unknown as { state?: string }).state !== 'joined') {
          const restRes = await temp.send({ type: 'broadcast', event, payload });
          if (restRes === 'ok') return true;
        }
        return false;
      } catch {
        return false;
      } finally {
        if (shouldRemove) {
          void supabase.removeChannel(temp);
        }
      }
    },
    [uid]
  );

  const sendSignalToInbox = useCallback(
    async (recipientUid: string, event: string, payload: Record<string, unknown>) => {
      if (!recipientUid || recipientUid === uid) return false;
      return sendBroadcastReliable(`call-inbox-${recipientUid}`, event, payload);
    },
    [sendBroadcastReliable, uid]
  );

  const sendCallEvent = useCallback(
    async (event: string, payload: Record<string, unknown>) => {
      const ch = callChannelRef.current;
      const topic = callTopicRef.current;
      if (ch && (ch as unknown as { state?: string }).state === 'joined') {
        try {
          const wsRes = await ch.send({ type: 'broadcast', event, payload });
          if (wsRes === 'ok') return;
        } catch {
          // fall back to REST below
        }
      }
      if (ch && typeof ch.httpSend === 'function') {
        try {
          const res = await ch.httpSend(event, payload, { timeout: 5000 });
          if (res.success) return;
        } catch {
          // fall back below
        }
      }
      if (topic) {
        void sendBroadcastReliable(topic, event, payload);
      }
    },
    [sendBroadcastReliable]
  );

  const ensurePeerConnection = useCallback(() => {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        void sendCallEvent('ice_candidate', { candidate: event.candidate.toJSON() });
      }
    };

    pc.ontrack = (event) => {
      const stream = event.streams?.[0] ?? new MediaStream([event.track]);
      attachRemoteStream(stream);
    };

    const markConnected = () => {
      stopRingtone();
      if (ringTimeoutRef.current !== null) {
        window.clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = null;
      }
      if (offerRetryIntervalRef.current !== null) {
        window.clearInterval(offerRetryIntervalRef.current);
        offerRetryIntervalRef.current = null;
      }
      if (phaseRef.current !== 'connected') {
        setPhaseSync('connected');
        startDurationTimer();
      }
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'connected') {
        markConnected();
      } else if (st === 'failed') {
        cleanupCall(
          trRef.current(
            'নেটওয়ার্কের কারণে কল সংযোগ হয়নি। অনুগ্রহ করে অর্ডার চ্যাট বা ফোনে কল করুন।',
            'Could not connect voice call over this network. Please use Order Chat or phone call.'
          ),
          'error'
        );
      } else if (st === 'closed') {
        cleanupCall();
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        markConnected();
      }
    };

    pcRef.current = pc;
    return pc;
  }, [attachRemoteStream, cleanupCall, sendCallEvent, setPhaseSync, startDurationTimer, stopRingtone]);

  const joinCallChannel = useCallback(
    (orderId: string, callId: string, isCaller: boolean) => {
      if (callChannelRef.current) {
        supabase.removeChannel(callChannelRef.current);
        callChannelRef.current = null;
      }

      const topic = `order-call-${orderId}-${callId}`;
      callTopicRef.current = topic;

      const channel = supabase.channel(topic, {
        config: { broadcast: { self: false, ack: true } },
      });

      const sendOfferNow = async () => {
        if (!isCaller || phaseRef.current === 'idle') return;
        try {
          const pc = ensurePeerConnection();
          if (!pc.localDescription) {
            const offer = await pc.createOffer({ offerToReceiveAudio: true });
            await pc.setLocalDescription(offer);
          }
          if (pc.localDescription) {
            await sendCallEvent('offer', { sdp: pc.localDescription.toJSON() });
          }
        } catch {
          cleanupCall(trRef.current('কল শুরু করা যায়নি। আবার চেষ্টা করুন।', 'Could not start voice call.'), 'error');
        }
      };

      channel
        .on('broadcast', { event: 'call_ready' }, async () => {
          if (!isCaller || phaseRef.current === 'idle') return;
          if (!offerSentRef.current) {
            offerSentRef.current = true;
            stopRingtone();
            if (inviteIntervalRef.current !== null) {
              window.clearInterval(inviteIntervalRef.current);
              inviteIntervalRef.current = null;
            }
            setPhaseSync('connecting');
            await sendOfferNow();
            // Retry offer cleanly every 1.6s until answer arrives
            if (offerRetryIntervalRef.current !== null) {
              window.clearInterval(offerRetryIntervalRef.current);
            }
            offerRetryIntervalRef.current = window.setInterval(() => {
              if (
                phaseRef.current !== 'connecting' ||
                pcRef.current?.remoteDescription
              ) {
                if (offerRetryIntervalRef.current !== null) {
                  window.clearInterval(offerRetryIntervalRef.current);
                  offerRetryIntervalRef.current = null;
                }
                return;
              }
              void sendOfferNow();
            }, 1600);
          } else if (pcRef.current && !pcRef.current.remoteDescription && pcRef.current.localDescription) {
            void sendCallEvent('offer', { sdp: pcRef.current.localDescription.toJSON() });
          }
        })
        .on('broadcast', { event: 'offer' }, async ({ payload }) => {
          if (isCaller || !payload?.sdp || phaseRef.current === 'idle') return;
          if (readyIntervalRef.current !== null) {
            window.clearInterval(readyIntervalRef.current);
            readyIntervalRef.current = null;
          }
          try {
            const pc = ensurePeerConnection();
            if (!pc.remoteDescription) {
              await pc.setRemoteDescription(
                new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
              );
              for (const c of pendingIceRef.current) {
                await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
              }
              pendingIceRef.current = [];
            }
            if (!pc.localDescription) {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
            }
            if (pc.localDescription) {
              await sendCallEvent('answer', { sdp: pc.localDescription.toJSON() });
            }
          } catch {
            cleanupCall(trRef.current('কল রিসিভ করতে সমস্যা হয়েছে।', 'Could not answer the call.'), 'error');
          }
        })
        .on('broadcast', { event: 'answer' }, async ({ payload }) => {
          if (!isCaller || !payload?.sdp || !pcRef.current) return;
          if (offerRetryIntervalRef.current !== null) {
            window.clearInterval(offerRetryIntervalRef.current);
            offerRetryIntervalRef.current = null;
          }
          try {
            if (!pcRef.current.remoteDescription) {
              await pcRef.current.setRemoteDescription(
                new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
              );
              for (const c of pendingIceRef.current) {
                await pcRef.current.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
              }
              pendingIceRef.current = [];
            }
          } catch {
            cleanupCall(trRef.current('কল সংযোগে সমস্যা হয়েছে।', 'Call connection failed.'), 'error');
          }
        })
        .on('broadcast', { event: 'ice_candidate' }, async ({ payload }) => {
          const candidate = payload?.candidate as RTCIceCandidateInit | undefined;
          if (!candidate) return;
          if (pcRef.current && pcRef.current.remoteDescription) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined);
          } else {
            pendingIceRef.current.push(candidate);
          }
        })
        .on('broadcast', { event: 'hangup' }, () => {
          cleanupCall(trRef.current('কল শেষ হয়েছে।', 'Call ended.'), 'info');
        })
        .on('broadcast', { event: 'decline' }, () => {
          const meta = callMetaRef.current;
          if (isCaller && meta && phaseRef.current === 'outgoing') {
            void logMissedCallRef.current(meta.orderId, meta.callId);
          }
          cleanupCall(trRef.current('অন্য পাশ থেকে কল কেটে দেওয়া হয়েছে।', 'Call was declined.'), 'info');
        })
        .on('broadcast', { event: 'busy' }, () => {
          const meta = callMetaRef.current;
          if (isCaller && meta && phaseRef.current === 'outgoing') {
            void logMissedCallRef.current(meta.orderId, meta.callId);
          }
          cleanupCall(trRef.current('অন্য পাশ এখন অন্য একটি কলে ব্যস্ত।', 'User is busy on another call.'), 'info');
        });

      callChannelRef.current = channel;
      return new Promise<ReturnType<typeof supabase.channel>>((resolve) => {
        const fallback = window.setTimeout(() => resolve(channel), 2500);
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            window.clearTimeout(fallback);
            resolve(channel);
          }
        });
      });
    },
    [cleanupCall, ensurePeerConnection, sendCallEvent, setPhaseSync, stopRingtone]
  );

  // Track active call state globally so PWA service-worker updates never reload mid-call
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as unknown as { __sobjiwalaInCall?: boolean };
    win.__sobjiwalaInCall = phase !== 'idle';
    return () => {
      win.__sobjiwalaInCall = false;
    };
  }, [phase]);

  // Re-establish incoming call inbox whenever device wakes up, returns from bfcache, or network reconnects
  useEffect(() => {
    const wakeReconnect = () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const rt = supabase.realtime as unknown as {
          isConnected?: () => boolean;
          connect?: () => void;
        };
        if (typeof rt?.isConnected === 'function' && !rt.isConnected()) {
          rt.connect?.();
        }
      } catch {
        // ignore
      }
      setInboxTick((t) => t + 1);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') wakeReconnect();
    };

    window.addEventListener('online', wakeReconnect);
    window.addEventListener('pageshow', wakeReconnect);
    window.addEventListener('focus', wakeReconnect);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', wakeReconnect);
      window.removeEventListener('pageshow', wakeReconnect);
      window.removeEventListener('focus', wakeReconnect);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Global per-user incoming call inbox listener (works across all tabs of Customer/Rider app)
  // NOTE: Intentionally depends ONLY on [uid, role, inboxTick] so parent re-renders never tear down the inbox.
  useEffect(() => {
    if (!uid) return;
    let disposed = false;
    let retryTimer: number | null = null;

    const inbox = supabase.channel(`call-inbox-${uid}`, {
      config: { broadcast: { self: false } },
    });

    inbox
      .on('broadcast', { event: 'call_invite' }, async ({ payload }) => {
        const callId = String(payload?.callId ?? '');
        const orderId = String(payload?.orderId ?? '');
        const callerId = String(payload?.callerId ?? '');
        const orderNumber = String(payload?.orderNumber ?? '');
        const callerName = String(payload?.callerName ?? '');
        const callerRole = payload?.callerRole === 'rider' ? 'rider' : 'customer';
        const sentAt = Number(payload?.sentAt ?? 0);

        if (!callId || !orderId || !callerId || callerId === uid) return;
        if (sentAt && Math.abs(Date.now() - sentAt) > MAX_CLOCK_SKEW_MS) return;

        // If already on the exact same callId, ignore duplicate heartbeat invite
        if (callMetaRef.current?.callId === callId) return;

        // If busy on another call, signal busy
        if (phaseRef.current !== 'idle') {
          if (!seenCallIdsRef.current.has(callId)) {
            seenCallIdsRef.current.add(callId);
            void sendSignalToInbox(callerId, 'busy', { callId, orderId });
          }
          return;
        }

        if (seenCallIdsRef.current.has(callId)) return;
        seenCallIdsRef.current.add(callId);

        // Strictly verify active assigned order ownership via RLS-protected Supabase SELECT.
        // In installed PWAs waking from sleep, JWT refresh may lag ~500ms, so retry once on error/empty.
        let { data: orderRow, error } = await supabase
          .from('orders')
          .select('id, order_number, user_id, rider_id, status')
          .eq('id', orderId)
          .maybeSingle();

        if (disposed) return;

        if (error || !orderRow) {
          await supabase.auth.getSession().catch(() => undefined);
          await new Promise((r) => window.setTimeout(r, 350));
          if (disposed) return;
          const retry = await supabase
            .from('orders')
            .select('id, order_number, user_id, rider_id, status')
            .eq('id', orderId)
            .maybeSingle();
          orderRow = retry.data;
          error = retry.error;
        }

        if (disposed) return;

        if (error || !orderRow || !orderRow.rider_id) {
          seenCallIdsRef.current.delete(callId);
          return;
        }
        if (orderRow.status !== 'accepted' && orderRow.status !== 'on_the_way') return;

        const isValidCustomerCaller =
          role === 'rider' && orderRow.rider_id === uid && orderRow.user_id === callerId;
        const isValidRiderCaller =
          role === 'customer' && orderRow.user_id === uid && orderRow.rider_id === callerId;

        if (!isValidCustomerCaller && !isValidRiderCaller) return;

        const t = trRef.current;
        const displayName =
          callerName ||
          (callerRole === 'rider' ? t('রাইডার', 'Rider') : t('কাস্টমার', 'Customer'));

        setCallMetaSync({
          callId,
          orderId,
          orderNumber: orderNumber || String(orderRow.order_number ?? ''),
          peerId: callerId,
          peerName: displayName,
          peerRole: callerRole,
        });
        setSpeakerOn(true);
        speakerOnRef.current = true;
        setPhaseSync('incoming');
        startRingtone('incoming');

        // When minimized/backgrounded, ring continuously using the phone's own native OS sound
        // via Service Worker notification (with Answer / Decline buttons and vibration).
        if (document.visibilityState !== 'visible') {
          const notifPayload = {
            callId,
            orderNumber: orderNumber || String(orderRow.order_number ?? ''),
            displayName,
          };
          showIncomingCallNotification(notifPayload);
          if (notifPulseTimerRef.current !== null) {
            window.clearInterval(notifPulseTimerRef.current);
          }
          notifPulseTimerRef.current = window.setInterval(() => {
            if (
              phaseRef.current !== 'incoming' ||
              callMetaRef.current?.callId !== callId ||
              document.visibilityState === 'visible'
            ) {
              if (notifPulseTimerRef.current !== null) {
                window.clearInterval(notifPulseTimerRef.current);
                notifPulseTimerRef.current = null;
              }
              return;
            }
            showIncomingCallNotification(notifPayload);
          }, 5000);
        }

        ringTimeoutRef.current = window.setTimeout(() => {
          cleanupCall(trRef.current('মিসড কল — সময় শেষ হয়েছে।', 'Missed call.'), 'info');
        }, RING_TIMEOUT_MS);
      })
      .on('broadcast', { event: 'call_cancel' }, ({ payload }) => {
        if (payload?.callId && callMetaRef.current?.callId === payload.callId) {
          cleanupCall(trRef.current('কলটি কেটে দেওয়া হয়েছে।', 'Caller ended the call.'), 'info');
        }
      })
      .on('broadcast', { event: 'busy' }, ({ payload }) => {
        if (payload?.callId && callMetaRef.current?.callId === payload.callId) {
          const meta = callMetaRef.current;
          if (phaseRef.current === 'outgoing' && meta) {
            void logMissedCallRef.current(meta.orderId, meta.callId);
          }
          cleanupCall(trRef.current('অন্য পাশ এখন অন্য একটি কলে ব্যস্ত।', 'User is busy on another call.'), 'info');
        }
      })
      .subscribe((status) => {
        if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !disposed) {
          if (retryTimer !== null) window.clearTimeout(retryTimer);
          retryTimer = window.setTimeout(() => {
            if (!disposed) setInboxTick((t) => t + 1);
          }, 3000);
        }
      });

    // Periodic health check for installed PWAs whose WebSocket silently drops after idle/sleep
    const healthTimer = window.setInterval(() => {
      if (disposed || document.visibilityState === 'hidden') return;
      const chState = (inbox as unknown as { state?: string }).state;
      const rt = supabase.realtime as unknown as {
        isConnected?: () => boolean;
        connect?: () => void;
      };
      const socketDown = typeof rt?.isConnected === 'function' && !rt.isConnected();
      if (socketDown || (chState && chState !== 'joined' && chState !== 'joining')) {
        if (socketDown) rt.connect?.();
        setInboxTick((t) => t + 1);
      }
    }, 20_000);

    return () => {
      disposed = true;
      window.clearInterval(healthTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      supabase.removeChannel(inbox);
    };
  }, [cleanupCall, inboxTick, role, sendSignalToInbox, setCallMetaSync, setPhaseSync, showIncomingCallNotification, startRingtone, uid]);

  const startOrderCall = useCallback(
    async (input: StartOrderCallInput) => {
      const t = trRef.current;
      if (!uid) {
        onToastRef.current?.(t('কল করতে আগে লগইন করুন।', 'Please sign in to place a call.'), 'error');
        return;
      }
      if (phaseRef.current !== 'idle') {
        onToastRef.current?.(t('আপনি এখনই একটি কলে আছেন।', 'You are already in a call.'), 'info');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        onToastRef.current?.(
          t(
            'এই ব্রাউজারে অ্যাপ কলিং সাপোর্ট করছে না — অনুগ্রহ করে অর্ডার চ্যাট বা ফোনে কল করুন।',
            'In-app voice calling is not supported on this browser.'
          ),
          'error'
        );
        return;
      }

      // Immediately pop up the full-screen Call UI so the user sees instant visual response!
      const attemptId = ++activeAttemptRef.current;
      const callId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      seenCallIdsRef.current.add(callId);
      offerSentRef.current = false;

      setCallMetaSync({
        callId,
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        peerId: '',
        peerName: input.counterpartName,
        peerRole: input.counterpartRole,
      });
      setMuted(false);
      setSpeakerOn(true);
      speakerOnRef.current = true;
      setPhaseSync('preparing');

      // Unlock remote audio element & AudioContext during user gesture for reliable mobile playback
      if (remoteAudioRef.current) {
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current.volume = 1.0;
      }
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          if (!ringAudioCtxRef.current || ringAudioCtxRef.current.state === 'closed') {
            ringAudioCtxRef.current = new AudioCtx();
          }
          if (ringAudioCtxRef.current.state === 'suspended') {
            void ringAudioCtxRef.current.resume().catch(() => undefined);
          }
        }
      } catch {
        // ignore
      }

      // Step 1: Request microphone permission immediately inside user gesture chain
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (attemptId !== activeAttemptRef.current) {
          stream.getTracks().forEach((trck) => trck.stop());
          return;
        }
        localStreamRef.current = stream;
        setShowMicBanner(false);
      } catch (err) {
        if (attemptId !== activeAttemptRef.current) return;
        const errName = (err as { name?: string } | null)?.name || '';
        const state: MicPermissionState =
          errName === 'NotAllowedError' || errName === 'PermissionDeniedError'
            ? 'denied'
            : 'prompt';
        pendingCallRetryRef.current = input;
        setShowMicBanner(true);
        setMicModal({ state, reason: 'outgoing' });
        cleanupCall();
        return;
      }

      // Step 2: Verify active assigned order ownership & derive peerId from DB
      // Retry once after session refresh in case a waking standalone PWA had a stale JWT
      let { data: orderRow, error } = await supabase
        .from('orders')
        .select('id, order_number, user_id, rider_id, status')
        .eq('id', input.orderId)
        .maybeSingle();

      if (attemptId !== activeAttemptRef.current) return;

      if (error || !orderRow) {
        await supabase.auth.getSession().catch(() => undefined);
        const retry = await supabase
          .from('orders')
          .select('id, order_number, user_id, rider_id, status')
          .eq('id', input.orderId)
          .maybeSingle();
        orderRow = retry.data;
        error = retry.error;
        if (attemptId !== activeAttemptRef.current) return;
      }

      if (error || !orderRow || !orderRow.rider_id) {
        cleanupCall(
          trRef.current(
            'এই অর্ডারে এখন কোনো রাইডার অ্যাসাইন নেই — কল করা যাবে না।',
            'No rider is assigned to this order.'
          ),
          'error'
        );
        return;
      }
      if (orderRow.status !== 'accepted' && orderRow.status !== 'on_the_way') {
        cleanupCall(
          trRef.current(
            'অর্ডার শেষ বা বাতিল হওয়ায় অ্যাপ কল বন্ধ আছে।',
            'In-app calling is closed for completed or cancelled orders.'
          ),
          'error'
        );
        return;
      }

      const recipientUid =
        role === 'rider' ? String(orderRow.user_id) : String(orderRow.rider_id);
      if (!recipientUid || recipientUid === uid) {
        cleanupCall(
          trRef.current('এই মুহূর্তে কল করা সম্ভব হচ্ছে না।', 'Cannot place call right now.'),
          'error'
        );
        return;
      }

      setCallMetaSync({
        callId,
        orderId: input.orderId,
        orderNumber: input.orderNumber || String(orderRow.order_number ?? ''),
        peerId: recipientUid,
        peerName: input.counterpartName,
        peerRole: input.counterpartRole,
      });
      setPhaseSync('outgoing');
      startRingtone('outgoing');

      await joinCallChannel(input.orderId, callId, true);
      if (attemptId !== activeAttemptRef.current) return;

      const sendInvite = () => {
        if (phaseRef.current !== 'outgoing') return;
        const currTr = trRef.current;
        void sendSignalToInbox(recipientUid, 'call_invite', {
          callId,
          orderId: input.orderId,
          orderNumber: input.orderNumber || String(orderRow.order_number ?? ''),
          callerId: uid,
          callerName:
            profile?.name ||
            (role === 'rider' ? currTr('রাইডার', 'Rider') : currTr('কাস্টমার', 'Customer')),
          callerRole: role,
          sentAt: Date.now(),
        });
      };

      sendInvite();
      inviteIntervalRef.current = window.setInterval(sendInvite, 2200);

      ringTimeoutRef.current = window.setTimeout(() => {
        if (phaseRef.current === 'outgoing') {
          void sendSignalToInbox(recipientUid, 'call_cancel', { callId, orderId: input.orderId });
          void logMissedCallRef.current(input.orderId, callId);
          cleanupCall(
            trRef.current(
              'কোনো সাড়া পাওয়া যায়নি — চ্যাট বক্সে মিসড কল হিসেবে জানানো হয়েছে।',
              'No answer — a missed call notice has been added to Order Chat.'
            ),
            'info'
          );
        }
      }, RING_TIMEOUT_MS);
    },
    [
      cleanupCall,
      joinCallChannel,
      profile?.name,
      role,
      sendSignalToInbox,
      setCallMetaSync,
      setPhaseSync,
      startRingtone,
      uid,
    ]
  );

  const acceptIncomingCall = async () => {
    const meta = callMetaRef.current;
    if (!meta || phaseRef.current !== 'incoming') return;
    stopRingtone();
    closeCallNotification(meta.callId);
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }

    setPhaseSync('connecting');

    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.volume = speakerOnRef.current ? 1.0 : 0.5;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localStreamRef.current = stream;
      setShowMicBanner(false);
    } catch (err) {
      const errName = (err as { name?: string } | null)?.name || '';
      const state: MicPermissionState =
        errName === 'NotAllowedError' || errName === 'PermissionDeniedError'
          ? 'denied'
          : 'prompt';
      pendingCallRetryRef.current = null;
      setShowMicBanner(true);
      setMicModal({ state, reason: 'incoming' });
      cleanupCall();
      return;
    }

    await joinCallChannel(meta.orderId, meta.callId, false);
    const sendReady = () => {
      if (phaseRef.current !== 'connecting') return;
      void sendCallEvent('call_ready', { callId: meta.callId });
    };
    sendReady();
    readyIntervalRef.current = window.setInterval(sendReady, 1200);
    ringTimeoutRef.current = window.setTimeout(() => {
      if (phaseRef.current === 'connecting') {
        cleanupCall(trRef.current('সংযোগে সময় বেশি লাগছে — আবার চেষ্টা করুন।', 'Connection timed out.'), 'error');
      }
    }, 18_000);
  };

  const declineIncomingCall = () => {
    const meta = callMetaRef.current;
    if (meta) {
      void sendSignalToInbox(meta.peerId, 'busy', { callId: meta.callId, orderId: meta.orderId });
      void sendCallEvent('decline', { callId: meta.callId });
    }
    cleanupCall();
  };

  const hangupCall = () => {
    const meta = callMetaRef.current;
    if (meta) {
      if (phaseRef.current === 'outgoing' && meta.peerId) {
        void sendSignalToInbox(meta.peerId, 'call_cancel', {
          callId: meta.callId,
          orderId: meta.orderId,
        });
        void logMissedCallRef.current(meta.orderId, meta.callId);
      }
      if (callTopicRef.current) {
        void sendCallEvent('hangup', { callId: meta.callId });
      }
    }
    cleanupCall();
  };

  const toggleMute = () => {
    if (!localStreamRef.current) return;
    const next = !muted;
    localStreamRef.current.getAudioTracks().forEach((trck) => {
      trck.enabled = !next;
    });
    setMuted(next);
  };

  const toggleSpeaker = () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    speakerOnRef.current = next;
    void applySpeakerOutput(next);
  };

  const cleanupCallRef = useRef(cleanupCall);
  cleanupCallRef.current = cleanupCall;
  const acceptCallRef = useRef(acceptIncomingCall);
  acceptCallRef.current = acceptIncomingCall;
  const declineCallRef = useRef(declineIncomingCall);
  declineCallRef.current = declineIncomingCall;

  // Handle Answer / Decline taps coming from minimized Service Worker incoming-call notifications
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data as
        | { type?: string; action?: string; callId?: string }
        | null
        | undefined;
      if (!msg || msg.type !== 'SOBJIWALA_CALL_ACTION') return;
      if (msg.callId && callMetaRef.current?.callId && callMetaRef.current.callId !== msg.callId) {
        return;
      }
      if (msg.action === 'answer') {
        void acceptCallRef.current();
      } else if (msg.action === 'decline') {
        declineCallRef.current();
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, []);

  // Run cleanup ONLY when OrderCallProvider actually unmounts
  useEffect(() => {
    return () => {
      cleanupCallRef.current();
    };
  }, []);

  const handleMicGranted = useCallback(() => {
    setShowMicBanner(false);
    setMicModal(null);
    const retryInput = pendingCallRetryRef.current;
    pendingCallRetryRef.current = null;
    const t = trRef.current;
    if (retryInput) {
      onToastRef.current?.(
        t('মাইক্রোফোন চালু হয়েছে — এখন কল যাচ্ছে...', 'Microphone enabled — placing call...'),
        'success'
      );
      void startOrderCall(retryInput);
    } else {
      onToastRef.current?.(
        t(
          'মাইক্রোফোন চালু হয়েছে! এখন থেকে অ্যাপেই ফ্রি কল করতে ও ধরতে পারবেন।',
          'Microphone enabled! You can now make and answer free in-app calls.'
        ),
        'success'
      );
    }
  }, [startOrderCall]);

  return (
    <OrderCallContext.Provider value={{ phase, startOrderCall }}>
      {children}

      {/* Off-screen (NOT display:none) remote audio playback element for mobile Safari/Chrome reliability */}
      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        className="fixed w-0 h-0 opacity-0 pointer-events-none"
      />

      {/* Clickable Microphone Notification Banner */}
      {showMicBanner && !micModal && phase === 'idle' && typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[190] w-[calc(100%-2rem)] max-w-md animate-fade-in">
            <button
              type="button"
              onClick={() => setMicModal({ state: 'denied', reason: 'outgoing' })}
              className="w-full text-left flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white shadow-xl border border-amber-400/50 transition active:scale-[0.99]"
            >
              <MicOff className="w-5 h-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold leading-snug">
                  {tr('মাইক্রোফোন চালু করুন', 'Enable Microphone')}
                </p>
                <p className="text-[11px] text-white/90 leading-snug">
                  {tr(
                    'এখানে ট্যাপ করলে মাইক্রোফোন Allow করার নির্দেশনা / সেটিংস গাইড খুলবে →',
                    'Tap here to open the microphone permission prompt & settings guide →'
                  )}
                </p>
              </div>
            </button>
          </div>,
          document.body
        )}

      {/* Interactive Microphone Permission & Device Settings Guide Modal */}
      {micModal && (
        <MicPermissionModal
          initialState={micModal.state}
          reason={micModal.reason}
          onGranted={handleMicGranted}
          onClose={() => setMicModal(null)}
        />
      )}

      {/* Global Incoming / Outgoing / Active In-App Call Overlay (above splash/install/modals) */}
      {phase !== 'idle' &&
        callMeta &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 min-h-[100dvh] z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 pt-[max(env(safe-area-inset-top),1rem)] pb-[max(env(safe-area-inset-bottom),1rem)] animate-fade-in">
            <div
              role="dialog"
              aria-modal="true"
              aria-label={tr('অ্যাপ ভয়েস কল', 'In-app voice call')}
              className="w-full max-w-xs rounded-[2rem] bg-gradient-to-b from-[#075E54] via-[#064e46] to-[#04342e] text-white p-6 shadow-2xl border border-white/15 flex flex-col items-center text-center space-y-5"
            >
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold text-[#DCF8C6]">
                <ShieldCheck className="w-3.5 h-3.5" />
                {tr('ফ্রি অ্যাপ কল · অর্ডার', 'Free App Call · Order')} {callMeta.orderNumber}
              </span>

              <div className="relative flex items-center justify-center my-2">
                {(phase === 'incoming' || phase === 'outgoing' || phase === 'preparing') && (
                  <span className="absolute w-24 h-24 rounded-full bg-[#25D366]/30 animate-ping" />
                )}
                <div className="relative w-20 h-20 rounded-full bg-white/15 border-2 border-[#DCF8C6]/60 flex items-center justify-center shadow-inner">
                  {phase === 'incoming' ? (
                    <PhoneIncoming className="w-9 h-9 text-[#DCF8C6]" />
                  ) : phase === 'connected' ? (
                    <PhoneCall className="w-9 h-9 text-[#DCF8C6]" />
                  ) : (
                    <Phone className="w-9 h-9 text-[#DCF8C6]" />
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#DCF8C6]/90">
                  {callMeta.peerRole === 'rider'
                    ? tr('ডেলিভারি রাইডার', 'Delivery Rider')
                    : tr('কাস্টমার', 'Customer')}
                </p>
                <h3 className="text-2xl font-extrabold leading-tight truncate max-w-[240px]">
                  {callMeta.peerName}
                </h3>
                <p className="text-sm font-semibold text-white/85 tabular-nums pt-0.5">
                  {phase === 'preparing'
                    ? tr('কল প্রস্তুত হচ্ছে...', 'Preparing call...')
                    : phase === 'incoming'
                    ? tr('ইনকামিং অ্যাপ কল আসছে...', 'Incoming in-app call...')
                    : phase === 'outgoing'
                    ? tr('কল যাচ্ছে...', 'Ringing...')
                    : phase === 'connecting'
                    ? tr('সংযোগ হচ্ছে...', 'Connecting audio...')
                    : formatCallDuration(durationSec)}
                </p>
              </div>

              <p className="text-[11px] text-white/70 leading-snug">
                {tr(
                  'কোনো সিমের টাকা কাটবে না — সরাসরি অ্যাপের মাধ্যমে কথা বলুন।',
                  'Zero cellular charge — direct encrypted in-app voice call.'
                )}
              </p>

              {phase === 'incoming' ? (
                <div className="grid grid-cols-2 gap-4 w-full pt-2">
                  <button
                    type="button"
                    onClick={declineIncomingCall}
                    className="min-h-[58px] rounded-2xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm flex flex-col items-center justify-center gap-0.5 shadow-lg transition active:scale-95"
                  >
                    <PhoneOff className="w-5 h-5" />
                    <span className="text-xs">{tr('কেটে দিন', 'Decline')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void acceptIncomingCall()}
                    className="min-h-[58px] rounded-2xl bg-[#25D366] hover:bg-[#1fb857] text-[#053b18] font-extrabold text-sm flex flex-col items-center justify-center gap-0.5 shadow-lg transition active:scale-95"
                  >
                    <Phone className="w-5 h-5" />
                    <span className="text-xs">{tr('রিসিভ করুন', 'Answer')}</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3 w-full pt-2">
                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={muted ? tr('মিউট খুলুন', 'Unmute') : tr('মিউট করুন', 'Mute')}
                      className={`w-14 h-14 rounded-full flex items-center justify-center border transition active:scale-95 ${
                        muted
                          ? 'bg-white text-[#075E54] border-white'
                          : 'bg-white/15 text-white border-white/25 hover:bg-white/25'
                      }`}
                    >
                      {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                    </button>
                    <span className="text-[11px] font-semibold text-white/90">
                      {muted ? tr('আনমিউট', 'Unmute') : tr('মিউট', 'Mute')}
                    </span>
                  </div>

                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleSpeaker}
                      aria-label={
                        speakerOn
                          ? tr('লাউডস্পিকার বন্ধ করুন', 'Turn loudspeaker off')
                          : tr('লাউডস্পিকার চালু করুন', 'Turn loudspeaker on')
                      }
                      className={`w-14 h-14 rounded-full flex items-center justify-center border transition active:scale-95 ${
                        speakerOn
                          ? 'bg-[#DCF8C6] text-[#075E54] border-[#DCF8C6]'
                          : 'bg-white/15 text-white border-white/25 hover:bg-white/25'
                      }`}
                    >
                      {speakerOn ? (
                        <Volume2 className="w-6 h-6" />
                      ) : (
                        <Volume1 className="w-6 h-6" />
                      )}
                    </button>
                    <span className="text-[11px] font-semibold text-white/90">
                      {speakerOn ? tr('স্পিকার চালু', 'Speaker On') : tr('স্পিকার বন্ধ', 'Speaker Off')}
                    </span>
                  </div>

                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={hangupCall}
                      aria-label={tr('কল কাটুন', 'End call')}
                      className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-xl transition active:scale-95"
                    >
                      <PhoneOff className="w-6 h-6" />
                    </button>
                    <span className="text-[11px] font-semibold text-white/90">
                      {tr('কাটুন', 'End')}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </OrderCallContext.Provider>
  );
};
