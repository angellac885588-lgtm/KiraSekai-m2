import React, { useEffect, useRef, useState } from 'react';
import { Mic, Send, Square, Volume2 } from 'lucide-react';
import {
  MOOD_LABELS,
  type ChatMessage,
  type CompanionMood,
  type CompanionPersona,
} from '../lib/types';

interface ChatPanelProps {
  companion: CompanionPersona;
  mood: CompanionMood;
  messages: ChatMessage[];
  isThinking: boolean;
  isRecording: boolean;
  isTranscribing: boolean;
  speakingMessageId: string | null;
  lastSavedMemoryTitle: string | null;
  errorMessage: string | null;
  onSendText: (text: string) => void;
  onToggleRecord: () => void;
  onSpeakMessage: (message: ChatMessage) => void;
}

const STARTER_PROMPTS = [
  '¿Cómo estuvo tu tarde?',
  'Hoy tuve un día largo',
  'Cuéntame algo curioso',
];

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  companion,
  mood,
  messages,
  isThinking,
  isRecording,
  isTranscribing,
  speakingMessageId,
  lastSavedMemoryTitle,
  errorMessage,
  onSendText,
  onToggleRecord,
  onSpeakMessage,
}) => {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isThinking]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isThinking) return;
    setDraft('');
    onSendText(trimmed);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Message stream */}
      <div className="flex-1 min-h-0 overflow-y-auto scroll-subtle px-4 sm:px-6 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="space-y-4 py-2">
            <div className="max-w-[88%] space-y-1.5">
              <div className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
                <span>{companion.name}</span>
                <span aria-hidden="true"> · </span>
                <span>{MOOD_LABELS[mood]}</span>
              </div>
              <div className="rounded-2xl rounded-tl-md bg-white dark:bg-[#1A1724] border border-black/[0.06] dark:border-white/[0.07] px-4 py-3 text-[15px] leading-relaxed text-[#1A1822] dark:text-[#F5F3F7]">
                {companion.greeting}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => onSendText(prompt)}
                  disabled={isThinking}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 dark:border-white/10 text-xs font-medium text-[#4F4B5E] dark:text-[#CFC9DC] hover:bg-black/5 dark:hover:bg-white/5 transition whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isSpeakingThis = speakingMessageId === msg.id;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-1`}
              >
                <div className="flex items-center gap-2 text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8] px-1">
                  <span>{isUser ? 'Tú' : companion.name}</span>
                  {msg.source === 'voice' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Voz</span>
                    </>
                  )}
                  {msg.source === 'camera' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Explorador</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatTime(msg.createdAt)}</span>
                </div>

                <div
                  className={`max-w-[86%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
                    isUser
                      ? 'rounded-tr-md bg-[#E87A90] text-[#140D14] font-medium'
                      : 'rounded-tl-md bg-white dark:bg-[#1A1724] border border-black/[0.06] dark:border-white/[0.07] text-[#1A1822] dark:text-[#F5F3F7]'
                  }`}
                >
                  {msg.imagePreviewUrl && (
                    <img
                      src={msg.imagePreviewUrl}
                      alt="Captura del modo explorador"
                      className="mb-2.5 w-full max-w-[240px] rounded-xl object-cover aspect-[4/3]"
                    />
                  )}
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                </div>

                {!isUser && (
                  <button
                    onClick={() => onSpeakMessage(msg)}
                    disabled={isSpeakingThis}
                    className="inline-flex items-center gap-1.5 min-h-[32px] px-2 text-xs text-[#6E6A7C] dark:text-[#A9A3B8] hover:text-[#E87A90] dark:hover:text-[#E87A90] transition cursor-pointer disabled:opacity-60"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>{isSpeakingThis ? 'Reproduciendo…' : 'Escuchar'}</span>
                  </button>
                )}
              </div>
            );
          })
        )}

        {isThinking && (
          <div className="flex flex-col items-start space-y-1">
            <span className="text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8] px-1">
              {companion.name} está escribiendo…
            </span>
            <div className="rounded-2xl rounded-tl-md bg-white dark:bg-[#1A1724] border border-black/[0.06] dark:border-white/[0.07] px-4 py-3 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#A9A3B8] animate-bounce" />
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#A9A3B8] animate-bounce"
                style={{ animationDelay: '120ms' }}
              />
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#A9A3B8] animate-bounce"
                style={{ animationDelay: '240ms' }}
              />
            </div>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Subtle feedback lines (no pills) */}
      {(lastSavedMemoryTitle || errorMessage || isRecording || isTranscribing) && (
        <div className="px-4 sm:px-6 pb-1.5 text-xs">
          {errorMessage ? (
            <p className="text-[#B83A52] dark:text-[#F296A7]">{errorMessage}</p>
          ) : isRecording ? (
            <p className="text-[#E87A90]">Grabando nota de voz… pulsa de nuevo para enviar.</p>
          ) : isTranscribing ? (
            <p className="text-[#6E6A7C] dark:text-[#A9A3B8]">Transcribiendo tu voz…</p>
          ) : lastSavedMemoryTitle ? (
            <p className="text-[#6E6A7C] dark:text-[#A9A3B8]">
              Nuevo recuerdo guardado: <span className="text-[#1A1822] dark:text-[#F5F3F7] font-medium">{lastSavedMemoryTitle}</span>
            </p>
          ) : null}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 px-4 sm:px-6 py-3 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center gap-2 bg-[#F6F5F8] dark:bg-[#0E0D14]"
      >
        <button
          type="button"
          onClick={onToggleRecord}
          disabled={isThinking || isTranscribing}
          aria-label={isRecording ? 'Detener grabación de voz' : 'Hablar por micrófono'}
          className={`min-h-[44px] min-w-[44px] shrink-0 rounded-xl flex items-center justify-center transition cursor-pointer disabled:opacity-40 ${
            isRecording
              ? 'bg-[#E87A90] text-[#140D14]'
              : 'bg-white dark:bg-[#1A1724] border border-black/[0.08] dark:border-white/[0.08] text-[#1A1822] dark:text-[#F5F3F7] hover:border-[#E87A90]/60'
          }`}
        >
          {isRecording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-5 h-5" />}
        </button>

        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={600}
          placeholder={`Escríbele a ${companion.name}…`}
          disabled={isThinking || isRecording}
          className="flex-1 min-w-0 min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#1A1724] border border-black/[0.08] dark:border-white/[0.08] text-[15px] text-[#1A1822] dark:text-[#F5F3F7] placeholder:text-[#8E899B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E87A90]/50"
        />

        <button
          type="submit"
          disabled={!draft.trim() || isThinking || isRecording}
          aria-label="Enviar mensaje"
          className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl bg-[#E87A90] text-[#140D14] flex items-center justify-center hover:opacity-90 disabled:opacity-35 transition cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
