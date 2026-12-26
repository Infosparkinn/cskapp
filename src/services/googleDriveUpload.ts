import { syncDocumentToCloud, fetchDocumentFromCloud } from './firebase';

export interface LmsDriveConfig {
  scriptUrl: string;
  folderId?: string;
  secretToken?: string;
  updatedBy?: string;
  updatedAt?: number;
}

export interface DriveUploadResult {
  fileId: string;
  viewUrl: string;
  previewUrl: string;
  downloadUrl: string;
  fileName: string;
}

export const KEY_LMS_DRIVE_CONFIG = 'csk_lms_drive_config_v1';
export const MAX_DRIVE_PDF_BYTES = 20 * 1024 * 1024; // 20 MB (Google Drive easily handles large PDFs)

export function isValidAppsScriptUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'script.google.com' || parsed.hostname === 'script.googleusercontent.com') &&
      parsed.pathname.includes('/exec')
    );
  } catch {
    return false;
  }
}

export function getLocalLmsDriveConfig(): LmsDriveConfig | null {
  try {
    const raw = localStorage.getItem(KEY_LMS_DRIVE_CONFIG);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LmsDriveConfig;
    if (parsed && parsed.scriptUrl && isValidAppsScriptUrl(parsed.scriptUrl)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLocalLmsDriveConfig(config: LmsDriveConfig | null): void {
  try {
    if (!config || !config.scriptUrl.trim()) {
      localStorage.removeItem(KEY_LMS_DRIVE_CONFIG);
    } else {
      localStorage.setItem(KEY_LMS_DRIVE_CONFIG, JSON.stringify(config));
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event('educenter-lms-drive-change'));
    }
  } catch {
    // ignore storage errors
  }
}

export async function saveLmsDriveConfig(config: LmsDriveConfig): Promise<boolean> {
  const clean: LmsDriveConfig = {
    scriptUrl: config.scriptUrl.trim(),
    folderId: config.folderId?.trim() || undefined,
    secretToken: config.secretToken?.trim() || undefined,
    updatedBy: config.updatedBy,
    updatedAt: Date.now()
  };
  saveLocalLmsDriveConfig(clean);
  return syncDocumentToCloud('app_settings', 'lms_drive', clean);
}

export async function fetchLmsDriveConfigFromCloud(): Promise<LmsDriveConfig | null> {
  const cloud = await fetchDocumentFromCloud('app_settings', 'lms_drive');
  if (cloud && cloud.scriptUrl && isValidAppsScriptUrl(cloud.scriptUrl)) {
    saveLocalLmsDriveConfig(cloud as LmsDriveConfig);
    return cloud as LmsDriveConfig;
  }
  return getLocalLmsDriveConfig();
}

export function buildGoogleDriveUrlsFromFileId(fileId: string): {
  viewUrl: string;
  previewUrl: string;
  downloadUrl: string;
} {
  const id = fileId.trim();
  return {
    viewUrl: `https://drive.google.com/file/d/${id}/view?usp=sharing`,
    previewUrl: `https://drive.google.com/file/d/${id}/preview`,
    downloadUrl: `https://drive.google.com/uc?export=download&id=${id}`
  };
}

/**
 * Uploads a PDF directly to Google Drive via the configured Google Apps Script Web App.
 * Uses Content-Type: text/plain;charset=utf-8 to avoid CORS preflight on Apps Script.
 */
export async function uploadPdfToGoogleDrive(
  config: LmsDriveConfig,
  params: {
    fileName: string;
    courseName: string;
    category: 'syllabus' | 'study_material';
    dataUrl: string;
    uploadedBy: string;
  }
): Promise<DriveUploadResult> {
  if (!config || !isValidAppsScriptUrl(config.scriptUrl)) {
    throw new Error('Google Drive auto-upload is not configured yet. Ask an Admin or Manager to add the Google Apps Script Web App URL.');
  }

  const commaIdx = params.dataUrl.indexOf(',');
  const base64Data = commaIdx >= 0 ? params.dataUrl.slice(commaIdx + 1) : params.dataUrl;

  const payload = {
    action: 'upload_lms_pdf',
    fileName: params.fileName,
    mimeType: 'application/pdf',
    courseName: params.courseName,
    category: params.category === 'syllabus' ? 'Syllabus' : 'Study Materials',
    uploadedBy: params.uploadedBy,
    folderId: config.folderId || '',
    secretToken: config.secretToken || '',
    base64: base64Data
  };

  const response = await fetch(config.scriptUrl.trim(), {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8'
    },
    body: JSON.stringify(payload),
    redirect: 'follow'
  });

  if (!response.ok) {
    throw new Error(`Google Drive upload failed (HTTP ${response.status}). Check your Apps Script deployment URL & access ("Anyone").`);
  }

  const text = await response.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Google Drive endpoint returned an invalid response. Make sure the Web App is deployed as "Execute as: Me" and "Who has access: Anyone".');
  }

  if (!json?.ok || !json?.fileId) {
    throw new Error(json?.error || 'Google Drive upload failed. Verify your Apps Script code and permissions.');
  }

  const urls = buildGoogleDriveUrlsFromFileId(json.fileId);
  return {
    fileId: json.fileId,
    viewUrl: json.viewUrl || urls.viewUrl,
    previewUrl: json.previewUrl || urls.previewUrl,
    downloadUrl: json.downloadUrl || urls.downloadUrl,
    fileName: json.fileName || params.fileName
  };
}

