import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { COMPANIONS } from '../lib/companions';
import {
  MEMORY_CATEGORY_LABELS,
  type CompanionId,
  type MemoryCategory,
  type MemoryItem,
} from '../lib/types';

interface MemoriesViewProps {
  memories: MemoryItem[];
  activeCompanionId: CompanionId;
  onAddMemory: (item: { title: string; detail: string; category: MemoryCategory }) => void;
  onUpdateMemory: (
    id: string,
    patch: { title: string; detail: string; category: MemoryCategory },
  ) => void;
  onDeleteMemory: (id: string) => void;
}

const CATEGORIES: Array<'all' | MemoryCategory> = [
  'all',
  'persona',
  'gusto',
  'rutina',
  'momento',
  'entorno',
];

function formatDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString('es-ES', {
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '';
  }
}

export const MemoriesView: React.FC<MemoriesViewProps> = ({
  memories,
  activeCompanionId,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
}) => {
  const [filter, setFilter] = useState<'all' | MemoryCategory>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MemoryItem | null>(null);
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('gusto');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memories.filter((m) => {
      if (filter !== 'all' && m.category !== filter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.detail.toLowerCase().includes(q)
      );
    });
  }, [memories, filter, search]);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setDetail('');
    setCategory('gusto');
    setModalOpen(true);
  };

  const openEdit = (item: MemoryItem) => {
    setEditing(item);
    setTitle(item.title);
    setDetail(item.detail);
    setCategory(item.category);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    const d = detail.trim();
    if (!t || !d) return;
    if (editing) {
      onUpdateMemory(editing.id, { title: t, detail: d, category });
    } else {
      onAddMemory({ title: t, detail: d, category });
    }
    setModalOpen(false);
  };

  return (
    <div className="h-full overflow-y-auto scroll-subtle px-4 sm:px-6 py-5 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
            Recuerdos
          </h2>
          <p className="text-sm text-[#6E6A7C] dark:text-[#A9A3B8]">
            <span className="font-mono tabular-nums">{memories.length}</span> detalles guardados que {COMPANIONS[activeCompanionId].name} recuerda al conversar contigo.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="min-h-[44px] px-4 rounded-xl bg-[#E87A90] text-[#140D14] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Añadir</span>
        </button>
      </div>

      {/* Search + Filter Controls */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#8E899B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar recuerdos…"
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-[#1A1724] border border-black/[0.08] dark:border-white/[0.08] text-sm text-[#1A1822] dark:text-[#F5F3F7] placeholder:text-[#8E899B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E87A90]/50"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {CATEGORIES.map((cat) => {
            const active = filter === cat;
            return (
              <button
                key={cat}
                onClick={() => setFilter(cat)}
                className={`min-h-[36px] px-3.5 rounded-lg text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#1A1822] text-white dark:bg-[#F5F3F7] dark:text-[#12101A]'
                    : 'bg-black/[0.04] dark:bg-white/[0.06] text-[#4F4B5E] dark:text-[#B9B3C7] hover:bg-black/[0.08] dark:hover:bg-white/[0.1]'
                }`}
              >
                {cat === 'all' ? 'Todos' : MEMORY_CATEGORY_LABELS[cat]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Memory list */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-black/15 dark:border-white/15 p-8 text-center space-y-2">
          <p className="text-sm font-medium text-[#1A1822] dark:text-[#F5F3F7]">
            {memories.length === 0
              ? 'Aún no hay recuerdos guardados'
              : 'No hay recuerdos que coincidan'}
          </p>
          <p className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8] max-w-sm mx-auto">
            Conforme charles o muestres fotos en el Modo Explorador, los momentos importantes aparecerán aquí automáticamente.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-b border-black/[0.06] dark:border-white/[0.06]">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="py-4 flex items-start justify-between gap-4"
            >
              <div className="min-w-0 space-y-1">
                <div className="text-xs text-[#6E6A7C] dark:text-[#A9A3B8]">
                  <span>{MEMORY_CATEGORY_LABELS[item.category]}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{COMPANIONS[item.companionId]?.name || 'KiraSekai'}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono tabular-nums">{formatDate(item.createdAt)}</span>
                </div>
                <h3 className="text-[15px] font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
                  {item.title}
                </h3>
                <p className="text-sm text-[#4F4B5E] dark:text-[#C5BFD3] leading-relaxed">
                  {item.detail}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => openEdit(item)}
                  aria-label="Editar recuerdo"
                  className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#6E6A7C] dark:text-[#A9A3B8] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[#1A1822] dark:hover:text-[#F5F3F7] transition cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  onClick={() => onDeleteMemory(item.id)}
                  aria-label="Eliminar recuerdo"
                  className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#6E6A7C] dark:text-[#A9A3B8] hover:bg-[#E87A90]/15 hover:text-[#C94B63] transition cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create/Edit Bottom Sheet Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#16141F] border border-black/10 dark:border-white/10 p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-4">
              <h3 className="font-display text-lg font-semibold text-[#1A1822] dark:text-[#F5F3F7]">
                {editing ? 'Editar recuerdo' : 'Nuevo recuerdo'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Cerrar"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#6E6A7C] dark:text-[#A9A3B8] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#4F4B5E] dark:text-[#C5BFD3]">
                  Título breve
                </span>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej. Café con hielo por la tarde"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F5F8] dark:bg-[#0E0D14] border border-black/10 dark:border-white/10 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E87A90]/50"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#4F4B5E] dark:text-[#C5BFD3]">
                  Detalle
                </span>
                <textarea
                  required
                  rows={3}
                  maxLength={240}
                  value={detail}
                  onChange={(e) => setDetail(e.target.value)}
                  placeholder="Qué quieres que ella tenga presente…"
                  className="w-full p-3.5 rounded-xl bg-[#F6F5F8] dark:bg-[#0E0D14] border border-black/10 dark:border-white/10 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E87A90]/50 resize-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#4F4B5E] dark:text-[#C5BFD3]">
                  Categoría
                </span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as MemoryCategory)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F6F5F8] dark:bg-[#0E0D14] border border-black/10 dark:border-white/10 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E87A90]/50"
                >
                  {(Object.keys(MEMORY_CATEGORY_LABELS) as MemoryCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {MEMORY_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex-1 min-h-[44px] rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-sm font-medium cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[44px] rounded-xl bg-[#E87A90] text-[#140D14] text-sm font-semibold hover:opacity-90 transition cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
