import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AuthStatusResponse, UserProfile } from '../types/auth';

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  authStatus: AuthStatusResponse | null;
  loadingStatus: boolean;
  isLocked: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  refreshAuthStatus: () => Promise<void>;
  setupOwner: (
    fullName: string,
    username: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  login: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginWithOwnerPasscode: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  lockScreen: () => void;
  unlockScreen: (password: string) => Promise<{ ok: boolean; error?: string }>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  restoreFromGoogleDriveInitial: (
    googleAccessToken: string,
    bundle: unknown
  ) => Promise<{ ok: boolean; restoredAccountCount?: number; error?: string }>;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SCREEN_LOCK_UI_KEY = 'sakura_screen_locked_ui';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Token disimpan HANYA di memori JS + cookie HttpOnly server (tidak pernah di localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [isLocked, setIsLocked] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(SCREEN_LOCK_UI_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const lastRefreshAtRef = useRef<number>(0);

  const setSession = useCallback((nextToken: string | null, nextUser: UserProfile | null) => {
    tokenRef.current = nextToken;
    setToken(nextToken);
    setUser(nextUser);
    if (nextToken) {
      lastRefreshAtRef.current = Date.now();
      setSessionNotice(null);
    } else {
      setIsLocked(false);
      try {
        window.sessionStorage.removeItem(SCREEN_LOCK_UI_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/auth/status', {
        cache: 'no-store',
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as AuthStatusResponse;
        setAuthStatus(data);
      }
    } catch {
      // Keep previous status if transient error
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const bootstrapAuth = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const [statusRes, sessionRes] = await Promise.all([
        fetch('/api/auth/status', { cache: 'no-store', credentials: 'include' }),
        fetch('/api/auth/session', {
          cache: 'no-store',
          credentials: 'include',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        }),
      ]);
      if (statusRes.ok) {
        const data = (await statusRes.json()) as AuthStatusResponse;
        setAuthStatus(data);
      }
      if (sessionRes.ok) {
        const sData = (await sessionRes.json()) as {
          authenticated?: boolean;
          token?: string;
          user?: UserProfile;
        };
        if (sData.authenticated && sData.token && sData.user) {
          setSession(sData.token, sData.user);
        } else {
          setSession(null, null);
        }
      }
    } catch {
      // Keep previous state if transient error
    } finally {
      setLoadingStatus(false);
    }
  }, [setSession]);

  useEffect(() => {
    void bootstrapAuth();
  }, [bootstrapAuth]);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(init.headers);
      if (tokenRef.current) {
        headers.set('Authorization', `Bearer ${tokenRef.current}`);
      }
      headers.set('X-Requested-With', 'XMLHttpRequest');
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, {
        ...init,
        headers,
        cache: 'no-store',
        credentials: 'include',
      });
      if (
        res.status === 401 &&
        url !== '/api/auth/verify-unlock' &&
        url !== '/api/auth/change-password' &&
        url !== '/api/auth/logout'
      ) {
        setSession(null, null);
        setSessionNotice(
          'Sesi login berakhir karena batas waktu atau server baru dimulai ulang. Semua akun perawat dan data pasien yang sudah tersimpan tidak terhapus — silakan masuk kembali.'
        );
        void refreshAuthStatus();
      }
      return res;
    },
    [refreshAuthStatus, setSession]
  );

  // Perpanjang token secara diam-diam setiap 30 menit atau saat tab kembali aktif
  useEffect(() => {
    if (!token) return;

    const refreshSession = async () => {
      if (!tokenRef.current) return;
      try {
        const res = await authFetch('/api/auth/refresh', { method: 'POST' });
        if (res.ok) {
          const data = (await res.json()) as { token?: string; user?: UserProfile };
          if (data.token && data.user) {
            tokenRef.current = data.token;
            setToken(data.token);
            setUser(data.user);
            lastRefreshAtRef.current = Date.now();
          }
        }
      } catch {
        // Ignore transient network failures
      }
    };

    const intervalId = window.setInterval(() => {
      void refreshSession();
    }, 30 * 60 * 1000);

    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastRefreshAtRef.current > 10 * 60 * 1000
      ) {
        void refreshSession();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [token, authFetch]);

  const setupOwner = useCallback(
    async (
      fullName: string,
      username: string,
      password: string
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/auth/setup-owner', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ fullName, username, password }),
        });
        const data = (await res.json()) as {
          token?: string;
          user?: UserProfile;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user) {
          return { ok: false, error: data.error || 'Gagal mengaktifkan akun Owner.' };
        }
        setSession(data.token, data.user);
        setAuthStatus((prev) => ({
          hasOwner: true,
          envOwnerPasscodeActive: prev?.envOwnerPasscodeActive ?? false,
          activeAccountCount: (prev?.activeAccountCount ?? 0) + 1,
        }));
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server.' };
      }
    },
    [setSession]
  );

  const login = useCallback(
    async (username: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ username, password }),
        });
        const data = (await res.json()) as {
          token?: string;
          user?: UserProfile;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user) {
          return { ok: false, error: data.error || 'Login gagal.' };
        }
        setSession(data.token, data.user);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server.' };
      }
    },
    [setSession]
  );

  const loginWithOwnerPasscode = useCallback(
    async (passcode: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/auth/login-owner-passcode', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ passcode }),
        });
        const data = (await res.json()) as {
          token?: string;
          user?: UserProfile;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user) {
          return { ok: false, error: data.error || 'Passcode Owner salah.' };
        }
        setSession(data.token, data.user);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server.' };
      }
    },
    [setSession]
  );

  const logout = useCallback(async () => {
    try {
      if (tokenRef.current) {
        await authFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // Ignore network errors on logout
    } finally {
      setSession(null, null);
      setSessionNotice('Anda telah keluar. Semua akun dan data pasien tetap tersimpan di server.');
      void refreshAuthStatus();
    }
  }, [authFetch, refreshAuthStatus, setSession]);

  const lockScreen = useCallback(() => {
    if (tokenRef.current) {
      setIsLocked(true);
      try {
        window.sessionStorage.setItem(SCREEN_LOCK_UI_KEY, '1');
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  const unlockScreen = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await authFetch('/api/auth/verify-unlock', {
          method: 'POST',
          body: JSON.stringify({ password }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Password salah.' };
        }
        setIsLocked(false);
        try {
          window.sessionStorage.removeItem(SCREEN_LOCK_UI_KEY);
        } catch {
          // Ignore storage errors
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal memverifikasi password.' };
      }
    },
    [authFetch]
  );

  const changePassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await authFetch('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = (await res.json()) as {
          token?: string;
          user?: UserProfile;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user) {
          return { ok: false, error: data.error || 'Gagal mengganti password.' };
        }
        setSession(data.token, data.user);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server.' };
      }
    },
    [authFetch, setSession]
  );

  const restoreFromGoogleDriveInitial = useCallback(
    async (
      googleAccessToken: string,
      bundle: unknown
    ): Promise<{ ok: boolean; restoredAccountCount?: number; error?: string }> => {
      try {
        const res = await fetch('/api/cloud/restore-initial', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            Authorization: `Bearer ${googleAccessToken}`,
          },
          body: JSON.stringify(bundle),
        });
        const data = (await res.json()) as {
          token?: string;
          user?: UserProfile;
          restoredAccountCount?: number;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user) {
          return {
            ok: false,
            error: data.error || 'Gagal memulihkan data dan akun dari Google Drive.',
          };
        }
        setSession(data.token, data.user);
        setAuthStatus((prev) => ({
          hasOwner: true,
          envOwnerPasscodeActive: prev?.envOwnerPasscodeActive ?? false,
          activeAccountCount: data.restoredAccountCount ?? 1,
        }));
        return { ok: true, restoredAccountCount: data.restoredAccountCount };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server saat memulihkan data.' };
      }
    },
    [setSession]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        authStatus,
        loadingStatus,
        isLocked,
        sessionNotice,
        clearSessionNotice,
        refreshAuthStatus,
        setupOwner,
        login,
        loginWithOwnerPasscode,
        logout,
        lockScreen,
        unlockScreen,
        changePassword,
        restoreFromGoogleDriveInitial,
        authFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider');
  }
  return ctx;
}
