'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Dialog } from './Dialog';
import { PreferencesPanel } from './PreferencesPanel';

export function PreferencesDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();
  }, [open]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy="preferences-title"
      className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-line bg-surface p-5 shadow-lift sm:rounded-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-strong">
            Tu cuenta
          </p>
          <h2
            id="preferences-title"
            className="mt-0.5 text-lg font-black tracking-tight text-ink"
          >
            Preferencias
          </h2>
          <p className="text-xs text-ink-muted">
            Se guardan en tu usuario y te siguen entre dispositivos.
          </p>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label="Cerrar preferencias"
          className="rounded-lg p-2 text-ink-muted transition-colors hover:bg-canvas-deep hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-strong"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-5">
        <PreferencesPanel />
      </div>

      <div className="mt-5 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-action-fg transition-colors hover:bg-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-strong"
        >
          Listo
        </button>
      </div>
    </Dialog>
  );
}
