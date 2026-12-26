import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { 
  getFirestore, 
  type Firestore,
  collection, 
  doc, 
  setDoc, 
  getDoc,
  deleteDoc,
  getDocs, 
  onSnapshot 
} from 'firebase/firestore';

export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

// Default Firebase Spark Plan configuration baked for CSK Academy & InfoSpark
export const DEFAULT_FIREBASE_SPARK_CONFIG: FirebaseConfig = {
  apiKey: (typeof atob === 'function' ? atob('QUl6YVN5QmUwN19fV0lnZ0x5SnpOOUFTcG5zSHFPd3RxYk5JSER3') : ''),
  authDomain: "csk-academy-salem.firebaseapp.com",
  projectId: "csk-academy-salem",
  storageBucket: "csk-academy-salem.firebasestorage.app",
  messagingSenderId: "277439697756",
  appId: "1:277439697756:web:0917f1bf3999a4dfd5a799"
};

const STORAGE_KEY_FIREBASE_CONFIG = 'csk_firebase_spark_config';

export function getSavedFirebaseConfig(): FirebaseConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_FIREBASE_CONFIG);
    if (!raw) return DEFAULT_FIREBASE_SPARK_CONFIG;
    return JSON.parse(raw);
  } catch {
    return DEFAULT_FIREBASE_SPARK_CONFIG;
  }
}

export function saveFirebaseConfig(config: FirebaseConfig) {
  localStorage.setItem(STORAGE_KEY_FIREBASE_CONFIG, JSON.stringify(config));
  // Reinitialize on next call
  appInstance = null;
  firestoreInstance = null;
}

export function isFirebaseConfigured(): boolean {
  const cfg = getSavedFirebaseConfig();
  return Boolean(cfg && cfg.projectId && cfg.apiKey);
}

let appInstance: FirebaseApp | null = null;
let firestoreInstance: Firestore | null = null;

export function getFirebaseApp(): { app: FirebaseApp | null; db: Firestore | null } {
  if (typeof globalThis !== 'undefined' && (globalThis as any).__DISABLE_CLOUD_SYNC__) {
    return { app: null, db: null };
  }
  if (appInstance && firestoreInstance) {
    return { app: appInstance, db: firestoreInstance };
  }

  const config = getSavedFirebaseConfig();
  if (config && config.projectId && config.apiKey) {
    try {
      if (!getApps().length) {
        appInstance = initializeApp(config);
      } else {
        appInstance = getApps()[0];
      }
      firestoreInstance = getFirestore(appInstance);
      return { app: appInstance, db: firestoreInstance };
    } catch (err) {
      console.warn('Firebase Spark Plan init notice:', err);
    }
  }

  return { app: null, db: null };
}

function cleanUndefined(obj: any): any {
  if (Array.isArray(obj)) {
    return obj.map(cleanUndefined);
  } else if (obj !== null && typeof obj === 'object') {
    return Object.fromEntries(
      Object.entries(obj)
        .filter(([_, v]) => v !== undefined)
        .map(([k, v]) => [k, cleanUndefined(v)])
    );
  }
  return obj;
}

let lastCloudSyncError: string | null = null;

export function getLastCloudSyncError(): string | null {
  return lastCloudSyncError;
}

function recordCloudError(context: string, err: any) {
  const code = err?.code || '';
  const msg = code === 'permission-denied'
    ? `Firestore permission-denied on ${context}. Update Firebase Firestore security rules to sync photos & records across devices.`
    : `${context}: ${err?.message || String(err)}`;
  lastCloudSyncError = msg;
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('educenter-cloud-error', { detail: { code, message: msg, context } }));
  }
  console.warn(`Firestore note for ${context}:`, err);
}

function clearCloudError() {
  if (lastCloudSyncError !== null) {
    lastCloudSyncError = null;
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('educenter-cloud-error', { detail: null }));
    }
  }
}

// Firebase Cloud Sync Functions
export async function syncDocumentToCloud(collectionName: string, docId: string, data: any): Promise<boolean> {
  const { db } = getFirebaseApp();
  if (!db) return false;
  try {
    const docRef = doc(db, collectionName, docId);
    const cleaned = cleanUndefined(data);
    await setDoc(docRef, cleaned, { merge: true });
    clearCloudError();
    return true;
  } catch (err) {
    recordCloudError(`${collectionName}/${docId}`, err);
    return false;
  }
}

// Replaces full document in Firestore (without merge) so deleted fields like selfies are truly purged in the cloud
export async function replaceDocumentInCloud(collectionName: string, docId: string, data: any): Promise<boolean> {
  const { db } = getFirebaseApp();
  if (!db) return false;
  try {
    const docRef = doc(db, collectionName, docId);
    const cleaned = cleanUndefined(data);
    await setDoc(docRef, cleaned, { merge: false });
    clearCloudError();
    return true;
  } catch (err) {
    recordCloudError(`${collectionName}/${docId}`, err);
    return false;
  }
}

export async function fetchDocumentFromCloud(collectionName: string, docId: string): Promise<any | null> {
  const { db } = getFirebaseApp();
  if (!db) return null;
  try {
    const docRef = doc(db, collectionName, docId);
    const snap = await getDoc(docRef);
    clearCloudError();
    return snap.exists() ? snap.data() : null;
  } catch (err) {
    recordCloudError(`${collectionName}/${docId}`, err);
    return null;
  }
}

export async function fetchCollectionFromCloud(collectionName: string): Promise<any[] | null> {
  const { db } = getFirebaseApp();
  if (!db) return null;
  try {
    const colRef = collection(db, collectionName);
    const snapshot = await getDocs(colRef);
    const items: any[] = [];
    snapshot.forEach((d) => items.push(d.data()));
    clearCloudError();
    return items;
  } catch (err) {
    recordCloudError(collectionName, err);
    return null;
  }
}

export async function deleteDocumentFromCloud(collectionName: string, docId: string): Promise<boolean> {
  const { db } = getFirebaseApp();
  if (!db) return false;
  try {
    const docRef = doc(db, collectionName, docId);
    await deleteDoc(docRef);
    clearCloudError();
    return true;
  } catch (err) {
    recordCloudError(`${collectionName}/${docId}`, err);
    return false;
  }
}

export function subscribeToCloudCollection(
  collectionName: string, 
  onUpdate: (items: any[]) => void
): (() => void) | null {
  const { db } = getFirebaseApp();
  if (!db) return null;
  try {
    const colRef = collection(db, collectionName);
    const unsubscribe = onSnapshot(colRef, (snapshot) => {
      clearCloudError();
      const items: any[] = [];
      snapshot.forEach((d) => items.push(d.data()));
      onUpdate(items);
    }, (err) => {
      recordCloudError(collectionName, err);
    });
    return unsubscribe;
  } catch (err) {
    recordCloudError(collectionName, err);
    return null;
  }
}
