import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { LmsDocument, UserProfile } from '../types';
import { syncDocumentToCloud, fetchDocumentFromCloud, deleteDocumentFromCloud } from './firebase';

export const INLINE_PDF_MAX_CHARS = 650_000; // ~480 KB raw PDF fits comfortably inside 1 MiB Firestore doc limit
export const PDF_CHUNK_SIZE = 450_000; // ~337 KB raw per chunk doc
export const MAX_DIRECT_PDF_BYTES = 5 * 1024 * 1024; // 5 MB max direct PDF upload

const IDB_NAME = 'csk_lms_pdf_cache_v1';
const IDB_STORE = 'pdfs';

// In-memory cache (also serves as fallback when IndexedDB is unavailable, e.g., Node tests or private browsing)
const memoryPdfCache = new Map<string, string>();

function openPdfDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function savePdfToCache(docId: string, dataUrl: string): Promise<void> {
  memoryPdfCache.set(docId, dataUrl);
  const db = await openPdfDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(dataUrl, docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getPdfFromCache(docId: string): Promise<string | null> {
  const mem = memoryPdfCache.get(docId);
  if (mem) return mem;
  const db = await openPdfDb();
  if (!db) return null;
  return new Promise<string | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(docId);
      req.onsuccess = () => {
        const val = typeof req.result === 'string' ? req.result : null;
        if (val) memoryPdfCache.set(docId, val);
        resolve(val);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deletePdfFromCache(docId: string): Promise<void> {
  memoryPdfCache.delete(docId);
  const db = await openPdfDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function isPdfFile(file: { name: string; type?: string }): boolean {
  const mime = (file.type || '').toLowerCase().trim();
  const name = (file.name || '').toLowerCase().trim();
  return mime === 'application/pdf' || name.endsWith('.pdf');
}

export function validatePdfFile(file: { name: string; type?: string; size: number }, maxBytes = MAX_DIRECT_PDF_BYTES): string | null {
  if (!isPdfFile(file)) {
    return 'Only PDF files (.pdf) are allowed. Please select a valid PDF document.';
  }
  if (!file.size || file.size <= 0) {
    return 'The selected PDF file appears to be empty.';
  }
  if (file.size > maxBytes) {
    return `PDF is too large (${formatFileSize(file.size)}). Maximum direct upload is ${formatFileSize(maxBytes)}. For larger PDFs, use the "External PDF Link" option (e.g., Google Drive).`;
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return 'External PDF';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function normalizePdfFileName(rawName: string): string {
  const cleaned = rawName.trim().replace(/[^a-zA-Z0-9._ -]/g, '_');
  if (!cleaned) return 'document.pdf';
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

export function normalizePdfExternalUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function getEmbeddableExternalPdfUrl(url: string): string {
  // Convert Google Drive file links to embeddable preview URLs
  const driveMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveMatch) {
    return `https://drive.google.com/file/d/${driveMatch[1]}/preview`;
  }
  return url;
}

export function splitBase64Chunks(dataUrl: string, chunkSize = PDF_CHUNK_SIZE): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < dataUrl.length; i += chunkSize) {
    chunks.push(dataUrl.slice(i, i + chunkSize));
  }
  return chunks;
}

export function joinBase64Chunks(chunks: string[]): string {
  return chunks.join('');
}

export function fileToPdfDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('Failed to read PDF file.'));
        return;
      }
      if (result.startsWith('data:application/pdf;base64,')) {
        resolve(result);
      } else {
        const commaIdx = result.indexOf(',');
        const b64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
        resolve(`data:application/pdf;base64,${b64}`);
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected PDF file.'));
    reader.readAsDataURL(file);
  });
}

export function dataUrlToBlobUrl(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

/**
 * Strips pdfData before saving metadata list to localStorage so we never hit the 5 MB quota.
 */
export function stripPdfPayload(doc: LmsDocument): LmsDocument {
  if (!doc.pdfData) return doc;
  const { pdfData: _omit, ...meta } = doc;
  return meta;
}

/**
 * Upload PDF bytes (inline or chunked) to Firestore and cache locally in IndexedDB.
 */
export async function storeLmsPdfPayload(
  docId: string,
  dataUrl: string
): Promise<{ storageMode: 'inline' | 'chunked'; chunkCount?: number; inlineData?: string }> {
  await savePdfToCache(docId, dataUrl);
  if (dataUrl.length <= INLINE_PDF_MAX_CHARS) {
    return {
      storageMode: 'inline',
      inlineData: dataUrl
    };
  }
  const chunks = splitBase64Chunks(dataUrl, PDF_CHUNK_SIZE);
  for (let i = 0; i < chunks.length; i++) {
    await syncDocumentToCloud('lms_pdf_chunks', `${docId}__${i}`, {
      docId,
      index: i,
      data: chunks[i]
    });
  }
  return {
    storageMode: 'chunked',
    chunkCount: chunks.length
  };
}

/**
 * Retrieve PDF dataUrl from IndexedDB/memory cache first, then Firestore (inline or chunked).
 */
export async function loadLmsPdfData(doc: LmsDocument): Promise<string | null> {
  if (doc.storageMode === 'external') return null;

  const cached = await getPdfFromCache(doc.id);
  if (cached) return cached;

  if (doc.pdfData) {
    await savePdfToCache(doc.id, doc.pdfData);
    return doc.pdfData;
  }

  if (doc.storageMode === 'inline') {
    const cloudDoc = await fetchDocumentFromCloud('lms_documents', doc.id);
    if (cloudDoc?.pdfData && typeof cloudDoc.pdfData === 'string') {
      await savePdfToCache(doc.id, cloudDoc.pdfData);
      return cloudDoc.pdfData;
    }
    return null;
  }

  if (doc.storageMode === 'chunked' && doc.chunkCount && doc.chunkCount > 0) {
    const chunks: string[] = [];
    for (let i = 0; i < doc.chunkCount; i++) {
      const chunkDoc = await fetchDocumentFromCloud('lms_pdf_chunks', `${doc.id}__${i}`);
      if (!chunkDoc?.data) {
        return null;
      }
      chunks.push(chunkDoc.data);
    }
    const combined = joinBase64Chunks(chunks);
    await savePdfToCache(doc.id, combined);
    return combined;
  }

  return null;
}

/**
 * Delete cached PDF bytes and any Firestore chunk documents.
 */
export async function deleteLmsPdfPayload(doc: LmsDocument): Promise<void> {
  await deletePdfFromCache(doc.id);
  if (doc.storageMode === 'chunked' && doc.chunkCount && doc.chunkCount > 0) {
    for (let i = 0; i < doc.chunkCount; i++) {
      await deleteDocumentFromCloud('lms_pdf_chunks', `${doc.id}__${i}`);
    }
  }
}

/**
 * Universally open/download/share a PDF on Web, iPhone Safari, and Android APK.
 */
export async function openOrDownloadPdf(
  doc: LmsDocument,
  dataUrl: string | null
): Promise<{ mode: 'share' | 'download' | 'external' | 'missing'; message?: string }> {
  if (doc.storageMode === 'external' && doc.externalUrl) {
    if (typeof window !== 'undefined') {
      window.open(doc.externalUrl, '_blank', 'noopener,noreferrer');
    }
    return { mode: 'external' };
  }

  if (!dataUrl) {
    return {
      mode: 'missing',
      message: 'PDF file could not be loaded right now. Check your internet connection or Firestore rules and try again.'
    };
  }

  const safeName = normalizePdfFileName(doc.fileName || doc.title);

  // Android / iOS Native App (Capacitor)
  if (Capacitor.isNativePlatform()) {
    try {
      const commaIdx = dataUrl.indexOf(',');
      const base64Only = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
      const result = await Filesystem.writeFile({
        path: safeName,
        data: base64Only,
        directory: Directory.Cache
      });
      await Share.share({
        title: doc.title,
        text: `${doc.courseName} — ${doc.category === 'syllabus' ? 'Syllabus' : 'Study Material'} (${safeName})`,
        url: result.uri,
        dialogTitle: `Open or Save ${safeName}`
      });
      return { mode: 'share' };
    } catch (err) {
      console.warn('Native PDF share fallback to blob download:', err);
    }
  }

  // Standard Web / Mobile Browser download
  const blobUrl = dataUrlToBlobUrl(dataUrl);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = safeName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
  return { mode: 'download' };
}

/**
 * Only Teaching Staff (teaching / both), Branch Managers, General Manager, and Admins can upload LMS PDFs.
 * Telecaller-only staff, Admission Officer, and Students are view-only.
 */
export function canUserUploadLms(user: UserProfile | null): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'manager' || user.role === 'branch_manager') {
    return true;
  }
  if (user.role === 'staff') {
    return user.jobRole === 'teaching' || user.jobRole === 'both';
  }
  return false;
}

/**
 * Admins & Managers can delete any LMS PDF; Teaching staff can delete PDFs they uploaded.
 */
export function canUserDeleteLmsDoc(user: UserProfile | null, doc: LmsDocument): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'manager' || user.role === 'branch_manager') {
    return true;
  }
  if (user.role === 'staff' && (user.jobRole === 'teaching' || user.jobRole === 'both')) {
    return doc.uploadedById === user.id || doc.uploadedBy === user.name;
  }
  return false;
}
