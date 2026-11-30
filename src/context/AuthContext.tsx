import React, { createContext, useContext, useState, useEffect } from 'react';
import { User, UserRole } from '../types/index.ts';
import {
  getStoredToken,
  getStoredUser,
  setStoredAuth,
  clearStoredAuth,
  apiRequest,
} from '../lib/api.ts';
import { auth, googleAuthProvider, googlePopupResolver, firebaseInitError } from '../lib/firebase.ts';
import { signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from 'firebase/auth';

const GOOGLE_REDIRECT_PENDING_KEY = 'medikacheck_google_redirect_pending';

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isInitializing: boolean;
  isLoading: boolean;
  error: string | null;
  clearError: () => void;
  login: (email: string, pass: string, rememberMe?: boolean) => Promise<User>;
  loginWithGoogle: () => Promise<User>;
  register: (name: string, email: string, pass: string) => Promise<User>;
  updateUserProfile: (name: string, avatar?: string | null) => Promise<User>;
  logout: () => void;
  forgotPassword: (email: string) => Promise<{ message: string; resetToken?: string }>;
  resetPassword: (token: string, newPassword: string) => Promise<string>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const syncFirebaseTokenToBackend = async (firebaseToken: string): Promise<{ token: string; user: User }> => {
  try {
    return await apiRequest<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${firebaseToken}`,
      },
    });
  } catch (loginErr: any) {
    const msg = String(loginErr?.message || '');
    if (msg.includes('dinonaktifkan') || msg.includes('tidak valid') || msg.includes('kadaluarsa')) {
      throw loginErr;
    }
    try {
      const meRes = await apiRequest<{ user: User }>('/api/auth/me', {
        headers: { Authorization: `Bearer ${firebaseToken}` },
      });
      return { token: firebaseToken, user: meRes.user };
    } catch {
      throw loginErr;
    }
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(getStoredUser());
  const [token, setToken] = useState<string | null>(getStoredToken());
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const clearError = () => setError(null);

  // Check auth validity and pending Google redirect result on mount
  useEffect(() => {
    const initAuth = async () => {
      const hadPendingRedirect = sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY) === '1';
      try {
        if (auth) {
          const redirectCred = await Promise.race([
            getRedirectResult(auth),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), hadPendingRedirect ? 5000 : 2500)),
          ]);
          if (redirectCred?.user) {
            sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
            const firebaseToken = await redirectCred.user.getIdToken();
            const synced = await syncFirebaseTokenToBackend(firebaseToken);
            setStoredAuth(synced.token, synced.user, true);
            setToken(synced.token);
            setUser(synced.user);
            setIsInitializing(false);
            return;
          }
          if (hadPendingRedirect) {
            sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
            setError('Login Google via pengalihan halaman tidak dapat diselesaikan oleh browser ini. Silakan izinkan popup untuk situs ini atau masuk dengan Email & Kata Sandi.');
          }
        }
      } catch (err: any) {
        sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
        const code = err?.code || '';
        if (code === 'auth/unauthorized-domain') {
          const host = typeof window !== 'undefined' ? window.location.hostname : '';
          setError(`Domain "${host}" belum terdaftar di Authorized domains Firebase Authentication. Tambahkan domain ini di Firebase Console atau gunakan Email & Kata Sandi.`);
        } else {
          setError(err?.message || 'Gagal menyelesaikan login Google. Silakan coba lagi.');
        }
      }

      const storedToken = getStoredToken();
      if (!storedToken) {
        setIsInitializing(false);
        return;
      }

      try {
        const res = await apiRequest<{ user: User }>('/api/auth/me');
        setUser(res.user);
      } catch {
        clearStoredAuth();
        setUser(null);
        setToken(null);
      } finally {
        setIsInitializing(false);
      }
    };

    initAuth();

    // Listen to token expiration event
    const handleAuthExpired = () => {
      setUser(null);
      setToken(null);
      setError('Sesi telah kedaluwarsa. Silakan login kembali.');
    };

    window.addEventListener('auth:expired', handleAuthExpired);
    return () => window.removeEventListener('auth:expired', handleAuthExpired);
  }, []);

  const login = async (email: string, pass: string, rememberMe: boolean = false): Promise<User> => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password: pass, rememberMe }),
      });

      setStoredAuth(res.token, res.user, rememberMe);
      setToken(res.token);
      setUser(res.user);
      return res.user;
    } catch (err: any) {
      setError(err.message || 'Login gagal');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithGoogle = async (): Promise<User> => {
    setIsLoading(true);
    setError(null);
    try {
      if (!auth || !googleAuthProvider) {
        throw new Error(
          firebaseInitError ||
            'Autentikasi Google belum siap di browser ini. Silakan muat ulang halaman atau gunakan Email & Kata Sandi.'
        );
      }

      let inIframe = false;
      try {
        inIframe = window.self !== window.top;
      } catch {
        inIframe = true;
      }

      const popupPromise = signInWithPopup(auth, googleAuthProvider, googlePopupResolver);
      const guardedPopup = new Promise<typeof popupPromise extends Promise<infer U> ? U : never>(
        (resolve, reject) => {
          let settled = false;
          let popupFocused = false;

          const onBlur = () => {
            popupFocused = true;
          };
          if (inIframe) {
            window.addEventListener('blur', onBlur, { once: true });
          }

          const quickCheckTimer = inIframe
            ? setTimeout(() => {
                if (!settled && !popupFocused && document.hasFocus()) {
                  settled = true;
                  window.removeEventListener('blur', onBlur);
                  reject({
                    code: 'auth/popup-blocked',
                    message:
                      'Popup login Google tidak dapat dibuka di dalam pratinjau iframe ini.',
                  });
                }
              }, 2200)
            : null;

          const hardTimeoutTimer = setTimeout(() => {
            if (!settled) {
              settled = true;
              if (quickCheckTimer) clearTimeout(quickCheckTimer);
              window.removeEventListener('blur', onBlur);
              reject({
                code: 'auth/popup-timeout',
                message:
                  'Jendela login Google tidak merespons atau terlalu lama. Pastikan popup tidak diblokir browser lalu coba lagi.',
              });
            }
          }, 60000);

          popupPromise
            .then((cred) => {
              if (!settled) {
                settled = true;
                if (quickCheckTimer) clearTimeout(quickCheckTimer);
                clearTimeout(hardTimeoutTimer);
                window.removeEventListener('blur', onBlur);
                resolve(cred);
              }
            })
            .catch((err) => {
              if (!settled) {
                settled = true;
                if (quickCheckTimer) clearTimeout(quickCheckTimer);
                clearTimeout(hardTimeoutTimer);
                window.removeEventListener('blur', onBlur);
                reject(err);
              }
            });
        }
      );

      const userCredential = await guardedPopup;
      const firebaseToken = await userCredential.user.getIdToken(true);

      const res = await syncFirebaseTokenToBackend(firebaseToken);

      setStoredAuth(res.token, res.user, true);
      setToken(res.token);
      setUser(res.user);
      return res.user;
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-blocked') {
        let inIframe = true;
        try {
          inIframe = window.self !== window.top;
        } catch {
          inIframe = true;
        }
        if (!inIframe && auth && googleAuthProvider) {
          try {
            sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, '1');
            await signInWithRedirect(auth, googleAuthProvider, googlePopupResolver);
            await new Promise((resolve) => setTimeout(resolve, 2500));
            sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
          } catch (redirectErr: any) {
            sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
            const rCode = redirectErr?.code || '';
            if (rCode === 'auth/unauthorized-domain') {
              const host = typeof window !== 'undefined' ? window.location.hostname : '';
              const msg = `Domain "${host}" belum diizinkan di Firebase Authentication (auth/unauthorized-domain). Tambahkan domain ini di Authorized domains Firebase Console.`;
              setError(msg);
              throw new Error(msg);
            }
          }
          const redirectMsg =
            'Popup login Google diblokir oleh browser Anda. Izinkan popup untuk situs ini di pengaturan browser lalu klik "Masuk dengan Google" kembali.';
          setError(redirectMsg);
          throw new Error(redirectMsg);
        }
        const popupMsg =
          'Popup login Google diblokir oleh browser atau iframe pratinjau. Izinkan popup di pengaturan browser, buka aplikasi di tab baru, atau masuk dengan Email & Kata Sandi.';
        setError(popupMsg);
        throw new Error(popupMsg);
      }
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        const cancelMsg = 'Jendela login Google ditutup sebelum selesai. Silakan coba lagi.';
        setError(cancelMsg);
        throw new Error(cancelMsg);
      }
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        const domainMsg = `Login Google ditolak karena domain "${host}" belum terdaftar di Authorized domains Firebase Console (auth/unauthorized-domain).`;
        setError(domainMsg);
        throw new Error(domainMsg);
      }
      if (code === 'auth/operation-not-allowed') {
        const opMsg =
          'Provider Login Google belum diaktifkan di Firebase Console Authentication → Sign-in method (auth/operation-not-allowed).';
        setError(opMsg);
        throw new Error(opMsg);
      }
      if (code === 'auth/invalid-api-key' || code === 'auth/app-not-authorized' || code === 'auth/configuration-not-found') {
        const cfgMsg = `Konfigurasi Firebase Authentication belum sesuai (${code}). Periksa pengaturan Web App di Firebase Console.`;
        setError(cfgMsg);
        throw new Error(cfgMsg);
      }
      if (code === 'auth/account-exists-with-different-credential') {
        const existsMsg = 'Email ini sudah terdaftar menggunakan metode masuk lain. Silakan masuk dengan Email & Kata Sandi.';
        setError(existsMsg);
        throw new Error(existsMsg);
      }
      if (code === 'auth/network-request-failed' || code === 'auth/internal-error' || code === 'auth/web-storage-unsupported') {
        const netMsg =
          'Koneksi ke layanan login Google terganggu atau diblokir browser (pastikan tidak ada adblocker yang memblokir Google/Firebase).';
        setError(netMsg);
        throw new Error(netMsg);
      }
      const fallbackMsg = err?.message || 'Gagal login dengan Google. Silakan coba lagi atau gunakan Email & Kata Sandi.';
      setError(fallbackMsg);
      throw new Error(fallbackMsg);
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (name: string, email: string, pass: string): Promise<User> => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password: pass }),
      });

      setStoredAuth(res.token, res.user, true);
      setToken(res.token);
      setUser(res.user);
      return res.user;
    } catch (err: any) {
      setError(err.message || 'Registrasi gagal');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const updateUserProfile = async (name: string, avatar?: string | null): Promise<User> => {
    setError(null);
    try {
      const res = await apiRequest<{ message: string; user: User }>('/api/user/profile', {
        method: 'PUT',
        body: JSON.stringify({ name, avatar }),
      });

      const updatedUser = res.user;
      setUser(updatedUser);
      const currentToken = getStoredToken();
      if (currentToken) {
        setStoredAuth(currentToken, updatedUser, true);
      }
      return updatedUser;
    } catch (err: any) {
      setError(err.message || 'Gagal memperbarui profil');
      throw err;
    }
  };

  const logout = () => {
    clearStoredAuth();
    sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    if (auth) {
      signOut(auth).catch(() => {});
    }
    setUser(null);
    setToken(null);
    setError(null);
  };

  const forgotPassword = async (email: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ message: string; resetToken?: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      return res;
    } catch (err: any) {
      setError(err.message || 'Gagal memproses lupa password');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const resetPassword = async (token: string, newPassword: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      });
      return res.message;
    } catch (err: any) {
      setError(err.message || 'Gagal mereset kata sandi');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!user && !!token,
        isAdmin: user?.role === 'ADMIN',
        isInitializing,
        isLoading,
        error,
        clearError,
        login,
        loginWithGoogle,
        register,
        updateUserProfile,
        logout,
        forgotPassword,
        resetPassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
