import React from 'react';
import { AlertTriangle, Cloud, Trash2, X } from 'lucide-react';

export interface DriveConfirmationRequest {
  title: string;
  description: string;
  targetFileName: string;
  actionLabel: string;
  variant: 'save' | 'restore' | 'delete';
  onConfirm: () => Promise<void> | void;
}

interface DriveConfirmDialogProps {
  request: DriveConfirmationRequest | null;
  busy?: boolean;
  onCancel: () => void;
}

export const DriveConfirmDialog: React.FC<DriveConfirmDialogProps> = ({
  request,
  busy = false,
  onCancel,
}) => {
  if (!request) return null;

  const isDelete = request.variant === 'delete';
  const isRestore = request.variant === 'restore';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-confirm-title"
      className="fixed inset-0 z-[120] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isDelete
                  ? 'bg-red-100 text-red-700'
                  : isRestore
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-teal-100 text-teal-800'
              }`}
            >
              {isDelete ? (
                <Trash2 className="w-5 h-5" />
              ) : isRestore ? (
                <AlertTriangle className="w-5 h-5" />
              ) : (
                <Cloud className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 id="drive-confirm-title" className="text-sm font-bold text-slate-900">
                {request.title}
              </h3>
              <p className="text-[11px] font-mono text-slate-500 mt-0.5 break-all">
                {request.targetFileName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Tutup konfirmasi"
            className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3.5">
          {request.description}
        </p>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void request.onConfirm()}
            disabled={busy}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold text-white disabled:opacity-60 cursor-pointer ${
              isDelete
                ? 'bg-red-700 hover:bg-red-800'
                : isRestore
                  ? 'bg-amber-700 hover:bg-amber-800'
                  : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {busy ? 'Memproses...' : request.actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