/**
 * Ready-to-paste Google Apps Script code that receives PDFs from the app,
 * organizes them into Course / Syllabus & Study Materials folders inside Google Drive,
 * sets "Anyone with link can view", and returns the shareable Google Drive link.
 */
export const GOOGLE_DRIVE_UPLOAD_APPS_SCRIPT = `/**
 * CSK Academy & InfoSpark LMS — Google Drive Auto-Upload Endpoint
 * Setup (one-time, 100% Free):
 * 1. Go to https://script.google.com/ -> New Project
 * 2. Paste this entire code and save (Ctrl+S)
 * 3. Optional: Set ROOT_FOLDER_ID below to a specific Drive folder ID
 *    (leave empty to auto-create "CSK_InfoSpark_LMS_PDFs" in My Drive)
 * 4. Optional: Set SECRET_TOKEN below if you want extra protection
 * 5. Click Deploy -> New deployment -> Select type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 6. Authorize Drive access, then copy the Web app URL (ends in /exec)
 * 7. Paste that URL inside the app: LMS -> Drive Setup -> Save
 */

var ROOT_FOLDER_ID = '';   // Optional: paste your target Google Drive Folder ID
var SECRET_TOKEN = '';     // Optional: must match the token entered in the app

function testSetup() {
  var rootFolder = ROOT_FOLDER_ID
    ? DriveApp.getFolderById(ROOT_FOLDER_ID)
    : getOrCreateFolder(DriveApp.getRootFolder(), 'CSK_InfoSpark_LMS_PDFs');
  Logger.log('SUCCESS! Target Drive folder ready: ' + rootFolder.getName() + ' (' + rootFolder.getUrl() + ')');
}

function getOrCreateFolder(parent, name) {
  var base = parent || DriveApp.getRootFolder();
  var clean = String(name || 'General').replace(/[\\\\/:*?"<>|]/g, '-').trim();
  var iter = base.getFoldersByName(clean);
  if (iter.hasNext()) return iter.next();
  return base.createFolder(clean);
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse({ ok: true, service: 'CSK & InfoSpark LMS Google Drive Uploader' });
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || '{}');

    if (SECRET_TOKEN && body.secretToken !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: 'Unauthorized: Secret token mismatch.' });
    }

    if (!body.base64 || !body.fileName) {
      return jsonResponse({ ok: false, error: 'Missing fileName or PDF data.' });
    }

    var targetRootId = (body.folderId && String(body.folderId).trim()) || ROOT_FOLDER_ID;
    var rootFolder = targetRootId
      ? DriveApp.getFolderById(targetRootId)
      : getOrCreateFolder(DriveApp.getRootFolder(), 'CSK_InfoSpark_LMS_PDFs');

    var courseFolder = getOrCreateFolder(rootFolder, body.courseName || 'General Course');
    var categoryFolder = getOrCreateFolder(courseFolder, body.category || 'Study Materials');

    var bytes = Utilities.base64Decode(body.base64);
    var fileName = String(body.fileName).trim();
    if (!/\\.pdf$/i.test(fileName)) fileName += '.pdf';

    var blob = Utilities.newBlob(bytes, 'application/pdf', fileName);
    var file = categoryFolder.createFile(blob);

    // Allow anyone with link to view/download PDF inside the app
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    file.setDescription(
      'Course: ' + (body.courseName || 'N/A') +
      ' | Category: ' + (body.category || 'Study Materials') +
      ' | Uploaded by: ' + (body.uploadedBy || 'Staff')
    );

    var id = file.getId();
    return jsonResponse({
      ok: true,
      fileId: id,
      fileName: file.getName(),
      viewUrl: 'https://drive.google.com/file/d/' + id + '/view?usp=sharing',
      previewUrl: 'https://drive.google.com/file/d/' + id + '/preview',
      downloadUrl: 'https://drive.google.com/uc?export=download&id=' + id
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
`;
