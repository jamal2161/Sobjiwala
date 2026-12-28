// ============================================================================
// সবজিওয়ালা (Sobjiwala) — Built-in 6 Melodious Alarm Tones (Web Audio API)
// Zero external audio files, zero custom uploads, crisp synthesis & looping.
// ============================================================================

export type AlarmToneId =
  | 'garden_chime'
  | 'morning_marimba'
  | 'bazaar_bell'
  | 'soft_arp'
  | 'market_pulse'
  | 'gentle_gong';

export interface AlarmToneMeta {
  id: AlarmToneId;
  nameBn: string;
  nameEn: string;
  descBn: string;
  descEn: string;
  /** Approx length of one full phrase in ms */
  phraseMs: number;
  /** Pause between repeated loops in ms */
  gapMs: number;
  accentColor: string;
}

export const ALARM_TONES: AlarmToneMeta[] = [
  {
    id: 'garden_chime',
    nameBn: 'গার্ডেন চাইম',
    nameEn: 'Garden Chime',
    descBn: 'স্বচ্ছ, মিষ্টি বাতাসের ঘণ্টার সুর',
    descEn: 'Bright crystalline wind-chime arpeggio',
    phraseMs: 1350,
    gapMs: 1200,
    accentColor: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    id: 'morning_marimba',
    nameBn: 'মর্নিং মারিম্বা',
    nameEn: 'Morning Marimba',
    descBn: 'সতেজ সকালের কাঠের মারিম্বা তাল',
    descEn: 'Warm, cheerful woody marimba rhythm',
    phraseMs: 1150,
    gapMs: 1100,
    accentColor: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  {
    id: 'bazaar_bell',
    nameBn: 'বাজার বেল',
    nameEn: 'Bazaar Bell',
    descBn: 'স্পষ্ট ও পরিচিত দোকানের সার্ভিস বেল',
    descEn: 'Crisp classic shop counter service bell',
    phraseMs: 1300,
    gapMs: 1050,
    accentColor: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    id: 'soft_arp',
    nameBn: 'সফট আর্প',
    nameEn: 'Soft Arp',
    descBn: 'কোমল ও শ্রুতিমধুর হার্প সুরের উত্থান',
    descEn: 'Gentle rising harp-like bell chord',
    phraseMs: 1500,
    gapMs: 1300,
    accentColor: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  {
    id: 'market_pulse',
    nameBn: 'মার্কেট পালস',
    nameEn: 'Market Pulse',
    descBn: 'ব্যস্ত সময়ে দ্রুত নজর কাড়ার স্পষ্ট ডাবল-বিট',
    descEn: 'Energetic clear double-pulse alert',
    phraseMs: 1050,
    gapMs: 950,
    accentColor: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  {
    id: 'gentle_gong',
    nameBn: 'জেন্টল গং',
    nameEn: 'Gentle Gong',
    descBn: 'গভীর, প্রশান্ত ও দীর্ঘস্থায়ী ব্রোঞ্জ বেল',
    descEn: 'Warm resonant bronze harmonic bell',
    phraseMs: 1950,
    gapMs: 1350,
    accentColor: 'bg-teal-50 text-teal-700 border-teal-200',
  },
];

export const ALARM_TONE_IDS: AlarmToneId[] = ALARM_TONES.map((t) => t.id);

export function isValidAlarmToneId(val: unknown): val is AlarmToneId {
  return typeof val === 'string' && ALARM_TONE_IDS.includes(val as AlarmToneId);
}

export function getAlarmToneMeta(id: string | undefined | null): AlarmToneMeta {
  return ALARM_TONES.find((t) => t.id === id) ?? ALARM_TONES[0];
}

export function clampAlarmVolume(val: unknown, fallback = 0.85): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(1, Math.max(0.1, n)) * 100) / 100;
}

// ----------------------------------------------------------------------------
// Singleton AudioContext + Active Loop Controller
// ----------------------------------------------------------------------------

let sharedCtx: AudioContext | null = null;
let activeLoopTimer: number | null = null;
let activeNodes: Array<{ stop: () => void; disconnect: () => void }> = [];
let activeAlarmToken = 0;
let previewStopTimer: number | null = null;
const unlockListeners = new Set<(unlocked: boolean) => void>();

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

function getOrCreateContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
    sharedCtx.onstatechange = () => {
      const running = sharedCtx?.state === 'running';
      unlockListeners.forEach((cb) => cb(Boolean(running)));
    };
  }
  return sharedCtx;
}

