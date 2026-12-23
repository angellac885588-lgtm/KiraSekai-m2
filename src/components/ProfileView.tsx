import React, { useState } from 'react';
import { Check, LogIn, LogOut, Moon, Sun, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react';
import { COMPANION_LIST, COMPANIONS } from '../lib/companions';
import { getBondProgress, type CompanionId, type UserProfile } from '../lib/types';
import { PWAInstallButton } from './PWAInstallButton';

interface ProfileViewProps {
  profile: UserProfile;
  isSignedIn: boolean;
  userEmail: string | null;
  authBusy: boolean;
  onSelectCompanion: (id: CompanionId) => void;
  onUpdateName: (name: string) => void;
  onToggleAutoSpeak: () => void;
  onToggleTheme: () => void;
  manualOffline: boolean;
  onToggleManualOffline: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  isSignedIn,
  userEmail,
  authBusy,
  onSelectCompanion,
  onUpdateName,
  onToggleAutoSpeak,
  onToggleTheme,
  manualOffline,
  onToggleManualOffline,
  onSignIn,
  onSignOut,
}) => {
  const [nameInput, setNameInput] = useState(profile.displayName);
  const [savedNotice, setSavedNotice] = useState(false);

  const bond = getBondProgress(profile.bondXp);
  const activeCompanion = COMPANIONS[profile.activeCompanionId];

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameInput.trim();
    if (!cleaned) return;
    onUpdateName(cleaned);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="h-full overflow-y-auto scroll-subtle px-4 sm:px-6 py-5 space-y-8">
      {/* Bond summary */}
      <section className="rounded-2xl bg-white dark:bg-[#16141F] border border-black/[0.07] dark:border-white/[0.07] p-5 space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
              Vínculo con {activeCompanion.name} · Nivel {bond.level}
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
              {bond.tierName}
            </h2>
          </div>
          <p className="font-mono text-sm tabular-nums text-[#6E6A7C] dark:text-[#A9A3B8]">
            {bond.currentLevelXp} / {bond.nextLevelXp} XP
          </p>
        </div>
        <div className="h-2 rounded-full bg-black/[0.07] dark:bg-white/[0.08] overflow-hidden">
          <div
            className="h-full rounded-full bg-[#E87A90] transition-all duration-500"
            style={{ width: `${bond.percent}%` }}
          />
        </div>
        <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
          Tu vínculo crece con cada charla, nota de voz y foto compartida en el Modo Explorador.
        </p>
      </section>

      {/* Companion selector */}
      <section className="space-y-3">
        <h3 className="font-display text-lg font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
          Elige tu compañera
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {COMPANION_LIST.map((comp) => {
            const isActive = comp.id === profile.activeCompanionId;
            return (
              <button
                key={comp.id}
                onClick={() => onSelectCompanion(comp.id)}
                className={`group text-left rounded-2xl overflow-hidden border transition cursor-pointer ${
                  isActive
                    ? 'border-[#E87A90] bg-white dark:bg-[#1A1724]'
                    : 'border-black/[0.07] dark:border-white/[0.07] bg-white dark:bg-[#16141F] hover:border-black/20 dark:hover:border-white/20'
                }`}
              >
                <div className="relative aspect-[4/3] overflow-hidden bg-[#12101A]">
                  <img
                    src={comp.portraitUrl}
                    alt={comp.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                  />
                  {isActive && (
                    <span className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-[#E87A90] text-[#140D14] flex items-center justify-center">
                      <Check className="w-4 h-4 stroke-[2.5]" />
                    </span>
                  )}
                </div>
                <div className="p-3.5 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-display text-base font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
                      {comp.name}
                    </span>
                    <span className="text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8] truncate">
                      {comp.archetype}
                    </span>
                  </div>
                  <p className="text-xs text-[#4F4B5E] dark:text-[#B9B3C7] leading-relaxed">
                    {comp.tagline}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Preferences */}
      <section className="space-y-4">
        <h3 className="font-display text-lg font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
          Ajustes
        </h3>

        <form onSubmit={handleSaveName} className="space-y-1.5">
          <label className="text-xs font-medium text-[#4F4B5E] dark:text-[#C5BFD3]">
            Cómo te llama tu compañera
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              maxLength={40}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#1A1724] border border-black/[0.08] dark:border-white/[0.08] text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E87A90]/50"
            />
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-sm font-medium hover:opacity-90 transition cursor-pointer whitespace-nowrap"
            >
              {savedNotice ? 'Guardado' : 'Guardar'}
            </button>
          </div>
        </form>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-b border-black/[0.06] dark:border-white/[0.06]">
          <button
            onClick={onToggleAutoSpeak}
            className="w-full py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
          >
            <div className="flex items-center gap-3">
              {profile.autoSpeak ? (
                <Volume2 className="w-5 h-5 text-[#E87A90]" />
              ) : (
                <VolumeX className="w-5 h-5 text-[#8E899B]" />
              )}
              <div>
                <p className="text-sm font-medium text-[#1A1822] dark:text-[#F5F3F7]">
                  Voz automática
                </p>
                <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
                  Reproduce en voz alta cada respuesta nueva
                </p>
              </div>
            </div>
            <span className="text-xs font-medium text-[#6E6A7C] dark:text-[#A9A3B8]">
              {profile.autoSpeak ? 'Activada' : 'Apagada'}
            </span>
          </button>

          <button
            onClick={onToggleTheme}
            className="w-full py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
          >
            <div className="flex items-center gap-3">
              {profile.theme === 'dark' ? (
                <Moon className="w-5 h-5 text-[#E87A90]" />
              ) : (
                <Sun className="w-5 h-5 text-[#E87A90]" />
              )}
              <div>
                <p className="text-sm font-medium text-[#1A1822] dark:text-[#F5F3F7]">
                  Apariencia
                </p>
                <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
                  Alterna entre tema nocturno y diurno
                </p>
              </div>
            </div>
            <span className="text-xs font-medium text-[#6E6A7C] dark:text-[#A9A3B8]">
              {profile.theme === 'dark' ? 'Oscuro' : 'Claro'}
            </span>
          </button>

          <button
            onClick={onToggleManualOffline}
            className="w-full py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
          >
            <div className="flex items-center gap-3">
              {manualOffline ? (
                <WifiOff className="w-5 h-5 text-[#E87A90]" />
              ) : (
                <Wifi className="w-5 h-5 text-[#8E899B]" />
              )}
              <div>
                <p className="text-sm font-medium text-[#1A1822] dark:text-[#F5F3F7]">
                  Modo sin conexión
                </p>
                <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
                  Usa respuestas cálidas locales y la voz de tu teléfono
                </p>
              </div>
            </div>
            <span className="text-xs font-medium text-[#6E6A7C] dark:text-[#A9A3B8]">
              {manualOffline ? 'Activado' : 'Automático'}
            </span>
          </button>
        </div>
      </section>

      {/* Cloud Sync & Android Install */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4">
        <div className="rounded-2xl bg-white dark:bg-[#16141F] border border-black/[0.07] dark:border-white/[0.07] p-5 space-y-3">
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
              Sincronización en la nube
            </h3>
            <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8] leading-relaxed">
              {isSignedIn
                ? `Conectado como ${userEmail || 'tu cuenta'}. Tus recuerdos y vínculo se guardan en la nube.`
                : 'Inicia sesión con Google para conservar tus recuerdos y tu vínculo en cualquier dispositivo.'}
            </p>
          </div>
          {isSignedIn ? (
            <button
              onClick={onSignOut}
              disabled={authBusy}
              className="w-full min-h-[44px] rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-sm font-medium inline-flex items-center justify-center gap-2 hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              <LogOut className="w-4 h-4" />
              <span>Cerrar sesión</span>
            </button>
          ) : (
            <button
              onClick={onSignIn}
              disabled={authBusy}
              className="w-full min-h-[44px] rounded-xl bg-[#1A1822] dark:bg-[#F5F3F7] text-white dark:text-[#12101A] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              <span>{authBusy ? 'Conectando…' : 'Continuar con Google'}</span>
            </button>
          )}
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#16141F] border border-black/[0.07] dark:border-white/[0.07] p-5 flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
              Instalar en Android
            </h3>
            <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8] leading-relaxed">
              Úsala a pantalla completa desde tu pantalla de inicio, igual que una app nativa.
            </p>
          </div>
          <PWAInstallButton variant="card" />
        </div>
      </section>
    </div>
  );
};
