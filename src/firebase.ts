import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut
} from "firebase/auth";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  serverTimestamp,
  writeBatch,
  doc
} from "firebase/firestore";

// Use environment variables from .env to keep secrets out of source control
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Enable offline persistent cache across tabs for signed-in cloud users
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
});

const googleProvider = new GoogleAuthProvider();

// Collection References
export const projectsCol = collection(db, "projects");
export const checklistsCol = collection(db, "checklists");
export const tasksCol = collection(db, "tasks");
export const userSettingsCol = collection(db, "userSettings");

export { serverTimestamp, writeBatch, doc };

export const signInWithGoogle = async () => {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error: unknown) {
    // Fallback to redirect on mobile / popup-blocked browsers
    const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code) : '';
    const popupErrors = [
      'auth/popup-blocked',
      'auth/operation-not-supported-in-this-environment'
    ];
    if (code && popupErrors.includes(code)) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    console.error("Error signing in with Google", error);
    throw error;
  }
};

export const logout = () => signOut(auth);
