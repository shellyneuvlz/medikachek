import { initializeApp, getApps, getApp } from 'firebase/app';
import firebaseConfig from '../../firebase-applet-config.json';

let firebaseAppInstance: ReturnType<typeof initializeApp> | null = null;

try {
  firebaseAppInstance = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
} catch (e) {
  console.warn('Firebase init warning:', e);
}

export const firebaseApp = firebaseAppInstance;
