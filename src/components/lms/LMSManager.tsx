import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  BookOpen,
  FileText,
  Layers,
  Upload,
  Download,
  Eye,
  Trash2,
  X,
  Search,
  Lock,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Link as LinkIcon,
  GraduationCap,
  Calendar,
  User,
  CloudUpload,
  Settings,
  Copy,
  Check
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { dbService, getTodayDate, getRoleLabel } from '../../services/db';
import { useAuth } from '../../context/AuthContext';
import {
  MAX_DIRECT_PDF_BYTES,
  canUserUploadLms,
  canUserDeleteLmsDoc,
  validatePdfFile,
  formatFileSize,
  normalizePdfFileName,
  normalizePdfExternalUrl,
  getEmbeddableExternalPdfUrl,
  fileToPdfDataUrl,
  dataUrlToBlobUrl,
  storeLmsPdfPayload,
  loadLmsPdfData,
  openOrDownloadPdf
} from '../../services/lmsPdfStorage';
import {
  MAX_DRIVE_PDF_BYTES,
  getLocalLmsDriveConfig,
  saveLmsDriveConfig,
  isValidAppsScriptUrl,
  uploadPdfToGoogleDrive,
  GOOGLE_DRIVE_UPLOAD_APPS_SCRIPT,
  type LmsDriveConfig
} from '../../services/googleDriveUpload';
import type { LmsDocument, LmsDocumentCategory, UserProfile, UserRole, BranchId } from '../../types';

interface LMSManagerProps {
  viewerRole?: UserRole;
  currentUser?: UserProfile | null;
  studentCourseName?: string;
  branchId?: BranchId | 'all';
}

