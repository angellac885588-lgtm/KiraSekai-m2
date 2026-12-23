import React, { useState } from 'react';
import { User } from 'lucide-react';
import type { CompanionMood, CompanionPersona } from '../lib/types';

interface CompanionPortraitProps {
  companion: CompanionPersona;
  mood?: CompanionMood;
  isSpeaking?: boolean;
  className?: string;
  imageClassName?: string;
  children?: React.ReactNode;
}

const MOOD_OVERLAY: Record<CompanionMood, string> = {
  neutral: 'from-[#0E0D14]/85 via-[#0E0D14]/15 to-transparent',
  happy: 'from-[#0E0D14]/85 via-[#E8A87A]/10 to-transparent',
  shy: 'from-[#0E0D14]/85 via-[#E87A90]/18 to-transparent',
  curious: 'from-[#0E0D14]/85 via-[#7A9CE8]/12 to-transparent',
  thoughtful: 'from-[#0E0D14]/90 via-[#6F6396]/15 to-transparent',
  teasing: 'from-[#0E0D14]/85 via-[#D86A8C]/16 to-transparent',
};

export const CompanionPortrait: React.FC<CompanionPortraitProps> = ({
  companion,
  mood = 'neutral',
  isSpeaking = false,
  className = '',
  imageClassName = '',
  children,
}) => {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={`relative overflow-hidden bg-[#16141F] ${className}`}
    >
      {!failed ? (
        <img
          key={companion.portraitUrl}
          src={companion.portraitUrl}
          alt={`Retrato de ${companion.name}`}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover object-top select-none transition-transform duration-700 animate-companion-breathe ${
            isSpeaking ? 'brightness-[1.05]' : ''
          } ${imageClassName}`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#1C1829] via-[#261E31] to-[#12101A] text-[#A9A3B8] p-6 text-center gap-3">
          <User className="w-12 h-12 opacity-60" />
          <span className="font-display text-lg font-semibold text-[#F5F3F7]">
            {companion.name}
          </span>
        </div>
      )}

      {/* Measured contrast scrim for crisp overlaid typography */}
      <div
        className={`pointer-events-none absolute inset-0 bg-gradient-to-t transition-opacity duration-500 ${MOOD_OVERLAY[mood]}`}
      />
      {children}
    </div>
  );
};
