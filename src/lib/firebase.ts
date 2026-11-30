import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, browserPopupRedirectResolver } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

let authInstance: ReturnType<typeof getAuth> | null = null;
let googleProviderInstance: GoogleAuthProvider | null = null;
let initErrorMessage: string | null = null;

try {
  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  authInstance = getAuth(app);
  googleProviderInstance = new GoogleAuthProvider();
  googleProviderInstance.setCustomParameters({ prompt: 'select_account' });
} catch (e: any) {
  initErrorMessage = e?.message || 'Gagal menginisialisasi konfigurasi Firebase Authentication.';
  console.warn('Firebase init warning:', e);
}

export const auth = authInstance;
export const googleAuthProvider = googleProviderInstance;
export const googlePopupResolver = browserPopupRedirectResolver;
export const firebaseInitError = initErrorMessage;