export const LMSManager: React.FC<LMSManagerProps> = ({
  viewerRole,
  currentUser: propUser,
  studentCourseName,
  branchId
}) => {
  const { currentUser: authUser } = useAuth();
  const effectiveUser = propUser !== undefined ? propUser : authUser;
  const effectiveRole = viewerRole || effectiveUser?.role || 'student';
  const isStudent = effectiveRole === 'student';
  const canUpload = canUserUploadLms(effectiveUser);
  const canConfigureDrive =
    effectiveRole === 'admin' ||
    effectiveRole === 'manager' ||
    effectiveRole === 'branch_manager';
  const isNative = Capacitor.isNativePlatform();

  const [dbVersion, setDbVersion] = useState(0);
  const [driveConfig, setDriveConfig] = useState<LmsDriveConfig | null>(() => getLocalLmsDriveConfig());
  const [showDriveSetupModal, setShowDriveSetupModal] = useState(false);
  const [driveUrlInput, setDriveUrlInput] = useState('');
  const [driveFolderInput, setDriveFolderInput] = useState('');
  const [driveSecretInput, setDriveSecretInput] = useState('');
  const [driveSetupError, setDriveSetupError] = useState<string | null>(null);
  const [driveSetupSaving, setDriveSetupSaving] = useState(false);
  const [scriptCopied, setScriptCopied] = useState(false);
  const maxPdfBytes = driveConfig ? MAX_DRIVE_PDF_BYTES : MAX_DIRECT_PDF_BYTES;
  const courses = useMemo(() => dbService.getCourses(), [dbVersion]);

  const matchedStudentCourse = useMemo(() => {
    if (!isStudent) return null;
    const targetName = (studentCourseName || effectiveUser?.courseName || '').trim().toLowerCase();
    if (!targetName) return null;
    return (
      courses.find(c => c.name.trim().toLowerCase() === targetName) ||
      courses.find(c =>
        c.name.toLowerCase().includes(targetName) || targetName.includes(c.name.toLowerCase())
      ) ||
      null
    );
  }, [isStudent, studentCourseName, effectiveUser?.courseName, courses]);

  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    matchedStudentCourse?.id || courses[0]?.id || ''
  );
  const [activeTab, setActiveTab] = useState<LmsDocumentCategory>('syllabus');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Upload modal state
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadCourseId, setUploadCourseId] = useState('');
  const [uploadCategory, setUploadCategory] = useState<LmsDocumentCategory>('syllabus');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadModuleLabel, setUploadModuleLabel] = useState('');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadMode, setUploadMode] = useState<'file' | 'link'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [externalUrl, setExternalUrl] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // PDF viewer modal state
  const [previewDoc, setPreviewDoc] = useState<LmsDocument | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Live listener for cross-device updates & Google Drive config changes
  useEffect(() => {
    const handleDbChange = () => setDbVersion(v => v + 1);
    const handleDriveChange = () => setDriveConfig(getLocalLmsDriveConfig());
    window.addEventListener('educenter-db-change', handleDbChange);
    window.addEventListener('educenter-lms-drive-change', handleDriveChange);
    return () => {
      window.removeEventListener('educenter-db-change', handleDbChange);
      window.removeEventListener('educenter-lms-drive-change', handleDriveChange);
    };
  }, []);

  const openDriveSetup = () => {
    const current = getLocalLmsDriveConfig();
    setDriveUrlInput(current?.scriptUrl || '');
    setDriveFolderInput(current?.folderId || '');
    setDriveSecretInput(current?.secretToken || '');
    setDriveSetupError(null);
    setShowDriveSetupModal(true);
  };

  const handleSaveDriveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setDriveSetupError(null);
    const cleanUrl = driveUrlInput.trim();
    if (!isValidAppsScriptUrl(cleanUrl)) {
      setDriveSetupError('Please paste a valid Google Apps Script Web App URL starting with https://script.google.com/macros/s/ and ending with /exec');
      return;
    }
    setDriveSetupSaving(true);
    try {
      const cfg: LmsDriveConfig = {
        scriptUrl: cleanUrl,
        folderId: driveFolderInput.trim() || undefined,
        secretToken: driveSecretInput.trim() || undefined,
        updatedBy: effectiveUser?.name || 'Admin'
      };
      await saveLmsDriveConfig(cfg);
      setDriveConfig(cfg);
      setShowDriveSetupModal(false);
      setStatusBanner({
        type: 'success',
        text: 'Google Drive auto-upload connected and synced to all devices! Direct PDF uploads now save straight to Google Drive (0 bytes in Firebase).'
      });
      setTimeout(() => setStatusBanner(null), 5000);
    } catch (err: any) {
      setDriveSetupError(err?.message || 'Failed to save Google Drive config.');
    } finally {
      setDriveSetupSaving(false);
    }
  };

  const handleCopyAppsScript = () => {
    navigator.clipboard?.writeText(GOOGLE_DRIVE_UPLOAD_APPS_SCRIPT).catch(() => {});
    setScriptCopied(true);
    setTimeout(() => setScriptCopied(false), 2500);
  };

  // Keep selected course synced when student course or course list loads
  useEffect(() => {
    if (isStudent && matchedStudentCourse) {
      setSelectedCourseId(matchedStudentCourse.id);
      return;
    }
    if ((!selectedCourseId || !courses.some(c => c.id === selectedCourseId)) && courses[0]?.id) {
      setSelectedCourseId(courses[0].id);
    }
  }, [isStudent, matchedStudentCourse, courses, selectedCourseId]);

  // Cleanup preview Blob URL on close / unmount
  useEffect(() => {
    return () => {
      if (previewBlobUrl) {
        URL.revokeObjectURL(previewBlobUrl);
      }
    };
  }, [previewBlobUrl]);

  const selectedCourse = courses.find(c => c.id === selectedCourseId) || null;
  const allCourseDocs = useMemo(
    () => (selectedCourseId ? dbService.getLmsDocuments(selectedCourseId, 'all') : []),
    [selectedCourseId, dbVersion]
  );
  const syllabusDocs = useMemo(
    () => allCourseDocs.filter(d => d.category === 'syllabus'),
    [allCourseDocs]
  );
  const materialDocs = useMemo(
    () => allCourseDocs.filter(d => d.category === 'study_material'),
    [allCourseDocs]
  );

  const visibleDocs = useMemo(() => {
    const source = activeTab === 'syllabus' ? syllabusDocs : materialDocs;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      d =>
        d.title.toLowerCase().includes(q) ||
        (d.moduleLabel || '').toLowerCase().includes(q) ||
        (d.description || '').toLowerCase().includes(q) ||
        d.fileName.toLowerCase().includes(q) ||
        d.uploadedBy.toLowerCase().includes(q)
    );
  }, [activeTab, syllabusDocs, materialDocs, searchQuery]);

  const openUploadModal = (category: LmsDocumentCategory) => {
    setUploadCourseId(selectedCourseId || courses[0]?.id || '');
    setUploadCategory(category);
    setUploadTitle('');
    setUploadModuleLabel('');
    setUploadDescription('');
    setUploadMode('file');
    setSelectedFile(null);
    setExternalUrl('');
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowUploadModal(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const validationError = validatePdfFile(file, maxPdfBytes);
    if (validationError) {
      setUploadError(validationError);
      setSelectedFile(null);
      e.target.value = '';
      return;
    }
    setSelectedFile(file);
    if (!uploadTitle.trim()) {
      setUploadTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim());
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveUser || !canUpload) return;

    const targetCourse = courses.find(c => c.id === uploadCourseId);
    if (!targetCourse) {
      setUploadError('Please select a valid course.');
      return;
    }
    if (!uploadTitle.trim()) {
      setUploadError('Please enter a title for the PDF.');
      return;
    }

    setUploadError(null);
    setIsUploading(true);

    try {
      const docId = `lms-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

      if (uploadMode === 'link') {
        const cleanUrl = normalizePdfExternalUrl(externalUrl);
        if (!cleanUrl) {
          setUploadError('Please enter a valid PDF link starting with https:// or http://');
          setIsUploading(false);
          return;
        }
        dbService.addLmsDocument({
          id: docId,
          courseId: targetCourse.id,
          courseName: targetCourse.name,
          category: uploadCategory,
          title: uploadTitle.trim(),
          moduleLabel: uploadModuleLabel.trim() || undefined,
          description: uploadDescription.trim() || undefined,
          fileName: normalizePdfFileName(uploadTitle.trim()),
          fileSize: 0,
          mimeType: 'application/pdf',
          storageMode: 'external',
          externalUrl: cleanUrl,
          uploadedBy: effectiveUser.name,
          uploadedById: effectiveUser.id,
          uploadedByRole: effectiveUser.role,
          branchId: branchId && branchId !== 'all' ? branchId : effectiveUser.branchId,
          date: getTodayDate()
        });
      } else {
        if (!selectedFile) {
          setUploadError('Please choose a PDF file (.pdf) to upload.');
          setIsUploading(false);
          return;
        }
        const err = validatePdfFile(selectedFile, maxPdfBytes);
        if (err) {
          setUploadError(err);
          setIsUploading(false);
          return;
        }

        const safeFileName = normalizePdfFileName(selectedFile.name);
        const dataUrl = await fileToPdfDataUrl(selectedFile);

        // When Google Drive auto-upload is connected, upload PDF straight to Google Drive
        // and save ONLY the metadata + Google Drive link in Firebase (0 PDF bytes in Firestore!)
        if (driveConfig && isValidAppsScriptUrl(driveConfig.scriptUrl)) {
          const driveRes = await uploadPdfToGoogleDrive(driveConfig, {
            fileName: safeFileName,
            courseName: targetCourse.name,
            category: uploadCategory,
            dataUrl,
            uploadedBy: effectiveUser.name
          });

          dbService.addLmsDocument({
            id: docId,
            courseId: targetCourse.id,
            courseName: targetCourse.name,
            category: uploadCategory,
            title: uploadTitle.trim(),
            moduleLabel: uploadModuleLabel.trim() || undefined,
            description: uploadDescription.trim() || undefined,
            fileName: driveRes.fileName || safeFileName,
            fileSize: selectedFile.size,
            mimeType: 'application/pdf',
            storageMode: 'external',
            externalUrl: driveRes.viewUrl,
            driveFileId: driveRes.fileId,
            uploadedBy: effectiveUser.name,
            uploadedById: effectiveUser.id,
            uploadedByRole: effectiveUser.role,
            branchId: branchId && branchId !== 'all' ? branchId : effectiveUser.branchId,
            date: getTodayDate()
          });
        } else {
          const stored = await storeLmsPdfPayload(docId, dataUrl);

          dbService.addLmsDocument({
            id: docId,
            courseId: targetCourse.id,
            courseName: targetCourse.name,
            category: uploadCategory,
            title: uploadTitle.trim(),
            moduleLabel: uploadModuleLabel.trim() || undefined,
            description: uploadDescription.trim() || undefined,
            fileName: safeFileName,
            fileSize: selectedFile.size,
            mimeType: 'application/pdf',
            storageMode: stored.storageMode,
            pdfData: stored.inlineData,
            chunkCount: stored.chunkCount,
            uploadedBy: effectiveUser.name,
            uploadedById: effectiveUser.id,
            uploadedByRole: effectiveUser.role,
            branchId: branchId && branchId !== 'all' ? branchId : effectiveUser.branchId,
            date: getTodayDate()
          });
        }
      }

      setSelectedCourseId(targetCourse.id);
      setActiveTab(uploadCategory);
      setShowUploadModal(false);
      setStatusBanner({
        type: 'success',
        text:
          uploadMode === 'file' && driveConfig
            ? `${uploadCategory === 'syllabus' ? 'Syllabus' : 'Study Material'} PDF "${uploadTitle.trim()}" uploaded directly to Google Drive & linked for ${targetCourse.name}.`
            : `${uploadCategory === 'syllabus' ? 'Syllabus' : 'Study Material'} PDF "${uploadTitle.trim()}" uploaded for ${targetCourse.name}.`
      });
      setTimeout(() => setStatusBanner(null), 4000);
    } catch (err: any) {
      setUploadError(err?.message || 'Failed to upload PDF. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleOpenPreview = async (doc: LmsDocument) => {
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      setPreviewBlobUrl(null);
    }
    setPreviewDoc(doc);
    setPreviewDataUrl(null);
    setPreviewError(null);

    if (doc.storageMode === 'external') {
      setPreviewLoading(false);
      return;
    }

    setPreviewLoading(true);
    try {
      const dataUrl = await loadLmsPdfData(doc);
      if (!dataUrl) {
        setPreviewError('Could not load this PDF file. Please check your internet connection and try again.');
        setPreviewLoading(false);
        return;
      }
      setPreviewDataUrl(dataUrl);
      if (!isNative) {
        setPreviewBlobUrl(dataUrlToBlobUrl(dataUrl));
      }
    } catch (err: any) {
      setPreviewError(err?.message || 'Failed to open PDF preview.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const closePreview = () => {
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
    }
    setPreviewBlobUrl(null);
    setPreviewDataUrl(null);
    setPreviewDoc(null);
    setPreviewError(null);
  };

  const handleDownload = async (doc: LmsDocument, cachedDataUrl?: string | null) => {
    setDownloadingId(doc.id);
    try {
      const dataUrl =
        doc.storageMode === 'external'
          ? null
          : cachedDataUrl || (await loadLmsPdfData(doc));
      const res = await openOrDownloadPdf(doc, dataUrl);
      if (res.mode === 'missing' && res.message) {
        setStatusBanner({ type: 'error', text: res.message });
        setTimeout(() => setStatusBanner(null), 5000);
      }
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Could not download PDF.'
      });
      setTimeout(() => setStatusBanner(null), 5000);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = (doc: LmsDocument) => {
    if (!canUserDeleteLmsDoc(effectiveUser, doc)) return;
    const confirmed = window.confirm(
      `Delete "${doc.title}" (${doc.fileName}) from ${doc.courseName}?`
    );
    if (!confirmed) return;
    const ok = dbService.deleteLmsDocument(doc.id);
    if (ok) {
      setStatusBanner({
        type: 'success',
        text: `Deleted "${doc.title}".`
      });
      setTimeout(() => setStatusBanner(null), 3500);
    }
  };

  const getUploaderBadgeClass = (role: UserRole) => {
    if (role === 'admin') return 'bg-purple-100 text-purple-800 border-purple-200';
    if (role === 'manager') return 'bg-indigo-100 text-indigo-800 border-indigo-200';
    if (role === 'branch_manager') return 'bg-amber-100 text-amber-800 border-amber-200';
    return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  };

  const getUploaderRoleText = (role: UserRole) => {
    if (role === 'staff') return 'Teaching Staff';
    return getRoleLabel(role);
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 text-white p-5 sm:p-6 rounded-3xl shadow-xl">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full bg-blue-500/30 text-blue-200 font-extrabold text-[10px] tracking-wide uppercase border border-blue-400/30">
              LMS Learning Management
            </span>
            <span className="text-xs text-blue-200/80">• Academic Curriculum &amp; Resources</span>
            <span className="px-2 py-0.5 rounded-full bg-rose-500/25 text-rose-200 font-extrabold text-[10px] border border-rose-400/30">
              PDF Format Only
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight">
            Course Syllabus &amp; Learning Portal
          </h2>
          <p className="text-xs text-blue-200/80 max-w-2xl">
            View and download official PDF syllabus and study materials for each course. Teaching staff and managers can upload course PDFs directly from their login.
          </p>
        </div>

        {/* Course Selector & Upload Button */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="bg-white/10 backdrop-blur-md px-3 py-2 rounded-2xl border border-white/20 flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-amber-300 shrink-0" />
            {isStudent && matchedStudentCourse ? (
              <div className="text-xs">
                <span className="text-[9px] uppercase font-bold text-blue-200 block leading-none">
                  Enrolled Course
                </span>
                <span className="font-extrabold text-white">{matchedStudentCourse.name}</span>
              </div>
            ) : (
              <select
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="bg-transparent font-extrabold text-white text-xs focus:outline-hidden max-w-[240px] cursor-pointer"
                aria-label="Select course"
              >
                {courses.map(c => (
                  <option key={c.id} value={c.id} className="text-slate-900 font-bold">
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {canUpload ? (
            <div className="flex flex-wrap items-center gap-2">
              {canConfigureDrive && (
                <button
                  type="button"
                  onClick={openDriveSetup}
                  className={`px-3 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-1.5 border transition-all cursor-pointer ${
                    driveConfig
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40 hover:bg-emerald-500/30'
                      : 'bg-amber-500/20 text-amber-200 border-amber-400/40 hover:bg-amber-500/30'
                  }`}
                  title="Configure Google Drive Auto-Upload"
                >
                  {driveConfig ? <CloudUpload className="w-4 h-4" /> : <Settings className="w-4 h-4" />}
                  {driveConfig ? 'Drive Connected' : 'Setup Google Drive'}
                </button>
              )}
              <button
                type="button"
                onClick={() => openUploadModal(activeTab)}
                className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white font-extrabold rounded-2xl text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-600/25 transition-all cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Upload PDF
              </button>
            </div>
          ) : !isStudent ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-white/10 border border-white/15 text-[11px] font-bold text-blue-100">
              <Lock className="w-3.5 h-3.5 text-amber-300" />
              View Only (Teaching Staff &amp; Managers upload)
            </span>
          ) : null}
        </div>
      </div>

      {/* Status Notification */}
      {statusBanner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
            statusBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span className="flex items-center gap-2">
            {statusBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            {statusBanner.text}
          </span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="p-1 hover:bg-black/5 rounded-lg cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Course Info & PDF Counts Bar */}
      {selectedCourse && (
        <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-100 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-extrabold text-slate-900 text-base">{selectedCourse.name}</h3>
              {selectedCourse.code && (
                <span className="text-[10px] font-mono font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md">
                  {selectedCourse.code}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Duration: <strong>{selectedCourse.duration}</strong> • All syllabus &amp; study materials are in PDF format
            </p>
          </div>

          <div className="flex items-center gap-2.5 text-center text-xs shrink-0">
            <div className="px-3.5 py-2 rounded-2xl bg-rose-50 border border-rose-200/80">
              <p className="text-[10px] uppercase font-bold text-rose-600">Syllabus PDFs</p>
              <p className="text-lg font-black text-rose-800">{syllabusDocs.length}</p>
            </div>
            <div className="px-3.5 py-2 rounded-2xl bg-blue-50 border border-blue-200/80">
              <p className="text-[10px] uppercase font-bold text-blue-600">Study Materials</p>
              <p className="text-lg font-black text-blue-800">{materialDocs.length}</p>
            </div>
          </div>
        </div>
      )}

      {/* Student course notice if no exact match */}
      {isStudent && !matchedStudentCourse && (effectiveUser?.courseName || studentCourseName) && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Your enrolled course (<strong>{studentCourseName || effectiveUser?.courseName}</strong>) is shown using the closest catalog view. Please select your course above if needed.
          </span>
        </div>
      )}

      {/* Section Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('syllabus')}
            className={`py-2 px-4 rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'syllabus'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 bg-white border border-slate-200'
            }`}
          >
            <Layers className="w-4 h-4" />
            Syllabus PDFs ({syllabusDocs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('study_material')}
            className={`py-2 px-4 rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'study_material'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 bg-white border border-slate-200'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            Study Materials PDF ({materialDocs.length})
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search PDF title, module, staff..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-hidden"
          />
        </div>
      </div>

      {/* PDF List */}
      {visibleDocs.length === 0 ? (
        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-8 sm:p-12 text-center space-y-3">
          <div className={`w-14 h-14 mx-auto rounded-2xl flex items-center justify-center ${
            activeTab === 'syllabus' ? 'bg-rose-50 text-rose-500' : 'bg-blue-50 text-blue-500'
          }`}>
            <FileText className="w-7 h-7" />
          </div>
          <h4 className="font-extrabold text-slate-900 text-sm sm:text-base">
            No {activeTab === 'syllabus' ? 'Syllabus' : 'Study Material'} PDFs Uploaded Yet
          </h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {canUpload
              ? `Click the button below to upload a PDF ${activeTab === 'syllabus' ? 'syllabus' : 'study material / lecture note'} for ${selectedCourse?.name || 'this course'}.`
              : `No ${activeTab === 'syllabus' ? 'syllabus' : 'study material'} PDF has been uploaded for ${selectedCourse?.name || 'this course'} yet. Please check back once your teaching staff or manager uploads it.`}
          </p>
          {canUpload && (
            <button
              type="button"
              onClick={() => openUploadModal(activeTab)}
              className={`mt-1 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold text-white shadow-md cursor-pointer transition-all ${
                activeTab === 'syllabus'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              <Upload className="w-4 h-4" />
              Upload {activeTab === 'syllabus' ? 'Syllabus' : 'Study Material'} PDF
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleDocs.map((doc) => {
            const canDelete = canUserDeleteLmsDoc(effectiveUser, doc);
            const isSyllabus = doc.category === 'syllabus';

            return (
              <div
                key={doc.id}
                className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-100 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`p-3 rounded-2xl shrink-0 border ${
                          isSyllabus
                            ? 'bg-rose-50 text-rose-600 border-rose-200/70'
                            : 'bg-blue-50 text-blue-600 border-blue-200/70'
                        }`}
                      >
                        <FileText className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                          <span
                            className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${
                              isSyllabus
                                ? 'bg-rose-100 text-rose-800 border-rose-200'
                                : 'bg-blue-100 text-blue-800 border-blue-200'
                            }`}
                          >
                            {isSyllabus ? 'Syllabus • PDF' : 'Study Material • PDF'}
                          </span>
                          {doc.moduleLabel && (
                            <span className="text-[9px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">
                              {doc.moduleLabel}
                            </span>
                          )}
                          {doc.storageMode === 'external' && (
                            <span className="text-[9px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full border border-emerald-200">
                              {doc.driveFileId || (doc.externalUrl || '').includes('drive.google.com')
                                ? 'Google Drive PDF'
                                : 'Cloud Link'}
                            </span>
                          )}
                        </div>
                        <h4 className="font-black text-slate-900 text-sm leading-snug break-words">
                          {doc.title}
                        </h4>
                        <p className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                          {doc.fileName} • {doc.storageMode === 'external' ? 'External PDF' : formatFileSize(doc.fileSize)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {doc.description && (
                    <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      {doc.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 pt-1">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <User className="w-3 h-3 text-slate-400" />
                      {doc.uploadedBy}
                    </span>
                    <span
                      className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${getUploaderBadgeClass(
                        doc.uploadedByRole
                      )}`}
                    >
                      {getUploaderRoleText(doc.uploadedByRole)}
                    </span>
                    <span className="inline-flex items-center gap-1 ml-auto text-[10px] font-mono text-slate-400">
                      <Calendar className="w-3 h-3" /> {doc.date}
                    </span>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => handleOpenPreview(doc)}
                    className="flex-1 py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" /> View PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload(doc)}
                    disabled={downloadingId === doc.id}
                    className="flex-1 py-2 px-3 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                  >
                    {downloadingId === doc.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : doc.storageMode === 'external' ? (
                      <ExternalLink className="w-3.5 h-3.5" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    {doc.storageMode === 'external' ? 'Open Link' : isNative ? 'Open / Save' : 'Download'}
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDelete(doc)}
                      className="p-2 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-xl cursor-pointer transition-colors"
                      title="Delete PDF"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* UPLOAD PDF MODAL (Teaching Staff, Branch Manager, Manager, Admin) */}
      {showUploadModal && canUpload && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !isUploading && setShowUploadModal(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full">
                  <FileText className="w-3 h-3" /> PDF Format Only
                </span>
                <h3 className="font-black text-slate-900 text-lg mt-1">
                  Upload Course PDF
                </h3>
                <p className="text-[11px] text-slate-500">
                  Uploaded by <strong>{effectiveUser?.name}</strong> ({getUploaderRoleText(effectiveUser?.role || 'staff')})
                </p>
              </div>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => setShowUploadModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="space-y-3.5 text-xs">
              {/* Course Selection */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Course *</label>
                <select
                  value={uploadCourseId}
                  onChange={(e) => setUploadCourseId(e.target.value)}
                  required
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-xl bg-slate-50 font-semibold text-slate-900 outline-hidden focus:ring-2 focus:ring-blue-500"
                >
                  {courses.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Category Toggle */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Document Type *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setUploadCategory('syllabus')}
                    className={`py-2.5 px-3 rounded-xl font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      uploadCategory === 'syllabus'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Layers className="w-4 h-4" /> Syllabus PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadCategory('study_material')}
                    className={`py-2.5 px-3 rounded-xl font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      uploadCategory === 'study_material'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <BookOpen className="w-4 h-4" /> Study Material PDF
                  </button>
                </div>
              </div>

              {/* Title & Module */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Title *</label>
                  <input
                    type="text"
                    required
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    placeholder={uploadCategory === 'syllabus' ? 'e.g., Full Course Syllabus' : 'e.g., React Hooks Notes'}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Module / Unit (Optional)</label>
                  <input
                    type="text"
                    value={uploadModuleLabel}
                    onChange={(e) => setUploadModuleLabel(e.target.value)}
                    placeholder="e.g., Module 1, Full Syllabus"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes / Description (Optional)</label>
                <textarea
                  rows={2}
                  value={uploadDescription}
                  onChange={(e) => setUploadDescription(e.target.value)}
                  placeholder="Key topics covered or instructions for students..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>

              {/* Google Drive Storage Status Banner inside Upload Modal */}
              {driveConfig ? (
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2 text-[11px] font-semibold">
                  <CloudUpload className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    <strong>Auto-Upload to Google Drive active:</strong> Selected PDFs move straight into your Drive folder (<em>Course / {uploadCategory === 'syllabus' ? 'Syllabus' : 'Study Materials'}</em>) — 0 PDF bytes stored in Firebase.
                  </span>
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center justify-between gap-2 text-[11px]">
                  <span>
                    <strong>Tip:</strong> Connect Google Drive to move direct uploads out of Firebase (keeps free tier limitless).
                  </span>
                  {canConfigureDrive && (
                    <button
                      type="button"
                      onClick={() => { setShowUploadModal(false); openDriveSetup(); }}
                      className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-[10px] shrink-0 cursor-pointer"
                    >
                      Setup Drive
                    </button>
                  )}
                </div>
              )}

              {/* Upload Source Toggle */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => { setUploadMode('file'); setUploadError(null); }}
                    className={`flex-1 py-1.5 rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      uploadMode === 'file' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {driveConfig ? 'Upload to Google Drive (≤ 20 MB)' : 'Upload PDF File (≤ 5 MB)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setUploadMode('link'); setUploadError(null); }}
                    className={`flex-1 py-1.5 rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      uploadMode === 'link' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    <LinkIcon className="w-3.5 h-3.5" /> Paste Drive Link
                  </button>
                </div>

                {uploadMode === 'file' ? (
                  <label className="block border-2 border-dashed border-slate-300 hover:border-blue-500 bg-slate-50 rounded-2xl p-4 text-center cursor-pointer transition-colors">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={handleFileChange}
                      className="sr-only"
                    />
                    {selectedFile ? (
                      <div className="space-y-1">
                        <FileText className="w-7 h-7 text-rose-600 mx-auto" />
                        <p className="font-extrabold text-slate-900 break-all">{selectedFile.name}</p>
                        <p className="text-[11px] text-emerald-700 font-bold">
                          Ready to {driveConfig ? 'move to Google Drive' : 'upload'} • {formatFileSize(selectedFile.size)} (PDF)
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <Upload className="w-7 h-7 text-slate-400 mx-auto" />
                        <p className="font-bold text-slate-800">Tap to choose a PDF file (.pdf)</p>
                        <p className="text-[10px] text-slate-500">
                          Strictly PDF format • Max {formatFileSize(maxPdfBytes)}{driveConfig ? ' — auto-saved to Google Drive' : ' direct upload'}
                        </p>
                      </div>
                    )}
                  </label>
                ) : (
                  <div>
                    <input
                      type="url"
                      value={externalUrl}
                      onChange={(e) => setExternalUrl(e.target.value)}
                      placeholder="https://drive.google.com/file/d/.../view or direct .pdf URL"
                      className="w-full px-3 py-2.5 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      Paste a public Google Drive PDF link or direct PDF URL (best for large PDFs over 5 MB).
                    </p>
                  </div>
                )}
              </div>

              {uploadError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{uploadError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => setShowUploadModal(false)}
                  className="px-4 py-2.5 text-slate-600 hover:bg-slate-100 rounded-xl font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUploading}
                  className={`px-5 py-2.5 rounded-xl font-extrabold text-white flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-60 ${
                    uploadCategory === 'syllabus'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {uploadMode === 'file' && driveConfig ? 'Uploading to Google Drive...' : 'Uploading PDF...'}
                    </>
                  ) : (
                    <>
                      {uploadMode === 'file' && driveConfig ? <CloudUpload className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
                      {uploadMode === 'file' && driveConfig ? 'Upload to Drive & Publish' : 'Publish PDF'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GOOGLE DRIVE AUTO-UPLOAD SETUP MODAL (Admin & Managers) */}
      {showDriveSetupModal && canConfigureDrive && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !driveSetupSaving && setShowDriveSetupModal(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                  <CloudUpload className="w-3 h-3" /> 100% Free • Saves Firebase Space
                </span>
                <h3 className="font-black text-slate-900 text-lg mt-1">
                  Google Drive Auto-Upload Setup
                </h3>
                <p className="text-[11px] text-slate-500">
                  Once set up, every PDF uploaded by teaching staff &amp; managers moves directly to your Google Drive folder and saves only the link in Firebase.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDriveSetupModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Step-by-step instructions */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2 text-xs text-slate-700">
              <div className="flex items-center justify-between gap-2">
                <p className="font-extrabold text-slate-900">One-Time Setup (2 minutes)</p>
                <button
                  type="button"
                  onClick={handleCopyAppsScript}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {scriptCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {scriptCopied ? 'Apps Script Copied!' : 'Copy Apps Script Code'}
                </button>
              </div>
              <ol className="list-decimal pl-5 space-y-1 text-[11px] leading-relaxed">
                <li>Open <strong>script.google.com</strong> using your institute Google Drive account and click <strong>New Project</strong>.</li>
                <li>Click <strong>Copy Apps Script Code</strong> above, paste it into the editor, and save.</li>
                <li>Click <strong>Deploy → New deployment → Web app</strong>. Set <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>.</li>
                <li>Authorize Drive access, copy the generated <strong>Web app URL</strong> (ends with <code>/exec</code>), and paste it below.</li>
              </ol>
            </div>

            <form onSubmit={handleSaveDriveConfig} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Google Apps Script Web App URL *</label>
                <input
                  type="url"
                  required
                  value={driveUrlInput}
                  onChange={(e) => setDriveUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-emerald-500 font-mono text-[11px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Target Drive Folder ID (Optional)</label>
                  <input
                    type="text"
                    value={driveFolderInput}
                    onChange={(e) => setDriveFolderInput(e.target.value)}
                    placeholder="Auto-creates CSK_InfoSpark_LMS_PDFs"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-emerald-500 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Secret Token (Optional)</label>
                  <input
                    type="text"
                    value={driveSecretInput}
                    onChange={(e) => setDriveSecretInput(e.target.value)}
                    placeholder="Matches SECRET_TOKEN in script"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-emerald-500 font-mono text-[11px]"
                  />
                </div>
              </div>

              {driveSetupError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{driveSetupError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowDriveSetupModal(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={driveSetupSaving}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-extrabold flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-60"
                >
                  {driveSetupSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
                  Save &amp; Sync to All Devices
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* IN-APP PDF PREVIEW MODAL */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={closePreview}
        >
          <div
            className="bg-white rounded-3xl max-w-4xl w-full h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Preview Header */}
            <div className="flex items-center justify-between gap-3 p-4 border-b border-slate-200 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                    previewDoc.category === 'syllabus'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-blue-100 text-blue-800'
                  }`}>
                    {previewDoc.category === 'syllabus' ? 'Syllabus PDF' : 'Study Material PDF'}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500 truncate">
                    {previewDoc.courseName}
                  </span>
                </div>
                <h4 className="font-black text-slate-900 text-sm sm:text-base truncate mt-0.5">
                  {previewDoc.title}
                </h4>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownload(previewDoc, previewDataUrl)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {previewDoc.storageMode === 'external' ? (
                    <ExternalLink className="w-3.5 h-3.5" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {previewDoc.storageMode === 'external' ? 'Open Link' : isNative ? 'Open / Save' : 'Download'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl cursor-pointer"
                  aria-label="Close preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Preview Body */}
            <div className="flex-1 bg-slate-100 flex items-center justify-center overflow-hidden">
              {previewLoading ? (
                <div className="text-center space-y-2 text-slate-600 p-6">
                  <Loader2 className="w-8 h-8 animate-spin text-blue-600 mx-auto" />
                  <p className="text-xs font-bold">Loading PDF document...</p>
                </div>
              ) : previewError ? (
                <div className="text-center space-y-2 text-rose-700 p-6 max-w-md">
                  <AlertCircle className="w-8 h-8 mx-auto text-rose-500" />
                  <p className="text-sm font-bold">{previewError}</p>
                </div>
              ) : previewDoc.storageMode === 'external' && previewDoc.externalUrl ? (
                <iframe
                  title={previewDoc.title}
                  src={getEmbeddableExternalPdfUrl(previewDoc.externalUrl)}
                  className="w-full h-full border-0 bg-white"
                />
              ) : isNative ? (
                <div className="text-center p-8 space-y-4 max-w-md bg-white rounded-3xl border border-slate-200 shadow-sm mx-4">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
                    <FileText className="w-9 h-9" />
                  </div>
                  <div>
                    <h5 className="font-black text-slate-900 text-base">{previewDoc.title}</h5>
                    <p className="text-xs text-slate-500 mt-1 font-mono">
                      {previewDoc.fileName} • {formatFileSize(previewDoc.fileSize)}
                    </p>
                  </div>
                  <p className="text-xs text-slate-600">
                    Tap below to open or save this PDF using your phone's PDF viewer (Google Drive, Adobe Reader, etc.).
                  </p>
                  <button
                    type="button"
                    onClick={() => handleDownload(previewDoc, previewDataUrl)}
                    className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" /> Open / Save PDF
                  </button>
                </div>
              ) : previewBlobUrl ? (
                <iframe
                  title={previewDoc.title}
                  src={previewBlobUrl}
                  className="w-full h-full border-0 bg-white"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