export function isAlarmAudioUnlocked(): boolean {
  return Boolean(sharedCtx && sharedCtx.state === 'running');
}

export function subscribeAlarmAudioUnlock(cb: (unlocked: boolean) => void): () => void {
  unlockListeners.add(cb);
  cb(isAlarmAudioUnlocked());
  return () => {
    unlockListeners.delete(cb);
  };
}

// ----------------------------------------------------------------------------
// Persistent Per-Role Alarm Preference (Admin & Rider Profile Toggle)
// Saved in localStorage so once turned ON it stays ON forever,
// and once turned OFF it stays OFF forever.
// ----------------------------------------------------------------------------

export type AlarmPrefRole = 'admin' | 'rider';

const ALARM_PREF_EVENT = 'sobjiwala-alarm-pref-changed';

function getAlarmPrefKey(role: AlarmPrefRole): string {
  return `sobjiwala_${role}_alarm_pref_v1`;
}

export function getAlarmPref(role: AlarmPrefRole): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(getAlarmPrefKey(role));
    return raw !== 'off';
  } catch {
    return true;
  }
}

export function setAlarmPref(role: AlarmPrefRole, enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getAlarmPrefKey(role), enabled ? 'on' : 'off');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  if (!enabled) {
    stopAlarmSound();
  }
  try {
    window.dispatchEvent(
      new CustomEvent(ALARM_PREF_EVENT, { detail: { role, enabled } })
    );
  } catch {
    // Ignore legacy event errors
  }
}

export function subscribeAlarmPref(
  role: AlarmPrefRole,
  cb: (enabled: boolean) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handleCustom = (ev: Event) => {
    const detail = (ev as CustomEvent<{ role?: string; enabled?: boolean }>).detail;
    if (detail?.role === role && typeof detail.enabled === 'boolean') {
      cb(detail.enabled);
    }
  };
  const handleStorage = (ev: StorageEvent) => {
    if (ev.key === getAlarmPrefKey(role)) {
      cb(ev.newValue !== 'off');
    }
  };
  window.addEventListener(ALARM_PREF_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(ALARM_PREF_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}

/**
 * Quietly unlocks Web Audio on the user's first tap of the session when
 * their persistent profile alarm setting is ON — zero nagging banners.
 */
export function installSilentAlarmAutoUnlock(isEnabledRef: { current: boolean }): () => void {
  if (typeof window === 'undefined') return () => {};
  let unlockedThisPass = isAlarmAudioUnlocked();
  const handleGesture = () => {
    if (!isEnabledRef.current) return;
    if (isAlarmAudioUnlocked()) {
      unlockedThisPass = true;
      cleanup();
      return;
    }
    if (unlockedThisPass) return;
    void unlockAlarmAudio().then((ok) => {
      if (ok) {
        unlockedThisPass = true;
        cleanup();
      }
    });
  };
  const cleanup = () => {
    window.removeEventListener('pointerdown', handleGesture, true);
    window.removeEventListener('keydown', handleGesture, true);
  };
  if (!unlockedThisPass) {
    window.addEventListener('pointerdown', handleGesture, { capture: true, passive: true });
    window.addEventListener('keydown', handleGesture, { capture: true, passive: true });
  }
  return cleanup;
}

/**
 * Unlocks Web Audio API on mobile Safari / Android Chrome after a user gesture.
 * Plays an imperceptible pulse to satisfy strict autoplay gates.
 */
export async function unlockAlarmAudio(): Promise<boolean> {
  try {
    const ctx = getOrCreateContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    // Silent warm-up buffer to ensure iOS WebKit releases hardware audio route
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);

    const running = ctx.state === 'running';
    unlockListeners.forEach((cb) => cb(running));
    return running;
  } catch {
    return false;
  }
}

function trackNode(node: OscillatorNode, gain: GainNode) {
  const entry = {
    stop: () => {
      try {
        node.stop();
      } catch {
        // already stopped
      }
    },
    disconnect: () => {
      try {
        node.disconnect();
      } catch {
        // noop
      }
      try {
        gain.disconnect();
      } catch {
        // noop
      }
    },
  };
  activeNodes.push(entry);
  node.onended = () => {
    entry.disconnect();
    activeNodes = activeNodes.filter((n) => n !== entry);
  };
}

function clearActiveNodes() {
  activeNodes.forEach((n) => {
    n.stop();
    n.disconnect();
  });
  activeNodes = [];
}

function playNote(
  ctx: AudioContext,
  masterGain: GainNode,
  opts: {
    freq: number;
    endFreq?: number;
    startOffset: number;
    duration: number;
    peak: number;
    type?: OscillatorType;
    attack?: number;
    harmonicFreq?: number;
    harmonicPeak?: number;
  }
) {
  const t0 = ctx.currentTime + opts.startOffset;
  const attack = opts.attack ?? 0.012;
  const tEnd = t0 + opts.duration;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.freq, t0);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), tEnd);
  }

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(opts.peak, t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);

  osc.connect(gain);
  gain.connect(masterGain);
  osc.start(t0);
  osc.stop(tEnd + 0.02);
  trackNode(osc, gain);

  if (opts.harmonicFreq && opts.harmonicPeak) {
    const hOsc = ctx.createOscillator();
    const hGain = ctx.createGain();
    hOsc.type = 'sine';
    hOsc.frequency.setValueAtTime(opts.harmonicFreq, t0);
    hGain.gain.setValueAtTime(0.0001, t0);
    hGain.gain.linearRampToValueAtTime(opts.harmonicPeak, t0 + attack);
    hGain.gain.exponentialRampToValueAtTime(0.0001, Math.max(t0 + attack + 0.04, tEnd * 0.99));
    hOsc.connect(hGain);
    hGain.connect(masterGain);
    hOsc.start(t0);
    hOsc.stop(tEnd + 0.02);
    trackNode(hOsc, hGain);
  }
}

