import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Cloud,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  History,
  RefreshCw,
  RotateCcw,
  Trash2,
  Unlink,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  createDriveJsonFile,
  deleteDriveFile,
  downloadDriveJsonFile,
  DriveAuthExpiredError,
  DriveFileItem,
  ensureSakuraDriveFolder,
  isSafeHttpsUrl,
  listAppDriveFiles,
  SAKURA_CLOUD_FILENAME,
  SAKURA_FOLDER_NAME,
  updateDriveJsonFile,
  uploadDriveBinaryFile,
} from '../services/googleDriveApi';
import { formatDateId, formatTimeId } from '../utils/ews';
import { DriveConfirmDialog, DriveConfirmationRequest } from './DriveConfirmDialog';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveCloudModalProps {
  open: boolean;
  onClose: () => void;
  googleUser: User | null;
  driveToken: string | null;
  connectingGoogle: boolean;
  connectError?: string | null;
  onConnectGoogle: () => Promise<void>;
  onDisconnectGoogle: () => Promise<void>;
  canCloudSync: boolean;
  canExportReport: boolean;
  isOwner: boolean;
  occupiedCount: number;
  historyCount: number;
  sessionDate: string;
  sessionShift: string;
  lastDriveSyncedAt: string | null;
  onSyncSuccess: (syncedAtIso: string) => void;
  onFetchCloudBundle: () => Promise<{
    ok: boolean;
    bundle?: Record<string, unknown>;
    error?: string;
  }>;
  onRestoreCloudBundle: (
    bundle: unknown
  ) => Promise<{ ok: boolean; restoredAccountCount?: number; error?: string }>;
  onCreateExcelBlob?: () => { blob: Blob; filename: string };
  onCreatePdfBlob?: () => { blob: Blob; filename: string };
  onAccountsRestored?: () => void;
}

