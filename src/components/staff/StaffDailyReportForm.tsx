import React, { useState } from 'react';
import {
  PhoneCall,
  BookOpen,
  Plus,
  Trash2,
  Save,
  CheckCircle,
  Calendar,
  Building2,
  ImagePlus,
  Lock,
  X,
  Briefcase,
  MapPin
} from 'lucide-react';
import { dbService, getTodayDate, BRANCHES, computeTeachingSummary } from '../../services/db';
import type {
  DailyWorkReport,
  TeachingReportItem,
  OtherWorkItem,
  Course,
  BranchId,
  UserRole
} from '../../types';

const MAX_CALL_SCREENSHOTS = 10;

export const OTHER_WORK_PRESETS = [
  'College Visit',
  'Workshop / Seminar',
  'Demo Class',
  'Field Marketing',
  'Lab / System Work',
  'Student / Parent Meeting',
  'Admin Work',
  'Other'
];

// Compress uploaded phone call log screenshot to OCR-readable JPEG sized to fit up to 10 images within Firestore's 1 MB document limit
function compressScreenshot(file: File, maxWidth = 720, quality = 0.6, maxBytes = 85000): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const render = (targetMaxW: number, q: number): string => {
          const scale = img.naturalWidth > targetMaxW ? targetMaxW / img.naturalWidth : 1;
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL('image/jpeg', q);
        };
        let dataUrl = render(maxWidth, quality);
        if (dataUrl.length > maxBytes) dataUrl = render(600, 0.5);
        if (dataUrl.length > maxBytes) dataUrl = render(520, 0.42);
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

interface StaffDailyReportFormProps {
  staffId: string;
  staffName: string;
  defaultJobRole?: 'teaching' | 'telecalling' | 'both';
  branchId?: BranchId;
  reporterRole?: UserRole;
  title?: string;
}

