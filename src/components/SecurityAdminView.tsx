import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import {
  AuditLogEntry,
  NursePosition,
  SecurityPolicy,
  UserProfile,
} from '../types/auth';
import { formatDateId, formatTimeId } from '../utils/ews';

interface SecurityAdminViewProps {
  securityPolicy: SecurityPolicy;
  onUpdatePolicy: (policy: SecurityPolicy) => Promise<{ ok: boolean; error?: string }>;
  onOpenDriveCloud?: () => void;
  googleDriveEmail?: string | null;
  accountsRefreshTrigger?: number;
}

function generateSecurePassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#$';
  const arr = new Uint32Array(length);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
}

export const SecurityAdminView: React.FC<SecurityAdminViewProps> = ({
  securityPolicy,
  onUpdatePolicy,
  onOpenDriveCloud,
  googleDriveEmail,
  accountsRefreshTrigger = 0,
}) => {
  const { user, authFetch, changePassword } = useAuth();
  const isOwner = user?.role === 'owner';

  // Change Own Password State
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmNewPw, setConfirmNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Owner: Nurse Accounts
  const [accounts, setAccounts] = useState<UserProfile[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [nurseFullName, setNurseFullName] = useState('');
  const [nurseUsername, setNurseUsername] = useState('');
  const [nursePosition, setNursePosition] = useState<
    'Kepala Ruangan' | 'Kashift' | 'Perawat Pelaksana'
  >('Perawat Pelaksana');
  const [nursePassword, setNursePassword] = useState('');
  const [showNursePw, setShowNursePw] = useState(true);
  const [creatingNurse, setCreatingNurse] = useState(false);
  const [createNurseError, setCreateNurseError] = useState<string | null>(null);
  const [createdCredential, setCreatedCredential] = useState<{
    fullName: string;
    username: string;
    position: NursePosition;
    password: string;
  } | null>(null);
  const [copiedCred, setCopiedCred] = useState(false);

  // Owner: Reset Password & Delete Inline State
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Owner: Policy Draft
  const [policyDraft, setPolicyDraft] = useState<SecurityPolicy>(securityPolicy);
  const [policySaved, setPolicySaved] = useState(false);

  // Owner: Audit Logs
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState('');

  useEffect(() => {
    setPolicyDraft(securityPolicy);
  }, [securityPolicy]);

  const loadOwnerData = useCallback(async () => {
    if (!isOwner) return;
    setLoadingAccounts(true);
    try {
      const [usersRes, logsRes] = await Promise.all([
        authFetch('/api/users'),
        authFetch('/api/audit-logs'),
      ]);
      if (usersRes.ok) {
        const uData = (await usersRes.json()) as { users: UserProfile[] };
        setAccounts(Array.isArray(uData.users) ? uData.users : []);
      }
      if (logsRes.ok) {
        const lData = (await logsRes.json()) as { logs: AuditLogEntry[] };
        setAuditLogs(Array.isArray(lData.logs) ? lData.logs : []);
      }
    } finally {
      setLoadingAccounts(false);
    }
  }, [authFetch, isOwner]);

  useEffect(() => {
    void loadOwnerData();
  }, [loadOwnerData, accountsRefreshTrigger]);

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPw !== confirmNewPw) {
      setPwMsg({ type: 'err', text: 'Konfirmasi password baru tidak cocok.' });
      return;
    }
    const res = await changePassword(currentPw, newPw);
    if (res.ok) {
      setPwMsg({ type: 'ok', text: 'Password berhasil diperbarui.' });
      setCurrentPw('');
      setNewPw('');
      setConfirmNewPw('');
    } else {
      setPwMsg({ type: 'err', text: res.error || 'Gagal memperbarui password.' });
    }
  };

  const handleCreateNurse = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateNurseError(null);
    setCreatingNurse(true);
    try {
      const res = await authFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: nurseFullName.trim(),
          username: nurseUsername.trim().toLowerCase(),
          position: nursePosition,
          password: nursePassword,
        }),
      });
      const data = (await res.json()) as { user?: UserProfile; error?: string };
      if (!res.ok || !data.user) {
        setCreateNurseError(data.error || 'Gagal membuat akun perawat.');
        return;
      }
      setCreatedCredential({
        fullName: data.user.fullName,
        username: data.user.username,
        position: data.user.position,
        password: nursePassword,
      });
      setNurseFullName('');
      setNurseUsername('');
      setNursePassword('');
      await loadOwnerData();
    } catch {
      setCreateNurseError('Gagal terhubung ke server.');
    } finally {
      setCreatingNurse(false);
    }
  };

  const handleToggleActive = async (target: UserProfile) => {
    const res = await authFetch(`/api/users/${target.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !target.active }),
    });
    if (res.ok) {
      await loadOwnerData();
    }
  };

  const handleChangeNursePosition = async (
    target: UserProfile,
    nextPosition: 'Kepala Ruangan' | 'Kashift' | 'Perawat Pelaksana'
  ) => {
    const res = await authFetch(`/api/users/${target.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ position: nextPosition }),
    });
    if (res.ok) {
      await loadOwnerData();
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    const res = await authFetch(`/api/users/${resetTarget.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ newPassword: resetPasswordVal }),
    });
    if (res.ok) {
      setResetNotice(
        `Password untuk @${resetTarget.username} (${resetTarget.fullName}) berhasil direset menjadi: ${resetPasswordVal}`
      );
      setResetTarget(null);
      setResetPasswordVal('');
      await loadOwnerData();
    }
  };

  const handleDeleteNurse = async (id: string) => {
    const res = await authFetch(`/api/users/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setConfirmDeleteId(null);
      await loadOwnerData();
    }
  };

  const handleSavePolicy = async () => {
    const res = await onUpdatePolicy(policyDraft);
    if (res.ok) {
      setPolicySaved(true);
      setTimeout(() => setPolicySaved(false), 2500);
      await loadOwnerData();
    }
  };

  const handleCopyCredential = async () => {
    if (!createdCredential) return;
    const text = `Akun Handover Ruangan Sakura\nNama: ${createdCredential.fullName}\nJabatan: ${createdCredential.position}\nUsername: ${createdCredential.username}\nPassword: ${createdCredential.password}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedCred(true);
    setTimeout(() => setCopiedCred(false), 2500);
  };

  const filteredLogs = auditLogs.filter((log) => {
    const q = auditFilter.trim().toLowerCase();
    if (!q) return true;
    return `${log.actorName} ${log.actorUsername} ${log.action} ${log.detail}`.toLowerCase().includes(q);
  });

  const nurseAccounts = accounts.filter((a) => a.role === 'nurse');
  const ownerAccounts = accounts.filter((a) => a.role === 'owner');

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-teal-700" />
            <span>
              {isOwner
                ? 'Pusat Keamanan, Kerahasiaan Pasien & Akun Perawat'
                : 'Keamanan Akun & Kerahasiaan Pasien'}
            </span>
          </h2>
          <p className="text-xs text-slate-500">
            {isOwner
              ? 'Kelola akun login perawat (Kepala Ruangan, Kashift & Perawat Pelaksana), atur kebijakan kerahasiaan data pasien, dan pantau log akses.'
              : 'Perbarui password akun Anda dan tinjau kebijakan kerahasiaan Ruangan Sakura.'}
          </p>
        </div>

        <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs shrink-0">
          <span className="font-bold text-slate-900 block">{user?.fullName}</span>
          <span className="text-slate-500 font-mono">
            @{user?.username} · {user?.position}
          </span>
        </div>
      </section>

      {isOwner && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 text-xs text-teal-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="font-bold text-teal-900">
              Perlindungan Penyimpanan Data, Akun &amp; Cloud Google Drive
            </p>
            <p className="leading-relaxed text-teal-900">
              Semua akun ({accounts.length} akun) dan data 33 bed tersimpan di server beserta file cadangan otomatis dan <strong>tidak akan terhapus</strong> saat logout atau layar terkunci. Anda juga dapat mencadangkan dan memulihkan seluruh akun + 33 bed ke <strong>Google Drive</strong> pribadi Anda.
              {googleDriveEmail ? (
                <span className="block mt-1 font-semibold text-emerald-800">
                  Google Drive terhubung: {googleDriveEmail}
                </span>
              ) : null}
            </p>
          </div>
          {onOpenDriveCloud && (
            <button
              type="button"
              onClick={onOpenDriveCloud}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Cloud className="w-4 h-4" />
              <span>Kelola Cloud Google Drive</span>
            </button>
          )}
        </div>
      )}

      {/* Owner Section: Create & Manage Nurse Accounts */}
      {isOwner && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
          <div className="border-b border-slate-100 pb-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-teal-700" />
                <span>Buat Akun Perawat Baru (Khusus Owner)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Owner dapat membuatkan username dan password login untuk Kepala Ruangan, Kashift, dan Perawat Pelaksana.
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-teal-800 tabular-nums">
              {nurseAccounts.filter((n) => n.active).length} Perawat Aktif / {nurseAccounts.length} Total
            </span>
          </div>

          <form onSubmit={handleCreateNurse} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Lengkap Perawat
              </label>
              <input
                type="text"
                value={nurseFullName}
                onChange={(e) => setNurseFullName(e.target.value)}
                required
                minLength={3}
                placeholder="Ns. Ratna Sari, S.Kep"
                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-teal-700"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Username Login
              </label>
              <input
                type="text"
                value={nurseUsername}
                onChange={(e) => setNurseUsername(e.target.value)}
                required
                minLength={3}
                placeholder="ratna.sakura"
                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:border-teal-700"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jabatan Perawat
              </label>
              <select
                value={nursePosition}
                onChange={(e) =>
                  setNursePosition(
                    e.target.value as 'Kepala Ruangan' | 'Kashift' | 'Perawat Pelaksana'
                  )
                }
                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-teal-700"
              >
                <option value="Perawat Pelaksana">Perawat Pelaksana</option>
                <option value="Kashift">Kashift</option>
                <option value="Kepala Ruangan">Kepala Ruangan</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Password Awal (Min. 8)
                </label>
                <button
                  type="button"
                  onClick={() => setNursePassword(generateSecurePassword(10))}
                  className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  Buat Acak
                </button>
              </div>
              <div className="relative">
                <input
                  type={showNursePw ? 'text' : 'password'}
                  value={nursePassword}
                  onChange={(e) => setNursePassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="Min. 8 karakter"
                  className="w-full min-h-[42px] pl-3 pr-9 py-1.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => setShowNursePw((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showNursePw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={creatingNurse}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{creatingNurse ? 'Menyimpan...' : 'Buat Akun Perawat'}</span>
              </button>
            </div>
          </form>

          {createNurseError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {createNurseError}
            </div>
          )}

          {createdCredential && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-emerald-950 space-y-0.5">
                <p className="font-bold">
                  Akun perawat berhasil dibuat! Berikan kredensial ini kepada perawat terkait:
                </p>
                <p className="font-mono">
                  Nama: <strong>{createdCredential.fullName}</strong> ({createdCredential.position}) · Username:{' '}
                  <strong>{createdCredential.username}</strong> · Password:{' '}
                  <strong>{createdCredential.password}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyCredential}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedCred ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCred ? 'Tersalin!' : 'Salin Kredensial'}</span>
              </button>
            </div>
          )}

          {resetNotice && (
            <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-between gap-2 text-xs text-teal-900">
              <span className="font-mono">{resetNotice}</span>
              <button
                type="button"
                onClick={() => setResetNotice(null)}
                className="text-xs font-semibold underline cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          {resetTarget && (
            <form
              onSubmit={handleResetPasswordSubmit}
              className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-end gap-3"
            >
              <div className="flex-1">
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  Password Baru untuk {resetTarget.fullName} (@{resetTarget.username})
                </label>
                <input
                  type="text"
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  required
                  minLength={8}
                  placeholder="Minimal 8 karakter..."
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-mono focus:outline-none focus:border-teal-700"
                />
              </div>
              <button
                type="button"
                onClick={() => setResetPasswordVal(generateSecurePassword(10))}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Buat Acak
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
              >
                Simpan Password Baru
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setResetPasswordVal('');
                }}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs text-slate-600 cursor-pointer"
              >
                Batal
              </button>
            </form>
          )}

          {/* Accounts Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-3.5 font-semibold">Nama & Username</th>
                  <th className="py-2.5 px-3.5 font-semibold">Peran / Jabatan</th>
                  <th className="py-2.5 px-3.5 font-semibold">Status</th>
                  <th className="py-2.5 px-3.5 font-semibold">Login Terakhir</th>
                  <th className="py-2.5 px-3.5 font-semibold text-right">Aksi Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingAccounts && accounts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      Memuat daftar akun...
                    </td>
                  </tr>
                ) : (
                  [...ownerAccounts, ...nurseAccounts].map((acc) => (
                    <tr key={acc.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-3.5">
                        <span className="font-bold text-slate-900 block">{acc.fullName}</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          @{acc.username}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5">
                        {acc.role === 'owner' ? (
                          <span className="font-semibold text-teal-800">{acc.position}</span>
                        ) : (
                          <select
                            aria-label={`Jabatan ${acc.fullName}`}
                            value={acc.position}
                            onChange={(e) =>
                              void handleChangeNursePosition(
                                acc,
                                e.target.value as
                                  | 'Kepala Ruangan'
                                  | 'Kashift'
                                  | 'Perawat Pelaksana'
                              )
                            }
                            className={`px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold focus:outline-none focus:border-teal-700 cursor-pointer ${
                              acc.position === 'Kepala Ruangan'
                                ? 'text-teal-800'
                                : acc.position === 'Kashift'
                                  ? 'text-slate-900'
                                  : 'text-slate-700'
                            }`}
                          >
                            <option value="Perawat Pelaksana">Perawat Pelaksana</option>
                            <option value="Kashift">Kashift</option>
                            <option value="Kepala Ruangan">Kepala Ruangan</option>
                          </select>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5">
                        {acc.active ? (
                          <span className="text-emerald-700 font-semibold">Aktif</span>
                        ) : (
                          <span className="text-red-700 font-semibold">Nonaktif</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-[11px] text-slate-500 tabular-nums">
                        {acc.lastLoginAt
                          ? `${formatDateId(acc.lastLoginAt.slice(0, 10))} · ${formatTimeId(acc.lastLoginAt)}`
                          : 'Belum pernah'}
                      </td>
                      <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                        {acc.role === 'owner' ? (
                          <span className="text-[11px] text-slate-400 italic">
                            Akun Owner Utama
                          </span>
                        ) : confirmDeleteId === acc.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDeleteNurse(acc.id)}
                              className="px-2.5 py-1 rounded-lg bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Ya, Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 text-[11px] text-slate-700 cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(acc);
                                setResetPasswordVal(generateSecurePassword(10));
                                setResetNotice(null);
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Reset PW</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleActive(acc)}
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                acc.active
                                  ? 'border-amber-300 text-amber-800 bg-amber-50/60 hover:bg-amber-100'
                                  : 'border-emerald-300 text-emerald-800 bg-emerald-50/60 hover:bg-emerald-100'
                              }`}
                            >
                              {acc.active ? (
                                <>
                                  <UserX className="w-3 h-3" />
                                  <span>Nonaktifkan</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3 h-3" />
                                  <span>Aktifkan</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(acc.id)}
                              aria-label={`Hapus akun ${acc.fullName}`}
                              className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Security Policy & Change Password Grid */}
      <div className={`grid grid-cols-1 ${isOwner ? 'lg:grid-cols-2' : ''} gap-5`}>
        {isOwner && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Lock className="w-4 h-4 text-teal-700" />
                <span>Kebijakan Kerahasiaan Pasien (Owner)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Atur perlindungan layar ruang jaga dan batasan unduhan data medis pasien.
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Kunci Layar Otomatis Saat Tidak Ada Aktivitas
                </label>
                <select
                  value={policyDraft.autoLockMinutes}
                  onChange={(e) =>
                    setPolicyDraft({ ...policyDraft, autoLockMinutes: Number(e.target.value) })
                  }
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-teal-700"
                >
                  <option value={5}>Otomatis kunci setelah 5 menit</option>
                  <option value={10}>Otomatis kunci setelah 10 menit</option>
                  <option value={15}>Otomatis kunci setelah 15 menit (Disarankan)</option>
                  <option value={30}>Otomatis kunci setelah 30 menit</option>
                  <option value={60}>Otomatis kunci setelah 60 menit</option>
                  <option value={0}>Nonaktifkan kunci otomatis</option>
                </select>
              </div>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policyDraft.defaultPrivacyMask}
                  onChange={(e) =>
                    setPolicyDraft({ ...policyDraft, defaultPrivacyMask: e.target.checked })
                  }
                  className="w-4 h-4 mt-0.5 accent-teal-700"
                />
                <div>
                  <span className="font-semibold text-slate-900 block">
                    Samarkan Nama & No. RM Pasien secara Default
                  </span>
                  <span className="text-slate-500">
                    Nama pasien tampil tersamar (misal Tn. A*** S***) di papan bed untuk mencegah intipan pihak luar.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policyDraft.allowNurseExport}
                  onChange={(e) =>
                    setPolicyDraft({ ...policyDraft, allowNurseExport: e.target.checked })
                  }
                  className="w-4 h-4 mt-0.5 accent-teal-700"
                />
                <div>
                  <span className="font-semibold text-slate-900 block">
                    Izinkan Perawat Unduh Excel (.xlsx), PDF (.pdf) & Salin WhatsApp
                  </span>
                  <span className="text-slate-500">
                    Jika dimatikan, hanya akun Owner yang dapat mengekspor atau menyalin rekap pasien.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policyDraft.allowNurseJsonBackup}
                  onChange={(e) =>
                    setPolicyDraft({ ...policyDraft, allowNurseJsonBackup: e.target.checked })
                  }
                  className="w-4 h-4 mt-0.5 accent-teal-700"
                />
                <div>
                  <span className="font-semibold text-slate-900 block">
                    Izinkan Perawat Unduh / Impor File Backup Mentah (.json)
                  </span>
                  <span className="text-slate-500">
                    Disarankan tetap mati agar database lengkap pasien hanya bisa dibackup oleh Owner.
                  </span>
                </div>
              </label>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-semibold text-emerald-700">
                {policySaved ? 'Kebijakan keamanan tersimpan!' : ''}
              </span>
              <button
                type="button"
                onClick={() => void handleSavePolicy()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
              >
                Simpan Kebijakan Keamanan
              </button>
            </div>
          </section>
        )}

        {/* Change Own Password */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-teal-700" />
              <span>Ganti Password Akun Saya</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Segera ganti password awal yang diberikan Owner demi keamanan akses pribadi Anda.
            </p>
          </div>

          <form onSubmit={handleChangeOwnPassword} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Password Saat Ini
              </label>
              <input
                type="password"
                value={currentPw}
                onChange={(e) => setCurrentPw(e.target.value)}
                required
                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-teal-700"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Password Baru (Minimal 8 Karakter)
              </label>
              <input
                type="password"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                required
                minLength={8}
                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-teal-700"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Ulangi Password Baru
              </label>
              <input
                type="password"
                value={confirmNewPw}
                onChange={(e) => setConfirmNewPw(e.target.value)}
                required
                minLength={8}
                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-teal-700"
              />
            </div>

            {pwMsg && (
              <div
                className={`p-3 rounded-xl text-xs font-medium border ${
                  pwMsg.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {pwMsg.text}
              </div>
            )}

            <button
              type="submit"
              className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
            >
              Perbarui Password
            </button>
          </form>
        </section>
      </div>

      {/* Owner Section: Security & Access Audit Log */}
      {isOwner && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <History className="w-4 h-4 text-teal-700" />
                <span>Log Audit Akses & Aktivitas Keamanan</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Mencatat setiap akses login, perubahan data pasien, KRS, ekspor laporan, dan pengelolaan akun.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="search"
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                placeholder="Cari nama/aktivitas..."
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-teal-700"
              />
              <button
                type="button"
                onClick={() => void loadOwnerData()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Segarkan</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-96 overflow-y-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Waktu</th>
                  <th className="py-2.5 px-3 font-semibold">Pengguna</th>
                  <th className="py-2.5 px-3 font-semibold">Aktivitas</th>
                  <th className="py-2.5 px-3 font-semibold">Rincian</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      Belum ada catatan audit yang cocok.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.slice(0, 100).map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                        {formatDateId(log.timestamp.slice(0, 10))} {formatTimeId(log.timestamp)}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className="font-semibold text-slate-900 block">
                          {log.actorName}
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono">
                          @{log.actorUsername} · {log.actorRole}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2 px-3 text-slate-700 max-w-md">{log.detail}</td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {log.status === 'success' ? (
                          <span className="text-emerald-700 font-semibold">Berhasil</span>
                        ) : (
                          <span className="text-red-700 font-semibold">Ditolak</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
