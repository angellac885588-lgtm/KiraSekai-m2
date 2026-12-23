import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, RefreshCw, Volume2 } from 'lucide-react';
import { HERO_BACKDROP_URL } from '../lib/companions';
import type { CompanionPersona } from '../lib/types';

interface ExplorerViewProps {
  companion: CompanionPersona;
  isAnalyzing: boolean;
  lastReaction: {
    imagePreviewUrl: string;
    reply: string;
    newMemoryCount: number;
  } | null;
  errorMessage: string | null;
  onCapture: (params: { imageBase64: string; mimeType: string; prompt: string }) => void;
  onReplayReaction: () => void;
  isSpeaking: boolean;
}

export const ExplorerView: React.FC<ExplorerViewProps> = ({
  companion,
  isAnalyzing,
  lastReaction,
  errorMessage,
  onCapture,
  onReplayReaction,
  isSpeaking,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async (mode: 'environment' | 'user') => {
    stopCamera();
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Tu navegador no permite acceso directo a la cámara. Puedes subir una foto.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraActive(true);
    } catch {
      setCameraError('No se pudo abrir la cámara. Verifica el permiso o selecciona una foto.');
    }
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const handleFlipCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive) {
      void startCamera(next);
    }
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !cameraActive || isAnalyzing) return;
    const w = Math.min(960, video.videoWidth || 640);
    const scale = w / (video.videoWidth || 640);
    const h = Math.round((video.videoHeight || 480) * scale);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const note = prompt.trim();
    setPrompt('');
    onCapture({ imageBase64: dataUrl, mimeType: 'image/jpeg', prompt: note });
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const mimeType =
        file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
      const note = prompt.trim();
      setPrompt('');
      onCapture({ imageBase64: reader.result, mimeType, prompt: note });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="h-full overflow-y-auto scroll-subtle px-4 sm:px-6 py-5 space-y-6">
      <div className="space-y-1">
        <h2 className="font-display text-2xl font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
          Modo Explorador
        </h2>
        <p className="text-sm text-[#6E6A7C] dark:text-[#A9A3B8] max-w-xl">
          Muéstrale a {companion.name} tu entorno, un café o algo que estés viendo. Ella reacciona al instante y guarda los detalles importantes.
        </p>
      </div>

      {/* Camera / Preview Viewport */}
      <div className="relative rounded-2xl overflow-hidden bg-[#12101A] aspect-[4/3] w-full max-w-2xl border border-black/[0.08] dark:border-white/[0.08]">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
        />

        {!cameraActive && (
          <div className="absolute inset-0">
            <img
              src={lastReaction?.imagePreviewUrl || HERO_BACKDROP_URL}
              alt="Vista previa de Explorador"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-55"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0E0D14]/90 via-[#0E0D14]/35 to-transparent flex flex-col items-center justify-center p-6 text-center gap-4">
              <p className="text-sm text-[#E9E4F0] max-w-xs">
                {cameraError
                  ? cameraError
                  : `Activa la cámara o elige una imagen para que ${companion.name} la mire contigo.`}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => void startCamera(facingMode)}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#E87A90] text-[#140D14] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 transition cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Abrir cámara</span>
                </button>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white/15 backdrop-blur-sm border border-white/20 text-[#F5F3F7] text-sm font-medium inline-flex items-center gap-2 hover:bg-white/20 transition cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>Subir foto</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {cameraActive && (
          <div className="absolute top-3 right-3 flex items-center gap-2">
            <button
              onClick={handleFlipCamera}
              aria-label="Cambiar entre cámara frontal y trasera"
              className="min-h-[44px] min-w-[44px] rounded-full bg-black/45 backdrop-blur-md text-white border border-white/15 flex items-center justify-center hover:bg-black/60 transition cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={stopCamera}
              className="min-h-[44px] px-4 rounded-full bg-black/45 backdrop-blur-md text-white border border-white/15 text-xs font-medium hover:bg-black/60 transition cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        )}
      </div>

      <canvas ref={canvasRef} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={handleFilePicked}
        className="hidden"
      />

      {/* Optional context input & shutter */}
      <div className="max-w-2xl space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            maxLength={240}
            placeholder="Opcional: ¿qué quieres decirle sobre esto?"
            disabled={isAnalyzing}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#1A1724] border border-black/[0.08] dark:border-white/[0.08] text-sm text-[#1A1822] dark:text-[#F5F3F7] placeholder:text-[#8E899B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E87A90]/50"
          />
          {cameraActive ? (
            <button
              onClick={handleCaptureFrame}
              disabled={isAnalyzing}
              className="min-h-[44px] px-6 rounded-xl bg-[#E87A90] text-[#140D14] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 transition whitespace-nowrap cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>{isAnalyzing ? 'Mirando…' : 'Mostrar esto'}</span>
            </button>
          ) : (
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isAnalyzing}
              className="min-h-[44px] px-6 rounded-xl bg-white dark:bg-[#1A1724] border border-black/[0.08] dark:border-white/[0.08] text-sm font-medium inline-flex items-center justify-center gap-2 hover:border-[#E87A90]/60 disabled:opacity-50 transition whitespace-nowrap cursor-pointer"
            >
              <ImagePlus className="w-4 h-4" />
              <span>{isAnalyzing ? 'Analizando…' : 'Elegir foto'}</span>
            </button>
          )}
        </div>

        {errorMessage && (
          <p className="text-xs text-[#B83A52] dark:text-[#F296A7]">{errorMessage}</p>
        )}
      </div>

      {/* Latest Reaction */}
      {lastReaction && (
        <div className="max-w-2xl rounded-2xl bg-white dark:bg-[#16141F] border border-black/[0.07] dark:border-white/[0.07] p-5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
              <span>Reacción de {companion.name}</span>
              {lastReaction.newMemoryCount > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="tabular-nums">
                    +{lastReaction.newMemoryCount} recuerdo{lastReaction.newMemoryCount > 1 ? 's' : ''}
                  </span>
                </>
              )}
            </div>
            <button
              onClick={onReplayReaction}
              disabled={isSpeaking}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-medium text-[#E87A90] hover:bg-[#E87A90]/10 transition cursor-pointer disabled:opacity-50"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{isSpeaking ? 'Sonando…' : 'Escuchar'}</span>
            </button>
          </div>
          <p className="text-[15px] leading-relaxed text-[#1A1822] dark:text-[#F5F3F7]">
            {lastReaction.reply}
          </p>
        </div>
      )}
    </div>
  );
};
