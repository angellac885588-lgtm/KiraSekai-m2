import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FolderUp, Loader2, Play, Sparkles, Trash2, Upload } from 'lucide-react';
import {
  ANIMATION_CATEGORY_LABELS,
  ANIMATION_MOMENT_LABELS,
  ANIMATION_MOMENT_ORDER,
  categoryToMoment,
  type AnimationCategory,
  type AnimationMoment,
  type StoredAnimationMeta,
} from '../lib/animationStore';

interface VRMAnimationsSectionProps {
  animations: StoredAnimationMeta[];
  hasActiveVrm: boolean;
  uploading: boolean;
  analyzing: boolean;
  isOffline: boolean;
  error: string | null;
  onUploadFiles: (files: FileList | File[]) => void;
  onAnalyzeWithAI: () => void;
  onUpdateCategory: (id: string, category: AnimationCategory) => void;
  onPreview: (id: string) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

const CATEGORY_KEYS = Object.keys(ANIMATION_CATEGORY_LABELS) as AnimationCategory[];

export const VRMAnimationsSection: React.FC<VRMAnimationsSectionProps> = ({
  animations,
  hasActiveVrm,
  uploading,
  analyzing,
  isOffline,
  error,
  onUploadFiles,
  onAnalyzeWithAI,
  onUpdateCategory,
  onPreview,
  onDelete,
  onClearAll,
}) => {
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const [collapsedMoments, setCollapsedMoments] = useState<Partial<Record<AnimationMoment, boolean>>>({});

  // Set webkitdirectory via DOM ref so TypeScript stays clean across strict configs
  useEffect(() => {
    const el = folderInputRef.current;
    if (!el) return;
    el.setAttribute('webkitdirectory', '');
    el.setAttribute('directory', '');
  }, []);

  const groupedAnimations = useMemo(() => {
    const map = new Map<AnimationMoment, StoredAnimationMeta[]>();
    for (const anim of animations) {
      const m = anim.moment ?? categoryToMoment(anim.category);
      const list = map.get(m) ?? [];
      list.push(anim);
      map.set(m, list);
    }
    return ANIMATION_MOMENT_ORDER.filter((m) => (map.get(m)?.length ?? 0) > 0).map((moment) => ({
      moment,
      label: ANIMATION_MOMENT_LABELS[moment],
      items: map.get(moment) ?? [],
    }));
  }, [animations]);

  const toggleMoment = (moment: AnimationMoment) => {
    setCollapsedMoments((prev) => ({ ...prev, [moment]: !prev[moment] }));
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (list && list.length > 0) {
      onUploadFiles(Array.from(list));
    }
    e.target.value = '';
  };

  const handleFilesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (list && list.length > 0) {
      onUploadFiles(Array.from(list));
    }
    e.target.value = '';
  };

  const busy = uploading || analyzing;

  return (
    <section className="px-4 sm:px-6 pt-5 pb-4 space-y-3 border-b border-black/[0.06] dark:border-white/[0.06]">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display text-lg font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
            Animaciones 3D ({animations.length})
          </h3>
          {animations.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              disabled={busy}
              className="text-xs font-medium text-[#6E6A7C] dark:text-[#A9A3B8] hover:text-[#C94B63] disabled:opacity-40 transition cursor-pointer"
            >
              Vaciar
            </button>
          )}
        </div>
        <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
          Organizadas por momento para que la IA elija cada gesto con transiciones suaves sin cortes (.vrma, .fbx, .glb, .gltf y .bvh).
        </p>
        {!hasActiveVrm && (
          <p className="text-xs text-[#B57B27] dark:text-[#F0C274] pt-0.5">
            Activa un modelo .vrm arriba para reproducir tus animaciones sobre él.
          </p>
        )}
      </div>

