import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

function loadFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }

  const candidatePaths = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];

  try {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    candidatePaths.push(path.resolve(currentDir, '../../firebase-applet-config.json'));
  } catch {
    // Ignore if import.meta.url is unavailable in bundled runtime
  }

  for (const filePath of candidatePaths) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        if (parsed?.projectId) {
          return String(parsed.projectId);
        }
      }
    } catch {
      // Try next candidate
    }
  }

  return 'gen-lang-client-0359681982';
}

let cachedAuth: any = null;

async function getLazyAdminAuth() {
  if (cachedAuth) return cachedAuth;
  const [{ initializeApp, getApps }, { getAuth }] = await Promise.all([
    import('firebase-admin/app'),
    import('firebase-admin/auth'),
  ]);
  if (!getApps().length) {
    initializeApp({ projectId: loadFirebaseProjectId() });
  }
  cachedAuth = getAuth();
  return cachedAuth;
}

export const adminAuth = {
  async verifyIdToken(token: string) {
    const auth = await getLazyAdminAuth();
    return auth.verifyIdToken(token);
  },
};
