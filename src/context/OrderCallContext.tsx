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
} from 'lucide-react';
import { supabase } from '../lib/supabase';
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

type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'connected';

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
];

const RING_TIMEOUT_MS = 35_000;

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
  const [durationSec, setDurationSec] = useState(0);
  const [micModal, setMicModal] = useState<{
    state: MicPermissionState;
    reason: 'outgoing' | 'incoming';
  } | null>(null);
  const [showMicBanner, setShowMicBanner] = useState(false);
  const pendingCallRetryRef = useRef<StartOrderCallInput | null>(null);

  const phaseRef = useRef<CallPhase>('idle');
  const callMetaRef = useRef<ActiveCallMeta | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const inviteIntervalRef = useRef<number | null>(null);
  const readyIntervalRef = useRef<number | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const durationTimerRef = useRef<number | null>(null);
  const ringtoneTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const offerSentRef = useRef(false);
  const seenCallIdsRef = useRef<Set<string>>(new Set());

  phaseRef.current = phase;
  callMetaRef.current = callMeta;

  const stopRingtone = useCallback(() => {
    if (ringtoneTimerRef.current !== null) {
      window.clearInterval(ringtoneTimerRef.current);
      ringtoneTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  }, []);

  const startRingtone = useCallback(
    (kind: 'incoming' | 'outgoing') => {
      stopRingtone();
      const playBurst = () => {
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AudioCtx) return;
          if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
            audioCtxRef.current = new AudioCtx();
          }
          const ctx = audioCtxRef.current;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => undefined);
          }
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(kind === 'incoming' ? 740 : 440, now);
          if (kind === 'incoming') {
            osc.frequency.setValueAtTime(920, now + 0.16);
          }
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(kind === 'incoming' ? 0.12 : 0.05, now + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'incoming' ? 0.42 : 0.55));
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.6);
        } catch {
          // Ignore autoplay restrictions
        }
      };

      playBurst();
      ringtoneTimerRef.current = window.setInterval(playBurst, kind === 'incoming' ? 1800 : 2800);
    },
    [stopRingtone]
  );

  const cleanupCall = useCallback(
    (toastText?: string, tone: 'success' | 'error' | 'info' = 'info') => {
      stopRingtone();
      if (inviteIntervalRef.current !== null) {
        window.clearInterval(inviteIntervalRef.current);
        inviteIntervalRef.current = null;
      }
      if (readyIntervalRef.current !== null) {
        window.clearInterval(readyIntervalRef.current);
        readyIntervalRef.current = null;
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
        pcRef.current.close();
        pcRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = null;
      }
      if (callChannelRef.current) {
        supabase.removeChannel(callChannelRef.current);
        callChannelRef.current = null;
      }
      pendingIceRef.current = [];
      offerSentRef.current = false;
      setMuted(false);
      setDurationSec(0);
      setCallMeta(null);
      setPhase('idle');
      if (toastText) onToast?.(toastText, tone);
    },
    [onToast, stopRingtone]
  );

  const startDurationTimer = useCallback(() => {
    if (durationTimerRef.current !== null) return;
    setDurationSec(0);
    durationTimerRef.current = window.setInterval(() => {
      setDurationSec((s) => s + 1);
    }, 1000);
  }, []);

  const ensurePeerConnection = useCallback(
    (channel: ReturnType<typeof supabase.channel>) => {
      if (pcRef.current) return pcRef.current;
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void channel.send({
            type: 'broadcast',
            event: 'ice_candidate',
            payload: { candidate: event.candidate.toJSON() },
          });
        }
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream && remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = stream;
          void remoteAudioRef.current.play().catch(() => undefined);
        }
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        if (st === 'connected') {
          stopRingtone();
          if (ringTimeoutRef.current !== null) {
            window.clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = null;
          }
          setPhase('connected');
          startDurationTimer();
        } else if (st === 'failed') {
          cleanupCall(
            tr(
              'নেটওয়ার্কের কারণে কল সংযোগ হয়নি। অনুগ্রহ করে অর্ডার চ্যাট বা ফোনে কল করুন।',
              'Could not connect voice call over this network. Please use Order Chat or phone call.'
            ),
            'error'
          );
        } else if (st === 'closed') {
          cleanupCall();
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [cleanupCall, startDurationTimer, stopRingtone, tr]
  );

  const sendSignalToInbox = useCallback(
    async (recipientUid: string, event: string, payload: Record<string, unknown>) => {
      const tempCh = supabase.channel(`call-inbox-${recipientUid}`, {
        config: { broadcast: { self: false } },
      });
      await new Promise<void>((resolve) => {
        const timeout = window.setTimeout(resolve, 1800);
        tempCh.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            window.clearTimeout(timeout);
            resolve();
          }
        });
      });
      await tempCh.send({ type: 'broadcast', event, payload });
      window.setTimeout(() => {
        supabase.removeChannel(tempCh);
      }, 400);
    },
    []
  );

  const joinCallChannel = useCallback(
    (orderId: string, callId: string, isCaller: boolean) => {
      if (callChannelRef.current) {
        supabase.removeChannel(callChannelRef.current);
        callChannelRef.current = null;
      }

      const channel = supabase.channel(`order-call-${orderId}-${callId}`, {
        config: { broadcast: { self: false } },
      });

      channel
        .on('broadcast', { event: 'call_ready' }, async () => {
          if (!isCaller || offerSentRef.current || phaseRef.current === 'idle') return;
          offerSentRef.current = true;
          stopRingtone();
          if (inviteIntervalRef.current !== null) {
            window.clearInterval(inviteIntervalRef.current);
            inviteIntervalRef.current = null;
          }
          setPhase('connecting');
          try {
            const pc = ensurePeerConnection(channel);
            const offer = await pc.createOffer({ offerToReceiveAudio: true });
            await pc.setLocalDescription(offer);
            await channel.send({
              type: 'broadcast',
              event: 'offer',
              payload: { sdp: offer },
            });
          } catch {
            cleanupCall(tr('কল শুরু করা যায়নি। আবার চেষ্টা করুন।', 'Could not start voice call.'), 'error');
          }
        })
        .on('broadcast', { event: 'offer' }, async ({ payload }) => {
          if (isCaller || !payload?.sdp || phaseRef.current === 'idle') return;
          if (readyIntervalRef.current !== null) {
            window.clearInterval(readyIntervalRef.current);
            readyIntervalRef.current = null;
          }
          try {
            const pc = ensurePeerConnection(channel);
            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit));
            for (const c of pendingIceRef.current) {
              await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
            }
            pendingIceRef.current = [];
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await channel.send({
              type: 'broadcast',
              event: 'answer',
              payload: { sdp: answer },
            });
          } catch {
            cleanupCall(tr('কল রিসিভ করতে সমস্যা হয়েছে।', 'Could not answer the call.'), 'error');
          }
        })
        .on('broadcast', { event: 'answer' }, async ({ payload }) => {
          if (!isCaller || !payload?.sdp || !pcRef.current) return;
          try {
            await pcRef.current.setRemoteDescription(
              new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
            );
            for (const c of pendingIceRef.current) {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
            }
            pendingIceRef.current = [];
          } catch {
            cleanupCall(tr('কল সংযোগে সমস্যা হয়েছে।', 'Call connection failed.'), 'error');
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
          cleanupCall(tr('কল শেষ হয়েছে।', 'Call ended.'), 'info');
        })
        .on('broadcast', { event: 'decline' }, () => {
          cleanupCall(tr('অন্য পাশ থেকে কল কেটে দেওয়া হয়েছে।', 'Call was declined.'), 'info');
        })
        .on('broadcast', { event: 'busy' }, () => {
          cleanupCall(tr('অন্য পাশ এখন অন্য একটি কলে ব্যস্ত।', 'User is busy on another call.'), 'info');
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
    [cleanupCall, ensurePeerConnection, stopRingtone, tr]
  );

  // Global per-user incoming call inbox listener (works across all tabs of Customer/Rider app)
  useEffect(() => {
    if (!uid) return;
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
        if (Date.now() - sentAt > 45_000) return;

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

        // Strictly verify active assigned order ownership via RLS-protected Supabase SELECT
        const { data: orderRow, error } = await supabase
          .from('orders')
          .select('id, order_number, user_id, rider_id, status')
          .eq('id', orderId)
          .maybeSingle();

        if (error || !orderRow) return;
        if (!orderRow.rider_id) return;
        if (orderRow.status !== 'accepted' && orderRow.status !== 'on_the_way') return;

        const isValidCustomerCaller =
          role === 'rider' && orderRow.rider_id === uid && orderRow.user_id === callerId;
        const isValidRiderCaller =
          role === 'customer' && orderRow.user_id === uid && orderRow.rider_id === callerId;

        if (!isValidCustomerCaller && !isValidRiderCaller) return;

        setCallMeta({
          callId,
          orderId,
          orderNumber: orderNumber || String(orderRow.order_number ?? ''),
          peerId: callerId,
          peerName: callerName || (callerRole === 'rider' ? tr('রাইডার', 'Rider') : tr('কাস্টমার', 'Customer')),
          peerRole: callerRole,
        });
        setPhase('incoming');
        startRingtone('incoming');

        ringTimeoutRef.current = window.setTimeout(() => {
          cleanupCall(tr('মিসড কল — সময় শেষ হয়েছে।', 'Missed call.'), 'info');
        }, RING_TIMEOUT_MS);
      })
      .on('broadcast', { event: 'call_cancel' }, ({ payload }) => {
        if (payload?.callId && callMetaRef.current?.callId === payload.callId) {
          cleanupCall(tr('কলটি কেটে দেওয়া হয়েছে।', 'Caller ended the call.'), 'info');
        }
      })
      .on('broadcast', { event: 'busy' }, ({ payload }) => {
        if (payload?.callId && callMetaRef.current?.callId === payload.callId) {
          cleanupCall(tr('অন্য পাশ এখন অন্য একটি কলে ব্যস্ত।', 'User is busy on another call.'), 'info');
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(inbox);
    };
  }, [cleanupCall, role, sendSignalToInbox, startRingtone, tr, uid]);

  const startOrderCall = useCallback(
    async (input: StartOrderCallInput) => {
      if (!uid) return;
      if (phaseRef.current !== 'idle') {
        onToast?.(tr('আপনি এখনই একটি কলে আছেন।', 'You are already in a call.'), 'info');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        onToast?.(
          tr(
            'এই ব্রাউজারে অ্যাপ কলিং সাপোর্ট করছে না — অনুগ্রহ করে অর্ডার চ্যাট বা ফোনে কল করুন।',
            'In-app voice calling is not supported on this browser.'
          ),
          'error'
        );
        return;
      }

      // Strictly verify active assigned order ownership & derive peerId from DB
      const { data: orderRow, error } = await supabase
        .from('orders')
        .select('id, order_number, user_id, rider_id, status')
        .eq('id', input.orderId)
        .maybeSingle();

      if (error || !orderRow || !orderRow.rider_id) {
        onToast?.(
          tr(
            'এই অর্ডারে এখন কোনো রাইডার অ্যাসাইন নেই — কল করা যাবে না।',
            'No rider is assigned to this order.'
          ),
          'error'
        );
        return;
      }
      if (orderRow.status !== 'accepted' && orderRow.status !== 'on_the_way') {
        onToast?.(
          tr(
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
        onToast?.(tr('এই মুহূর্তে কল করা সম্ভব হচ্ছে না।', 'Cannot place call right now.'), 'error');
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
        localStreamRef.current = stream;
        setShowMicBanner(false);
      } catch (err) {
        const errName = (err as { name?: string } | null)?.name || '';
        const state: MicPermissionState =
          errName === 'NotAllowedError' || errName === 'PermissionDeniedError'
            ? 'denied'
            : 'prompt';
        pendingCallRetryRef.current = input;
        setShowMicBanner(true);
        setMicModal({ state, reason: 'outgoing' });
        return;
      }

      const callId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      seenCallIdsRef.current.add(callId);
      offerSentRef.current = false;

      setCallMeta({
        callId,
        orderId: input.orderId,
        orderNumber: input.orderNumber || String(orderRow.order_number ?? ''),
        peerId: recipientUid,
        peerName: input.counterpartName,
        peerRole: input.counterpartRole,
      });
      setPhase('outgoing');
      startRingtone('outgoing');

      await joinCallChannel(input.orderId, callId, true);

      const sendInvite = () => {
        if (phaseRef.current !== 'outgoing') return;
        void sendSignalToInbox(recipientUid, 'call_invite', {
          callId,
          orderId: input.orderId,
          orderNumber: input.orderNumber || String(orderRow.order_number ?? ''),
          callerId: uid,
          callerName: profile?.name || (role === 'rider' ? tr('রাইডার', 'Rider') : tr('কাস্টমার', 'Customer')),
          callerRole: role,
          sentAt: Date.now(),
        });
      };

      sendInvite();
      inviteIntervalRef.current = window.setInterval(sendInvite, 2500);

      ringTimeoutRef.current = window.setTimeout(() => {
        if (phaseRef.current === 'outgoing') {
          void sendSignalToInbox(recipientUid, 'call_cancel', { callId, orderId: input.orderId });
          cleanupCall(
            tr(
              'কোনো সাড়া পাওয়া যায়নি — অ্যাপ খোলা না থাকলে অর্ডার চ্যাট বা ফোনে কল করুন।',
              'No answer — if their app is closed, try Order Chat or phone call.'
            ),
            'info'
          );
        }
      }, RING_TIMEOUT_MS);
    },
    [cleanupCall, joinCallChannel, onToast, profile?.name, role, sendSignalToInbox, startRingtone, tr, uid]
  );

  const acceptIncomingCall = async () => {
    const meta = callMetaRef.current;
    if (!meta || phaseRef.current !== 'incoming') return;
    stopRingtone();
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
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

    setPhase('connecting');
    const ch = await joinCallChannel(meta.orderId, meta.callId, false);
    const sendReady = () => {
      if (phaseRef.current !== 'connecting') return;
      void ch.send({ type: 'broadcast', event: 'call_ready', payload: { callId: meta.callId } });
    };
    sendReady();
    readyIntervalRef.current = window.setInterval(sendReady, 1200);
    ringTimeoutRef.current = window.setTimeout(() => {
      if (phaseRef.current === 'connecting') {
        cleanupCall(tr('সংযোগে সময় বেশি লাগছে — আবার চেষ্টা করুন।', 'Connection timed out.'), 'error');
      }
    }, 15_000);
  };

  const declineIncomingCall = () => {
    const meta = callMetaRef.current;
    if (meta) {
      void sendSignalToInbox(meta.peerId, 'busy', { callId: meta.callId, orderId: meta.orderId });
      if (callChannelRef.current) {
        void callChannelRef.current.send({
          type: 'broadcast',
          event: 'decline',
          payload: { callId: meta.callId },
        });
      }
    }
    cleanupCall();
  };

  const hangupCall = () => {
    const meta = callMetaRef.current;
    if (meta) {
      if (phaseRef.current === 'outgoing') {
        void sendSignalToInbox(meta.peerId, 'call_cancel', {
          callId: meta.callId,
          orderId: meta.orderId,
        });
      }
      if (callChannelRef.current) {
        void callChannelRef.current.send({
          type: 'broadcast',
          event: 'hangup',
          payload: { callId: meta.callId },
        });
      }
    }
    cleanupCall();
  };

  const toggleMute = () => {
    if (!localStreamRef.current) return;
    const next = !muted;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  };

  useEffect(() => {
    return () => {
      cleanupCall();
    };
  }, [cleanupCall]);

  const handleMicGranted = useCallback(() => {
    setShowMicBanner(false);
    setMicModal(null);
    const retryInput = pendingCallRetryRef.current;
    pendingCallRetryRef.current = null;
    if (retryInput) {
      onToast?.(
        tr('মাইক্রোফোন চালু হয়েছে — এখন কল যাচ্ছে...', 'Microphone enabled — placing call...'),
        'success'
      );
      void startOrderCall(retryInput);
    } else {
      onToast?.(
        tr(
          'মাইক্রোফোন চালু হয়েছে! এখন থেকে অ্যাপেই ফ্রি কল করতে ও ধরতে পারবেন।',
          'Microphone enabled! You can now make and answer free in-app calls.'
        ),
        'success'
      );
    }
  }, [onToast, startOrderCall, tr]);

  return (
    <OrderCallContext.Provider value={{ phase, startOrderCall }}>
      {children}

      {/* Hidden remote audio playback element */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Clickable Microphone Notification Banner (re-opens direct Allow prompt / phone Settings guide) */}
      {showMicBanner && !micModal && phase === 'idle' && typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[120] w-[calc(100%-2rem)] max-w-md animate-fade-in">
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

      {/* Global Incoming / Outgoing / Active In-App Call Overlay */}
      {phase !== 'idle' &&
        callMeta &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[130] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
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
                {(phase === 'incoming' || phase === 'outgoing') && (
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
                  {phase === 'incoming'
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
                    className="min-h-[56px] rounded-2xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm flex flex-col items-center justify-center gap-0.5 shadow-lg transition active:scale-95"
                  >
                    <PhoneOff className="w-5 h-5" />
                    <span className="text-xs">{tr('কেটে দিন', 'Decline')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={acceptIncomingCall}
                    className="min-h-[56px] rounded-2xl bg-[#25D366] hover:bg-[#1fb857] text-[#053b18] font-extrabold text-sm flex flex-col items-center justify-center gap-0.5 shadow-lg transition active:scale-95"
                  >
                    <Phone className="w-5 h-5" />
                    <span className="text-xs">{tr('রিসিভ করুন', 'Answer')}</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-center gap-5 w-full pt-2">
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
                  <button
                    type="button"
                    onClick={hangupCall}
                    aria-label={tr('কল কাটুন', 'End call')}
                    className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-xl transition active:scale-95"
                  >
                    <PhoneOff className="w-7 h-7" />
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </OrderCallContext.Provider>
  );
};
