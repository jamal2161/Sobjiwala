import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, AlertCircle } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface VoiceNotePlayerProps {
  src: string;
  downloadName?: string;
  compact?: boolean;
}

function getCleanAudioMime(rawMime: string): string {
  const m = rawMime.toLowerCase().trim();
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'audio/mp4';
  if (m.includes('ogg')) return 'audio/ogg';
  if (m.includes('mpeg') || m.includes('mp3')) return 'audio/mpeg';
  if (m.includes('wav')) return 'audio/wav';
  if (m.includes('webm')) return 'audio/webm';
  return 'audio/webm';
}

function getAudioExtension(mimeOrUrl: string): string {
  const m = mimeOrUrl.toLowerCase();
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('wav')) return 'wav';
  return 'webm';
}

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Convert base64 data URL into a clean Blob URL for reliable cross-browser mobile playback. */
function dataUrlToBlobUrl(dataUrl: string): { url: string; mime: string; revoke: boolean } {
  if (!dataUrl || !dataUrl.startsWith('data:')) {
    return { url: dataUrl, mime: 'audio/webm', revoke: false };
  }
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return { url: dataUrl, mime: 'audio/webm', revoke: false };
    const header = dataUrl.slice(5, commaIdx);
    const b64 = dataUrl.slice(commaIdx + 1);
    const rawMime = header.split(';')[0] || 'audio/webm';
    const cleanMime = getCleanAudioMime(rawMime);
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: cleanMime });
    return { url: URL.createObjectURL(blob), mime: cleanMime, revoke: true };
  } catch {
    return { url: dataUrl, mime: 'audio/webm', revoke: false };
  }
}

export const VoiceNotePlayer: React.FC<VoiceNotePlayerProps> = ({
  src,
  downloadName,
  compact = false,
}) => {
  const { tr } = useLanguage();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playError, setPlayError] = useState(false);

  const blobInfo = useMemo(() => dataUrlToBlobUrl(src), [src]);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setPlayError(false);
    return () => {
      if (blobInfo.revoke) {
        try {
          URL.revokeObjectURL(blobInfo.url);
        } catch {
          // ignore
        }
      }
    };
  }, [blobInfo]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    setPlayError(false);
    if (playing) {
      el.pause();
      return;
    }
    try {
      await el.play();
    } catch {
      setPlayError(true);
      setPlaying(false);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = audioRef.current;
    if (!el) return;
    const val = Number(e.target.value);
    if (Number.isFinite(val)) {
      el.currentTime = val;
      setCurrentTime(val);
    }
  };

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const pct = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0;
  const ext = getAudioExtension(blobInfo.mime || src);

  return (
    <div
      className={`rounded-2xl border border-[#075E54]/20 bg-white flex items-center gap-2.5 ${
        compact ? 'p-2' : 'p-2.5'
      }`}
    >
      <audio
        ref={audioRef}
        src={blobInfo.url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime || 0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onError={() => {
          setPlayError(true);
          setPlaying(false);
        }}
      />

      <button
        type="button"
        onClick={() => void togglePlay()}
        aria-label={playing ? tr('বিরতি দিন', 'Pause') : tr('চালু করুন', 'Play')}
        className={`${
          compact ? 'w-9 h-9' : 'w-11 h-11'
        } rounded-full bg-[#075E54] hover:bg-[#064e46] text-white flex items-center justify-center shrink-0 shadow-sm active:scale-95 transition`}
      >
        {playing ? (
          <Pause className={compact ? 'w-4 h-4 fill-white' : 'w-5 h-5 fill-white'} />
        ) : (
          <Play className={`${compact ? 'w-4 h-4' : 'w-5 h-5'} fill-white ml-0.5`} />
        )}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div className="relative h-2 w-full rounded-full bg-emerald-100 overflow-hidden">
          <div
            className="absolute inset-y-0 left-0 bg-[#075E54] rounded-full transition-[width] duration-100"
            style={{ width: `${pct}%` }}
          />
          <input
            type="range"
            min={0}
            max={safeDuration || 1}
            step={0.1}
            value={Math.min(currentTime, safeDuration || 1)}
            onChange={handleSeek}
            disabled={safeDuration <= 0}
            aria-label={tr('ভয়েস সময়', 'Seek voice note')}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between text-[10.5px] font-semibold text-[#54656F] tabular-nums">
          <span>
            {formatSec(currentTime)}
            {safeDuration > 0 ? ` / ${formatSec(safeDuration)}` : ''}
          </span>
          {playError && (
            <span className="text-red-600 inline-flex items-center gap-1">
              <AlertCircle className="w-3 h-3" />
              {tr('প্লে হয়নি — ডাউনলোড করে শুনুন', 'Download to play')}
            </span>
          )}
        </div>
      </div>

      {downloadName && (
        <a
          href={blobInfo.url}
          download={`${downloadName}.${ext}`}
          title={tr('ভয়েস ডাউনলোড', 'Download voice note')}
          className="w-9 h-9 rounded-xl bg-[#E8F5E9] hover:bg-[#DCF8C6] text-[#075E54] flex items-center justify-center shrink-0"
        >
          <Download className="w-4 h-4" />
        </a>
      )}
    </div>
  );
};