function renderTonePhrase(ctx: AudioContext, toneId: AlarmToneId, volume: number) {
  const vol = clampAlarmVolume(volume);
  const master = ctx.createGain();
  // Safe peak headroom so max volume (1.0) sounds crisp without clipping on phone speakers
  master.gain.setValueAtTime(vol * 0.72, ctx.currentTime);
  master.connect(ctx.destination);

  switch (toneId) {
    case 'garden_chime': {
      // Sparkling major-9th pentatonic wind chime: C5 -> E5 -> G5 -> B5 -> D6
      const freqs = [523.25, 659.25, 783.99, 987.77, 1174.66];
      freqs.forEach((f, idx) => {
        playNote(ctx, master, {
          freq: f,
          harmonicFreq: f * 2.0,
          harmonicPeak: 0.16,
          startOffset: idx * 0.14,
          duration: 0.65,
          peak: 0.42 - idx * 0.03,
          type: 'sine',
          attack: 0.008,
        });
      });
      break;
    }

    case 'morning_marimba': {
      // Cheerful rhythmic marimba motif: F4 -> A4 -> C5 -> A4 -> D5 -> F5
      const steps: Array<[number, number, number]> = [
        [349.23, 0.0, 0.22],
        [440.0, 0.15, 0.22],
        [523.25, 0.3, 0.24],
        [440.0, 0.48, 0.2],
        [587.33, 0.64, 0.26],
        [698.46, 0.82, 0.34],
      ];
      steps.forEach(([f, offset, dur]) => {
        playNote(ctx, master, {
          freq: f,
          harmonicFreq: f * 4.0,
          harmonicPeak: 0.12,
          startOffset: offset,
          duration: dur,
          peak: 0.52,
          type: 'triangle',
          attack: 0.006,
        });
      });
      break;
    }

    case 'bazaar_bell': {
      // Crisp double counter service bell strike (like an authentic shop reception bell)
      [0.0, 0.52].forEach((offset, hit) => {
        const base = hit === 0 ? 1046.5 : 1318.51;
        playNote(ctx, master, {
          freq: base,
          harmonicFreq: base * 2.756, // metallic bell partial
          harmonicPeak: 0.22,
          startOffset: offset,
          duration: 0.72,
          peak: 0.52,
          type: 'sine',
          attack: 0.003,
        });
        playNote(ctx, master, {
          freq: base * 1.5,
          startOffset: offset,
          duration: 0.42,
          peak: 0.16,
          type: 'triangle',
          attack: 0.003,
        });
      });
      break;
    }

    case 'soft_arp': {
      // Lush harp-style rising triad chord with soft shimmering tail
      const notes = [392.0, 493.88, 587.33, 783.99, 987.77, 783.99];
      notes.forEach((f, idx) => {
        playNote(ctx, master, {
          freq: f,
          harmonicFreq: f * 2.005,
          harmonicPeak: 0.14,
          startOffset: idx * 0.16,
          duration: idx === notes.length - 1 ? 0.72 : 0.48,
          peak: 0.38,
          type: 'sine',
          attack: 0.02,
        });
      });
      break;
    }

    case 'market_pulse': {
      // Bright energetic double-pulse alert designed to cut through market background noise
      [0.0, 0.2, 0.54, 0.74].forEach((offset, idx) => {
        const isHigh = idx % 2 === 1;
        const f = isHigh ? 1108.73 : 880.0;
        playNote(ctx, master, {
          freq: f,
          endFreq: isHigh ? f * 1.04 : f,
          harmonicFreq: f * 2,
          harmonicPeak: 0.15,
          startOffset: offset,
          duration: 0.22,
          peak: 0.48,
          type: 'triangle',
          attack: 0.008,
        });
      });
      break;
    }

    case 'gentle_gong': {
      // Warm meditative bronze bowl / gong harmonic bloom
      const partials: Array<[number, number, number]> = [
        [293.66, 0.46, 1.85], // D4 fundamental
        [440.0, 0.26, 1.5], // A4 fifth
        [587.33, 0.2, 1.25], // D5 octave
        [880.0, 0.1, 0.9], // shimmer
      ];
      partials.forEach(([f, peak, dur]) => {
        playNote(ctx, master, {
          freq: f,
          startOffset: 0.0,
          duration: dur,
          peak,
          type: 'sine',
          attack: 0.035,
        });
      });
      // Soft second chime kiss
      playNote(ctx, master, {
        freq: 587.33,
        harmonicFreq: 1174.66,
        harmonicPeak: 0.1,
        startOffset: 0.78,
        duration: 1.05,
        peak: 0.24,
        type: 'sine',
        attack: 0.03,
      });
      break;
    }
  }
}

