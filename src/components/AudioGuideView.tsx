import { useEffect, useRef, useState } from 'react';
import { Volume2, Play, Pause, Download, AlertCircle, Loader2, RotateCcw } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

type AudioGuideMode = 'overview' | 'architecture' | 'podcast';
type VoiceOption = 'Kore' | 'Puck' | 'Charon' | 'Zephyr';

interface ScriptSection {
  title: string;
  speaker?: string;
  text: string;
}

interface AudioGuideCatalogItem {
  id: AudioGuideMode;
  label: string;
  subtitle: string;
  sections: ScriptSection[];
}

interface GeneratedAudioResponse {
  mode: AudioGuideMode;
  model: string;
  mimeType: string;
  audioBase64: string;
  title: string;
  subtitle: string;
  sections: ScriptSection[];
  transcript: string;
}

export function AudioGuideView() {
  const [catalog, setCatalog] = useState<AudioGuideCatalogItem[]>([]);
  const [mode, setMode] = useState<AudioGuideMode>('overview');
  const [voice, setVoice] = useState<VoiceOption>('Kore');
  const [audioData, setAudioData] = useState<GeneratedAudioResponse | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  useEffect(() => {
    void apiRequest<{ data: AudioGuideCatalogItem[] }>('/audio-overview/scripts')
      .then((res) => setCatalog(res.data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const activeScript = catalog.find((item) => item.id === mode);

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);

    try {
      const res = await apiRequest<{ data: GeneratedAudioResponse }>('/audio-overview', {
        method: 'POST',
        body: JSON.stringify({ mode, voice }),
      });

      if (audioUrl) URL.revokeObjectURL(audioUrl);

      const binary = atob(res.data.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: res.data.mimeType || 'audio/wav' });
      const nextUrl = URL.createObjectURL(blob);

      setAudioData(res.data);
      setAudioUrl(nextUrl);

      window.setTimeout(() => {
        if (audioRef.current) {
          audioRef.current.playbackRate = playbackRate;
          void audioRef.current.play().catch(() => {});
        }
      }, 100);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to generate the audio explanation right now.',
      );
    } finally {
      setLoading(false);
    }
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const handleSeek = (next: number) => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = next;
    setCurrentTime(next);
  };

  const handleSpeed = (rate: number) => {
    setPlaybackRate(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  };

  const handleDownload = () => {
    if (!audioUrl || !audioData) return;
    const link = document.createElement('a');
    link.href = audioUrl;
    link.download = `meridian-air-${audioData.mode}.wav`;
    link.click();
  };

  const fmtTime = (sec: number) => {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0B1B2E] sm:text-3xl">
          Audio project guide
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
          Listen to a spoken walkthrough of Meridian Air—covering the traveler booking journey,
          database architecture, security safeguards, and staff operations.
        </p>
      </div>

      {/* Mode Selection */}
      <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
        {(
          [
            {
              id: 'overview' as const,
              title: 'Project overview',
              desc: 'Clear summary of booking, seat holds, e-tickets, staff console, and admin tools.',
            },
            {
              id: 'architecture' as const,
              title: 'Technical deep dive',
              desc: 'PostgreSQL schema, atomic transactions, idempotency, API docs, Docker & AWS setup.',
            },
            {
              id: 'podcast' as const,
              title: 'Two-host podcast',
              desc: 'Conversational walkthrough between two speakers (Alex & Sam).',
            },
          ]
        ).map((item) => {
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setMode(item.id)}
              className={`cursor-pointer rounded-xl border p-5 text-left transition-colors ${
                active
                  ? 'border-[#1D4ED8] bg-blue-50/40 ring-1 ring-[#1D4ED8]'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="font-display text-base font-semibold text-[#0B1B2E]">{item.title}</div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Controls & Player */}
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {mode !== 'podcast' ? (
              <div className="flex items-center gap-2">
                <label htmlFor="voice-select" className="text-xs font-medium text-slate-700">
                  Narrator voice
                </label>
                <select
                  id="voice-select"
                  value={voice}
                  onChange={(e) => setVoice(e.target.value as VoiceOption)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  <option value="Kore">Kore (Warm & clear)</option>
                  <option value="Puck">Puck (Bright & upbeat)</option>
                  <option value="Charon">Charon (Calm & deep)</option>
                  <option value="Zephyr">Zephyr (Crisp & modern)</option>
                </select>
              </div>
            ) : (
              <span className="text-xs font-medium text-slate-600">
                Voices: Alex (Puck) & Sam (Kore)
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGenerate()}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Generating audio...
              </>
            ) : audioUrl ? (
              <>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Regenerate audio
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                Generate & play audio
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="mt-5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {audioUrl && audioData && (
          <div className="mt-6 rounded-xl border border-slate-200 bg-[#F6F8FB] p-5">
            <audio
              ref={audioRef}
              src={audioUrl}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
            />

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause audio' : 'Play audio'}
                className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#0B1B2E] text-white transition-colors hover:bg-[#152B46]"
              >
                {playing ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
              </button>

              <div className="min-w-[200px] flex-1">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#0B1B2E]">{audioData.title}</span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {fmtTime(currentTime)} / {fmtTime(duration)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.1}
                  value={currentTime}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  aria-label="Seek audio position"
                  className="mt-2 w-full accent-[#1D4ED8]"
                />
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-white p-1 border border-slate-200">
                  {[1, 1.25, 1.5].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => handleSpeed(rate)}
                      className={`cursor-pointer rounded px-2 py-1 font-mono text-xs transition-colors ${
                        playbackRate === rate
                          ? 'bg-[#0B1B2E] text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  WAV
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Readable Script Transcript */}
      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-lg font-semibold text-[#0B1B2E]">
          {activeScript?.label || 'Narration script'}
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          {activeScript?.subtitle || 'Follow along with the transcript while listening.'}
        </p>

        <div className="mt-5 space-y-5 divide-y divide-slate-100">
          {(audioData?.mode === mode ? audioData.sections : activeScript?.sections ?? []).map(
            (sec, idx) => (
              <div key={idx} className={idx > 0 ? 'pt-5' : ''}>
                <div className="text-xs font-semibold text-[#0B1B2E]">
                  {sec.speaker ? `${sec.speaker} · ` : ''}
                  {sec.title}
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                  {sec.text.replace(/<breath>|\|mhm\|/g, '').replace(/\s{2,}/g, ' ').trim()}
                </p>
              </div>
            ),
          )}
        </div>
      </section>
    </div>
  );
}