export const StaffDailyReportForm: React.FC<StaffDailyReportFormProps> = ({
  staffId,
  staffName,
  defaultJobRole = 'teaching',
  branchId,
  reporterRole = 'staff',
  title = 'Daily Work Report'
}) => {
  const [activeTab, setActiveTab] = useState<'form' | 'history'>('form');
  const [date, setDate] = useState(getTodayDate());
  const [reportBranch, setReportBranch] = useState<BranchId>(branchId || 'dadagapatty');

  // Simple toggles: choose any combination of Teaching, Telecalling, and Other Work
  const [includeTeaching, setIncludeTeaching] = useState(
    defaultJobRole === 'teaching' || defaultJobRole === 'both'
  );
  const [includeTelecalling, setIncludeTelecalling] = useState(
    defaultJobRole === 'telecalling' || defaultJobRole === 'both'
  );
  const [includeOtherWork, setIncludeOtherWork] = useState(false);

  // Courses list
  const courses: Course[] = dbService.getCourses(reportBranch);
  const defaultCourseName = courses[0]?.name || 'Artificial Intelligence & Deep Learning (AI)';

  // Teaching entries (simple: course + student count + optional topic)
  const [teachingItems, setTeachingItems] = useState<TeachingReportItem[]>([
    {
      id: 'teach-1',
      courseName: defaultCourseName,
      studentCount: 1,
      studentNames: [],
      topicCovered: ''
    }
  ]);

  // Other work entries (e.g., College Visit, Workshop, Field Work)
  const [otherWorkItems, setOtherWorkItems] = useState<OtherWorkItem[]>([
    {
      id: 'other-1',
      workType: 'College Visit',
      location: '',
      details: ''
    }
  ]);

  // Telecalling fields (clean zero defaults — no pre-filled dummy numbers)
  const [todayCalls, setTodayCalls] = useState<number>(0);
  const [todayFollowUp, setTodayFollowUp] = useState<number>(0);
  const [todayEnquiry, setTodayEnquiry] = useState<number>(0);
  const [todayAdmission, setTodayAdmission] = useState<number>(0);
  const [teleNotes, setTeleNotes] = useState<string>('');
  const [callScreenshots, setCallScreenshots] = useState<string[]>([]);
  const [screenshotUploading, setScreenshotUploading] = useState(false);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const screenshotInputRef = React.useRef<HTMLInputElement | null>(null);

  const [overallRemarks, setOverallRemarks] = useState('');
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [existingReportId, setExistingReportId] = useState<string | null>(null);

  // Load saved report ONLY if user already submitted for this exact date
  React.useEffect(() => {
    const existing = dbService.getWorkReports(date, staffId)[0];
    if (existing) {
      setExistingReportId(existing.id);
      if (existing.branchId) setReportBranch(existing.branchId);

      const hasTeach = Boolean(existing.teachingItems && existing.teachingItems.length > 0);
      const hasTele = Boolean(existing.telecalling);
      const hasOther = Boolean(existing.otherWorkItems && existing.otherWorkItems.length > 0);

      setIncludeTeaching(hasTeach || existing.reportType === 'teaching' || existing.reportType === 'both');
      setIncludeTelecalling(hasTele || existing.reportType === 'telecalling' || existing.reportType === 'both');
      setIncludeOtherWork(hasOther || existing.reportType === 'other');

      setTeachingItems(
        hasTeach
          ? existing.teachingItems!
          : [{ id: 'teach-1', courseName: defaultCourseName, studentCount: 1, studentNames: [], topicCovered: '' }]
      );
      setOtherWorkItems(
        hasOther
          ? existing.otherWorkItems!
          : [{ id: 'other-1', workType: 'College Visit', location: '', details: '' }]
      );
      if (existing.telecalling) {
        setTodayCalls(existing.telecalling.todayCalls ?? 0);
        setTodayFollowUp(existing.telecalling.todayFollowUp ?? 0);
        setTodayEnquiry(existing.telecalling.todayEnquiry ?? 0);
        setTodayAdmission(existing.telecalling.todayAdmission ?? 0);
        setTeleNotes(existing.telecalling.notes || '');
        setCallScreenshots(existing.telecalling.callScreenshots || []);
      } else {
        setTodayCalls(0);
        setTodayFollowUp(0);
        setTodayEnquiry(0);
        setTodayAdmission(0);
        setTeleNotes('');
        setCallScreenshots([]);
      }
      setOverallRemarks(existing.overallRemarks || '');
    } else {
      setExistingReportId(null);
      setIncludeTeaching(defaultJobRole === 'teaching' || defaultJobRole === 'both');
      setIncludeTelecalling(defaultJobRole === 'telecalling' || defaultJobRole === 'both');
      setIncludeOtherWork(false);
      setTeachingItems([
        { id: 'teach-1', courseName: defaultCourseName, studentCount: 1, studentNames: [], topicCovered: '' }
      ]);
      setOtherWorkItems([
        { id: 'other-1', workType: 'College Visit', location: '', details: '' }
      ]);
      setTodayCalls(0);
      setTodayFollowUp(0);
      setTodayEnquiry(0);
      setTodayAdmission(0);
      setTeleNotes('');
      setCallScreenshots([]);
      setOverallRemarks('');
    }
    setFormError(null);
  }, [date, staffId]);

  const staffReports = dbService.getWorkReports(undefined, staffId);
  const currentBranchObj = BRANCHES.find(b => b.id === reportBranch);

  // Teaching helpers
  const handleAddTeachingItem = () => {
    const nextCourse = courses[teachingItems.length % courses.length]?.name || defaultCourseName;
    setTeachingItems(prev => [
      ...prev,
      {
        id: 'teach-' + Date.now() + '-' + Math.floor(Math.random() * 100),
        courseName: nextCourse,
        studentCount: 1,
        studentNames: [],
        topicCovered: ''
      }
    ]);
  };

  const handleRemoveTeachingItem = (id: string) => {
    setTeachingItems(prev => prev.filter(item => item.id !== id));
  };

  const handleUpdateTeachingItem = (id: string, updates: Partial<TeachingReportItem>) => {
    setTeachingItems(prev => prev.map(item => (item.id === id ? { ...item, ...updates } : item)));
  };

  // Other work helpers
  const handleAddOtherWork = (preset?: string) => {
    setIncludeOtherWork(true);
    setOtherWorkItems(prev => {
      if (prev.length === 1 && !prev[0].details.trim() && !prev[0].location?.trim() && preset) {
        return [{ ...prev[0], workType: preset }];
      }
      return [
        ...prev,
        {
          id: 'other-' + Date.now() + '-' + Math.floor(Math.random() * 100),
          workType: preset || 'College Visit',
          location: '',
          details: ''
        }
      ];
    });
  };

  const handleRemoveOtherWork = (id: string) => {
    setOtherWorkItems(prev => prev.filter(item => item.id !== id));
  };

  const handleUpdateOtherWork = (id: string, updates: Partial<OtherWorkItem>) => {
    setOtherWorkItems(prev => prev.map(item => (item.id === id ? { ...item, ...updates } : item)));
  };

  // Call screenshot upload
  const handleScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setScreenshotError(null);

    const remainingSlots = Math.max(0, MAX_CALL_SCREENSHOTS - callScreenshots.length);
    if (remainingSlots === 0) {
      setScreenshotError(`Maximum ${MAX_CALL_SCREENSHOTS} screenshots allowed per daily report.`);
      e.target.value = '';
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    setScreenshotUploading(true);
    try {
      const compressed: string[] = [];
      for (const file of toProcess) {
        if (!file.type.startsWith('image/')) continue;
        const dataUrl = await compressScreenshot(file);
        compressed.push(dataUrl);
      }
      if (compressed.length > 0) {
        setCallScreenshots(prev => [...prev, ...compressed].slice(0, MAX_CALL_SCREENSHOTS));
        if (files.length > remainingSlots) {
          setScreenshotError(`Limit is ${MAX_CALL_SCREENSHOTS} screenshots — added the first ${remainingSlots} image(s).`);
        }
      } else {
        setScreenshotError('Please select valid image screenshot files.');
      }
    } catch {
      setScreenshotError('Could not process one or more screenshot images.');
    } finally {
      setScreenshotUploading(false);
      e.target.value = '';
    }
  };

  const handleRemoveScreenshot = (idx: number) => {
    setCallScreenshots(prev => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!includeTeaching && !includeTelecalling && !includeOtherWork) {
      setFormError('Please select at least one work type: Teaching, Telecalling, or Other Work.');
      return;
    }

    const cleanOtherWork = includeOtherWork
      ? otherWorkItems.filter(w => w.details.trim() || (w.location && w.location.trim()) || w.workType)
      : [];

    if (includeOtherWork && cleanOtherWork.length > 0 && cleanOtherWork.every(w => !w.details.trim() && !(w.location && w.location.trim()))) {
      setFormError('Please add a short detail or place for your Other Work (e.g., College Visit — Sona College).');
      return;
    }

    let computedReportType: DailyWorkReport['reportType'] = 'other';
    if (includeTeaching && includeTelecalling) {
      computedReportType = 'both';
    } else if (includeTeaching) {
      computedReportType = 'teaching';
    } else if (includeTelecalling) {
      computedReportType = 'telecalling';
    }

    const reportData: Omit<DailyWorkReport, 'id' | 'timestamp'> & { id?: string } = {
      id: existingReportId || undefined,
      staffId,
      staffName,
      branchId: reportBranch,
      date,
      reportType: computedReportType,
      reporterRole,
      overallRemarks: overallRemarks.trim() || undefined
    };

    if (includeTelecalling) {
      reportData.telecalling = {
        todayCalls: Number(todayCalls) || 0,
        todayFollowUp: Number(todayFollowUp) || 0,
        todayEnquiry: Number(todayEnquiry) || 0,
        todayAdmission: Number(todayAdmission) || 0,
        notes: teleNotes.trim() || undefined,
        callScreenshots: callScreenshots.length > 0 ? callScreenshots : undefined,
        callScreenshotsUploadedAt: callScreenshots.length > 0 ? Date.now() : undefined
      };
    }

    if (includeTeaching) {
      const validTeaching = teachingItems.filter(t => t.courseName && (Number(t.studentCount) || 0) > 0);
      reportData.teachingItems = validTeaching;
      reportData.totalTeachingSummary = computeTeachingSummary(validTeaching) || undefined;
    }

    if (includeOtherWork && cleanOtherWork.length > 0) {
      reportData.otherWorkItems = cleanOtherWork;
    }

    dbService.saveWorkReport(reportData);
    setSubmittedMessage(
      existingReportId
        ? `Report for ${date} updated successfully!`
        : `Report for ${date} saved successfully!`
    );
    setTimeout(() => {
      setSubmittedMessage(null);
      setActiveTab('history');
    }, 1400);
  };

  return (
    <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-100 shadow-xs">
      {/* Header & Form / History switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-bold text-slate-900 text-base">{title}</h3>
            {currentBranchObj && (
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 flex items-center gap-1">
                <Building2 className="w-3 h-3" />
                {currentBranchObj.location}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Quickly enter course-wise students taught, calls, or other work (like college visit).
          </p>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-2xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('form')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'form' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600'
            }`}
          >
            Add Report
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'history' ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600'
            }`}
          >
            History ({staffReports.length})
          </button>
        </div>
      </div>

      {submittedMessage && (
        <div className="mt-4 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-2xl flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-bold">{submittedMessage}</span>
        </div>
      )}

      {activeTab === 'form' ? (
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Date & Branch */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-hidden bg-white"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Branch</label>
              <select
                value={reportBranch}
                onChange={e => setReportBranch(e.target.value as BranchId)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-hidden bg-white font-medium"
              >
                {BRANCHES.map(b => (
                  <option key={b.id} value={b.id}>{b.name} - {b.location}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Simple Work Type Toggles (Multi-select) */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              What did you do today? <span className="text-slate-400 font-normal">(Tap one or more)</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setIncludeTeaching(v => !v)}
                className={`py-2.5 px-2 rounded-2xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  includeTeaching
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <BookOpen className="w-4 h-4 shrink-0" />
                <span>Teaching</span>
              </button>
              <button
                type="button"
                onClick={() => setIncludeTelecalling(v => !v)}
                className={`py-2.5 px-2 rounded-2xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  includeTelecalling
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <PhoneCall className="w-4 h-4 shrink-0" />
                <span>Telecalling</span>
              </button>
              <button
                type="button"
                onClick={() => setIncludeOtherWork(v => !v)}
                className={`py-2.5 px-2 rounded-2xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  includeOtherWork
                    ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Briefcase className="w-4 h-4 shrink-0" />
                <span>Other Work</span>
              </button>
            </div>
          </div>

          {/* 1. TEACHING SECTION (Simple Course + Student Count) */}
          {includeTeaching && (
            <div className="p-4 bg-emerald-50/50 border border-emerald-200/80 rounded-2xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-xl bg-emerald-600 text-white">
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <h4 className="font-bold text-slate-900 text-sm">Courses Taught</h4>
                </div>
                <button
                  type="button"
                  onClick={handleAddTeachingItem}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Course
                </button>
              </div>

              <div className="space-y-2.5">
                {teachingItems.map((item) => (
                  <div key={item.id} className="bg-white p-3 rounded-2xl border border-emerald-100 space-y-2">
                    <div className="flex items-end gap-2">
                      <div className="flex-1 min-w-0">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Course</label>
                        <select
                          value={item.courseName}
                          onChange={e => handleUpdateTeachingItem(item.id, { courseName: e.target.value })}
                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white font-semibold text-slate-800 outline-hidden focus:ring-2 focus:ring-emerald-500"
                          required
                        >
                          {courses.map(crs => (
                            <option key={crs.id} value={crs.name}>
                              {crs.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="w-24 shrink-0">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Students</label>
                        <input
                          type="number"
                          min="1"
                          value={item.studentCount}
                          onChange={e =>
                            handleUpdateTeachingItem(item.id, {
                              studentCount: Math.max(1, parseInt(e.target.value, 10) || 1)
                            })
                          }
                          className="w-full px-2 py-2 text-xs border border-slate-200 rounded-xl bg-white font-black text-emerald-800 text-center outline-hidden focus:ring-2 focus:ring-emerald-500"
                          required
                        />
                      </div>

                      {teachingItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveTeachingItem(item.id)}
                          className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl cursor-pointer shrink-0"
                          title="Remove course"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <input
                      type="text"
                      placeholder="Topic covered (optional)"
                      value={item.topicCovered}
                      onChange={e => handleUpdateTeachingItem(item.id, { topicCovered: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-xl bg-slate-50 focus:bg-white outline-hidden focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 2. OTHER WORK SECTION (College Visit, Workshop, Demo, Field Work, etc.) */}
          {includeOtherWork && (
            <div className="p-4 bg-amber-50/60 border border-amber-200/80 rounded-2xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-xl bg-amber-600 text-white">
                    <Briefcase className="w-4 h-4" />
                  </div>
                  <h4 className="font-bold text-slate-900 text-sm">Other Work Done</h4>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddOtherWork()}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Work
                </button>
              </div>

              {/* Quick 1-tap presets */}
              <div className="flex flex-wrap gap-1.5">
                {OTHER_WORK_PRESETS.slice(0, 6).map(preset => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleAddOtherWork(preset)}
                    className="px-2.5 py-1 rounded-full bg-white hover:bg-amber-100 border border-amber-200 text-[10px] font-bold text-amber-900 cursor-pointer transition-colors"
                  >
                    + {preset}
                  </button>
                ))}
              </div>

              <div className="space-y-2.5">
                {otherWorkItems.map((work) => (
                  <div key={work.id} className="bg-white p-3 rounded-2xl border border-amber-100 space-y-2">
                    <div className="flex items-center gap-2">
                      <select
                        value={work.workType}
                        onChange={e => handleUpdateOtherWork(work.id, { workType: e.target.value })}
                        className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white font-semibold text-slate-800 outline-hidden focus:ring-2 focus:ring-amber-500"
                      >
                        {OTHER_WORK_PRESETS.map(p => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                      {otherWorkItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveOtherWork(work.id)}
                          className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl cursor-pointer shrink-0"
                          title="Remove work item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <input
                      type="text"
                      placeholder="Place / College Name (optional, e.g., Sona College, Salem)"
                      value={work.location || ''}
                      onChange={e => handleUpdateOtherWork(work.id, { location: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-xl bg-slate-50 focus:bg-white outline-hidden focus:ring-2 focus:ring-amber-500"
                    />

                    <input
                      type="text"
                      placeholder="What work was done? (e.g., Gone for college visit, met HOD)"
                      value={work.details}
                      onChange={e => handleUpdateOtherWork(work.id, { details: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-hidden focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3. TELECALLING SECTION */}
          {includeTelecalling && (
            <div className="p-4 bg-blue-50/50 border border-blue-200/80 rounded-2xl space-y-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-xl bg-blue-600 text-white">
                  <PhoneCall className="w-4 h-4" />
                </div>
                <h4 className="font-bold text-slate-900 text-sm">Telecalling Summary</h4>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-white p-2.5 rounded-xl border border-blue-100">
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Calls</label>
                  <input
                    type="number"
                    min="0"
                    value={todayCalls}
                    onChange={e => setTodayCalls(Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="w-full text-lg font-extrabold text-blue-700 bg-transparent outline-hidden"
                  />
                </div>
                <div className="bg-white p-2.5 rounded-xl border border-blue-100">
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Follow-up</label>
                  <input
                    type="number"
                    min="0"
                    value={todayFollowUp}
                    onChange={e => setTodayFollowUp(Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="w-full text-lg font-extrabold text-amber-600 bg-transparent outline-hidden"
                  />
                </div>
                <div className="bg-white p-2.5 rounded-xl border border-blue-100">
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Enquiry</label>
                  <input
                    type="number"
                    min="0"
                    value={todayEnquiry}
                    onChange={e => setTodayEnquiry(Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="w-full text-lg font-extrabold text-purple-600 bg-transparent outline-hidden"
                  />
                </div>
                <div className="bg-white p-2.5 rounded-xl border border-blue-100">
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Admission</label>
                  <input
                    type="number"
                    min="0"
                    value={todayAdmission}
                    onChange={e => setTodayAdmission(Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="w-full text-lg font-extrabold text-emerald-600 bg-transparent outline-hidden"
                  />
                </div>
              </div>

              <input
                type="text"
                value={teleNotes}
                onChange={e => setTeleNotes(e.target.value)}
                placeholder="Call notes (optional)"
                className="w-full px-3 py-2 text-xs bg-white border border-blue-100 rounded-xl outline-hidden focus:ring-2 focus:ring-blue-500"
              />

              {/* Phone Call Log Screenshot Upload (Admin & Admission Officer only) */}
              <div className="p-3 bg-white border border-blue-200/70 rounded-2xl space-y-2 text-xs">
                <div className="flex items-center justify-between flex-wrap gap-1.5">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5">
                    <ImagePlus className="w-4 h-4 text-blue-600" />
                    Call Screenshot <span className="text-[10px] font-semibold text-slate-400">(Max {MAX_CALL_SCREENSHOTS})</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[9px] font-bold bg-indigo-50 text-indigo-800 px-2 py-0.5 rounded-full border border-indigo-200">
                    <Lock className="w-2.5 h-2.5" /> Admin &amp; Admission Officer Only
                  </span>
                </div>

                <input
                  ref={screenshotInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={handleScreenshotUpload}
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={screenshotUploading || callScreenshots.length >= MAX_CALL_SCREENSHOTS}
                    onClick={() => screenshotInputRef.current?.click()}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    {screenshotUploading ? 'Compressing...' : 'Upload Screenshot(s)'}
                  </button>
                  <span className="text-[11px] text-slate-500 font-semibold">
                    {callScreenshots.length} / {MAX_CALL_SCREENSHOTS}
                  </span>
                </div>

                {screenshotError && <p className="text-[11px] text-rose-600 font-semibold">{screenshotError}</p>}

                {callScreenshots.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {callScreenshots.map((_, idx) => (
                      <div
                        key={idx}
                        className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-50 border border-emerald-200 rounded-lg text-[10px] font-bold text-emerald-900"
                      >
                        <Lock className="w-2.5 h-2.5 text-emerald-600" />
                        <span>#{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveScreenshot(idx)}
                          className="text-rose-500 hover:text-rose-700 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Optional Short Remarks */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks (Optional)</label>
            <input
              type="text"
              placeholder="Any short note for Admin..."
              value={overallRemarks}
              onChange={e => setOverallRemarks(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-hidden bg-white"
            />
          </div>

          {formError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl font-semibold">
              {formError}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3.5 px-4 bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white rounded-2xl text-xs font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 transition-all cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {existingReportId ? "Update Today's Report" : 'Submit Daily Report'}
          </button>
        </form>
      ) : (
        /* History List */
        <div className="mt-4 space-y-3">
          {staffReports.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No reports submitted yet.</p>
          ) : (
            staffReports.map(rep => {
              const repBranch = BRANCHES.find(b => b.id === rep.branchId);
              return (
                <div key={rep.id} className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-2.5">
                  <div className="flex items-center justify-between border-b border-slate-200/60 pb-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Calendar className="w-3.5 h-3.5 text-blue-600" />
                      <span className="text-xs font-bold text-slate-800">{rep.date}</span>
                      {repBranch && (
                        <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">
                          {repBranch.location}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                      {rep.reportType}
                    </span>
                  </div>

                  {/* Teaching entries */}
                  {rep.teachingItems && rep.teachingItems.length > 0 && (
                    <div className="space-y-1.5">
                      {rep.teachingItems.map((ti, i) => (
                        <div key={i} className="bg-white p-2.5 rounded-xl border border-emerald-100 text-xs flex items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-emerald-800">{ti.courseName}</p>
                            {ti.topicCovered && <p className="text-[11px] text-slate-500">{ti.topicCovered}</p>}
                          </div>
                          <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-100 shrink-0">
                            {ti.studentCount} {ti.studentCount === 1 ? 'Student' : 'Students'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Other work entries */}
                  {rep.otherWorkItems && rep.otherWorkItems.length > 0 && (
                    <div className="space-y-1.5">
                      {rep.otherWorkItems.map((ow, i) => (
                        <div key={i} className="bg-amber-50/70 p-2.5 rounded-xl border border-amber-200 text-xs space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-amber-900">{ow.workType}</span>
                            {ow.location && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-white px-2 py-0.5 rounded-full border border-amber-200">
                                <MapPin className="w-2.5 h-2.5" /> {ow.location}
                              </span>
                            )}
                          </div>
                          {ow.details && <p className="text-[11px] text-slate-700">{ow.details}</p>}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Telecalling stats */}
                  {rep.telecalling && (
                    <div className="grid grid-cols-4 gap-2 bg-white p-2.5 rounded-xl border border-slate-100 text-center">
                      <div>
                        <p className="text-[10px] text-slate-400">Calls</p>
                        <p className="text-sm font-bold text-blue-600">{rep.telecalling.todayCalls}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400">Follow-up</p>
                        <p className="text-sm font-bold text-amber-600">{rep.telecalling.todayFollowUp}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400">Enquiry</p>
                        <p className="text-sm font-bold text-purple-600">{rep.telecalling.todayEnquiry}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400">Admission</p>
                        <p className="text-sm font-bold text-emerald-600">{rep.telecalling.todayAdmission}</p>
                      </div>
                    </div>
                  )}

                  {rep.telecalling?.callScreenshots && rep.telecalling.callScreenshots.length > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 border border-indigo-200 rounded-xl text-[10px] font-bold text-indigo-800">
                      <Lock className="w-3 h-3" />
                      {rep.telecalling.callScreenshots.length} Call Screenshot(s) Attached
                    </span>
                  )}

                  {rep.overallRemarks && (
                    <p className="text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700">Remarks:</span> {rep.overallRemarks}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