/**
 * Stop any currently ringing alarm loop or tone preview immediately.
 */
export function stopAlarmSound(): void {
  activeAlarmToken += 1;
  if (activeLoopTimer !== null) {
    window.clearTimeout(activeLoopTimer);
    activeLoopTimer = null;
  }
  if (previewStopTimer !== null) {
    window.clearTimeout(previewStopTimer);
    previewStopTimer = null;
  }
  clearActiveNodes();
}

/**
 * Play one clean preview of a built-in tone (for Admin "টেস্ট / শুনুন" button).
 */
export async function playAlarmTonePreview(
  toneId: AlarmToneId,
  volume = 0.85,
  onDone?: () => void
): Promise<boolean> {
  stopAlarmSound();
  const token = activeAlarmToken;
  try {
    const ctx = getOrCreateContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (token !== activeAlarmToken) return false;
    const meta = getAlarmToneMeta(toneId);
    renderTonePhrase(ctx, meta.id, volume);
    previewStopTimer = window.setTimeout(() => {
      if (token === activeAlarmToken) {
        previewStopTimer = null;
        onDone?.();
      }
    }, meta.phraseMs);
    return ctx.state === 'running';
  } catch {
    onDone?.();
    return false;
  }
}

/**
 * Trigger an alarm sound (one-shot or looping until stopAlarmSound() is called).
 */
export async function startAlarmSound(opts: {
  toneId: AlarmToneId;
  volume?: number;
  loop?: boolean;
}): Promise<boolean> {
  stopAlarmSound();
  const token = activeAlarmToken;
  const meta = getAlarmToneMeta(opts.toneId);
  const volume = clampAlarmVolume(opts.volume, 0.85);
  const shouldLoop = Boolean(opts.loop);

  const playCycle = async (): Promise<boolean> => {
    if (token !== activeAlarmToken) return false;
    try {
      const ctx = getOrCreateContext();
      if (!ctx) return false;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (token !== activeAlarmToken) return false;
      if (ctx.state !== 'running') return false;
      renderTonePhrase(ctx, meta.id, volume);
      if (shouldLoop) {
        activeLoopTimer = window.setTimeout(() => {
          void playCycle();
        }, meta.phraseMs + meta.gapMs);
      }
      return true;
    } catch {
      return false;
    }
  };

  // Optional gentle vibration pattern on supported Android devices
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(shouldLoop ? [220, 140, 220] : [200, 120, 200]);
    }
  } catch {
    // ignore
  }

  return playCycle();
}