function formatBytes(sizeStr?: string): string {
  const bytes = Number(sizeStr || 0);
  if (!bytes || Number.isNaN(bytes)) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const GoogleDriveCloudModal: React.FC<GoogleDriveCloudModalProps> = ({
  open,
  onClose,
  googleUser,
  driveToken,
  connectingGoogle,
  connectError,
  onConnectGoogle,
  onDisconnectGoogle,
  canCloudSync,
  canExportReport,
  isOwner,
  occupiedCount,
  historyCount,
  sessionDate,
  sessionShift,
  lastDriveSyncedAt,
  onSyncSuccess,
  onFetchCloudBundle,
  onRestoreCloudBundle,
  onCreateExcelBlob,
  onCreatePdfBlob,
  onAccountsRestored,
}) => {
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    msg: string;
  } | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<DriveConfirmationRequest | null>(null);

  const loadFiles = useCallback(async () => {
    if (!driveToken) {
      setFiles([]);
      return;
    }
    setLoadingFiles(true);
    try {
      const list = await listAppDriveFiles(driveToken);
      setFiles(list);
    } catch (err) {
      const msg =
        err instanceof DriveAuthExpiredError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal memuat file Google Drive.';
      setStatusNotice({ type: 'error', msg });
    } finally {
      setLoadingFiles(false);
    }
  }, [driveToken]);

  useEffect(() => {
    if (open && driveToken) {
      void loadFiles();
    }
  }, [open, driveToken, loadFiles]);

  if (!open) return null;

  const mainCloudFile = files.find((f) => f.name === SAKURA_CLOUD_FILENAME) || null;

  const buildCloudPayload = async (): Promise<Record<string, unknown> | null> => {
    const res = await onFetchCloudBundle();
    if (!res.ok || !res.bundle) {
      setStatusNotice({
        type: 'error',
        msg: res.error || 'Gagal menyiapkan data cadangan.',
      });
      return null;
    }
    return {
      ...res.bundle,
      driveOwnerEmail: googleUser?.email || undefined,
    };
  };

  const requestSaveMainCloud = () => {
    if (!driveToken || !canCloudSync) return;
    const isUpdate = Boolean(mainCloudFile);
    setConfirmRequest({
      title: isUpdate
        ? 'Perbarui File Cloud di Google Drive?'
        : 'Simpan File Cloud Baru ke Google Drive?',
      targetFileName: `Handover Ruangan Sakura / ${SAKURA_CLOUD_FILENAME}`,
      description: isUpdate
        ? `File '${SAKURA_CLOUD_FILENAME}' yang sudah ada di Google Drive akan ditimpa dengan data terbaru (${occupiedCount}/33 bed terisi, ${historyCount} riwayat sif${isOwner ? ', serta seluruh daftar akun Owner & perawat' : ''}).`
        : `Akan dibuat file baru '${SAKURA_CLOUD_FILENAME}' di folder Handover Ruangan Sakura pada Google Drive Anda berisi ${occupiedCount}/33 bed terisi, ${historyCount} riwayat sif${isOwner ? ', dan seluruh daftar akun Owner & perawat' : ''}.`,
      actionLabel: isUpdate ? 'Ya, Perbarui di Google Drive' : 'Ya, Simpan ke Google Drive',
      variant: 'save',
      onConfirm: async () => {
        setBusyAction(true);
        try {
          const payload = await buildCloudPayload();
          if (!payload) return;
          if (mainCloudFile) {
            await updateDriveJsonFile(driveToken, mainCloudFile.id, payload, SAKURA_CLOUD_FILENAME);
          } else {
            const folderId = await ensureSakuraDriveFolder(driveToken);
            await createDriveJsonFile(driveToken, SAKURA_CLOUD_FILENAME, payload, folderId);
          }
          const nowIso = new Date().toISOString();
          onSyncSuccess(nowIso);
          setStatusNotice({
            type: 'success',
            msg: `Data ruangan${isOwner ? ' & seluruh akun' : ''} berhasil disimpan ke Google Drive (${googleUser?.email || ''}).`,
          });
          await loadFiles();
        } catch (err) {
          setStatusNotice({
            type: 'error',
            msg: err instanceof Error ? err.message : 'Gagal menyimpan ke Google Drive.',
          });
        } finally {
          setBusyAction(false);
          setConfirmRequest(null);
        }
      },
    });
  };

  const requestSaveSnapshot = () => {
    if (!driveToken || !canCloudSync) return;
    const timestamp = new Date().toISOString().slice(11, 16).replace(':', '');
    const snapName = `sakura-cloud-${sessionDate}-sif-${sessionShift.toLowerCase()}-${timestamp}.json`;
    setConfirmRequest({
      title: 'Simpan Arsip Snapshot ke Google Drive?',
      targetFileName: `Handover Ruangan Sakura / ${snapName}`,
      description: `Membuat file arsip baru '${snapName}' di Google Drive tanpa menimpa file cloud utama (${occupiedCount}/33 bed terisi, ${historyCount} riwayat sif).`,
      actionLabel: 'Simpan Snapshot ke Drive',
      variant: 'save',
      onConfirm: async () => {
        setBusyAction(true);
        try {
          const payload = await buildCloudPayload();
          if (!payload) return;
          const folderId = await ensureSakuraDriveFolder(driveToken);
          await createDriveJsonFile(driveToken, snapName, payload, folderId);
          onSyncSuccess(new Date().toISOString());
          setStatusNotice({
            type: 'success',
            msg: `Snapshot '${snapName}' berhasil disimpan ke Google Drive.`,
          });
          await loadFiles();
        } catch (err) {
          setStatusNotice({
            type: 'error',
            msg: err instanceof Error ? err.message : 'Gagal menyimpan snapshot ke Google Drive.',
          });
        } finally {
          setBusyAction(false);
          setConfirmRequest(null);
        }
      },
    });
  };

  const requestUploadReport = (kind: 'excel' | 'pdf') => {
    if (!driveToken || !canExportReport) return;
    const generated =
      kind === 'excel' ? onCreateExcelBlob?.() : onCreatePdfBlob?.();
    if (!generated) return;

    setConfirmRequest({
      title: `Simpan Laporan ${kind === 'excel' ? 'Excel' : 'PDF'} ke Google Drive?`,
      targetFileName: `Handover Ruangan Sakura / ${generated.filename}`,
      description: `Mengunggah laporan handover sif ${sessionShift} (${sessionDate}) berformat ${kind === 'excel' ? '.xlsx' : '.pdf'} ke folder Handover Ruangan Sakura di Google Drive Anda.`,
      actionLabel: `Simpan ${kind === 'excel' ? 'Excel' : 'PDF'} ke Drive`,
      variant: 'save',
      onConfirm: async () => {
        setBusyAction(true);
        try {
          const folderId = await ensureSakuraDriveFolder(driveToken);
          await uploadDriveBinaryFile(
            driveToken,
            generated.filename,
            generated.blob.type || 'application/octet-stream',
            generated.blob,
            folderId
          );
          setStatusNotice({
            type: 'success',
            msg: `Laporan '${generated.filename}' berhasil diunggah ke Google Drive.`,
          });
          await loadFiles();
        } catch (err) {
          setStatusNotice({
            type: 'error',
            msg: err instanceof Error ? err.message : 'Gagal mengunggah laporan ke Google Drive.',
          });
        } finally {
          setBusyAction(false);
          setConfirmRequest(null);
        }
      },
    });
  };

  const requestRestoreFile = (file: DriveFileItem) => {
    if (!driveToken || !canCloudSync) return;
    setConfirmRequest({
      title: 'Pulihkan Data dari Google Drive?',
      targetFileName: file.name,
      description: `Data 33 bed saat ini akan diganti dengan isi file '${file.name}' dari Google Drive${isOwner ? ' (termasuk memulihkan akun perawat jika tersimpan di file tersebut)' : ''}. Pastikan tidak ada perubahan yang belum disimpan.`,
      actionLabel: 'Ya, Pulihkan Data',
      variant: 'restore',
      onConfirm: async () => {
        setBusyAction(true);
        try {
          const parsed = await downloadDriveJsonFile<Record<string, unknown>>(driveToken, file.id);
          const restored = await onRestoreCloudBundle(parsed);
          if (!restored.ok) {
            setStatusNotice({
              type: 'error',
              msg: restored.error || 'Gagal memulihkan file dari Google Drive.',
            });
          } else {
            onSyncSuccess(new Date().toISOString());
            if (restored.restoredAccountCount && restored.restoredAccountCount > 0) {
              onAccountsRestored?.();
            }
            setStatusNotice({
              type: 'success',
              msg:
                restored.restoredAccountCount && restored.restoredAccountCount > 0
                  ? `Berhasil memulihkan data 33 bed dan ${restored.restoredAccountCount} akun dari '${file.name}'.`
                  : `Berhasil memulihkan data 33 bed dari '${file.name}'.`,
            });
          }
        } catch (err) {
          setStatusNotice({
            type: 'error',
            msg: err instanceof Error ? err.message : 'Gagal membaca file dari Google Drive.',
          });
        } finally {
          setBusyAction(false);
          setConfirmRequest(null);
        }
      },
    });
  };

  const requestDeleteFile = (file: DriveFileItem) => {
    if (!driveToken) return;
    setConfirmRequest({
      title: 'Hapus File dari Google Drive?',
      targetFileName: file.name,
      description: `File '${file.name}' akan dihapus permanen dari Google Drive Anda. Tindakan ini tidak memengaruhi data yang sedang aktif di layar.`,
      actionLabel: 'Ya, Hapus File',
      variant: 'delete',
      onConfirm: async () => {
        setBusyAction(true);
        try {
          await deleteDriveFile(driveToken, file.id);
          setStatusNotice({
            type: 'success',
            msg: `File '${file.name}' berhasil dihapus dari Google Drive.`,
          });
          await loadFiles();
        } catch (err) {
          setStatusNotice({
            type: 'error',
            msg: err instanceof Error ? err.message : 'Gagal menghapus file di Google Drive.',
          });
        } finally {
          setBusyAction(false);
          setConfirmRequest(null);
        }
      },
    });
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="drive-modal-title"
        className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div className="w-full max-w-2xl max-h-[90vh] rounded-2xl bg-white border border-slate-200 shadow-xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center shrink-0">
                <Cloud className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 id="drive-modal-title" className="text-base font-bold text-slate-900 truncate">
                  Cloud Storage — Google Drive
                </h2>
                <p className="text-xs text-slate-500 truncate">
                  Simpan &amp; pulihkan data 33 bed, laporan handover, serta akun perawat di Google Drive Anda.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup jendela Google Drive"
              className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {(statusNotice || connectError) && (
              <div
                className={`p-3.5 rounded-xl border text-xs font-medium flex items-start justify-between gap-2 ${
                  statusNotice?.type === 'success' && !connectError
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                <span>{connectError || statusNotice?.msg}</span>
                {statusNotice && (
                  <button
                    type="button"
                    onClick={() => setStatusNotice(null)}
                    className="underline font-semibold shrink-0 cursor-pointer"
                  >
                    Tutup
                  </button>
                )}
              </div>
            )}

            {!driveToken || !googleUser ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 text-teal-700 flex items-center justify-center mx-auto shadow-xs">
                  <FolderOpen className="w-6 h-6" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="text-sm font-bold text-slate-900">
                    Hubungkan Akun Google Drive Anda
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Aplikasi hanya mengakses file yang dibuat oleh Handover Ruangan Sakura di folder{' '}
                    <strong>Handover Ruangan Sakura</strong> pada Google Drive Anda.
                  </p>
                </div>
                <div className="flex justify-center">
                  <GoogleSignInButton
                    onClick={() => void onConnectGoogle()}
                    loading={connectingGoogle}
                  />
                </div>
              </div>
            ) : (
              <>
                {/* Connected Account Info */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>Terhubung ke Google Drive</span>
                    </p>
                    <p className="text-xs text-slate-800 font-medium mt-0.5 truncate">
                      {googleUser.displayName || 'Pengguna Google'} ·{' '}
                      <span className="font-mono text-slate-600">{googleUser.email}</span>
                    </p>
                    {lastDriveSyncedAt && (
                      <p className="text-[11px] text-emerald-800 mt-0.5 tabular-nums">
                        Sinkronisasi terakhir: {formatDateId(lastDriveSyncedAt.slice(0, 10))} ·{' '}
                        {formatTimeId(lastDriveSyncedAt)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void loadFiles()}
                      disabled={loadingFiles}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
                      <span>Segarkan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDisconnectGoogle()}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-red-50 hover:text-red-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>Putuskan</span>
                    </button>
                  </div>
                </div>

                {/* Save / Export Actions */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                    Simpan ke Google Drive
                  </h3>

                  {!canCloudSync && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      Cadangan cloud penuh (.json) dibatasi hanya untuk <strong>Owner</strong> sesuai kebijakan keamanan ruangan.
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {canCloudSync && (
                      <>
                        <button
                          type="button"
                          onClick={requestSaveMainCloud}
                          className="min-h-[48px] px-4 py-2.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <UploadCloud className="w-4 h-4 shrink-0" />
                          <span>
                            {mainCloudFile
                              ? 'Perbarui Cloud Utama di Drive'
                              : 'Simpan Cloud Utama ke Drive'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={requestSaveSnapshot}
                          className="min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <History className="w-4 h-4 shrink-0 text-teal-700" />
                          <span>Simpan Arsip Snapshot Sif</span>
                        </button>
                      </>
                    )}

                    {canExportReport && onCreateExcelBlob && (
                      <button
                        type="button"
                        onClick={() => requestUploadReport('excel')}
                        className="min-h-[44px] px-4 py-2 rounded-xl border border-emerald-200 bg-emerald-50/70 text-emerald-900 text-xs font-semibold hover:bg-emerald-100 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-4 h-4 shrink-0" />
                        <span>Simpan Laporan Excel ke Drive</span>
                      </button>
                    )}

                    {canExportReport && onCreatePdfBlob && (
                      <button
                        type="button"
                        onClick={() => requestUploadReport('pdf')}
                        className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-slate-50 text-slate-900 text-xs font-semibold hover:bg-slate-100 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <FileText className="w-4 h-4 shrink-0" />
                        <span>Simpan Laporan PDF ke Drive</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Files List in Drive */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      File Tersimpan di Google Drive ({files.length})
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Folder: {SAKURA_FOLDER_NAME}
                    </span>
                  </div>

                  {loadingFiles && files.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 border border-slate-200 rounded-xl">
                      Memuat file dari Google Drive...
                    </div>
                  ) : files.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-xl">
                      Belum ada file cadangan atau laporan di Google Drive. Klik{' '}
                      <strong>Simpan Cloud Utama ke Drive</strong> di atas untuk memulai.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                      {files.map((file) => {
                        const isJson =
                          file.mimeType === 'application/json' || file.name.endsWith('.json');
                        return (
                          <div
                            key={file.id}
                            className="p-3 bg-white hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-900 truncate">
                                  {file.name}
                                </span>
                                {file.name === SAKURA_CLOUD_FILENAME && (
                                  <span className="text-[10px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                                    Cloud Utama
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 font-mono mt-0.5 tabular-nums">
                                {file.modifiedTime
                                  ? `${formatDateId(file.modifiedTime.slice(0, 10))} · ${formatTimeId(file.modifiedTime)}`
                                  : '-'}
                                {' · '}
                                {formatBytes(file.size)}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {isJson && canCloudSync && (
                                <button
                                  type="button"
                                  onClick={() => requestRestoreFile(file)}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50/70 text-amber-900 text-[11px] font-semibold hover:bg-amber-100 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Pulihkan</span>
                                </button>
                              )}

                              {isSafeHttpsUrl(file.webViewLink) && (
                                <a
                                  href={file.webViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold hover:bg-slate-50 inline-flex items-center gap-1"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Buka</span>
                                </a>
                              )}

                              <button
                                type="button"
                                onClick={() => requestDeleteFile(file)}
                                aria-label={`Hapus ${file.name}`}
                                className="min-h-[34px] px-2 py-1 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <DriveConfirmDialog
        request={confirmRequest}
        busy={busyAction}
        onCancel={() => {
          if (!busyAction) setConfirmRequest(null);
        }}
      />
    </>
  );
};
