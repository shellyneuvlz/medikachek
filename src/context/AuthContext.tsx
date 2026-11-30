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
import { signInWithPopup, signOut } from 'firebase/auth';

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
  return await apiRequest<{ token: string; user: User }>('/api/auth/login', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseToken}`,
    },
  });
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(getStoredUser());
  const [token, setToken] = useState<string | null>(getStoredToken());
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const clearError = () => setError(null);

  // Check auth validity on mount
  useEffect(() => {
    const initAuth = async () => {
      try {
        sessionStorage.removeItem('medikacheck_google_redirect_pending');
        if (auth && typeof (auth as any).authStateReady === 'function') {
          void (auth as any).authStateReady().catch(() => {});
        }
      } catch {
        // Ignore storage/auth pre-warm errors
      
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
      if (!userCredential?.user) {
        throw new Error('Data akun Google tidak diterima setelah popup ditutup. Silakan coba lagi.');
      }

      const firebaseToken = await userCredential.user.getIdToken(true);
      if (!firebaseToken) {
        throw new Error('Firebase ID Token gagal diperoleh dari akun Google.');
      }

      const res = await syncFirebaseTokenToBackend(firebaseToken);
      if (!res?.token || !res?.user) {
        throw new Error('Respon login server tidak lengkap. Silakan coba lagi.');
      }

      setStoredAuth(res.token, res.user, true);
      setToken(res.token);
      setUser(res.user);
      return res.user;
    } catch (err: any) {
      const code = err?.code || '';
      const rawMessage = err?.message || '';
      const formatWithCode = (baseMsg: string) => {
        if (!code) return baseMsg;
        return baseMsg.includes(code) ? baseMsg : `${baseMsg} (${code})`;
      };

      if (code === 'auth/popup-blocked') {
        const detail = rawMessage && rawMessage !== 'Popup login Google tidak dapat dibuka di dalam pratinjau iframe ini.'
          ? `Popup login Google diblokir oleh browser. Izinkan popup untuk situs ini lalu coba lagi. (${rawMessage})`
          : rawMessage || 'Popup login Google diblokir oleh browser (auth/popup-blocked).';
        setError(detail);
        throw new Error(detail);
      }
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        const cancelMsg = rawMessage
          ? `Jendela login Google ditutup sebelum selesai. (${rawMessage})`
          : formatWithCode('Jendela login Google ditutup sebelum proses selesai.');
        setError(cancelMsg);
        throw new Error(cancelMsg);
      }
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        const domainMsg = rawMessage
          ? `Domain "${host}" belum terdaftar di Authorized domains Firebase Console. (${rawMessage})`
          : formatWithCode(`Domain "${host}" belum terdaftar di Authorized domains Firebase Console.`);
        setError(domainMsg);
        throw new Error(domainMsg);
      }

      const finalMsg = formatWithCode(
        rawMessage || 'Gagal login dengan Google melalui popup. Silakan coba lagi.'
      );
      setError(finalMsg);
      throw new Error(finalMsg);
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
