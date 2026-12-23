import React from 'react';
import { X } from 'lucide-react';

interface ARDrawerProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

export const ARDrawer: React.FC<ARDrawerProps> = ({
  open,
  title,
  onClose,
  children,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl max-h-[84dvh] rounded-t-3xl sm:rounded-3xl bg-[#F6F5F8] dark:bg-[#14121C] text-[#1A1822] dark:text-[#F5F3F7] border-t sm:border border-black/10 dark:border-white/10 flex flex-col overflow-hidden pb-safe"
      >
        <div className="shrink-0 px-5 pt-3 pb-3 border-b border-black/[0.06] dark:border-white/[0.07] space-y-2">
          <div className="w-10 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto sm:hidden" />
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-lg font-semibold">{title}</h2>
            <button
              onClick={onClose}
              aria-label="Cerrar panel"
              className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-[#6E6A7C] dark:text-[#A9A3B8] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scroll-subtle">
          {children}
        </div>
      </div>
    </div>
  );
};
