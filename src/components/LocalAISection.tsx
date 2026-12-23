import React, { useState } from 'react';
import {
  Brain,
  Check,
  Download,
  Mic,
  Play,
  Sparkles,
  Trash2,
  Volume2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  LOCAL_VOICE_OPTIONS,
  type LocalAIPrefs,
  type LocalVoiceOptionId,
  type ProgressState,
} from '../lib/localAI';
import type { VoiceCacheStats } from '../lib/voiceCache';

export type AIMode = 'auto' | 'local';

interface LocalAISectionProps {
  activeCompanionName: string;
  isOfflineMode: boolean;
  aiMode: AIMode;
  onChangeAIMode: (mode: AIMode) => void;
  prefs: LocalAIPrefs;
  onUpdatePrefs: (patch: Partial<LocalAIPrefs>) => void;
  storedVoices: LocalVoiceOptionId[];
  voiceCacheStats: VoiceCacheStats;
  voicePackProgress: ProgressState | null;
  onDownloadVoicePack: () => void;
  onCancelVoicePack: () => void;
  onClearVoicePack: () => void;
  llmReady: boolean;
  llmDevice: 'webgpu' | 'wasm' | null;
  sttReady: boolean;
  voiceProgress: ProgressState | null;
  llmProgress: ProgressState | null;
  sttProgress: ProgressState | null;
  busyVoiceId: LocalVoiceOptionId | null;
  testingVoice: boolean;
  testingVoicePhase?: 'idle' | 'generating' | 'playing';
  systemVoiceLabel?: string | null;
  localError: string | null;
  onDownloadVoice: (id: LocalVoiceOptionId) => void;
  onRemoveVoice: (id: LocalVoiceOptionId) => void;
  onTestVoice: () => void;
  onStopTestVoice?: () => void;
  onSaveLocalSettings?: () => void;
  onDownloadLLM: () => void;
  onClearLLM: () => void;
  onDownloadSTT: () => void;
  onClearSTT: () => void;
}

