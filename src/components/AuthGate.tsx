import React, { useState } from 'react';
import { Cloud, Eye, EyeOff, KeyRound, Lock, RotateCcw, ShieldCheck, UserCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import {
  downloadDriveJsonFile,
  DriveFileItem,
  listAppDriveFiles,
  SAKURA_CLOUD_FILENAME,
} from '../services/googleDriveApi';
import { signInWithGoogleDrive } from '../services/googleDriveAuth';
import { formatDateId, formatTimeId } from '../utils/ews';
import { DriveConfirmDialog, DriveConfirmationRequest } from './DriveConfirmDialog';
import { GoogleSignInButton } from './GoogleSignInButton';

export const AuthGate: React.FC = () => {
  const {
    authStatus,
    loadingStatus,
    sessionNotice,
    clearSessionNotice,
    setupOwner,
    login,
    loginWithOwnerPasscode,
    restoreFromGoogleDriveInitial,
  } = useAuth();

  const [mode, setMode] = useState<'password' | 'passcode'>('password');
  const [fullName, setFullName] = useState('Owner Ruangan Sakura');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Google Drive First-Run Restore State
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [driveEmail, setDriveEmail] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[] | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveConfirm, setDriveConfirm] = useState<DriveConfirmationRequest | null>(null);
  const [restoringFromDrive, setRestoringFromDrive] = useState(false);

  const needsFirstOwnerSetup = authStatus !== null && !authStatus.hasOwner;

  const handleConnectDriveForRestore = async () => {
    setDriveError(null);
    setDriveLoading(true);
    try {
      const { user, accessToken } = await signInWithGoogleDrive();
      const files = await listAppDriveFiles(accessToken);
      const jsonFiles = files.filter(
        (f) => f.mimeType === 'application/json' || f.name.endsWith('.json')
      );
      setDriveToken(accessToken);
      setDriveEmail(user.email || null);
      setDriveFiles(jsonFiles);
    } catch (err) {
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Gagal menghubungkan Google Drive. Pastikan pop-up login Google diizinkan.'
      );
    } finally {
      setDriveLoading(false);
    }
  };

  const handleRequestDriveRestore = (file: DriveFileItem) => {
    if (!driveToken) return;
    setDriveConfirm({
      title: 'Pulihkan Akun & Data dari Google Drive?',
      targetFileName: file.name,
      description: `Aplikasi akan memulihkan seluruh akun Owner, akun perawat, dan data 33 bed dari file '${file.name}' di Google Drive (${driveEmail || 'akun Google Anda'}).`,
      actionLabel: 'Ya, Pulihkan & Masuk',
      variant: 'restore',
      onConfirm: async () => {
        setRestoringFromDrive(true);
        setDriveError(null);
        try {
          const bundle = await downloadDriveJsonFile<Record<string, unknown>>(driveToken, file.id);
          const res = await restoreFromGoogleDriveInitial(driveToken, bundle);
          if (!res.ok) {
            setDriveError(res.error || 'Gagal memulihkan file cadangan.');
          }
        } catch (err) {
          setDriveError(
            err instanceof Error ? err.message : 'Gagal membaca file cadangan Google Drive.'
          );
        } finally {
          setRestoringFromDrive(false);
          setDriveConfirm(null);
        }
      },
    });
  };

  const handleSetupOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (password !== confirmPassword) {
      setErrorMsg('Konfirmasi password tidak cocok.');
      return;
    }
    setSubmitting(true);
    const res = await setupOwner(fullName.trim(), username.trim(), password);
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Gagal membuat akun Owner.');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    const res = await login(username.trim(), password);
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Username atau password salah.');
    }
  };

  const handlePasscodeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    const res = await loginWithOwnerPasscode(passcode);
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Passcode Owner salah.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        {/* Header Branding */}
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center mx-auto shadow-xs">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Handover Keperawatan — Ruangan Sakura
          </h1>
          <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
            Sistem terproteksi untuk kerahasiaan data rekam medis & serah terima 33 bed pasien.
          </p>
        </div>

        {sessionNotice && (
          <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs text-teal-900 flex items-start justify-between gap-2">
            <span className="leading-relaxed">{sessionNotice}</span>
            <button
              type="button"
              onClick={clearSessionNotice}
              className="text-teal-800 font-semibold underline shrink-0 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Auth Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
          {loadingStatus || !authStatus ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Memeriksa status keamanan server...
            </div>
          ) : (
            <>
              {authStatus.envOwnerPasscodeActive && (
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('password');
                      setErrorMsg(null);
                    }}
                    className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      mode === 'password'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {needsFirstOwnerSetup ? 'Buat Akun Owner' : 'Login Akun'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('passcode');
                      setErrorMsg(null);
                    }}
                    className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      mode === 'passcode'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Passcode Owner
                  </button>
                </div>
              )}

              {mode === 'passcode' && authStatus.envOwnerPasscodeActive ? (
                <form onSubmit={handlePasscodeLogin} className="space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-teal-700" />
                      <span>Masuk dengan Passcode Owner</span>
                    </h2>
                    <p className="text-xs text-slate-500">
                      Gunakan passcode rahasia Owner yang dikonfigurasi pada server.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Passcode Owner
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      required
                      autoComplete="current-password"
                      placeholder="Masukkan passcode..."
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-teal-700"
                    />
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? 'Memverifikasi...' : 'Masuk sebagai Owner'}
                  </button>
                </form>
              ) : needsFirstOwnerSetup ? (
                <form onSubmit={handleSetupOwner} className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 space-y-1">
                    <p className="text-xs font-bold text-teal-900 flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span>Aktivasi Akun Owner Pertama Kali</span>
                    </p>
                    <p className="text-[11px] text-teal-800 leading-relaxed">
                      Belum ada akun Owner terdaftar. Daftarkan akun Owner terlebih dahulu agar Anda dapat mengunci data pasien dan membuatkan akun bagi perawat jaga.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Lengkap Owner / Kepala Ruangan
                    </label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      required
                      minLength={3}
                      placeholder="Contoh: Ns. Ayu Lestari, M.Kep"
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-teal-700"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Username Login Owner
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                      minLength={3}
                      autoComplete="username"
                      placeholder="Contoh: owner.sakura"
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:border-teal-700"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Password Owner (Minimal 8 Karakter)
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        placeholder="Minimal 8 karakter..."
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-teal-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Ulangi Password Owner
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Ketik ulang password..."
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-teal-700"
                    />
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? 'Menyimpan Akun Owner...' : 'Aktifkan Akun Owner & Masuk'}
                  </button>

                  <div className="pt-4 border-t border-slate-200 space-y-3">
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Cloud className="w-4 h-4 text-teal-700" />
                        <span>Sudah Simpan Cadangan di Google Drive?</span>
                      </p>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        Hubungkan Google Drive Owner untuk memulihkan akun perawat dan seluruh data 33 bed yang sudah tersimpan sebelumnya.
                      </p>
                    </div>

                    {!driveFiles ? (
                      <GoogleSignInButton
                        onClick={() => void handleConnectDriveForRestore()}
                        loading={driveLoading}
                        className="w-full"
                      />
                    ) : (
                      <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-800 truncate">
                            Drive: {driveEmail || 'Terhubung'}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleConnectDriveForRestore()}
                            className="text-teal-700 font-semibold underline shrink-0 cursor-pointer"
                          >
                            Segarkan
                          </button>
                        </div>

                        {driveFiles.length === 0 ? (
                          <p className="text-[11px] text-slate-500">
                            Belum ditemukan file cadangan JSON di Google Drive akun ini.
                          </p>
                        ) : (
                          <div className="space-y-1.5 max-h-44 overflow-y-auto">
                            {driveFiles.map((file) => (
                              <div
                                key={file.id}
                                className="p-2 rounded-lg border border-slate-200 bg-white flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <span className="font-semibold text-slate-900 block truncate">
                                    {file.name === SAKURA_CLOUD_FILENAME
                                      ? 'Cloud Utama (Sakura)'
                                      : file.name}
                                  </span>
                                  <span className="text-[10px] text-slate-500 font-mono">
                                    {file.modifiedTime
                                      ? `${formatDateId(file.modifiedTime.slice(0, 10))} · ${formatTimeId(file.modifiedTime)}`
                                      : '-'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleRequestDriveRestore(file)}
                                  className="px-2.5 py-1.5 rounded-lg bg-teal-700 text-white text-[11px] font-semibold hover:bg-teal-800 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Pulihkan</span>
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {driveError && (
                      <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                        {driveError}
                      </div>
                    )}
                  </div>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <Lock className="w-4 h-4 text-teal-700" />
                      <span>Masuk Owner atau Perawat</span>
                    </h2>
                    <p className="text-xs text-slate-500">
                      Masukkan username dan password akun Anda yang terdaftar oleh Owner Ruangan Sakura.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Username
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                      autoComplete="username"
                      placeholder="Masukkan username..."
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:border-teal-700"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        autoComplete="current-password"
                        placeholder="Masukkan password..."
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-teal-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? 'Memeriksa Kredensial...' : 'Masuk ke Ruang Sakura'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>

        <div className="text-center text-[11px] text-slate-500 space-y-1">
          {authStatus?.hasOwner && typeof authStatus.activeAccountCount === 'number' && (
            <p className="font-medium text-teal-800">
              {authStatus.activeAccountCount} akun aktif &amp; seluruh data pasien tersimpan aman di server.
            </p>
          )}
          <p>
            Keluar sesi hanya menutup akses layar dan tidak menghapus akun perawat ataupun data 33 bed.
          </p>
        </div>
      </div>

      <DriveConfirmDialog
        request={driveConfirm}
        busy={restoringFromDrive}
        onCancel={() => {
          if (!restoringFromDrive) setDriveConfirm(null);
        }}
      />
    </div>
  );
};
