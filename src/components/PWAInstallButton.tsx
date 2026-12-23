import React, { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return variant === 'card' ? (
      <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
        KiraSekai ya está instalada en tu dispositivo.
      </p>
    ) : null;
  }

  const handleAction = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'compact' ? (
        isInstallable || isIOS ? (
          <button
            onClick={handleAction}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#E87A90] text-[#120D14] text-xs font-semibold hover:opacity-90 transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Instalar app</span>
          </button>
        ) : null
      ) : (
        <button
          onClick={handleAction}
          className="w-full min-h-[48px] flex items-center justify-center gap-2.5 rounded-xl bg-[#E87A90] text-[#120D14] text-sm font-semibold hover:opacity-90 active:scale-[0.99] transition cursor-pointer"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{isInstallable ? 'Instalar en Android' : 'Cómo instalar en tu teléfono'}</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#16141F] text-[#1A1822] dark:text-[#F5F3F7] border border-black/10 dark:border-white/10 p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4">
              <h3 className="font-display text-lg font-semibold">
                {isIOS ? 'Instalar en iPhone o iPad' : 'Instalar en Android'}
              </h3>
              <button
                onClick={() => setShowGuide(false)}
                aria-label="Cerrar guía"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#6E6A7C] dark:text-[#A9A3B8] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="text-sm text-[#4F4B5E] dark:text-[#C8C2D6] space-y-2.5 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono text-xs pt-0.5 text-[#E87A90]">01</span>
                  <span>
                    Pulsa <strong className="font-semibold">Compartir</strong>{' '}
                    <Share className="inline w-3.5 h-3.5 mb-0.5" /> en la barra de Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono text-xs pt-0.5 text-[#E87A90]">02</span>
                  <span>
                    Elige <strong className="font-semibold">Añadir a pantalla de inicio</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="text-sm text-[#4F4B5E] dark:text-[#C8C2D6] space-y-2.5 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono text-xs pt-0.5 text-[#E87A90]">01</span>
                  <span>Abre el menú de tu navegador (Chrome) en la esquina superior.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono text-xs pt-0.5 text-[#E87A90]">02</span>
                  <span>
                    Selecciona <strong className="font-semibold">Instalar aplicación</strong> o{' '}
                    <strong className="font-semibold">Añadir a pantalla principal</strong>.
                  </span>
                </li>
              </ol>
            )}
            <button
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#ECEAF0] dark:bg-white/10 text-sm font-medium hover:opacity-90 transition cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};

interface OfflineIndicatorProps {
  manualOffline?: boolean;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ manualOffline = false }) => {
  const isOnline = useOnlineStatus();
  if (isOnline && !manualOffline) return null;
  return (
    <div
      role="status"
      className="pointer-events-none fixed top-11 left-1/2 -translate-x-1/2 z-30 pt-safe flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 border border-white/20 text-[#FFE6EE] text-[11px] font-medium whitespace-nowrap"
    >
      <WifiOff className="w-3 h-3 shrink-0" />
      <span>{!isOnline ? 'Sin conexión · modo local' : 'Modo local activo'}</span>
    </div>
  );
};
