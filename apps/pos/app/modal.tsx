'use client';

import { useEffect, useRef } from 'react';

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    // ESC closes the native dialog — sync parent state so reopen works.
    const handleClose = () => onCloseRef.current();
    el.addEventListener('close', handleClose);
    if (!el.open) el.showModal();
    return () => el.removeEventListener('close', handleClose);
  }, [open]);

  // Cerrado no monta nada: antes cada fila del inventario dejaba su <dialog>
  // en el HTML (cientos de inputs y botones invisibles por página).
  if (!open) return null;

  return (
    // m-auto: Tailwind preflight resets the UA dialog margin that centers it.
    <dialog
      ref={ref}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-auto rounded-2xl p-0 shadow-xl backdrop:bg-black/50"
    >
      <div className="w-96 max-w-full p-5">
        <h2 className="mb-4 text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  title,
  message,
  confirmLabel = 'Confirmar',
  danger = false,
  loading = false,
  error = '',
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  error?: string;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-sm text-slate-600">{message}</p>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className="btn-outline hover:bg-slate-50 disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className={
            danger
              ? 'rounded border border-red-300 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50'
              : 'btn-primary hover:bg-brand-dark disabled:opacity-50'
          }
        >
          {loading ? '…' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
