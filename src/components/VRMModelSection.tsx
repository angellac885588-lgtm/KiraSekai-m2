import React, { useRef, useState } from 'react';
import { Box, Check, Trash2, Upload } from 'lucide-react';
import type { StoredVRMMeta } from '../lib/vrmStore';

interface VRMModelSectionProps {
  models: StoredVRMMeta[];
  activeVrmId: string | null;
  loadingVrm: boolean;
  vrmError: string | null;
  onUploadVRM: (file: File) => void;
  onSelectVRM: (id: string | null) => void;
  onDeleteVRM: (id: string) => void;
}

function formatSizeMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export const VRMModelSection: React.FC<VRMModelSectionProps> = ({
  models,
  activeVrmId,
  loadingVrm,
  vrmError,
  onUploadVRM,
  onSelectVRM,
  onDeleteVRM,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLocalError(null);
    if (!/\.vrm$/i.test(file.name)) {
      setLocalError('Selecciona un archivo con extensión .vrm');
      return;
    }
    if (file.size > 60 * 1024 * 1024) {
      setLocalError('El archivo supera el límite recomendado de 60 MB.');
      return;
    }
    onUploadVRM(file);
  };

  return (
    <section className="px-4 sm:px-6 pt-5 pb-2 space-y-3 border-b border-black/[0.06] dark:border-white/[0.06]">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-0.5">
          <h3 className="font-display text-lg font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
            Modelo 3D (VRM)
          </h3>
          <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
            Importa tu propio avatar .vrm (VRoid o Booth). Se guarda localmente en tu dispositivo.
          </p>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={loadingVrm}
          className="min-h-[42px] px-4 rounded-xl bg-[#E87A90] text-[#140D14] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50 transition whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{loadingVrm ? 'Cargando…' : 'Subir .vrm'}</span>
        </button>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept=".vrm,model/gltf-binary"
        onChange={handleFileChange}
        className="hidden"
      />

      {(localError || vrmError) && (
        <p className="text-xs text-[#B83A52] dark:text-[#F296A7]">
          {localError || vrmError}
        </p>
      )}

      <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
        {/* Built-in procedural anime avatar option */}
        <button
          type="button"
          onClick={() => onSelectVRM(null)}
          className="w-full py-3 flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] flex items-center justify-center shrink-0">
              <Box className="w-4 h-4 text-[#E87A90]" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#1A1822] dark:text-[#F5F3F7] truncate">
                Avatar integrado
              </p>
              <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
                Estética anime cel-shaded incluida
              </p>
            </div>
          </div>
          {activeVrmId === null && (
            <span className="w-7 h-7 rounded-full bg-[#E87A90] text-[#140D14] flex items-center justify-center shrink-0">
              <Check className="w-4 h-4 stroke-[2.5]" />
            </span>
          )}
        </button>

        {/* User-imported VRM models */}
        {models.map((m) => {
          const isActive = activeVrmId === m.id;
          return (
            <div
              key={m.id}
              className="py-3 flex items-center justify-between gap-3"
            >
              <button
                type="button"
                onClick={() => onSelectVRM(m.id)}
                className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] flex items-center justify-center shrink-0">
                  <Box className="w-4 h-4 text-[#A594D6]" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#1A1822] dark:text-[#F5F3F7] truncate">
                    {m.name}
                  </p>
                  <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8] font-mono tabular-nums">
                    VRM · {formatSizeMb(m.sizeBytes)}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {isActive && (
                  <span className="w-7 h-7 rounded-full bg-[#E87A90] text-[#140D14] flex items-center justify-center">
                    <Check className="w-4 h-4 stroke-[2.5]" />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onDeleteVRM(m.id)}
                  aria-label={`Eliminar ${m.name}`}
                  className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-[#6E6A7C] dark:text-[#A9A3B8] hover:bg-[#E87A90]/15 hover:text-[#C94B63] transition cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