export const LocalAISection: React.FC<LocalAISectionProps> = ({
  activeCompanionName,
  isOfflineMode,
  aiMode,
  onChangeAIMode,
  prefs,
  onUpdatePrefs,
  storedVoices,
  voiceCacheStats,
  voicePackProgress,
  onDownloadVoicePack,
  onCancelVoicePack,
  onClearVoicePack,
  llmReady,
  llmDevice,
  sttReady,
  voiceProgress,
  llmProgress,
  sttProgress,
  busyVoiceId,
  testingVoice,
  testingVoicePhase = 'idle',
  systemVoiceLabel,
  localError,
  onDownloadVoice,
  onRemoveVoice,
  onTestVoice,
  onStopTestVoice,
  onSaveLocalSettings,
  onDownloadLLM,
  onClearLLM,
  onDownloadSTT,
  onClearSTT,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [justSaved, setJustSaved] = useState(false);
  const selectedVoiceDownloaded = storedVoices.includes(prefs.voiceId);
  const packDownloading = Boolean(voicePackProgress && voicePackProgress.percent < 100);

  const handleExplicitSave = () => {
    onSaveLocalSettings?.();
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1800);
  };

  return (
    <div className="px-4 sm:px-6 pt-5 pb-2 space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="font-display text-lg font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
            IA 100% local en tu teléfono
          </h3>
          <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8] leading-relaxed">
            Descarga modelos compactos una sola vez para conversar y hablar sin internet desde tu Android.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-[#6E6A7C] dark:text-[#A9A3B8] hover:bg-black/5 dark:hover:bg-white/5 shrink-0 cursor-pointer"
        >
          {expanded ? 'Ocultar' : 'Mostrar'}
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => onChangeAIMode('auto')}
          className={`min-h-[48px] px-3 rounded-xl border text-left transition cursor-pointer flex items-center gap-2.5 ${
            aiMode === 'auto'
              ? 'border-[#E87A90] bg-[#E87A90]/12 text-[#1A1822] dark:text-[#F5F3F7]'
              : 'border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#16141F] text-[#4F4B5E] dark:text-[#B9B3C7]'
          }`}
        >
          <Wifi className={`w-4 h-4 shrink-0 ${aiMode === 'auto' ? 'text-[#E87A90]' : ''}`} />
          <div className="min-w-0">
            <p className="text-xs font-semibold truncate">Nube + respaldo</p>
            <p className="text-[10px] opacity-75 truncate">Máxima calidad</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onChangeAIMode('local')}
          className={`min-h-[48px] px-3 rounded-xl border text-left transition cursor-pointer flex items-center gap-2.5 ${
            aiMode === 'local'
              ? 'border-[#E87A90] bg-[#E87A90]/12 text-[#1A1822] dark:text-[#F5F3F7]'
              : 'border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#16141F] text-[#4F4B5E] dark:text-[#B9B3C7]'
          }`}
        >
          <WifiOff className={`w-4 h-4 shrink-0 ${aiMode === 'local' ? 'text-[#E87A90]' : ''}`} />
          <div className="min-w-0">
            <p className="text-xs font-semibold truncate">100% local</p>
            <p className="text-[10px] opacity-75 truncate">Sin internet</p>
          </div>
        </button>
      </div>

      {localError && (
        <p className="text-xs font-medium text-[#C83C5C] dark:text-[#FF9EB1] leading-relaxed">
          {localError}
        </p>
      )}

      {expanded && (
        <div className="space-y-4">
          {/* 0. Current Companion Real Voice Offline Cache Pack */}
          <section className="rounded-2xl bg-white dark:bg-[#16141F] border border-[#E87A90]/35 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Sparkles className="w-5 h-5 text-[#E87A90] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <h4 className="text-sm font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
                    Voz real de {activeCompanionName} sin conexión
                  </h4>
                  <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8] leading-relaxed">
                    La voz de Google en la nube no se puede instalar como archivo local porque solo vive en sus servidores. Por eso guardamos sus clips reales ({voiceCacheStats.packCount}/{voiceCacheStats.totalPackPhrases} del paquete · {voiceCacheStats.count} en total) y cada frase nueva se guarda sola para oírse sin internet.
                  </p>
                </div>
              </div>
              {voiceCacheStats.hasFullPack && (
                <span className="text-[11px] font-semibold text-[#2E8F4E] dark:text-[#6CE588] inline-flex items-center gap-1 shrink-0">
                  <Check className="w-3.5 h-3.5" /> Lista
                </span>
              )}
            </div>

            {voicePackProgress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8]">
                  <span className="truncate">{voicePackProgress.label}</span>
                  <span className="font-mono tabular-nums">{voicePackProgress.percent}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-black/[0.08] dark:bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#E87A90] transition-all duration-200"
                    style={{ width: `${voicePackProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex gap-2">
              {packDownloading ? (
                <button
                  type="button"
                  onClick={onCancelVoicePack}
                  className="flex-1 min-h-[42px] rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-[#1A1822] dark:text-[#F5F3F7] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancelar descarga</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isOfflineMode || voiceCacheStats.hasFullPack}
                  onClick={onDownloadVoicePack}
                  className="flex-1 min-h-[42px] rounded-xl bg-[#E87A90] text-[#140D14] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-45 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {voiceCacheStats.hasFullPack
                      ? `Voz de ${activeCompanionName} descargada`
                      : isOfflineMode
                        ? 'Conéctate para descargar'
                        : `Descargar voz actual (${voiceCacheStats.totalPackPhrases} frases)`}
                  </span>
                </button>
              )}
              {voiceCacheStats.count > 0 && !packDownloading && (
                <button
                  type="button"
                  onClick={onClearVoicePack}
                  aria-label={`Borrar clips guardados de ${activeCompanionName}`}
                  className="min-h-[42px] min-w-[42px] rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-[#6E6A7C] dark:text-[#A9A3B8] hover:text-[#C83C5C] flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </section>

          {/* 1. Local Neural Voice (Anime-tuned Piper/VITS) */}
          <section className="rounded-2xl bg-white dark:bg-[#16141F] border border-black/[0.07] dark:border-white/[0.07] p-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Volume2 className="w-5 h-5 text-[#E87A90] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <h4 className="text-sm font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
                    Voz neural local en español
                  </h4>
                  <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
                    Mucho más suave y expresiva que la voz estándar de Android.
                  </p>
                </div>
              </div>
              {selectedVoiceDownloaded && (
                <span className="text-[11px] font-semibold text-[#2E8F4E] dark:text-[#6CE588] inline-flex items-center gap-1 shrink-0">
                  <Check className="w-3.5 h-3.5" /> Lista
                </span>
              )}
            </div>

            <div className="space-y-2">
              {LOCAL_VOICE_OPTIONS.map((opt) => {
                const downloaded = storedVoices.includes(opt.id);
                const selected = prefs.voiceId === opt.id;
                const downloading = busyVoiceId === opt.id;
                return (
                  <div
                    key={opt.id}
                    className={`rounded-xl border p-3 flex items-center justify-between gap-3 transition ${
                      selected
                        ? 'border-[#E87A90] bg-[#E87A90]/[0.06]'
                        : 'border-black/[0.07] dark:border-white/[0.07]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onUpdatePrefs({ voiceId: opt.id })}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-[#1A1822] dark:text-[#F5F3F7] truncate">
                        {opt.label}
                      </p>
                      <p className="text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8] truncate">
                        {opt.region} · {opt.sizeLabel}
                      </p>
                    </button>

                    {downloaded ? (
                      <button
                        type="button"
                        onClick={() => onRemoveVoice(opt.id)}
                        aria-label={`Eliminar voz ${opt.label}`}
                        className="min-h-[38px] min-w-[38px] rounded-lg text-[#6E6A7C] dark:text-[#A9A3B8] hover:text-[#C83C5C] dark:hover:text-[#FF9EB1] hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(busyVoiceId)}
                        onClick={() => onDownloadVoice(opt.id)}
                        className="min-h-[38px] px-3 rounded-lg bg-[#E87A90] text-[#140D14] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50 shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{downloading ? '…' : 'Bajar'}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {voiceProgress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8]">
                  <span className="truncate">{voiceProgress.label}</span>
                  <span className="font-mono tabular-nums">{voiceProgress.percent}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-black/[0.08] dark:bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#E87A90] transition-all duration-200"
                    style={{ width: `${voiceProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {/* Natural Pitch & Warmth Tuning */}
            <div className="space-y-3 pt-1 border-t border-black/[0.06] dark:border-white/[0.06]">
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-[#1A1822] dark:text-[#F5F3F7]">
                    Tono natural (1.00× = voz real)
                  </span>
                  <span className="font-mono text-[#6E6A7C] dark:text-[#A9A3B8] tabular-nums">
                    {prefs.voicePitch.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.94}
                  max={1.14}
                  step={0.01}
                  value={prefs.voicePitch}
                  onChange={(e) => onUpdatePrefs({ voicePitch: Number(e.target.value) })}
                  className="w-full accent-[#E87A90] cursor-pointer"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-[#1A1822] dark:text-[#F5F3F7]">
                    Suavidad y calidez
                  </span>
                  <span className="font-mono text-[#6E6A7C] dark:text-[#A9A3B8] tabular-nums">
                    {Math.round(prefs.voiceSoftness * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={prefs.voiceSoftness}
                  onChange={(e) => onUpdatePrefs({ voiceSoftness: Number(e.target.value) })}
                  className="w-full accent-[#E87A90] cursor-pointer"
                />
              </label>

              {!selectedVoiceDownloaded && (
                <p className="text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8] leading-snug">
                  Sin voz neural bajada aún: la prueba usará tu clip real guardado o la mejor voz del sistema{systemVoiceLabel ? ` (${systemVoiceLabel})` : ''}.
                </p>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={testingVoice ? onStopTestVoice : onTestVoice}
                  className={`flex-1 min-h-[42px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 cursor-pointer transition ${
                    testingVoice
                      ? 'bg-[#E87A90] text-[#140D14]'
                      : 'bg-black/[0.06] dark:bg-white/[0.08] text-[#1A1822] dark:text-[#F5F3F7]'
                  }`}
                >
                  {testingVoice ? (
                    <>
                      <X className="w-3.5 h-3.5" />
                      <span>
                        {testingVoicePhase === 'generating'
                          ? 'Preparando voz… (toca para cancelar)'
                          : 'Detener muestra'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>
                        {selectedVoiceDownloaded
                          ? 'Probar tono de voz'
                          : 'Probar voz disponible'}
                      </span>
                    </>
                  )}
                </button>
                {onSaveLocalSettings && (
                  <button
                    type="button"
                    onClick={handleExplicitSave}
                    className="min-h-[42px] px-3.5 rounded-xl bg-[#1A1822] dark:bg-[#F5F3F7] text-white dark:text-[#12101A] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{justSaved ? 'Guardado' : 'Guardar'}</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* 2. Local LLM (Qwen2.5-0.5B-Instruct) */}
          <section className="rounded-2xl bg-white dark:bg-[#16141F] border border-black/[0.07] dark:border-white/[0.07] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Brain className="w-5 h-5 text-[#E87A90] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <h4 className="text-sm font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
                    Cerebro local · Qwen2.5 0.5B
                  </h4>
                  <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
                    Conversación libre real dentro del teléfono (~460–490 MB una sola vez).
                    {llmDevice ? ` Motor: ${llmDevice.toUpperCase()}.` : ''}
                  </p>
                </div>
              </div>
              {llmReady && (
                <span className="text-[11px] font-semibold text-[#2E8F4E] dark:text-[#6CE588] inline-flex items-center gap-1 shrink-0">
                  <Check className="w-3.5 h-3.5" /> Activo
                </span>
              )}
            </div>

            {llmProgress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8]">
                  <span className="truncate">{llmProgress.label}</span>
                  <span className="font-mono tabular-nums">{llmProgress.percent}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-black/[0.08] dark:bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#E87A90] transition-all duration-200"
                    style={{ width: `${llmProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                disabled={Boolean(llmProgress && llmProgress.percent < 100) || llmReady}
                onClick={onDownloadLLM}
                className="flex-1 min-h-[42px] rounded-xl bg-[#1A1822] dark:bg-[#F5F3F7] text-white dark:text-[#12101A] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-45 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {llmReady
                    ? 'Cerebro cargado'
                    : prefs.llmCachedHint
                      ? 'Cargar desde caché'
                      : 'Descargar cerebro (~480 MB)'}
                </span>
              </button>
              {(llmReady || prefs.llmCachedHint) && (
                <button
                  type="button"
                  onClick={onClearLLM}
                  aria-label="Borrar cerebro local"
                  className="min-h-[42px] min-w-[42px] rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-[#6E6A7C] dark:text-[#A9A3B8] hover:text-[#C83C5C] flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </section>

          {/* 3. Local STT (Whisper Tiny) */}
          <section className="rounded-2xl bg-white dark:bg-[#16141F] border border-black/[0.07] dark:border-white/[0.07] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Mic className="w-5 h-5 text-[#E87A90] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <h4 className="text-sm font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
                    Oído local · Whisper Tiny
                  </h4>
                  <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
                    Transcribe tu micrófono en español sin internet (~40 MB, opcional).
                  </p>
                </div>
              </div>
              {sttReady && (
                <span className="text-[11px] font-semibold text-[#2E8F4E] dark:text-[#6CE588] inline-flex items-center gap-1 shrink-0">
                  <Check className="w-3.5 h-3.5" /> Activo
                </span>
              )}
            </div>

            {sttProgress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8]">
                  <span className="truncate">{sttProgress.label}</span>
                  <span className="font-mono tabular-nums">{sttProgress.percent}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-black/[0.08] dark:bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#E87A90] transition-all duration-200"
                    style={{ width: `${sttProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                disabled={Boolean(sttProgress && sttProgress.percent < 100) || sttReady}
                onClick={onDownloadSTT}
                className="flex-1 min-h-[42px] rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-[#1A1822] dark:text-[#F5F3F7] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-45 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {sttReady
                    ? 'Oído listo'
                    : prefs.sttCachedHint
                      ? 'Cargar desde caché'
                      : 'Descargar Whisper (~40 MB)'}
                </span>
              </button>
              {(sttReady || prefs.sttCachedHint) && (
                <button
                  type="button"
                  onClick={onClearSTT}
                  aria-label="Borrar Whisper local"
                  className="min-h-[42px] min-w-[42px] rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-[#6E6A7C] dark:text-[#A9A3B8] hover:text-[#C83C5C] flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
