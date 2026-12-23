import React from 'react';
import { Mic, PhoneOff, Square, Volume2 } from 'lucide-react';
import { CompanionPortrait } from './CompanionPortrait';
import { MOOD_LABELS, type CompanionMood, type CompanionPersona } from '../lib/types';

interface VoiceCallModalProps {
  open: boolean;
  companion: CompanionPersona;
  mood: CompanionMood;
  lastReply: string;
  isRecording: boolean;
  isThinking: boolean;
  isSpeaking: boolean;
  errorMessage: string | null;
  onToggleRecord: () => void;
  onReplayLast: () => void;
  onClose: () => void;
}

export const VoiceCallModal: React.FC<VoiceCallModalProps> = ({
  open,
  companion,
  mood,
  lastReply,
  isRecording,
  isThinking,
  isSpeaking,
  errorMessage,
  onToggleRecord,
  onReplayLast,
  onClose,
}) => {
  if (!open) return null;

  const statusText = isRecording
    ? 'Escuchando… pulsa para enviar'
    : isThinking
      ? `${companion.name} está pensando…`
      : isSpeaking
        ? `${companion.name} está hablando`
        : 'Pulsa el micrófono para hablar';

  return (
    <div className="fixed inset-0 z-50 bg-[#0E0D14] flex flex-col">
      <div className="relative flex-1 min-h-0 max-w-lg w-full mx-auto flex flex-col">
        <CompanionPortrait
          companion={companion}
          mood={mood}
          isSpeaking={isSpeaking}
          className="absolute inset-0 w-full h-full"
        />

        {/* Top Header */}
        <div className="relative z-10 flex items-center justify-between px-5 pt-6 pt-safe">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F5F3F7]">
              {companion.name}
            </h2>
            <p className="text-xs text-[#E5DFE9]/80">
              Llamada de voz · {MOOD_LABELS[mood]}
            </p>
          </div>
          <button
            onClick={onReplayLast}
            disabled={!lastReply || isSpeaking}
            aria-label="Volver a escuchar última respuesta"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-black/35 backdrop-blur-md text-[#F5F3F7] border border-white/15 hover:bg-black/50 disabled:opacity-40 transition cursor-pointer"
          >
            <Volume2 className="w-5 h-5" />
          </button>
        </div>

        {/* Bottom Subtitle & Voice Controls */}
        <div className="relative z-10 mt-auto px-6 pb-10 pb-safe space-y-6">
          <div className="space-y-3 text-center">
            {(isSpeaking || isRecording) && (
              <div className="flex items-center justify-center gap-1 h-7" aria-hidden="true">
                {[0, 120, 240, 80, 180].map((delay, idx) => (
                  <span
                    key={idx}
                    style={{ animationDelay: `${delay}ms` }}
                    className={`w-1 rounded-full animate-voice-bar ${
                      isRecording ? 'h-6 bg-[#E87A90]' : 'h-6 bg-[#F5F3F7]'
                    }`}
                  />
                ))}
              </div>
            )}
            <p className="text-base sm:text-lg leading-relaxed text-[#F5F3F7] font-medium text-balance drop-shadow">
              {lastReply || companion.greeting}
            </p>
            <p className="text-xs text-[#D5CFE0]">
              {errorMessage ? errorMessage : statusText}
            </p>
          </div>

          <div className="flex items-center justify-center gap-8">
            <button
              onClick={onToggleRecord}
              disabled={isThinking}
              aria-label={isRecording ? 'Detener y enviar voz' : 'Hablar'}
              className={`min-h-[68px] min-w-[68px] rounded-full flex items-center justify-center transition active:scale-95 disabled:opacity-50 cursor-pointer ${
                isRecording
                  ? 'bg-[#E87A90] text-[#120D14]'
                  : 'bg-white/95 text-[#14111B]'
              }`}
            >
              {isRecording ? (
                <Square className="w-6 h-6 fill-current" />
              ) : (
                <Mic className="w-7 h-7" />
              )}
            </button>

            <button
              onClick={onClose}
              aria-label="Finalizar llamada"
              className="min-h-[56px] min-w-[56px] rounded-full bg-[#C94B63] text-white flex items-center justify-center hover:brightness-110 active:scale-95 transition cursor-pointer"
            >
              <PhoneOff className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