      {/* Hidden inputs for folder & multi-file picker (Android Chrome friendly fallback) */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        onChange={handleFolderChange}
        className="hidden"
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        accept=".vrma,.fbx,.glb,.gltf,.bvh"
        onChange={handleFilesChange}
        className="hidden"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => folderInputRef.current?.click()}
          disabled={uploading}
          className="min-h-[42px] px-4 rounded-xl bg-[#E87A90] text-[#140D14] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
        >
          {uploading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <FolderUp className="w-3.5 h-3.5" />
          )}
          <span>{uploading ? 'Importando…' : 'Subir carpeta'}</span>
        </button>

        <button
          type="button"
          onClick={() => filesInputRef.current?.click()}
          disabled={uploading}
          className="min-h-[42px] px-3.5 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-[#1A1822] dark:text-[#F5F3F7] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-black/[0.1] dark:hover:bg-white/[0.14] disabled:opacity-50 transition cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Archivos</span>
        </button>

        {animations.length > 0 && (
          <button
            type="button"
            onClick={onAnalyzeWithAI}
            disabled={busy || isOffline}
            className="min-h-[42px] px-3.5 rounded-xl bg-[#A594D6]/20 dark:bg-[#A594D6]/25 text-[#4E3C85] dark:text-[#DDD4FA] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#A594D6]/30 disabled:opacity-45 transition cursor-pointer"
          >
            {analyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{analyzing ? 'Ordenando…' : 'Ordenar con IA'}</span>
          </button>
        )}
      </div>

      {error && (
        <p className="text-xs text-[#B83A52] dark:text-[#F296A7]">{error}</p>
      )}

      {groupedAnimations.length > 0 && (
        <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1 pt-1">
          {groupedAnimations.map(({ moment, label, items }) => {
            const isCollapsed = Boolean(collapsedMoments[moment]);
            return (
              <div
                key={moment}
                className="border border-black/[0.07] dark:border-white/[0.08] rounded-xl overflow-hidden bg-black/[0.015] dark:bg-white/[0.02]"
              >
                <button
                  type="button"
                  onClick={() => toggleMoment(moment)}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-[#6E6A7C] dark:text-[#A9A3B8] shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-[#6E6A7C] dark:text-[#A9A3B8] shrink-0" />
                    )}
                    <span className="text-xs font-semibold text-[#1A1822] dark:text-[#F5F3F7] truncate">
                      {label}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[#6E6A7C] dark:text-[#A9A3B8] shrink-0">
                    {items.length}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] px-3">
                    {items.map((anim) => (
                      <div
                        key={anim.id}
                        className="py-2.5 flex items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-medium text-[#1A1822] dark:text-[#F5F3F7] truncate">
                              {anim.label}
                            </p>
                            {anim.aiAnalyzed && (
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-[#6E56B0] dark:text-[#CBBDF5] shrink-0">
                                IA
                              </span>
                            )}
                          </div>
                          {anim.triggerWhen && (
                            <p className="text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8] truncate">
                              {anim.triggerWhen}
                            </p>
                          )}
                          <p className="text-[10px] text-[#888396] dark:text-[#8E88A0] font-mono tabular-nums truncate">
                            {anim.format.toUpperCase()} · {anim.durationSec.toFixed(1)}s ·{' '}
                            {anim.isLoop ? 'Bucle suave' : 'Un toque'}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <select
                            aria-label={`Categoría de ${anim.label}`}
                            value={anim.category}
                            onChange={(e) =>
                              onUpdateCategory(anim.id, e.target.value as AnimationCategory)
                            }
                            className="min-h-[34px] max-w-[96px] rounded-lg bg-black/[0.05] dark:bg-white/[0.08] text-[#1A1822] dark:text-[#F5F3F7] text-[11px] font-medium px-1.5 border border-black/[0.08] dark:border-white/[0.08] cursor-pointer"
                          >
                            {CATEGORY_KEYS.map((cat) => (
                              <option
                                key={cat}
                                value={cat}
                                className="bg-[#F6F5F8] dark:bg-[#191622] text-[#1A1822] dark:text-[#F5F3F7]"
                              >
                                {ANIMATION_CATEGORY_LABELS[cat]}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() => onPreview(anim.id)}
                            aria-label={`Probar ${anim.label}`}
                            className="min-h-[34px] min-w-[34px] rounded-xl flex items-center justify-center text-[#1A1822] dark:text-[#F5F3F7] hover:bg-[#E87A90]/20 hover:text-[#C94B63] transition cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => onDelete(anim.id)}
                            aria-label={`Eliminar ${anim.label}`}
                            className="min-h-[34px] min-w-[34px] rounded-xl flex items-center justify-center text-[#6E6A7C] dark:text-[#A9A3B8] hover:bg-[#E87A90]/15 hover:text-[#C94B63] transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
