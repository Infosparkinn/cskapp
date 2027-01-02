import type { 
  UserProfile, 
  StaffAttendance, 
  StaffPermission,
  LeaveRequest,
  LeaveType,
  StudentAttendance, 
  DailyWorkReport,
  CallLogEntry,
  ManagerDailyReport,
  Course,
  CourseType,
  PaymentMode,
  FeePaymentRecord,
  CenterStats,
  Branch,
  BranchId,
  Lead,
  LeadStatus,
  LeadSource,
  LeadPriority,
  LeadFollowUpRecord,
  FeeInstallment,
  FeeReminderLog,
  ExpenseRecord,
  ExpenseCategory,
  StaffSalaryConfig,
  SalarySlip,
  CampusNotice,
  EmployeeRole,
  UserRole,
  AttendanceLocation,
  LmsDocument,
  LmsDocumentCategory,
  InventoryItem
} from '../types';
import { syncDocumentToCloud, replaceDocumentInCloud, fetchCollectionFromCloud, subscribeToCloudCollection, deleteDocumentFromCloud } from './firebase';
import { savePdfToCache, deleteLmsPdfPayload, stripPdfPayload } from './lmsPdfStorage';
import { fetchLmsDriveConfigFromCloud, saveLocalLmsDriveConfig, isValidAppsScriptUrl, type LmsDriveConfig } from './googleDriveUpload';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export function getTodayDate(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getAvailableMonths(): { value: string; label: string }[] {
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const monthSet = new Set<string>();
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    monthSet.add(val);
  }
  const addFromDates = (dates: (string | undefined)[]) => {
    dates.forEach(dt => {
      if (dt && /^\d{4}-\d{2}/.test(dt)) monthSet.add(dt.slice(0, 7));
    });
  };
  try {
    const reps = JSON.parse(localStorage.getItem(KEY_WORK_REPORTS) || '[]');
    const mgrReps = JSON.parse(localStorage.getItem(KEY_MANAGER_REPORTS) || '[]');
    const att = JSON.parse(localStorage.getItem(KEY_STAFF_ATTENDANCE) || '[]');
    const sAtt = JSON.parse(localStorage.getItem(KEY_STUDENT_ATTENDANCE) || '[]');
    const lvs = JSON.parse(localStorage.getItem(KEY_LEAVE_REQUESTS) || '[]');
    const prms = JSON.parse(localStorage.getItem(KEY_STAFF_PERMISSIONS) || '[]');
    addFromDates([
      ...(Array.isArray(reps) ? reps.map((x: any) => x.date) : []),
      ...(Array.isArray(mgrReps) ? mgrReps.map((x: any) => x.date) : []),
      ...(Array.isArray(att) ? att.map((x: any) => x.date) : []),
      ...(Array.isArray(sAtt) ? sAtt.map((x: any) => x.date) : []),
      ...(Array.isArray(lvs) ? lvs.map((x: any) => x.startDate) : []),
      ...(Array.isArray(prms) ? prms.map((x: any) => x.date) : [])
    ]);
  } catch {}

  return Array.from(monthSet)
    .sort((a, b) => b.localeCompare(a))
    .map(value => {
      const [y, m] = value.split('-');
      const idx = Math.max(0, Math.min(11, parseInt(m, 10) - 1));
      return { value, label: `${monthNames[idx]} ${y}` };
    });
}

export interface BestEmployeeRow {
  staffId: string;
  staffName: string;
  staffCode: string;
  roleLabel: string;
  branchId?: BranchId;
  branchLocation: string;
  reportsCount: number;
  totalCalls: number;
  totalEnquiries: number;
  totalAdmissions: number;
  totalFollowUps: number;
  totalDurationSeconds: number;
  conversionRate: string;
  score: number;
  rank: number;
}

export interface BestEmployeeRankingResult {
  ranking: BestEmployeeRow[];
  bestOverall: BestEmployeeRow | null;
  topCalls: BestEmployeeRow | null;
  topEnquiries: BestEmployeeRow | null;
  topAdmissions: BestEmployeeRow | null;
}

function matchesDateRange(dateStr: string | undefined, startDate?: string, endDate?: string): boolean {
  if (!dateStr) return !startDate && !endDate;
  if (startDate && dateStr < startDate) return false;
  if (endDate && dateStr > endDate) return false;
  return true;
}

export function getCurrentTime(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

export function calculateShiftHours(loginTime?: string, logoutTime?: string): string {
  if (!loginTime) return '--:--';
  if (!logoutTime) return 'In Progress';
  try {
    const parseTime = (t: string) => {
      const match = t.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (!match) return null;
      let hours = parseInt(match[1], 10);
      const minutes = parseInt(match[2], 10);
      const ampm = match[3].toUpperCase();
      if (ampm === 'PM' && hours < 12) hours += 12;
      if (ampm === 'AM' && hours === 12) hours = 0;
      return hours * 60 + minutes;
    };
    const inMins = parseTime(loginTime);
    const outMins = parseTime(logoutTime);
    if (inMins === null || outMins === null) return 'Logged Out';
    let diff = outMins - inMins;
    if (diff < 0) diff += 24 * 60; // crossed midnight
    const h = Math.floor(diff / 60);
    const m = diff % 60;
    return `${h}h ${m}m`;
  } catch {
    return 'Completed';
  }
}

// ==========================================
// TELECALLING CALL DURATION HELPERS
// ==========================================
export function formatCallDuration(totalSeconds?: number): string {
  const secs = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (secs === 0) return '0s';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return `${h}h ${m}m${s > 0 ? ` ${s}s` : ''}`;
  }
  if (m > 0) {
    return `${m}m${s > 0 ? ` ${s}s` : ''}`;
  }
  return `${s}s`;
}

export function splitSecondsToHMS(totalSeconds?: number): { hours: number; minutes: number; seconds: number } {
  const secs = Math.max(0, Math.round(Number(totalSeconds) || 0));
  return {
    hours: Math.floor(secs / 3600),
    minutes: Math.floor((secs % 3600) / 60),
    seconds: secs % 60
  };
}

/**
 * Parses human-friendly duration strings (including Android/Samsung dialer style) into total seconds.
 * Supports:
 *   - "1 min 41 secs", "2 hrs 15 mins 10 sec", "1m 41s", "45s", "3m"
 *   - "01:41" (mm:ss), "1:02:15" (hh:mm:ss)
 *   - Sums separated by "+", ",", or newlines: "1m 41s + 3m 20s + 45s"
 *   - Plain number interpreted as minutes (e.g. "12" => 720s)
 */
export function parseDurationTextToSeconds(input: string): number {
  if (!input || !input.trim()) return 0;
  const parts = input.split(/[+,\n;]+/).map(p => p.trim()).filter(Boolean);
  let total = 0;

  for (const part of parts) {
    const clean = part.toLowerCase();
    // Format hh:mm:ss or mm:ss
    const colonMatch = clean.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
    if (colonMatch) {
      if (colonMatch[3] !== undefined) {
        total += parseInt(colonMatch[1], 10) * 3600 + parseInt(colonMatch[2], 10) * 60 + parseInt(colonMatch[3], 10);
      } else {
        total += parseInt(colonMatch[1], 10) * 60 + parseInt(colonMatch[2], 10);
      }
      continue;
    }

    // Format "1 hr 2 min 41 secs" / "1h 2m 41s"
    const hMatch = clean.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/);
    const mMatch = clean.match(/(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\b/);
    const sMatch = clean.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/);
    if (hMatch || mMatch || sMatch) {
      if (hMatch) total += parseFloat(hMatch[1]) * 3600;
      if (mMatch) total += parseFloat(mMatch[1]) * 60;
      if (sMatch) total += parseFloat(sMatch[1]);
      continue;
    }

    // Plain numeric value => treat as minutes
    const numMatch = clean.match(/^(\d+(?:\.\d+)?)$/);
    if (numMatch) {
      total += parseFloat(numMatch[1]) * 60;
    }
  }

  return Math.max(0, Math.round(total));
}

export interface TelecallerCallSummaryRow {
  staffId: string;
  staffName: string;
  staffCode: string;
  phone: string;
  branchId?: BranchId;
  branchLocation: string;
  reportsCount: number;
  totalCalls: number;
  reportedCalls: number;
  totalDurationSeconds: number;
  reportedDurationSeconds: number;
  avgDurationSeconds: number;
  outgoingCalls: number;
  incomingCalls: number;
  missedCalls: number;
  totalFollowUps: number;
  totalEnquiries: number;
  totalAdmissions: number;
  conversionRate: string;
  screenshotsCount: number;
  verifiedReportsCount: number;
}

export interface TelecallerCallSummaryResult {
  rows: TelecallerCallSummaryRow[];
  grandTotals: {
    telecallerCount: number;
    reportsCount: number;
    totalCalls: number;
    totalDurationSeconds: number;
    avgDurationSeconds: number;
    outgoingCalls: number;
    incomingCalls: number;
    missedCalls: number;
    totalFollowUps: number;
    totalEnquiries: number;
    totalAdmissions: number;
    conversionRate: string;
    screenshotsCount: number;
    verifiedReportsCount: number;
  };
}

// Calculate total teaching done summary for the day (e.g. "Python-5, Java-3, C++-2")
export function computeTeachingSummary(items?: any[]): string {
  if (!items || items.length === 0) return '';
  const counts: Record<string, number> = {};
  items.forEach(item => {
    const name = String(item.courseName || '');
    let short = 'Course';
    const lower = name.toLowerCase();
    if (lower.includes('artificial intelligence') || lower.includes('deep learning') || /\bai\b/.test(lower)) {
      short = 'AI';
    } else if (lower.includes('c / c++') || lower.includes('c/c++')) {
      short = 'C/C++';
    } else if (lower.includes('c++')) {
      short = 'C++';
    } else if (/^c\s+programming\b|\bc\s*\(/.test(lower)) {
      short = 'C';
    } else if (lower.includes('java')) {
      short = 'Java';
    } else if (lower.includes('data science') || lower.includes('machine learning')) {
      short = 'Data Science';
    } else if (lower.includes('full stack') || lower.includes('mern')) {
      short = 'Full Stack';
    } else if (lower.includes('python')) {
      short = 'Python';
    } else if (lower.includes('data structures') || /\bdsa\b/.test(lower)) {
      short = 'DSA';
    } else if (lower.includes('sql') || lower.includes('mysql') || lower.includes('database')) {
      short = 'SQL';
    } else if (lower.includes('web design') || lower.includes('frontend')) {
      short = 'Web Design';
    } else if (lower.includes('power bi') || lower.includes('data analytics') || lower.includes('excel')) {
      short = 'Data Analytics';
    } else if (lower.includes('tally') || lower.includes('ms office')) {
      short = 'Office/Tally';
    } else if (lower.includes('ui/ux') || lower.includes('graphic design')) {
      short = 'UI/UX';
    } else if (lower.includes('iot') || lower.includes('embedded') || lower.includes('robotics')) {
      short = 'IoT/Robotics';
    } else if (lower.includes('cybersecurity') || lower.includes('ethical hacking')) {
      short = 'Cybersecurity';
    } else if (lower.includes('flutter') || lower.includes('android') || lower.includes('mobile app')) {
      short = 'App Dev';
    } else if (lower.includes('devops') || lower.includes('cloud')) {
      short = 'DevOps';
    } else if (lower.includes('digital marketing')) {
      short = 'Digital Marketing';
    } else if (lower.includes('aptitude') || lower.includes('placement') || lower.includes('soft skill')) {
      short = 'Placement';
    } else {
      short = name.split('(')[0].trim().slice(0, 16) || 'Course';
    }
    const count = Number(item.studentCount) || 1;
    counts[short] = (counts[short] || 0) + count;
  });
  return Object.entries(counts).map(([k, v]) => `${k}-${v}`).join(', ');
}

// 4 BRANCHES in Salem, Tamil Nadu as specified
export const BRANCHES: Branch[] = [
  {
    id: 'dadagapatty',
    name: 'CSK Academy',
    location: 'Dadagapatty, Salem',
    shortCode: 'CSK-DDG',
    fullName: 'CSK Academy - Dadagapatty, Salem',
    address: 'No.405, Henry Wolsey Bakery Upstairs, Trichy Main Road, Dadagapatti, Salem-636006, Tamil Nadu',
    phone: '+91 94432 11001'
  },
  {
    id: 'kondalampatty',
    name: 'CSK Academy',
    location: 'Kondalampatty, Salem',
    shortCode: 'CSK-KND',
    fullName: 'CSK Academy - Kondalampatty, Salem',
    address: 'No.9, Karur Vysya Bank Downstairs, Near Kondalampatti Girls School, Sankari Main Rd, Kondalampatti, Salem-636010, Tamil Nadu',
    phone: '08460497376'
  },
  {
    id: 'ammapet',
    name: 'CSK Academy',
    location: 'Ammapet, Salem',
    shortCode: 'CSK-AMP',
    fullName: 'CSK Academy - Ammapet, Salem',
    address: 'No 550, 1D, Ammapet Main Road, Near VR SUZUKI, Chairman Ramalimgam Road, Ammapettai, Salem-636003, Tamil Nadu',
    phone: '07947362874'
  },
  {
    id: 'new_bus_stand',
    name: 'InfoSpark Innovation Pvt Ltd',
    location: 'New Bus Stand, Salem',
    shortCode: 'INF-NBS',
    fullName: 'InfoSpark Innovation Pvt Ltd - New Bus Stand, Salem',
    address: 'Opp. New Bus Stand, Meyyanur, Salem - 636004, Tamil Nadu',
    phone: '+91 94432 11004'
  }
];

// Storage keys (v9 - Clean old/demo records removed; real staff roster & 4-tier hierarchy)
const KEY_USERS = 'csk_users_v8';
const KEY_STAFF_ATTENDANCE = 'csk_staff_attendance_v7';
const KEY_STAFF_PERMISSIONS = 'csk_staff_permissions_v8';
const KEY_LEAVE_REQUESTS = 'csk_leave_requests_v9';
const KEY_STUDENT_ATTENDANCE = 'csk_student_attendance_v6';
const KEY_WORK_REPORTS = 'csk_work_reports_v6';
const KEY_MANAGER_REPORTS = 'csk_manager_reports_v6';
const KEY_COURSES = 'csk_courses_v5';
const KEY_LEADS = 'csk_crm_leads_v3';
const KEY_FEE_INSTALLMENTS = 'csk_fee_installments_v2';
const KEY_FEE_REMINDERS = 'csk_fee_reminders_v2';
const KEY_EXPENSES = 'csk_expenses_v2';
const KEY_SALARY_SLIPS = 'csk_salary_slips_v3';
const KEY_NOTICES = 'csk_notices_v2';
const KEY_LMS_DOCUMENTS = 'csk_lms_documents_v1';
const KEY_INVENTORY = 'csk_inventory_v1';

// Selfie auto-expiry duration: 12 hours
export const SELFIE_TTL_MS = 12 * 60 * 60 * 1000;

// Legacy mock staff IDs/emails/names & replaced/removed accounts
const LEGACY_STAFF_IDS = new Set(['usr-stf-1', 'usr-stf-2', 'usr-stf-3', 'usr-stf-4', 'usr-admin-1', 'usr-gm-1', 'usr-ao-1', 'usr-mgr-1', 'usr-mgr-2']);
const LEGACY_STAFF_EMAILS = new Set(['staff@cskacademy.com', 'admin@cskacademy.com', 'manager@cskacademy.com', 'admission@cskacademy.com', 'manager.salem@cskacademy.com', 'manager.kondalampatty@cskacademy.com']);
const LEGACY_STAFF_NAMES = new Set(['kavitha r', 'kavitha rajan', 'deepak sundaram', 'logesh kannan', 'kalai sk (admin)', 'operations manager', 'admission officer', 'ramesh kumar', 'suresh k']);

export const ROLE_HIERARCHY: { role: UserRole; level: number; label: string; plural: string }[] = [
  { role: 'admin', level: 1, label: 'Admin', plural: 'Admins' },
  { role: 'manager', level: 2, label: 'Manager', plural: 'Managers' },
  { role: 'branch_manager', level: 3, label: 'Branch Manager', plural: 'Branch Managers' },
  { role: 'admission_officer', level: 3, label: 'Admission Officer', plural: 'Admission Officers' },
  { role: 'staff', level: 4, label: 'Staff', plural: 'Staff' },
  { role: 'student', level: 5, label: 'Student', plural: 'Students' }
];

export function getRoleLabel(role?: UserRole | string): string {
  switch (role) {
    case 'admin': return 'Admin';
    case 'manager': return 'Manager';
    case 'branch_manager': return 'Branch Manager';
    case 'admission_officer': return 'Admission Officer';
    case 'staff': return 'Staff';
    case 'student': return 'Student';
    default: return 'Staff';
  }
}

export function isManagerRole(role?: UserRole | string): boolean {
  return role === 'manager' || role === 'branch_manager';
}

export async function captureCurrentLocation(): Promise<{ location?: AttendanceLocation; error?: string }> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return { error: 'GPS location is not supported on this device/browser.' };
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const latitude = Number(pos.coords.latitude.toFixed(6));
        const longitude = Number(pos.coords.longitude.toFixed(6));
        const accuracy = pos.coords.accuracy ? Math.round(pos.coords.accuracy) : undefined;
        let address: string | undefined;

        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 3500);
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=17`,
            { signal: controller.signal, headers: { 'Accept-Language': 'en' } }
          );
          clearTimeout(timeoutId);
          if (res.ok) {
            const data = await res.json();
            if (data?.display_name) {
              // Keep address concise (first 4 parts)
              address = String(data.display_name).split(',').slice(0, 4).join(', ').trim();
            }
          }
        } catch {
          // Offline or rate-limited: fall back to coordinates
        }

        resolve({
          location: {
            latitude,
            longitude,
            accuracy,
            address: address || `${latitude}, ${longitude}`,
            capturedAt: getCurrentTime()
          }
        });
      },
      (err) => {
        let msg = 'Unable to get location.';
        if (err.code === 1) msg = 'Location permission denied. Please allow GPS access.';
        else if (err.code === 2) msg = 'Location unavailable. Please turn on GPS.';
        else if (err.code === 3) msg = 'Location request timed out. Please try again.';
        resolve({ error: msg });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  });
}

export function isLegacyRemovedStaff(user: UserProfile): boolean {
  if (LEGACY_STAFF_IDS.has(user.id)) return true;
  if (user.email && LEGACY_STAFF_EMAILS.has(user.email.trim().toLowerCase())) return true;
  if (user.name && LEGACY_STAFF_NAMES.has(user.name.trim().toLowerCase())) return true;
  return false;
}

// Merge local & cloud attendance records without losing newly captured local selfies
// while respecting Admin view-once / 12h expiry deletions from either side.
function mergeAttendanceRecords(localList: StaffAttendance[], cloudList: StaffAttendance[]): StaffAttendance[] {
  const byId = new Map<string, StaffAttendance>();

  const mergePair = (a: StaffAttendance, b: StaffAttendance): StaffAttendance => {
    const newer = (b.timestamp || 0) >= (a.timestamp || 0) ? b : a;
    const older = newer === b ? a : b;
    const merged: StaffAttendance = { ...older, ...newer };

    // Check-in selfie: respect explicit deletion reason on either side
    if (a.checkInSelfieDeletedReason || b.checkInSelfieDeletedReason) {
      delete merged.checkInSelfie;
      merged.checkInSelfieDeletedReason = a.checkInSelfieDeletedReason || b.checkInSelfieDeletedReason;
      merged.checkInSelfieViewedBy = a.checkInSelfieViewedBy || b.checkInSelfieViewedBy;
      merged.checkInSelfieViewedAt = a.checkInSelfieViewedAt || b.checkInSelfieViewedAt;
    } else if (a.checkInSelfie || b.checkInSelfie) {
      merged.checkInSelfie = newer.checkInSelfie || older.checkInSelfie;
      merged.checkInSelfieCapturedAt = newer.checkInSelfieCapturedAt || older.checkInSelfieCapturedAt;
    }

    // Check-out selfie: respect explicit deletion reason on either side
    if (a.checkOutSelfieDeletedReason || b.checkOutSelfieDeletedReason) {
      delete merged.checkOutSelfie;
      merged.checkOutSelfieDeletedReason = a.checkOutSelfieDeletedReason || b.checkOutSelfieDeletedReason;
      merged.checkOutSelfieViewedBy = a.checkOutSelfieViewedBy || b.checkOutSelfieViewedBy;
      merged.checkOutSelfieViewedAt = a.checkOutSelfieViewedAt || b.checkOutSelfieViewedAt;
    } else if (a.checkOutSelfie || b.checkOutSelfie) {
      merged.checkOutSelfie = newer.checkOutSelfie || older.checkOutSelfie;
      merged.checkOutSelfieCapturedAt = newer.checkOutSelfieCapturedAt || older.checkOutSelfieCapturedAt;
    }

    // Preserve logoutTime / locations if present on either side
    if (!merged.logoutTime && older.logoutTime) merged.logoutTime = older.logoutTime;
    if (!merged.totalHours && older.totalHours) merged.totalHours = older.totalHours;
    if (!merged.checkInLocation && older.checkInLocation) merged.checkInLocation = older.checkInLocation;
    if (!merged.checkOutLocation && older.checkOutLocation) merged.checkOutLocation = older.checkOutLocation;

    return merged;
  };

  for (const item of localList) {
    if (item && item.id) byId.set(item.id, item);
  }
  for (const item of cloudList) {
    if (!item || !item.id) continue;
    const existing = byId.get(item.id);
    byId.set(item.id, existing ? mergePair(existing, item) : item);
  }

  return Array.from(byId.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

// Merge local & cloud work reports while ensuring EOD auto-deleted call screenshots stay deleted
function mergeWorkReports(localList: DailyWorkReport[], cloudList: DailyWorkReport[]): DailyWorkReport[] {
  const byId = new Map<string, DailyWorkReport>();
  const mergePair = (a: DailyWorkReport, b: DailyWorkReport): DailyWorkReport => {
    const newer = (b.timestamp || 0) >= (a.timestamp || 0) ? b : a;
    const older = newer === b ? a : b;
    const merged: DailyWorkReport = { ...older, ...newer };

    const aTele = a.telecalling;
    const bTele = b.telecalling;
    if (aTele || bTele) {
      const nTele = newer.telecalling || older.telecalling!;
      const oTele = older.telecalling || newer.telecalling!;
      const mergedTele = { ...oTele, ...nTele };

      if (aTele?.callScreenshotsDeletedReason || bTele?.callScreenshotsDeletedReason) {
        delete mergedTele.callScreenshots;
        delete mergedTele.callScreenshotsUploadedAt;
        mergedTele.callScreenshotsDeletedReason = aTele?.callScreenshotsDeletedReason || bTele?.callScreenshotsDeletedReason;
        mergedTele.callScreenshotsAutoDeletedAt = aTele?.callScreenshotsAutoDeletedAt || bTele?.callScreenshotsAutoDeletedAt;
        mergedTele.callScreenshotsDeletedCount = aTele?.callScreenshotsDeletedCount || bTele?.callScreenshotsDeletedCount;
      }
      if (aTele?.verifiedAt || bTele?.verifiedAt) {
        const latestVer = (bTele?.verifiedAt || 0) >= (aTele?.verifiedAt || 0) ? bTele! : aTele!;
        mergedTele.verifiedCalls = latestVer.verifiedCalls;
        mergedTele.verifiedDurationSeconds = latestVer.verifiedDurationSeconds;
        mergedTele.outgoingCalls = latestVer.outgoingCalls;
        mergedTele.incomingCalls = latestVer.incomingCalls;
        mergedTele.missedCalls = latestVer.missedCalls;
        mergedTele.callLogEntries = latestVer.callLogEntries;
        mergedTele.verifiedBy = latestVer.verifiedBy;
        mergedTele.verifiedAt = latestVer.verifiedAt;
      }
      merged.telecalling = mergedTele;
    }
    return merged;
  };

  for (const item of localList) {
    if (item && item.id) byId.set(item.id, item);
  }
  for (const item of cloudList) {
    if (!item || !item.id) continue;
    const existing = byId.get(item.id);
    byId.set(item.id, existing ? mergePair(existing, item) : item);
  }
  return Array.from(byId.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

// Helper to purge any selfies older than 12 hours
function purgeExpiredSelfiesInList(list: StaffAttendance[], now = Date.now()): { list: StaffAttendance[]; changedIds: string[] } {
  const changedIds: string[] = [];
  const updatedList = list.map(record => {
    let changed = false;
    const next: StaffAttendance = { ...record };

    if (next.checkInSelfie) {
      const capturedAt = next.checkInSelfieCapturedAt || next.timestamp;
      if (now - capturedAt >= SELFIE_TTL_MS) {
        delete next.checkInSelfie;
        next.checkInSelfieDeletedReason = 'expired_12h';
        changed = true;
      }
    }

    if (next.checkOutSelfie) {
      const capturedAt = next.checkOutSelfieCapturedAt || next.timestamp;
      if (now - capturedAt >= SELFIE_TTL_MS) {
        delete next.checkOutSelfie;
        next.checkOutSelfieDeletedReason = 'expired_12h';
        changed = true;
      }
    }

    if (changed) {
      changedIds.push(next.id);
    }
    return next;
  });

  return { list: updatedList, changedIds };
}

// Wipe legacy & old demo data cache
try {
  [
    'csk_users_v3', 'csk_users_v6', 'csk_users_v7',
    'csk_staff_attendance_v3', 'csk_staff_attendance_v5', 'csk_staff_attendance_v6',
    'csk_staff_permissions_v6', 'csk_staff_permissions_v7',
    'csk_leave_requests_v7', 'csk_leave_requests_v8',
    'csk_student_attendance_v3', 'csk_student_attendance_v5',
    'csk_work_reports_v3', 'csk_work_reports_v5',
    'csk_manager_reports_v5',
    'csk_crm_leads_v1', 'csk_crm_leads_v2',
    'csk_fee_installments_v1', 'csk_fee_reminders_v1',
    'csk_expenses_v1',
    'csk_salary_slips_v1', 'csk_salary_slips_v2',
    'csk_notices_v1',
    'csk_users', 'csk_staff_attendance', 'csk_student_attendance', 'csk_work_reports'
  ].forEach(k => localStorage.removeItem(k));
} catch {}

// Seed initial courses including AI, C/C++, and Internships
const INITIAL_COURSES: Course[] = [
  {
    id: 'crs-1',
    name: 'Artificial Intelligence & Deep Learning (AI)',
    code: 'AI-101',
    courseType: 'regular',
    duration: '6 Months',
    fee: 30000,
    description: 'Machine Learning, Deep Learning, Computer Vision, NLP, Generative AI & LLMs.'
  },
  {
    id: 'crs-2',
    name: 'C / C++ Programming & Data Structures',
    code: 'CPP-102',
    courseType: 'regular',
    duration: '3 Months',
    fee: 15000,
    description: 'C Fundamentals, Pointers, Memory Management, C++ OOP, STL, Algorithms & Data Structures.'
  },
  {
    id: 'crs-3',
    name: 'Full Stack Web Development (MERN / Python)',
    code: 'FSWD-103',
    courseType: 'regular',
    duration: '6 Months',
    fee: 25000,
    description: 'HTML5, CSS3, JavaScript, React, Node.js, Express, MongoDB and Cloud Deployment.'
  },
  {
    id: 'crs-4',
    name: 'Data Science & Machine Learning with Python',
    code: 'DS-201',
    courseType: 'regular',
    duration: '6 Months',
    fee: 35000,
    description: 'Python, NumPy, Pandas, Scikit-Learn, Deep Learning, SQL, PowerBI and Capstone Projects.'
  },
  {
    id: 'crs-5',
    name: 'Cloud Computing & DevOps Certification',
    code: 'DEVOPS-301',
    courseType: 'regular',
    duration: '4 Months',
    fee: 30000,
    description: 'Linux, Git, Docker, Kubernetes, AWS Core Services, CI/CD pipelines, Terraform.'
  },
  {
    id: 'crs-6',
    name: 'Digital Marketing & Growth Hacking',
    code: 'DM-401',
    courseType: 'regular',
    duration: '3 Months',
    fee: 18000,
    description: 'SEO, SEM, Social Media Marketing, Meta Ads, Google Ads, Analytics & Content Strategy.'
  },
  {
    id: 'crs-7',
    name: 'Full Stack Web Development Internship',
    code: 'INT-WEB30',
    courseType: 'internship',
    duration: '30 Days',
    internshipDays: 30,
    fee: 6500,
    description: '30-Day hands-on industry internship: Real-world frontend & backend projects, Git workflow, live API testing, and ISO Internship Completion Certificate.'
  },
  {
    id: 'crs-8',
    name: 'Artificial Intelligence & Machine Learning Internship',
    code: 'INT-AIML45',
    courseType: 'internship',
    duration: '45 Days',
    internshipDays: 45,
    fee: 9000,
    description: '45-Day intensive practical internship: Model training with Python, Scikit-learn, OpenCV, deployment, project report and verified Internship Certificate.'
  },
  // Core Programming & Technical Courses (Basic to Advance)
  {
    id: 'crs-py-ba',
    name: 'Python Programming (Basic to Advance)',
    code: 'PY-101',
    courseType: 'regular',
    duration: '3 Months',
    fee: 15000,
    description: 'Basics, Variables, Loops, Functions, OOP, File & Exception Handling, Modules, APIs, Automation, Django/Flask & Mini Projects.'
  },
  {
    id: 'crs-java-ba',
    name: 'Java Programming (Core to Advance)',
    code: 'JAVA-101',
    courseType: 'regular',
    duration: '4 Months',
    fee: 18000,
    description: 'Core Java Basics, OOP, Collections, Multithreading, JDBC, Servlets, JSP, Spring Boot & Real-Time Enterprise Projects.'
  },
  {
    id: 'crs-c-ba',
    name: 'C Programming (Basic to Advance)',
    code: 'C-101',
    courseType: 'regular',
    duration: '2 Months',
    fee: 8000,
    description: 'Syntax, Control Flow, Functions, Arrays, Strings, Pointers, Structures, Dynamic Memory, File I/O & Problem Solving.'
  },
  {
    id: 'crs-cpp-ba',
    name: 'C++ Programming & OOP (Basic to Advance)',
    code: 'CPP-101',
    courseType: 'regular',
    duration: '2.5 Months',
    fee: 10000,
    description: 'C++ Basics, Classes & Objects, Inheritance, Polymorphism, Templates, STL Containers, Exception Handling & Projects.'
  },
  {
    id: 'crs-dsa-ba',
    name: 'Data Structures & Algorithms (Basic to Advance)',
    code: 'DSA-101',
    courseType: 'regular',
    duration: '3 Months',
    fee: 15000,
    description: 'Arrays, Linked Lists, Stacks, Queues, Trees, Graphs, Recursion, Sorting, Searching, Dynamic Programming & Interview Prep.'
  },
  {
    id: 'crs-web-ba',
    name: 'Web Design & Frontend (Basic to Advance)',
    code: 'WEB-101',
    courseType: 'regular',
    duration: '3 Months',
    fee: 14000,
    description: 'HTML5, CSS3, Bootstrap/Tailwind CSS, Modern JavaScript (ES6+), React.js, Responsive UI & Live Hosting.'
  },
  {
    id: 'crs-sql-ba',
    name: 'SQL, MySQL & Database Management (Basic to Advance)',
    code: 'SQL-101',
    courseType: 'regular',
    duration: '2 Months',
    fee: 10000,
    description: 'RDBMS Concepts, CRUD Queries, Joins, Subqueries, Indexing, Views, Stored Procedures, Triggers & Database Design.'
  },
  {
    id: 'crs-da-ba',
    name: 'Excel, Power BI & Data Analytics (Basic to Advance)',
    code: 'DA-101',
    courseType: 'regular',
    duration: '3 Months',
    fee: 16000,
    description: 'Advanced Excel, Pivot Tables, Dashboards, SQL Analytics, Power BI DAX, Data Visualization & Business Reporting.'
  },
  {
    id: 'crs-tally-ba',
    name: 'MS Office, Tally Prime & GST Accounting (Basic to Advance)',
    code: 'OFF-101',
    courseType: 'regular',
    duration: '3 Months',
    fee: 10000,
    description: 'MS Word, Excel, PowerPoint, Tally Prime, Inventory, GST Billing, Payroll & Office Automation.'
  },
  {
    id: 'crs-uiux-ba',
    name: 'UI/UX & Graphic Design (Basic to Advance)',
    code: 'UIUX-101',
    courseType: 'regular',
    duration: '3 Months',
    fee: 16000,
    description: 'Photoshop, Illustrator, Canva, Figma Wireframing, Prototyping, Design Systems & Portfolio Projects.'
  },
  {
    id: 'crs-mob-ba',
    name: 'Mobile App Development — Flutter / Android (Basic to Advance)',
    code: 'MOB-101',
    courseType: 'regular',
    duration: '4 Months',
    fee: 22000,
    description: 'Dart/Kotlin Basics, Widgets, State Management, REST APIs, Firebase Integration & Play Store Deployment.'
  },
  {
    id: 'crs-iot-ba',
    name: 'Embedded Systems, IoT & Robotics (Basic to Advance)',
    code: 'IOT-101',
    courseType: 'regular',
    duration: '3 Months',
    fee: 18000,
    description: 'Arduino, ESP32, Sensors, Actuators, Raspberry Pi, MQTT Cloud Dashboards & Hands-On Hardware Projects.'
  },
  {
    id: 'crs-cyber-ba',
    name: 'Cybersecurity & Ethical Hacking (Basic to Advance)',
    code: 'CYB-101',
    courseType: 'regular',
    duration: '4 Months',
    fee: 24000,
    description: 'Networking Basics, Linux, Vulnerability Assessment, OWASP Top 10, Penetration Testing & Security Defense.'
  },
  {
    id: 'crs-place-ba',
    name: 'Aptitude, Soft Skills & Placement Training (Basic to Advance)',
    code: 'PLC-101',
    courseType: 'regular',
    duration: '2 Months',
    fee: 7000,
    description: 'Quantitative Aptitude, Logical Reasoning, Verbal Ability, Resume Building, Mock Interviews & Communication Skills.'
  }
];

const INITIAL_USERS: UserProfile[] = [
  // ==========================================================
  // HIERARCHY LEVEL 1: ADMINS (Kalaiselvi, Prabu, Vimal)
  // ==========================================================
  {
    id: 'usr-admin-kalaiselvi',
    username: 'kalaiselvi',
    email: 'kalaiselvi@cskacademy.com',
    password: 'admin123',
    role: 'admin',
    name: 'Kalaiselvi',
    phone: '9845012341',
    createdAt: '2026-01-01',
    designation: 'Admin',
    branchId: 'new_bus_stand',
    branchName: 'CSK Academy & InfoSpark Innovation Pvt Ltd'
  },
  {
    id: 'usr-admin-prabu',
    username: 'prabu',
    email: 'prabu@cskacademy.com',
    password: 'admin123',
    role: 'admin',
    name: 'Prabu',
    phone: '9845012342',
    createdAt: '2026-01-01',
    designation: 'Admin',
    branchId: 'new_bus_stand',
    branchName: 'CSK Academy & InfoSpark Innovation Pvt Ltd'
  },
  {
    id: 'usr-admin-vimal',
    username: 'vimal',
    email: 'vimal@cskacademy.com',
    password: 'admin123',
    role: 'admin',
    name: 'Vimal',
    phone: '9845012343',
    createdAt: '2026-01-01',
    designation: 'Admin',
    branchId: 'new_bus_stand',
    branchName: 'CSK Academy & InfoSpark Innovation Pvt Ltd'
  },

  // ==========================================================
  // HIERARCHY LEVEL 2: MANAGER (Raja Cyril - All Branches)
  // ==========================================================
  {
    id: 'usr-gm-raja',
    username: 'rajacyril',
    managerId: 'GM-001',
    email: 'rajacyril@cskacademy.com',
    password: 'manager123',
    role: 'manager',
    name: 'Raja Cyril',
    phone: '9845012340',
    createdAt: '2026-01-03',
    designation: 'General Manager (All Salem Branches)',
    branchId: 'new_bus_stand',
    branchName: 'CSK Academy & InfoSpark Innovation Pvt Ltd'
  },

  // ==========================================================
  // HIERARCHY LEVEL 3: BRANCH MANAGERS (Per Campus - added by Admin as needed)
  // ==========================================================

  // ==========================================================
  // HIERARCHY: ADMISSION OFFICER (Karthick - Telecallers Only)
  // ==========================================================
  {
    id: 'usr-ao-karthick',
    username: 'karthick',
    managerId: 'AO-001',
    email: 'karthick@cskacademy.com',
    password: 'admission123',
    role: 'admission_officer',
    name: 'Karthick',
    phone: '9845012350',
    createdAt: '2026-12-25',
    designation: 'Admission Officer (Telecalling Head)',
    branchId: 'new_bus_stand',
    branchName: 'CSK Academy & InfoSpark Innovation Pvt Ltd'
  },

  // ==========================================================
  // HIERARCHY LEVEL 4: STAFF (Trainers & Telecallers)
  // ==========================================================
  {
    id: 'usr-stf-anand',
    username: 'anand040593',
    staffId: 'INF-NBS-001',
    email: 'anand040593@gmail.com',
    password: 'staff123',
    role: 'staff',
    name: 'Anand sivakumar',
    phone: '8667735882',
    jobRole: 'teaching',
    qualification: 'BE ECE',
    designation: 'Trainer',
    createdAt: '2026-12-25',
    branchId: 'new_bus_stand',
    branchName: 'InfoSpark Innovation Pvt Ltd - New Bus Stand, Salem'
  },
  {
    id: 'usr-stf-aswini',
    username: 'gunalanaswini29',
    staffId: 'CSK-KND-001',
    email: 'gunalanaswini29@gmail.com',
    password: 'staff123',
    role: 'staff',
    name: 'Aswini G.V',
    phone: '9092422374',
    jobRole: 'both',
    qualification: 'MCA',
    designation: 'Trainer & Telecaller',
    createdAt: '2026-12-25',
    branchId: 'kondalampatty',
    branchName: 'CSK Academy - Kondalampatty, Salem'
  },
  {
    id: 'usr-stf-dharshini',
    username: 'dharshinidharshini102',
    staffId: 'INF-NBS-002',
    email: 'dharshinidharshini102@gmail.com',
    password: 'staff123',
    role: 'staff',
    name: 'R.DHARSHINI',
    phone: '7358859689',
    jobRole: 'telecalling',
    qualification: 'BE.CSE',
    designation: 'Telecaller',
    createdAt: '2026-12-25',
    branchId: 'new_bus_stand',
    branchName: 'InfoSpark Innovation Pvt Ltd - New Bus Stand, Salem'
  },
  {
    id: 'usr-stf-lavanya',
    username: 'lavanyasowmiya31',
    staffId: 'CSK-DDG-001',
    email: 'lavanyasowmiya31@gmail.com',
    password: 'staff123',
    role: 'staff',
    name: 'Lavanya. S',
    phone: '9487269967',
    jobRole: 'teaching',
    qualification: 'Msc. Statistics',
    designation: 'Trainer',
    createdAt: '2026-12-25',
    branchId: 'dadagapatty',
    branchName: 'CSK Academy - Dadagapatty, Salem'
  },
  {
    id: 'usr-stf-priya',
    username: 'priya9092335829',
    staffId: 'CSK-DDG-002',
    email: 'priya9092335829@gmail.com',
    password: 'staff123',
    role: 'staff',
    name: 'S.Priya',
    phone: '6385277043',
    jobRole: 'telecalling',
    qualification: 'B.sc.statistics',
    designation: 'Telecaller',
    createdAt: '2026-12-25',
    branchId: 'dadagapatty',
    branchName: 'CSK Academy - Dadagapatty, Salem'
  },
  {
    id: 'usr-stf-logeshwaran',
    username: 'logulogesh18001',
    staffId: 'INF-NBS-003',
    email: 'logulogesh18001@gmail.com',
    password: 'staff123',
    role: 'staff',
    name: 'Logeshwaran B',
    phone: '6381661974',
    jobRole: 'teaching',
    qualification: 'Diploma',
    designation: 'Trainer',
    createdAt: '2026-12-25',
    branchId: 'new_bus_stand',
    branchName: 'InfoSpark Innovation Pvt Ltd - New Bus Stand, Salem'
  },
  {
    id: 'usr-stf-sowndharya',
    username: 'sowndharyaguna23',
    staffId: 'CSK-AMP-001',
    email: 'sowndharyaguna23@gmail.com',
    password: 'staff123',
    role: 'staff',
    name: 'Sowndharya',
    phone: '9790022039',
    jobRole: 'telecalling',
    qualification: 'B.A. Tamil',
    designation: 'Telecaller',
    createdAt: '2026-12-25',
    branchId: 'ammapet',
    branchName: 'CSK Academy - Ammapet, Salem'
  },
  {
    id: 'usr-stf-sonali',
    username: 'sonalithiyagarajan',
    staffId: 'INF-NBS-004',
    email: 'sonalithiyagarajan@gmail.com',
    password: 'staff123',
    role: 'staff',
    name: 'SONALI T',
    phone: '6373704683',
    jobRole: 'telecalling',
    qualification: 'MCA',
    designation: 'Telecaller',
    createdAt: '2026-12-25',
    branchId: 'new_bus_stand',
    branchName: 'InfoSpark Innovation Pvt Ltd - New Bus Stand, Salem'
  },
  {
    id: 'usr-stf-raja',
    username: 'rajacyril_staff',
    staffId: 'INF-NBS-005',
    email: 'rajacyril.staff@cskacademy.com',
    password: 'staff123',
    role: 'staff',
    name: 'Raja Cyril',
    phone: '9845012340',
    jobRole: 'teaching',
    designation: 'Trainer (General Manager)',
    createdAt: '2026-12-25',
    branchId: 'new_bus_stand',
    branchName: 'InfoSpark Innovation Pvt Ltd - New Bus Stand, Salem'
  },

  // ==========================================================
  // STUDENTS
  // ==========================================================
  {
    id: 'usr-stu-1',
    username: 'student',
    studentId: 'STU-2026-001',
    email: 'student@cskacademy.com',
    password: 'student123',
    role: 'student',
    name: 'Priya Dharshini',
    phone: '9845012348',
    createdAt: '2026-01-15',
    branchId: 'dadagapatty',
    branchName: 'CSK Academy - Dadagapatty, Salem',
    occupation: 'College Student',
    standard: 'B.Tech Final Year',
    courseId: 'crs-1',
    courseName: 'Artificial Intelligence & Deep Learning (AI)',
    batchTiming: 'Morning (10:00 AM - 12:30 PM)',
    totalFees: 30000,
    paidFees: 15000,
    pendingFees: 15000,
    feeStatus: 'partial',
    lastPaymentMode: 'upi',
    lastPaymentCollectedBy: 'Lavanya. S',
    paymentHistory: [
      {
        id: 'pay-seed-1',
        amount: 15000,
        paymentMode: 'upi',
        collectedBy: 'Lavanya. S',
        date: '2026-03-01',
        time: '10:30 AM',
        notes: 'UPI Ref: 602345678912',
        timestamp: 1772428200000
      }
    ]
  }
];

// Clean attendance/leave/permission/CRM/finance logs (all old demo records removed)
const INITIAL_STAFF_ATTENDANCE: StaffAttendance[] = [];
const INITIAL_STAFF_PERMISSIONS: StaffPermission[] = [];
const INITIAL_LEAVE_REQUESTS: LeaveRequest[] = [];
const INITIAL_WORK_REPORTS: DailyWorkReport[] = [];
const INITIAL_STUDENT_ATTENDANCE: StudentAttendance[] = [];
const INITIAL_MANAGER_REPORTS: ManagerDailyReport[] = [];
const INITIAL_LEADS: Lead[] = [];
const INITIAL_FEE_INSTALLMENTS: FeeInstallment[] = [];
const INITIAL_EXPENSES: ExpenseRecord[] = [];
const INITIAL_SALARY_SLIPS: SalarySlip[] = [];
const INITIAL_NOTICES: CampusNotice[] = [];

const INITIAL_INVENTORY: InventoryItem[] = [
  {
    id: 'inv-1',
    branchId: 'dadagapatty',
    itemName: 'High-Performance Coding PCs (i5 12th Gen, 16GB RAM, 512GB NVMe SSD)',
    category: 'pc_hardware',
    location: 'Lab 1 & Lab 2',
    quantity: 25,
    availableQuantity: 24,
    maintenanceQuantity: 1,
    condition: 'working',
    timestamp: 1735689600000
  },
  {
    id: 'inv-2',
    branchId: 'new_bus_stand',
    itemName: 'AI & Data Science Deep Learning Workstations (RTX 4060 GPU, 32GB RAM)',
    category: 'pc_hardware',
    location: 'Advanced AI Lab',
    quantity: 10,
    availableQuantity: 10,
    maintenanceQuantity: 0,
    condition: 'working',
    timestamp: 1735689600001
  },
  {
    id: 'inv-3',
    branchId: 'dadagapatty',
    itemName: 'Student Course Welcome Kits (Bags, Spiral Notebooks, ID Cards & Pens)',
    category: 'books_kits',
    location: 'Store Room',
    quantity: 150,
    availableQuantity: 95,
    maintenanceQuantity: 0,
    condition: 'working',
    timestamp: 1735689600002
  },
  {
    id: 'inv-4',
    branchId: 'kondalampatty',
    itemName: 'Python & AI Printed Course Guidebooks (Volume 1 & 2)',
    category: 'books_kits',
    location: 'Library Shelf B',
    quantity: 100,
    availableQuantity: 40,
    maintenanceQuantity: 0,
    condition: 'working',
    timestamp: 1735689600003
  },
  {
    id: 'inv-5',
    branchId: 'ammapet',
    itemName: 'Ceiling Mounted HD Projectors & Sound Systems',
    category: 'electronics',
    location: 'Lecture Hall 1-4',
    quantity: 4,
    availableQuantity: 4,
    maintenanceQuantity: 0,
    condition: 'working',
    timestamp: 1735689600004
  },
  {
    id: 'inv-6',
    branchId: 'new_bus_stand',
    itemName: 'Cisco 24-Port Gigabit Switches & Wi-Fi 6 Routers',
    category: 'electronics',
    location: 'Server Rack',
    quantity: 6,
    availableQuantity: 6,
    maintenanceQuantity: 0,
    condition: 'working',
    timestamp: 1735689600005
  }
];

function loadFromStorage<T>(key: string, defaultVal: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      localStorage.setItem(key, JSON.stringify(defaultVal));
      return defaultVal;
    }
    return JSON.parse(raw);
  } catch (err) {
    console.error('Error loading key from storage:', key, err);
    return defaultVal;
  }
}

function saveToStorage<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
    window.dispatchEvent(new Event('educenter-db-change'));
  } catch (err) {
    console.error('Error saving to storage:', key, err);
  }
}

function normalizeUsers(rawUsers: UserProfile[]): { users: UserProfile[]; updated: boolean } {
  let updated = false;
  // Remove legacy mock staff entries
  const filtered = rawUsers.filter(u => {
    if (isLegacyRemovedStaff(u)) {
      updated = true;
      return false;
    }
    return true;
  });

  // Migrate legacy branch manager IDs/designations from 'manager' to 'branch_manager'
  const users = filtered.map(u => {
    const next = { ...u };
    if (
      next.role === 'manager' &&
      (next.id === 'usr-mgr-1' || next.id === 'usr-mgr-2' || (next.designation && next.designation.toLowerCase().includes('branch manager')))
    ) {
      next.role = 'branch_manager';
      updated = true;
    }
    if (!next.password) {
      next.password =
        next.role === 'admin'
          ? 'admin123'
          : next.role === 'branch_manager'
            ? 'branch123'
            : next.role === 'admission_officer'
              ? 'admission123'
              : `${next.role}123`;
      updated = true;
    }
    if (!next.username) {
      next.username = next.email ? next.email.split('@')[0].toLowerCase() : next.role;
      updated = true;
    }
    return next;
  });

  // Ensure all required hierarchy accounts & the 8 real staff members exist
  INITIAL_USERS.forEach(initUser => {
    const exists = users.some(
      u =>
        u.id === initUser.id ||
        (u.email && initUser.email && u.email.toLowerCase() === initUser.email.toLowerCase() && u.role === initUser.role)
    );
    if (!exists) {
      users.push({ ...initUser });
      updated = true;
    }
  });

  return { users, updated };
}

export const dbService = {
  // BRANCHES
  getBranches(): Branch[] {
    return BRANCHES;
  },

  getBranchById(id?: BranchId): Branch | undefined {
    return BRANCHES.find(b => b.id === id);
  },

  // COURSES (Filtered by Salem Branch or general)
  getCourses(branchId?: BranchId | 'all'): Course[] {
    const list = loadFromStorage<Course[]>(KEY_COURSES, INITIAL_COURSES);
    if (!branchId || branchId === 'all') {
      return list;
    }
    // Return courses specific to this branch OR courses common to all branches
    return list.filter(c => !c.branchId || c.branchId === branchId);
  },

  getCourseById(courseId: string): Course | undefined {
    return this.getCourses().find(c => c.id === courseId);
  },

  saveCourse(course: Partial<Course> & { name: string; fee: number }): Course {
    const list = loadFromStorage<Course[]>(KEY_COURSES, INITIAL_COURSES);
    const existingIdx = course.id ? list.findIndex(c => c.id === course.id) : -1;
    const isInternship = course.courseType === 'internship';
    const duration = isInternship
      ? (course.internshipDays ? `${course.internshipDays} Days` : (course.duration || '30 Days'))
      : (course.duration || '3 Months');

    const savedCourse: Course = {
      id: course.id || 'crs-' + Date.now(),
      name: course.name,
      code: course.code || (isInternship ? ('INT-' + Math.floor(100 + Math.random() * 900)) : ('CRS-' + Math.floor(100 + Math.random() * 900))),
      courseType: course.courseType || 'regular',
      duration,
      internshipDays: isInternship ? (Number(course.internshipDays) || 30) : undefined,
      fee: Number(course.fee) || 0,
      description: course.description || '',
      branchId: course.branchId
    };

    if (existingIdx >= 0) {
      list[existingIdx] = savedCourse;
    } else {
      list.unshift(savedCourse);
    }

    saveToStorage(KEY_COURSES, list);
    syncDocumentToCloud('courses', savedCourse.id, savedCourse);
    return savedCourse;
  },

  deleteCourse(courseId: string): void {
    let list = loadFromStorage<Course[]>(KEY_COURSES, INITIAL_COURSES);
    list = list.filter(c => c.id !== courseId);
    saveToStorage(KEY_COURSES, list);
  },

  // USERS
  getUsers(branchId?: BranchId | 'all'): UserProfile[] {
    const rawUsers = loadFromStorage<UserProfile[]>(KEY_USERS, INITIAL_USERS);
    const { users, updated } = normalizeUsers(rawUsers);

    if (updated) {
      saveToStorage(KEY_USERS, users);
    }
    if (branchId && branchId !== 'all') {
      return users.filter(u => u.branchId === branchId);
    }
    return users;
  },

  getUserById(id: string): UserProfile | undefined {
    return this.getUsers().find(u => u.id === id);
  },

  getAdminList(branchId?: BranchId | 'all'): UserProfile[] {
    return this.getUsers(branchId).filter(u => u.role === 'admin');
  },

  getGeneralManagerList(branchId?: BranchId | 'all'): UserProfile[] {
    return this.getUsers(branchId).filter(u => u.role === 'manager');
  },

  getBranchManagerList(branchId?: BranchId | 'all'): UserProfile[] {
    return this.getUsers(branchId).filter(u => u.role === 'branch_manager');
  },

  getAdmissionOfficerList(branchId?: BranchId | 'all'): UserProfile[] {
    return this.getUsers(branchId).filter(u => u.role === 'admission_officer');
  },

  getManagerList(branchId?: BranchId | 'all'): UserProfile[] {
    return this.getUsers(branchId).filter(u => u.role === 'manager' || u.role === 'branch_manager');
  },

  // Returns ALL staff accounts — including staff promoted to Branch Manager / Manager / Admission Officer
  // who still hold a staffId or jobRole (excludes pure Admins and GM-001 which has its own separate staff login)
  getStaffList(branchId?: BranchId | 'all'): UserProfile[] {
    return this.getUsers(branchId).filter(
      u =>
        u.role === 'staff' ||
        ((u.role === 'branch_manager' || u.role === 'admission_officer' || u.role === 'manager') &&
          (Boolean(u.jobRole) || Boolean(u.staffId)))
    );
  },

  // Returns ALL telecallers (including dual-role Trainer & Telecaller staff and promoted Branch Managers)
  getTelecallerList(branchId?: BranchId | 'all'): UserProfile[] {
    return this.getUsers(branchId).filter(
      u =>
        (u.role === 'staff' || u.role === 'branch_manager' || u.role === 'admission_officer') &&
        (u.jobRole === 'telecalling' || u.jobRole === 'both')
    );
  },

  getStudentList(branchId?: BranchId | 'all'): UserProfile[] {
    return this.getUsers(branchId).filter(u => u.role === 'student');
  },

  saveUser(user: UserProfile): void {
    const users = loadFromStorage<UserProfile[]>(KEY_USERS, INITIAL_USERS);
    // Auto attach branchName
    if (user.branchId) {
      const b = this.getBranchById(user.branchId);
      if (b) user.branchName = b.fullName;
    }
    // Auto attach password & username if missing
    if (!user.password) {
      user.password =
        user.role === 'admin'
          ? 'admin123'
          : user.role === 'branch_manager'
            ? 'branch123'
            : user.role === 'admission_officer'
              ? 'admission123'
              : `${user.role}123`;
    }
    if (!user.username) {
      user.username = (user.email ? user.email.split('@')[0] : user.role).toLowerCase();
    }
    const idx = users.findIndex(u => u.id === user.id);
    if (idx >= 0) {
      users[idx] = user;
    } else {
      users.push(user);
    }
    saveToStorage(KEY_USERS, users);
    syncDocumentToCloud('users', user.id, user);
  },

  deleteUser(userId: string): void {
    const users = loadFromStorage<UserProfile[]>(KEY_USERS, INITIAL_USERS).filter(u => u.id !== userId);
    saveToStorage(KEY_USERS, users);
    deleteDocumentFromCloud('users', userId);
  },

  // CHANGE PASSWORD (From Login / Register Tab)
  changePassword(identifier: string, newPassword: string, oldPassword?: string): { success: boolean; message: string; user?: UserProfile } {
    const users = loadFromStorage<UserProfile[]>(KEY_USERS, INITIAL_USERS);
    const cleanId = identifier.trim().toLowerCase();
    const cleanNewPass = newPassword.trim();

    if (!cleanId) {
      return { success: false, message: 'Please provide your Username, Email, or ID.' };
    }
    if (!cleanNewPass || cleanNewPass.length < 4) {
      return { success: false, message: 'New password must be at least 4 characters.' };
    }

    const idx = users.findIndex(u => {
      const emailMatch = u.email && u.email.toLowerCase() === cleanId;
      const usernameMatch = u.username && u.username.toLowerCase() === cleanId;
      const idMatch = u.id && u.id.toLowerCase() === cleanId;
      const phoneMatch = u.phone && u.phone.trim() === cleanId;
      const staffIdMatch = u.staffId && u.staffId.toLowerCase() === cleanId;
      const studentIdMatch = u.studentId && u.studentId.toLowerCase() === cleanId;
      const managerIdMatch = u.managerId && u.managerId.toLowerCase() === cleanId;
      const roleMatch = u.role === cleanId;
      return emailMatch || usernameMatch || idMatch || phoneMatch || staffIdMatch || studentIdMatch || managerIdMatch || roleMatch;
    });

    if (idx === -1) {
      return { success: false, message: `No account found matching "${identifier}". Please check your username or email.` };
    }

    const targetUser = users[idx];

    // If oldPassword provided, verify it
    if (oldPassword && oldPassword.trim()) {
      const validOld = [
        targetUser.password,
        'admin123',
        targetUser.role === 'branch_manager'
          ? 'branch123'
          : targetUser.role === 'admission_officer'
            ? 'admission123'
            : `${targetUser.role}123`
      ].filter(Boolean) as string[];
      const oldMatches = validOld.some(p => p.toLowerCase() === oldPassword.trim().toLowerCase());
      if (!oldMatches) {
        return { success: false, message: 'Current password is incorrect. Please re-enter your current password.' };
      }
    }

    // Update password
    targetUser.password = cleanNewPass;
    users[idx] = targetUser;
    saveToStorage(KEY_USERS, users);
    syncDocumentToCloud('users', targetUser.id, targetUser);

    return {
      success: true,
      message: `Password changed successfully for ${targetUser.name} (${targetUser.role.toUpperCase()})!`,
      user: targetUser
    };
  },

  // REGISTER NEW STUDENT FROM LOGIN PAGE
  registerStudent(data: {
    name: string;
    email: string;
    phone: string;
    password?: string;
    branchId: BranchId;
    courseName?: string;
    batchTiming?: string;
    standard?: string;
  }): { success: boolean; message: string; user?: UserProfile } {
    const users = loadFromStorage<UserProfile[]>(KEY_USERS, INITIAL_USERS);
    const cleanEmail = data.email.trim().toLowerCase();
    const cleanPhone = data.phone.trim();

    if (!data.name.trim()) {
      return { success: false, message: 'Please enter your full name.' };
    }
    if (!cleanEmail && !cleanPhone) {
      return { success: false, message: 'Please provide either an email or phone number.' };
    }

    // Check if duplicate email
    if (cleanEmail && users.some(u => u.email && u.email.toLowerCase() === cleanEmail)) {
      return { success: false, message: `An account with email "${cleanEmail}" already exists. Please Sign In or Change Password.` };
    }

    const branch = this.getBranchById(data.branchId);
    const defaultCourse = data.courseName || 'Artificial Intelligence & Deep Learning (AI)';
    const courseObj = this.getCourses().find(c => c.name === defaultCourse);

    const newUser: UserProfile = {
      id: 'usr-stu-' + Date.now(),
      username: (cleanEmail ? cleanEmail.split('@')[0] : 'stu' + Math.floor(100 + Math.random() * 900)).toLowerCase(),
      studentId: 'STU-' + Math.floor(1000 + Math.random() * 9000),
      name: data.name.trim(),
      email: cleanEmail || `student.${Date.now()}@cskacademy.com`,
      phone: cleanPhone,
      password: data.password?.trim() || 'student123',
      role: 'student',
      branchId: data.branchId,
      branchName: branch?.fullName || 'CSK Academy',
      courseName: defaultCourse,
      courseId: courseObj?.id,
      batchTiming: data.batchTiming || 'Morning (10:00 AM - 12:30 PM)',
      standard: data.standard || 'Student',
      totalFees: courseObj?.fee || 25000,
      paidFees: 0,
      pendingFees: courseObj?.fee || 25000,
      feeStatus: 'pending',
      createdAt: getTodayDate()
    };

    users.push(newUser);
    saveToStorage(KEY_USERS, users);
    syncDocumentToCloud('users', newUser.id, newUser);

    return {
      success: true,
      message: `Account created successfully for ${newUser.name}! Your Student ID is ${newUser.studentId}.`,
      user: newUser
    };
  },

  // STAFF ATTENDANCE (auto-purges selfies older than 12 hours on read)
  getStaffAttendance(date?: string, branchId?: BranchId | 'all', month?: string, startDate?: string, endDate?: string): StaffAttendance[] {
    const rawList = loadFromStorage<StaffAttendance[]>(KEY_STAFF_ATTENDANCE, INITIAL_STAFF_ATTENDANCE);
    const { list: purgedList, changedIds } = purgeExpiredSelfiesInList(rawList);
    if (changedIds.length > 0) {
      saveToStorage(KEY_STAFF_ATTENDANCE, purgedList);
      changedIds.forEach(id => {
        const rec = purgedList.find(r => r.id === id);
        if (rec) replaceDocumentInCloud('staff_attendance', id, rec);
      });
    }
    let list = purgedList;
    if (date) {
      list = list.filter(a => a.date === date);
    }
    if (month && month !== 'all') {
      list = list.filter(a => a.date.startsWith(month));
    }
    if (startDate || endDate) {
      list = list.filter(a => matchesDateRange(a.date, startDate, endDate));
    }
    if (branchId && branchId !== 'all') {
      list = list.filter(a => {
        if (a.branchId) return a.branchId === branchId;
        const u = this.getUserById(a.staffId);
        return u?.branchId === branchId;
      });
    }
    return list;
  },

  purgeExpiredSelfies(): number {
    const rawList = loadFromStorage<StaffAttendance[]>(KEY_STAFF_ATTENDANCE, INITIAL_STAFF_ATTENDANCE);
    const { list: purgedList, changedIds } = purgeExpiredSelfiesInList(rawList);
    if (changedIds.length > 0) {
      saveToStorage(KEY_STAFF_ATTENDANCE, purgedList);
      changedIds.forEach(id => {
        const rec = purgedList.find(r => r.id === id);
        if (rec) replaceDocumentInCloud('staff_attendance', id, rec);
      });
    }
    return changedIds.length;
  },

  deleteAttendanceSelfieAfterView(
    attendanceId: string,
    which: 'check_in' | 'check_out',
    viewerName: string
  ): StaffAttendance | null {
    const list = loadFromStorage<StaffAttendance[]>(KEY_STAFF_ATTENDANCE, INITIAL_STAFF_ATTENDANCE);
    const idx = list.findIndex(a => a.id === attendanceId);
    if (idx === -1) return null;

    const now = Date.now();
    const updated: StaffAttendance = { ...list[idx] };
    if (which === 'check_in') {
      if (!updated.checkInSelfie) return updated;
      delete updated.checkInSelfie;
      updated.checkInSelfieViewedBy = viewerName;
      updated.checkInSelfieViewedAt = now;
      updated.checkInSelfieDeletedReason = 'viewed_by_admin';
    } else {
      if (!updated.checkOutSelfie) return updated;
      delete updated.checkOutSelfie;
      updated.checkOutSelfieViewedBy = viewerName;
      updated.checkOutSelfieViewedAt = now;
      updated.checkOutSelfieDeletedReason = 'viewed_by_admin';
    }

    list[idx] = updated;
    saveToStorage(KEY_STAFF_ATTENDANCE, list);
    replaceDocumentInCloud('staff_attendance', updated.id, updated);
    return updated;
  },

  getStaffTodayAttendance(staffId: string): StaffAttendance | undefined {
    const today = getTodayDate();
    const list = this.getStaffAttendance(today);
    return list.find(a => a.staffId === staffId);
  },

  staffCheckIn(
    staffId: string,
    staffName: string,
    branchId?: BranchId,
    options?: { location?: AttendanceLocation; selfie?: string }
  ): StaffAttendance {
    const today = getTodayDate();
    const nowTime = getCurrentTime();
    const nowMs = Date.now();
    const list = loadFromStorage<StaffAttendance[]>(KEY_STAFF_ATTENDANCE, INITIAL_STAFF_ATTENDANCE);
    
    const existingIdx = list.findIndex(a => a.staffId === staffId && a.date === today);
    if (existingIdx >= 0) {
      const existing = { ...list[existingIdx] };
      let updated = false;
      if (options?.location && !existing.checkInLocation) {
        existing.checkInLocation = options.location;
        updated = true;
      }
      if (options?.selfie && !existing.checkInSelfie && !existing.checkInSelfieDeletedReason) {
        existing.checkInSelfie = options.selfie;
        existing.checkInSelfieCapturedAt = nowMs;
        updated = true;
      }
      if (updated) {
        list[existingIdx] = existing;
        saveToStorage(KEY_STAFF_ATTENDANCE, list);
        syncDocumentToCloud('staff_attendance', existing.id, existing);
      }
      return existing;
    }

    const staffUser = this.getUserById(staffId);
    const resolvedBranchId = branchId || staffUser?.branchId || 'dadagapatty';

    const newRecord: StaffAttendance = {
      id: 'stf-att-' + nowMs,
      staffId,
      staffName,
      branchId: resolvedBranchId,
      date: today,
      loginTime: nowTime,
      status: 'present',
      checkInLocation: options?.location,
      checkInSelfie: options?.selfie,
      checkInSelfieCapturedAt: options?.selfie ? nowMs : undefined,
      timestamp: nowMs
    };

    list.unshift(newRecord);
    saveToStorage(KEY_STAFF_ATTENDANCE, list);
    syncDocumentToCloud('staff_attendance', newRecord.id, newRecord);
    return newRecord;
  },

  staffCheckOut(
    staffId: string,
    options?: { location?: AttendanceLocation; selfie?: string }
  ): StaffAttendance | null {
    const today = getTodayDate();
    const nowTime = getCurrentTime();
    const nowMs = Date.now();
    const list = loadFromStorage<StaffAttendance[]>(KEY_STAFF_ATTENDANCE, INITIAL_STAFF_ATTENDANCE);
    const existing = list.find(a => a.staffId === staffId && a.date === today);
    if (!existing) return null;

    existing.logoutTime = nowTime;
    existing.totalHours = calculateShiftHours(existing.loginTime, nowTime);
    if (options?.location) existing.checkOutLocation = options.location;
    if (options?.selfie) {
      existing.checkOutSelfie = options.selfie;
      existing.checkOutSelfieCapturedAt = nowMs;
    }
    saveToStorage(KEY_STAFF_ATTENDANCE, list);
    syncDocumentToCloud('staff_attendance', existing.id, existing);
    return existing;
  },

  // STAFF & MANAGER ATTENDANCE STATS & DETAILS
  getStaffAttendanceStats(staffId: string, month?: string) {
    const list = this.getStaffAttendance(undefined, undefined, month).filter(a => a.staffId === staffId);
    const permissions = this.getStaffPermissions(staffId, month);
    const leaves = this.getLeaves(staffId, undefined, month);
    
    const totalDaysPresent = list.filter(a => a.status === 'present' || a.status === 'permission' || (a.loginTime && a.status !== 'absent')).length;
    const totalHalfDays = list.filter(a => a.status === 'half_day').length;
    const totalAbsents = list.filter(a => a.status === 'absent').length;
    
    const totalPermissionCount = permissions.length;
    const totalPermissionHours = permissions.reduce((acc, p) => acc + (Number(p.durationHours) || 0), 0);

    const totalLeavesCount = leaves.length;
    const totalLeaveDays = leaves.reduce((acc, l) => acc + (Number(l.totalDays) || 1), 0);
    
    let totalMinutesWorked = 0;
    list.forEach(item => {
      if (item.loginTime && item.logoutTime) {
        const sh = calculateShiftHours(item.loginTime, item.logoutTime);
        const match = sh.match(/(\d+)h\s*(\d+)m/);
        if (match) {
          totalMinutesWorked += parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
        } else {
          totalMinutesWorked += 8 * 60;
        }
      } else if (item.loginTime) {
        totalMinutesWorked += 8 * 60;
      }
    });

    const hours = Math.floor(totalMinutesWorked / 60);
    const mins = totalMinutesWorked % 60;
    const totalHoursFormatted = `${hours}h ${mins}m`;

    return {
      totalDaysPresent,
      totalHalfDays,
      totalAbsents,
      totalPermissionCount,
      totalPermissionHours,
      totalLeavesCount,
      totalLeaveDays,
      totalHoursFormatted,
      attendanceList: list,
      permissionsList: permissions,
      leavesList: leaves
    };
  },

  // STAFF & MANAGER PERMISSIONS
  getStaffPermissions(staffId?: string, month?: string, branchId?: BranchId | 'all', role?: EmployeeRole | 'managers_all' | 'all', startDate?: string, endDate?: string): StaffPermission[] {
    let list = loadFromStorage<StaffPermission[]>(KEY_STAFF_PERMISSIONS, INITIAL_STAFF_PERMISSIONS);
    let dirty = false;
    list = list.map(p => {
      if (p.approvedBy && p.approvedBy.includes('(Anand)')) {
        dirty = true;
        return { ...p, approvedBy: p.approvedBy.replace(/\s*\(Anand\)/gi, '').trim() };
      }
      return p;
    });
    if (dirty) {
      saveToStorage(KEY_STAFF_PERMISSIONS, list);
    }

    if (staffId && staffId !== 'all') {
      list = list.filter(p => p.staffId === staffId);
    }
    if (month && month !== 'all') {
      list = list.filter(p => p.date.startsWith(month));
    }
    if (startDate || endDate) {
      list = list.filter(p => matchesDateRange(p.date, startDate, endDate));
    }
    if (branchId && branchId !== 'all') {
      list = list.filter(p => {
        if (p.branchId) return p.branchId === branchId;
        const u = this.getUserById(p.staffId);
        return u?.branchId === branchId;
      });
    }
    if (role && role !== 'all') {
      list = list.filter(p => {
        const u = this.getUserById(p.staffId);
        const effRole = p.userRole || u?.role;
        if (role === 'managers_all') return effRole === 'manager' || effRole === 'branch_manager';
        return effRole === role;
      });
    }
    return list;
  },

  addStaffPermission(perm: Omit<StaffPermission, 'id' | 'timestamp'>): StaffPermission {
    const list = loadFromStorage<StaffPermission[]>(KEY_STAFF_PERMISSIONS, INITIAL_STAFF_PERMISSIONS);
    const user = this.getUserById(perm.staffId);
    const resolvedRole: EmployeeRole =
      perm.userRole ||
      (user?.role === 'manager'
        ? 'manager'
        : user?.role === 'branch_manager'
          ? 'branch_manager'
          : user?.role === 'admission_officer'
            ? 'admission_officer'
            : 'staff');
    const newRecord: StaffPermission = {
      ...perm,
      userRole: resolvedRole,
      id: 'perm-' + Date.now(),
      timestamp: Date.now()
    };
    list.unshift(newRecord);
    saveToStorage(KEY_STAFF_PERMISSIONS, list);
    syncDocumentToCloud('staff_permissions', newRecord.id, newRecord);

    // Link with staff attendance if record for this date exists
    const attList = loadFromStorage<StaffAttendance[]>(KEY_STAFF_ATTENDANCE, INITIAL_STAFF_ATTENDANCE);
    const existingAtt = attList.find(a => a.staffId === perm.staffId && a.date === perm.date);
    if (existingAtt) {
      existingAtt.hasPermission = true;
      existingAtt.permissionHours = perm.durationHours;
      existingAtt.permissionReason = perm.reason;
      saveToStorage(KEY_STAFF_ATTENDANCE, attList);
      syncDocumentToCloud('staff_attendance', existingAtt.id, existingAtt);
    }

    return newRecord;
  },

  updateStaffPermissionStatus(id: string, status: 'approved' | 'rejected', approvedBy?: string): StaffPermission | null {
    const list = loadFromStorage<StaffPermission[]>(KEY_STAFF_PERMISSIONS, INITIAL_STAFF_PERMISSIONS);
    const existing = list.find(p => p.id === id);
    if (!existing) return null;
    existing.status = status;
    if (approvedBy) {
      existing.approvedBy = approvedBy.replace(/\s*\(Anand\)/gi, '').trim();
    }
    saveToStorage(KEY_STAFF_PERMISSIONS, list);
    syncDocumentToCloud('staff_permissions', existing.id, existing);
    return existing;
  },

  // STAFF, BRANCH MANAGER & MANAGER LEAVES
  getLeaves(userId?: string, branchId?: BranchId | 'all', month?: string, role?: EmployeeRole | 'managers_all' | 'all', startDate?: string, endDate?: string): LeaveRequest[] {
    let list = loadFromStorage<LeaveRequest[]>(KEY_LEAVE_REQUESTS, INITIAL_LEAVE_REQUESTS);
    let dirty = false;
    list = list.map(l => {
      if (l.approvedBy && l.approvedBy.includes('(Anand)')) {
        dirty = true;
        return { ...l, approvedBy: l.approvedBy.replace(/\s*\(Anand\)/gi, '').trim() };
      }
      return l;
    });
    if (dirty) {
      saveToStorage(KEY_LEAVE_REQUESTS, list);
    }

    if (userId && userId !== 'all') {
      list = list.filter(l => l.userId === userId);
    }
    if (month && month !== 'all') {
      list = list.filter(l => l.startDate.startsWith(month) || l.endDate.startsWith(month));
    }
    if (startDate || endDate) {
      list = list.filter(l => {
        if (startDate && l.endDate < startDate) return false;
        if (endDate && l.startDate > endDate) return false;
        return true;
      });
    }
    if (branchId && branchId !== 'all') {
      list = list.filter(l => {
        if (l.branchId) return l.branchId === branchId;
        const u = this.getUserById(l.userId);
        return u?.branchId === branchId;
      });
    }
    if (role && role !== 'all') {
      list = list.filter(l => {
        if (role === 'managers_all') return l.userRole === 'manager' || l.userRole === 'branch_manager';
        return l.userRole === role;
      });
    }
    return list;
  },

  addLeave(leave: Omit<LeaveRequest, 'id' | 'timestamp' | 'appliedOn'>): LeaveRequest {
    const list = loadFromStorage<LeaveRequest[]>(KEY_LEAVE_REQUESTS, INITIAL_LEAVE_REQUESTS);
    const user = this.getUserById(leave.userId);
    const resolvedRole: EmployeeRole =
      leave.userRole ||
      (user?.role === 'manager'
        ? 'manager'
        : user?.role === 'branch_manager'
          ? 'branch_manager'
          : user?.role === 'admission_officer'
            ? 'admission_officer'
            : 'staff');
    const newRecord: LeaveRequest = {
      ...leave,
      userRole: resolvedRole,
      id: 'leave-' + Date.now(),
      appliedOn: getTodayDate(),
      timestamp: Date.now()
    };
    list.unshift(newRecord);
    saveToStorage(KEY_LEAVE_REQUESTS, list);
    syncDocumentToCloud('leave_requests', newRecord.id, newRecord);
    return newRecord;
  },

  updateLeaveStatus(id: string, status: 'approved' | 'rejected', approvedBy?: string): LeaveRequest | null {
    const list = loadFromStorage<LeaveRequest[]>(KEY_LEAVE_REQUESTS, INITIAL_LEAVE_REQUESTS);
    const existing = list.find(l => l.id === id);
    if (!existing) return null;
    existing.status = status;
    if (approvedBy) {
      existing.approvedBy = approvedBy.replace(/\s*\(Anand\)/gi, '').trim();
    }
    saveToStorage(KEY_LEAVE_REQUESTS, list);
    syncDocumentToCloud('leave_requests', existing.id, existing);
    return existing;
  },

  // DAILY WORK REPORTS (Staff)
  getWorkReports(date?: string, staffId?: string, branchId?: BranchId | 'all', month?: string, startDate?: string, endDate?: string): DailyWorkReport[] {
    let list = loadFromStorage<DailyWorkReport[]>(KEY_WORK_REPORTS, INITIAL_WORK_REPORTS);
    if (date) {
      list = list.filter(r => r.date === date);
    }
    if (month && month !== 'all') {
      list = list.filter(r => r.date.startsWith(month));
    }
    if (startDate || endDate) {
      list = list.filter(r => matchesDateRange(r.date, startDate, endDate));
    }
    if (staffId && staffId !== 'all') {
      list = list.filter(r => r.staffId === staffId);
    }
    if (branchId && branchId !== 'all') {
      list = list.filter(r => r.branchId === branchId);
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  },

  saveWorkReport(report: Omit<DailyWorkReport, 'id' | 'timestamp'> & { id?: string }): DailyWorkReport {
    const list = loadFromStorage<DailyWorkReport[]>(KEY_WORK_REPORTS, INITIAL_WORK_REPORTS);
    // Find existing report by id OR by (staffId + date) so same-day updates merge seamlessly
    const existingIdx = report.id
      ? list.findIndex(r => r.id === report.id)
      : list.findIndex(r => r.staffId === report.staffId && r.date === report.date);

    const reportId = existingIdx >= 0 ? list[existingIdx].id : (report.id || 'rep-' + Date.now());

    const finalReport: DailyWorkReport = {
      ...report,
      id: reportId,
      timestamp: Date.now()
    };

    if (existingIdx >= 0) {
      list[existingIdx] = finalReport;
    } else {
      list.unshift(finalReport);
    }

    saveToStorage(KEY_WORK_REPORTS, list);
    syncDocumentToCloud('work_reports', finalReport.id, finalReport);
    return finalReport;
  },

  // Verify or adjust telecaller report call counts & total duration (Admin & Admission Officer only)
  verifyTelecallerReportCalls(
    reportId: string,
    payload: {
      verifiedCalls: number;
      verifiedDurationSeconds: number;
      outgoingCalls?: number;
      incomingCalls?: number;
      missedCalls?: number;
      callLogEntries?: CallLogEntry[];
      verifiedBy: string;
    }
  ): DailyWorkReport | null {
    const list = loadFromStorage<DailyWorkReport[]>(KEY_WORK_REPORTS, INITIAL_WORK_REPORTS);
    const idx = list.findIndex(r => r.id === reportId);
    if (idx === -1) return null;

    const existing = list[idx];
    const currentTele = existing.telecalling || {
      todayCalls: 0,
      todayFollowUp: 0,
      todayEnquiry: 0,
      todayAdmission: 0
    };

    const updated: DailyWorkReport = {
      ...existing,
      telecalling: {
        ...currentTele,
        verifiedCalls: Math.max(0, Math.round(payload.verifiedCalls)),
        verifiedDurationSeconds: Math.max(0, Math.round(payload.verifiedDurationSeconds)),
        outgoingCalls: payload.outgoingCalls !== undefined ? Math.max(0, Math.round(payload.outgoingCalls)) : currentTele.outgoingCalls,
        incomingCalls: payload.incomingCalls !== undefined ? Math.max(0, Math.round(payload.incomingCalls)) : currentTele.incomingCalls,
        missedCalls: payload.missedCalls !== undefined ? Math.max(0, Math.round(payload.missedCalls)) : currentTele.missedCalls,
        callLogEntries: payload.callLogEntries ?? currentTele.callLogEntries,
        verifiedBy: payload.verifiedBy,
        verifiedAt: Date.now()
      }
    };

    list[idx] = updated;
    saveToStorage(KEY_WORK_REPORTS, list);
    syncDocumentToCloud('work_reports', updated.id, updated);
    return updated;
  },

  // Returns telecaller reports whose screenshots are due for End-of-Day auto-scan & deletion:
  // - Any report from a previous date (report.date < today), OR
  // - Today's report when local hour >= eodHour (default 20 = 8:00 PM), OR
  // - All reports with screenshots when forceAll === true
  getReportsPendingEndOfDayScan(now: Date = new Date(), eodHour = 20, forceAll = false): DailyWorkReport[] {
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const isPastEodToday = now.getHours() >= eodHour;
    const list = loadFromStorage<DailyWorkReport[]>(KEY_WORK_REPORTS, INITIAL_WORK_REPORTS);
    return list.filter(r => {
      const screenshots = r.telecalling?.callScreenshots;
      if (!screenshots || screenshots.length === 0) return false;
      if (forceAll) return true;
      if (r.date < today) return true;
      if (r.date === today && isPastEodToday) return true;
      return false;
    });
  },

  // Saves end-of-day OCR calculated totals AND permanently purges screenshot images from localStorage & Firestore
  finalizeEndOfDayScreenshotScan(
    reportId: string,
    payload: {
      scannedCalls: number;
      scannedDurationSeconds: number;
      outgoingCalls?: number;
      incomingCalls?: number;
      missedCalls?: number;
      callLogEntries?: CallLogEntry[];
    }
  ): DailyWorkReport | null {
    const list = loadFromStorage<DailyWorkReport[]>(KEY_WORK_REPORTS, INITIAL_WORK_REPORTS);
    const idx = list.findIndex(r => r.id === reportId);
    if (idx === -1) return null;

    const existing = list[idx];
    const currentTele = existing.telecalling || {
      todayCalls: 0,
      todayFollowUp: 0,
      todayEnquiry: 0,
      todayAdmission: 0
    };
    const deletedCount = currentTele.callScreenshots?.length || 0;
    const alreadyManuallyVerified =
      currentTele.verifiedBy &&
      currentTele.verifiedBy !== 'Auto-Scan (End of Day)' &&
      (currentTele.verifiedCalls !== undefined || currentTele.verifiedDurationSeconds !== undefined);

    const nextTele = { ...currentTele };
    // Preserve manual Admin/Admission Officer verification if already completed; otherwise save OCR totals
    if (!alreadyManuallyVerified) {
      // Never zero out a valid report if OCR could not read any rows
      nextTele.verifiedCalls = payload.scannedCalls > 0 ? Math.round(payload.scannedCalls) : (currentTele.todayCalls || 0);
      nextTele.verifiedDurationSeconds = Math.max(0, Math.round(payload.scannedDurationSeconds));
      if (payload.outgoingCalls !== undefined && payload.outgoingCalls > 0) nextTele.outgoingCalls = payload.outgoingCalls;
      if (payload.incomingCalls !== undefined && payload.incomingCalls > 0) nextTele.incomingCalls = payload.incomingCalls;
      if (payload.missedCalls !== undefined && payload.missedCalls > 0) nextTele.missedCalls = payload.missedCalls;
      if (payload.callLogEntries && payload.callLogEntries.length > 0) nextTele.callLogEntries = payload.callLogEntries;
      nextTele.verifiedBy = 'Auto-Scan (End of Day)';
      nextTele.verifiedAt = Date.now();
    }

    // Permanently delete screenshot images
    delete nextTele.callScreenshots;
    delete nextTele.callScreenshotsUploadedAt;
    nextTele.callScreenshotsDeletedReason = 'auto_eod_scanned';
    nextTele.callScreenshotsAutoDeletedAt = Date.now();
    nextTele.callScreenshotsDeletedCount = (currentTele.callScreenshotsDeletedCount || 0) + deletedCount;

    const updated: DailyWorkReport = {
      ...existing,
      telecalling: nextTele
    };

    list[idx] = updated;
    saveToStorage(KEY_WORK_REPORTS, list);
    // Use merge: false so the screenshot data is completely removed in Firestore cloud too
    replaceDocumentInCloud('work_reports', updated.id, updated);
    return updated;
  },

  // Per-telecaller total calls & call duration aggregation (for Admin & Admission Officer)
  getTelecallerCallSummary(
    branchId?: BranchId | 'all',
    date?: string,
    month?: string,
    startDate?: string,
    endDate?: string
  ): TelecallerCallSummaryResult {
    const telecallers = this.getTelecallerList(branchId);
    const telecallerIds = new Set(telecallers.map(t => t.id));
    const reports = this.getWorkReports(
      date || undefined,
      undefined,
      branchId,
      month && month !== 'all' ? month : undefined,
      startDate,
      endDate
    ).filter(r => r.telecalling && (telecallerIds.has(r.staffId) || r.reportType === 'telecalling' || r.reportType === 'both'));

    const rowMap = new Map<string, TelecallerCallSummaryRow>();

    // Seed row for every telecaller in scope so even 0-call telecallers are visible
    telecallers.forEach(tc => {
      const br = BRANCHES.find(b => b.id === tc.branchId);
      rowMap.set(tc.id, {
        staffId: tc.id,
        staffName: tc.name,
        staffCode: tc.staffId || tc.id,
        phone: tc.phone || '',
        branchId: tc.branchId,
        branchLocation: br?.location || 'Salem',
        reportsCount: 0,
        totalCalls: 0,
        reportedCalls: 0,
        totalDurationSeconds: 0,
        reportedDurationSeconds: 0,
        avgDurationSeconds: 0,
        outgoingCalls: 0,
        incomingCalls: 0,
        missedCalls: 0,
        totalFollowUps: 0,
        totalEnquiries: 0,
        totalAdmissions: 0,
        conversionRate: '0.0',
        screenshotsCount: 0,
        verifiedReportsCount: 0
      });
    });

    reports.forEach(r => {
      const tc = r.telecalling!;
      let row = rowMap.get(r.staffId);
      if (!row) {
        const u = this.getUserById(r.staffId);
        const br = BRANCHES.find(b => b.id === (r.branchId || u?.branchId));
        row = {
          staffId: r.staffId,
          staffName: r.staffName,
          staffCode: u?.staffId || r.staffId,
          phone: u?.phone || '',
          branchId: r.branchId || u?.branchId,
          branchLocation: br?.location || 'Salem',
          reportsCount: 0,
          totalCalls: 0,
          reportedCalls: 0,
          totalDurationSeconds: 0,
          reportedDurationSeconds: 0,
          avgDurationSeconds: 0,
          outgoingCalls: 0,
          incomingCalls: 0,
          missedCalls: 0,
          totalFollowUps: 0,
          totalEnquiries: 0,
          totalAdmissions: 0,
          conversionRate: '0.0',
          screenshotsCount: 0,
          verifiedReportsCount: 0
        };
        rowMap.set(r.staffId, row);
      }

      const effectiveCalls = tc.verifiedCalls !== undefined ? tc.verifiedCalls : (tc.todayCalls || 0);
      const effectiveDuration = tc.verifiedDurationSeconds !== undefined
        ? tc.verifiedDurationSeconds
        : (tc.totalCallDurationSeconds || 0);

      row.reportsCount += 1;
      row.totalCalls += effectiveCalls;
      row.reportedCalls += tc.todayCalls || 0;
      row.totalDurationSeconds += effectiveDuration;
      row.reportedDurationSeconds += tc.totalCallDurationSeconds || 0;
      row.outgoingCalls += tc.outgoingCalls || 0;
      row.incomingCalls += tc.incomingCalls || 0;
      row.missedCalls += tc.missedCalls || 0;
      row.totalFollowUps += tc.todayFollowUp || 0;
      row.totalEnquiries += tc.todayEnquiry || 0;
      row.totalAdmissions += tc.todayAdmission || 0;
      row.screenshotsCount += tc.callScreenshots?.length || 0;
      if (tc.verifiedCalls !== undefined || tc.verifiedDurationSeconds !== undefined) {
        row.verifiedReportsCount += 1;
      }
    });

    const rows = Array.from(rowMap.values()).map(row => ({
      ...row,
      avgDurationSeconds: row.totalCalls > 0 ? Math.round(row.totalDurationSeconds / row.totalCalls) : 0,
      conversionRate: row.totalEnquiries > 0 ? ((row.totalAdmissions / row.totalEnquiries) * 100).toFixed(1) : '0.0'
    }));

    // Sort highest total calls then highest duration
    rows.sort((a, b) => (b.totalCalls - a.totalCalls) || (b.totalDurationSeconds - a.totalDurationSeconds));

    const totalCalls = rows.reduce((s, r) => s + r.totalCalls, 0);
    const totalDurationSeconds = rows.reduce((s, r) => s + r.totalDurationSeconds, 0);
    const totalEnquiries = rows.reduce((s, r) => s + r.totalEnquiries, 0);
    const totalAdmissions = rows.reduce((s, r) => s + r.totalAdmissions, 0);

    return {
      rows,
      grandTotals: {
        telecallerCount: rows.length,
        reportsCount: rows.reduce((s, r) => s + r.reportsCount, 0),
        totalCalls,
        totalDurationSeconds,
        avgDurationSeconds: totalCalls > 0 ? Math.round(totalDurationSeconds / totalCalls) : 0,
        outgoingCalls: rows.reduce((s, r) => s + r.outgoingCalls, 0),
        incomingCalls: rows.reduce((s, r) => s + r.incomingCalls, 0),
        missedCalls: rows.reduce((s, r) => s + r.missedCalls, 0),
        totalFollowUps: rows.reduce((s, r) => s + r.totalFollowUps, 0),
        totalEnquiries,
        totalAdmissions,
        conversionRate: totalEnquiries > 0 ? ((totalAdmissions / totalEnquiries) * 100).toFixed(1) : '0.0',
        screenshotsCount: rows.reduce((s, r) => s + r.screenshotsCount, 0),
        verifiedReportsCount: rows.reduce((s, r) => s + r.verifiedReportsCount, 0)
      }
    };
  },

  // Best Employee Ranking based on Total Calls, Total Enquiries, and Admissions Provided
  // Score formula: (Admissions × 10) + (Enquiries × 3) + (Calls × 0.1)
  getBestEmployeeRanking(
    branchId?: BranchId | 'all',
    month?: string,
    startDate?: string,
    endDate?: string
  ): BestEmployeeRankingResult {
    const reports = this.getWorkReports(
      undefined,
      undefined,
      branchId,
      month && month !== 'all' ? month : undefined,
      startDate,
      endDate
    ).filter(r => Boolean(r.telecalling));

    const map = new Map<string, Omit<BestEmployeeRow, 'rank' | 'score' | 'conversionRate'>>();

    // Include telecallers in scope even with 0 reports so Admin sees full comparison
    this.getTelecallerList(branchId).forEach(u => {
      const br = BRANCHES.find(b => b.id === u.branchId);
      map.set(u.id, {
        staffId: u.id,
        staffName: u.name,
        staffCode: u.staffId || u.managerId || u.id,
        roleLabel: u.role === 'branch_manager' ? `${u.designation || 'Branch Manager'}` : (u.designation || getRoleLabel(u.role)),
        branchId: u.branchId,
        branchLocation: br?.location || 'Salem',
        reportsCount: 0,
        totalCalls: 0,
        totalEnquiries: 0,
        totalAdmissions: 0,
        totalFollowUps: 0,
        totalDurationSeconds: 0
      });
    });

    reports.forEach(r => {
      const tc = r.telecalling!;
      let entry = map.get(r.staffId);
      if (!entry) {
        const u = this.getUserById(r.staffId);
        const br = BRANCHES.find(b => b.id === (r.branchId || u?.branchId));
        entry = {
          staffId: r.staffId,
          staffName: r.staffName,
          staffCode: u?.staffId || u?.managerId || r.staffId,
          roleLabel: u ? (u.designation || getRoleLabel(u.role)) : 'Staff',
          branchId: r.branchId || u?.branchId,
          branchLocation: br?.location || 'Salem',
          reportsCount: 0,
          totalCalls: 0,
          totalEnquiries: 0,
          totalAdmissions: 0,
          totalFollowUps: 0,
          totalDurationSeconds: 0
        };
        map.set(r.staffId, entry);
      }
      const effCalls = tc.verifiedCalls !== undefined ? tc.verifiedCalls : (tc.todayCalls || 0);
      const effDur = tc.verifiedDurationSeconds !== undefined ? tc.verifiedDurationSeconds : (tc.totalCallDurationSeconds || 0);
      entry.reportsCount += 1;
      entry.totalCalls += effCalls;
      entry.totalEnquiries += tc.todayEnquiry || 0;
      entry.totalAdmissions += tc.todayAdmission || 0;
      entry.totalFollowUps += tc.todayFollowUp || 0;
      entry.totalDurationSeconds += effDur;
    });

    const scored = Array.from(map.values())
      .map(row => {
        const score = Number(((row.totalAdmissions * 10) + (row.totalEnquiries * 3) + (row.totalCalls * 0.1)).toFixed(1));
        const conversionRate = row.totalEnquiries > 0 ? ((row.totalAdmissions / row.totalEnquiries) * 100).toFixed(1) : '0.0';
        return { ...row, score, conversionRate, rank: 0 };
      })
      .sort((a, b) =>
        (b.score - a.score) ||
        (b.totalAdmissions - a.totalAdmissions) ||
        (b.totalEnquiries - a.totalEnquiries) ||
        (b.totalCalls - a.totalCalls)
      )
      .map((row, idx) => ({ ...row, rank: idx + 1 }));

    const active = scored.filter(r => r.totalCalls > 0 || r.totalEnquiries > 0 || r.totalAdmissions > 0);
    const topBy = (fn: (r: BestEmployeeRow) => number): BestEmployeeRow | null => {
      if (active.length === 0) return null;
      const sorted = [...active].sort((a, b) => fn(b) - fn(a));
      return fn(sorted[0]) > 0 ? sorted[0] : null;
    };

    return {
      ranking: scored,
      bestOverall: active.length > 0 ? active[0] : null,
      topCalls: topBy(r => r.totalCalls),
      topEnquiries: topBy(r => r.totalEnquiries),
      topAdmissions: topBy(r => r.totalAdmissions)
    };
  },

  // MANAGER DAILY WORK REPORTS
  getManagerDailyReports(date?: string, managerId?: string, branchId?: BranchId | 'all', month?: string, startDate?: string, endDate?: string): ManagerDailyReport[] {
    let list = loadFromStorage<ManagerDailyReport[]>(KEY_MANAGER_REPORTS, INITIAL_MANAGER_REPORTS);
    if (date) {
      list = list.filter(r => r.date === date);
    }
    if (month && month !== 'all') {
      list = list.filter(r => r.date.startsWith(month));
    }
    if (startDate || endDate) {
      list = list.filter(r => matchesDateRange(r.date, startDate, endDate));
    }
    if (managerId && managerId !== 'all') {
      list = list.filter(r => r.managerId === managerId);
    }
    if (branchId && branchId !== 'all') {
      list = list.filter(r => r.branchId === branchId);
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  },

  saveManagerDailyReport(report: Omit<ManagerDailyReport, 'id' | 'timestamp'> & { id?: string }): ManagerDailyReport {
    const list = loadFromStorage<ManagerDailyReport[]>(KEY_MANAGER_REPORTS, INITIAL_MANAGER_REPORTS);
    // Find existing report by id OR by (managerId + date)
    const existingIdx = report.id
      ? list.findIndex(r => r.id === report.id)
      : list.findIndex(r => r.managerId === report.managerId && r.date === report.date);

    const reportId = existingIdx >= 0 ? list[existingIdx].id : (report.id || 'mgr-rep-' + Date.now());

    const finalReport: ManagerDailyReport = {
      ...report,
      id: reportId,
      timestamp: Date.now()
    };

    if (existingIdx >= 0) {
      list[existingIdx] = finalReport;
    } else {
      list.unshift(finalReport);
    }

    saveToStorage(KEY_MANAGER_REPORTS, list);
    syncDocumentToCloud('manager_reports', finalReport.id, finalReport);
    return finalReport;
  },

  deleteManagerDailyReport(id: string): void {
    const list = loadFromStorage<ManagerDailyReport[]>(KEY_MANAGER_REPORTS, INITIAL_MANAGER_REPORTS).filter(r => r.id !== id);
    saveToStorage(KEY_MANAGER_REPORTS, list);
  },

  // STUDENT ATTENDANCE
  getStudentAttendance(studentId?: string, date?: string, branchId?: BranchId | 'all', month?: string, startDate?: string, endDate?: string): StudentAttendance[] {
    let list = loadFromStorage<StudentAttendance[]>(KEY_STUDENT_ATTENDANCE, INITIAL_STUDENT_ATTENDANCE);
    if (studentId) {
      list = list.filter(a => a.studentId === studentId);
    }
    if (date) {
      list = list.filter(a => a.date === date);
    }
    if (month && month !== 'all') {
      list = list.filter(a => a.date.startsWith(month));
    }
    if (startDate || endDate) {
      list = list.filter(a => matchesDateRange(a.date, startDate, endDate));
    }
    if (branchId && branchId !== 'all') {
      list = list.filter(a => a.branchId === branchId);
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  },

  markStudentAttendance(record: {
    studentId: string;
    studentName: string;
    branchId?: BranchId;
    courseName: string;
    date: string;
    inTime: string;
    outTime: string;
    topicCovered: string;
    present: boolean;
    remarks?: string;
  }): StudentAttendance {
    const list = loadFromStorage<StudentAttendance[]>(KEY_STUDENT_ATTENDANCE, INITIAL_STUDENT_ATTENDANCE);
    
    const existingIdx = list.findIndex(a => a.studentId === record.studentId && a.date === record.date);
    
    const newRecord: StudentAttendance = {
      ...record,
      id: existingIdx >= 0 ? list[existingIdx].id : 'stu-att-' + Date.now(),
      timestamp: Date.now()
    };

    if (existingIdx >= 0) {
      list[existingIdx] = newRecord;
    } else {
      list.unshift(newRecord);
    }

    saveToStorage(KEY_STUDENT_ATTENDANCE, list);
    syncDocumentToCloud('student_attendance', newRecord.id, newRecord);
    return newRecord;
  },

  // UPDATE STUDENT FEES
  updateStudentFees(
    studentId: string, 
    paidAmountToAdd: number,
    details?: {
      paymentMode?: PaymentMode;
      collectedBy?: string;
      notes?: string;
    }
  ): UserProfile | null {
    const users = loadFromStorage<UserProfile[]>(KEY_USERS, INITIAL_USERS);
    const student = users.find(u => u.id === studentId);
    if (!student) return null;

    const total = student.totalFees || 0;
    const currentPaid = student.paidFees || 0;
    const newPaid = Math.min(total, currentPaid + paidAmountToAdd);
    const newPending = Math.max(0, total - newPaid);

    const paymentMode = details?.paymentMode || 'cash';
    const collectedBy = details?.collectedBy || 'Staff / Manager';

    student.paidFees = newPaid;
    student.pendingFees = newPending;
    student.feeStatus = newPending === 0 ? 'paid' : (newPaid > 0 ? 'partial' : 'pending');
    student.lastPaymentMode = paymentMode;
    student.lastPaymentCollectedBy = collectedBy;

    const paymentRecord: FeePaymentRecord = {
      id: 'pay-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      amount: paidAmountToAdd,
      paymentMode,
      collectedBy,
      date: getTodayDate(),
      time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
      notes: details?.notes || '',
      timestamp: Date.now()
    };

    student.paymentHistory = [paymentRecord, ...(student.paymentHistory || [])];

    saveToStorage(KEY_USERS, users);
    syncDocumentToCloud('users', student.id, student);
    return student;
  },

  // CALCULATE OVERALL CENTER STATS (Branch-wise & Month-wise supported)
  getStats(branchId?: BranchId | 'all', month?: string): CenterStats {
    const staffList = this.getStaffList(branchId);
    const studentList = this.getStudentList(branchId);
    const today = getTodayDate();
    const todayStaffAtt = this.getStaffAttendance(month ? undefined : today, branchId, month).filter(a => a.status === 'present');
    const todayStudentAtt = this.getStudentAttendance(undefined, month ? undefined : today, branchId, month).filter(a => a.present);
    const reports = this.getWorkReports(month ? undefined : today, undefined, branchId, month);

    let totalPending = 0;
    let totalCollected = 0;
    studentList.forEach(s => {
      totalPending += (s.pendingFees || 0);
      totalCollected += (s.paidFees || 0);
    });

    let calls = 0;
    let followUp = 0;
    let enquiry = 0;
    let admission = 0;

    reports.forEach(r => {
      if (r.telecalling) {
        calls += r.telecalling.verifiedCalls !== undefined ? r.telecalling.verifiedCalls : (r.telecalling.todayCalls || 0);
        followUp += r.telecalling.todayFollowUp || 0;
        enquiry += r.telecalling.todayEnquiry || 0;
        admission += r.telecalling.todayAdmission || 0;
      }
    });

    return {
      totalStaff: staffList.length,
      totalStudents: studentList.length,
      todayPresentStaff: todayStaffAtt.length,
      todayPresentStudents: todayStudentAtt.length,
      totalPendingFees: totalPending,
      totalCollectedFees: totalCollected,
      todayTotalCalls: calls,
      todayTotalFollowUps: followUp,
      todayTotalEnquiries: enquiry,
      todayTotalAdmissions: admission
    };
  },

  // FETCH AND MERGE ALL CLOUD DATA
  async syncWithCloud(): Promise<boolean> {
    try {
      const cloudUsers = await fetchCollectionFromCloud('users');
      if (cloudUsers && cloudUsers.length > 0) {
        // Remove legacy mock staff documents from Firestore & merge the 8 real staff + hierarchy users
        const legacyDocs = (cloudUsers as UserProfile[]).filter(u => isLegacyRemovedStaff(u));
        for (const oldDoc of legacyDocs) {
          deleteDocumentFromCloud('users', oldDoc.id);
        }
        const { users: normalized, updated } = normalizeUsers(cloudUsers as UserProfile[]);
        saveToStorage(KEY_USERS, normalized);
        if (updated) {
          for (const u of normalized) {
            if (INITIAL_USERS.some(init => init.id === u.id) || u.role === 'branch_manager' || u.role === 'manager') {
              syncDocumentToCloud('users', u.id, u);
            }
          }
        }
      } else {
        // First-time cloud setup: Seed users up to Firestore so all phones get them
        const localUsers = this.getUsers();
        for (const u of localUsers) {
          syncDocumentToCloud('users', u.id, u);
        }
      }
      const cloudStaffAtt = await fetchCollectionFromCloud('staff_attendance');
      if (cloudStaffAtt !== null) {
        const localAtt = loadFromStorage<StaffAttendance[]>(KEY_STAFF_ATTENDANCE, INITIAL_STAFF_ATTENDANCE);
        const merged = cloudStaffAtt.length > 0
          ? mergeAttendanceRecords(localAtt, cloudStaffAtt as StaffAttendance[])
          : [];
        const { list: purged, changedIds } = purgeExpiredSelfiesInList(merged);
        saveToStorage(KEY_STAFF_ATTENDANCE, purged);
        changedIds.forEach(id => {
          const rec = purged.find(r => r.id === id);
          if (rec) replaceDocumentInCloud('staff_attendance', id, rec);
        });
      }
      const cloudStaffPerms = await fetchCollectionFromCloud('staff_permissions');
      if (cloudStaffPerms !== null) {
        saveToStorage(KEY_STAFF_PERMISSIONS, cloudStaffPerms);
      }
      const cloudLeaves = await fetchCollectionFromCloud('leave_requests');
      if (cloudLeaves !== null) {
        saveToStorage(KEY_LEAVE_REQUESTS, cloudLeaves);
      }
      const cloudStudentAtt = await fetchCollectionFromCloud('student_attendance');
      if (cloudStudentAtt !== null) {
        saveToStorage(KEY_STUDENT_ATTENDANCE, cloudStudentAtt);
      }
      const cloudReports = await fetchCollectionFromCloud('work_reports');
      if (cloudReports !== null) {
        const localReports = loadFromStorage<DailyWorkReport[]>(KEY_WORK_REPORTS, INITIAL_WORK_REPORTS);
        const merged = cloudReports.length > 0
          ? mergeWorkReports(localReports, cloudReports as DailyWorkReport[])
          : [];
        saveToStorage(KEY_WORK_REPORTS, merged);
      }
      const cloudManagerReports = await fetchCollectionFromCloud('manager_reports');
      if (cloudManagerReports !== null) {
        saveToStorage(KEY_MANAGER_REPORTS, cloudManagerReports);
      }
      const cloudCourses = await fetchCollectionFromCloud('courses');
      if (cloudCourses && cloudCourses.length > 0) {
        // Safely merge any newly added default courses (by id) without overwriting existing edited courses
        const mergedCourses = [...(cloudCourses as Course[])];
        const existingIds = new Set(mergedCourses.map(c => c.id));
        for (const seedCourse of INITIAL_COURSES) {
          if (!existingIds.has(seedCourse.id)) {
            mergedCourses.push(seedCourse);
            syncDocumentToCloud('courses', seedCourse.id, seedCourse);
          }
        }
        saveToStorage(KEY_COURSES, mergedCourses);
      } else {
        const localCourses = this.getCourses();
        for (const c of localCourses) {
          syncDocumentToCloud('courses', c.id, c);
        }
      }
      const cloudNotices = await fetchCollectionFromCloud('campus_notices');
      if (cloudNotices !== null) {
        saveToStorage(KEY_NOTICES, cloudNotices);
      }
      const cloudLmsDocs = await fetchCollectionFromCloud('lms_documents');
      if (cloudLmsDocs !== null) {
        const metaOnly = (cloudLmsDocs as LmsDocument[]).map(d => {
          if (d.pdfData) {
            savePdfToCache(d.id, d.pdfData).catch(() => {});
          }
          return stripPdfPayload(d);
        });
        saveToStorage(KEY_LMS_DOCUMENTS, metaOnly);
      }
      await fetchLmsDriveConfigFromCloud().catch(() => {});
      const cloudInventory = await fetchCollectionFromCloud('inventory');
      if (cloudInventory && cloudInventory.length > 0) {
        saveToStorage(KEY_INVENTORY, cloudInventory);
      } else if (cloudInventory !== null) {
        // Seed initial inventory records once if cloud collection is empty
        const localInv = this.getInventory();
        for (const item of localInv) {
          syncDocumentToCloud('inventory', item.id, item);
        }
      }
      window.dispatchEvent(new Event('educenter-db-change'));
      return true;
    } catch {
      return false;
    }
  },

  // ==========================================
  // 1. CRM LEADS & ADMISSION FOLLOW-UP
  // ==========================================
  getLeads(branchId?: BranchId | 'all', status?: LeadStatus | 'all', search?: string, priority?: LeadPriority | 'all'): Lead[] {
    let list = loadFromStorage<Lead[]>(KEY_LEADS, INITIAL_LEADS);
    if (branchId && branchId !== 'all') {
      list = list.filter(l => l.branchId === branchId);
    }
    if (status && status !== 'all') {
      list = list.filter(l => l.status === status);
    }
    if (priority && priority !== 'all') {
      list = list.filter(l => l.priority === priority);
    }
    if (search && search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(l => 
        l.name.toLowerCase().includes(q) || 
        l.phone.includes(q) || 
        (l.courseName && l.courseName.toLowerCase().includes(q))
      );
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  },

  getLeadById(id: string): Lead | undefined {
    return this.getLeads().find(l => l.id === id);
  },

  addLead(lead: Omit<Lead, 'id' | 'createdAt' | 'updatedAt' | 'timestamp' | 'followUps'>): Lead {
    const list = loadFromStorage<Lead[]>(KEY_LEADS, INITIAL_LEADS);
    const today = getTodayDate();
    const newLead: Lead = {
      ...lead,
      id: `lead-${Date.now()}`,
      followUps: [],
      createdAt: today,
      updatedAt: today,
      timestamp: Date.now()
    };
    list.unshift(newLead);
    saveToStorage(KEY_LEADS, list);
    syncDocumentToCloud('crm_leads', newLead.id, newLead);
    return newLead;
  },

  updateLead(id: string, updates: Partial<Lead>): Lead | null {
    const list = loadFromStorage<Lead[]>(KEY_LEADS, INITIAL_LEADS);
    const idx = list.findIndex(l => l.id === id);
    if (idx === -1) return null;
    list[idx] = {
      ...list[idx],
      ...updates,
      updatedAt: getTodayDate()
    };
    saveToStorage(KEY_LEADS, list);
    syncDocumentToCloud('crm_leads', list[idx].id, list[idx]);
    return list[idx];
  },

  deleteLead(id: string): boolean {
    let list = loadFromStorage<Lead[]>(KEY_LEADS, INITIAL_LEADS);
    const initialLen = list.length;
    list = list.filter(l => l.id !== id);
    if (list.length !== initialLen) {
      saveToStorage(KEY_LEADS, list);
      return true;
    }
    return false;
  },

  addLeadFollowUp(leadId: string, followUp: Omit<LeadFollowUpRecord, 'id' | 'timestamp'>, nextDate?: string, nextTime?: string, newStatus?: LeadStatus): Lead | null {
    const list = loadFromStorage<Lead[]>(KEY_LEADS, INITIAL_LEADS);
    const lead = list.find(l => l.id === leadId);
    if (!lead) return null;
    const newFup: LeadFollowUpRecord = {
      ...followUp,
      id: `fup-${Date.now()}`,
      timestamp: Date.now()
    };
    if (!lead.followUps) lead.followUps = [];
    lead.followUps.unshift(newFup);
    if (nextDate) lead.nextFollowUpDate = nextDate;
    if (nextTime) lead.nextFollowUpTime = nextTime;
    if (newStatus) lead.status = newStatus;
    lead.updatedAt = getTodayDate();

    saveToStorage(KEY_LEADS, list);
    syncDocumentToCloud('crm_leads', lead.id, lead);
    return lead;
  },

  getTodayFollowUps(branchId?: BranchId | 'all'): Lead[] {
    const today = getTodayDate();
    let leads = this.getLeads(branchId);
    return leads.filter(l => l.status !== 'enrolled' && l.status !== 'lost' && l.nextFollowUpDate === today);
  },

  getOverdueFollowUps(branchId?: BranchId | 'all'): Lead[] {
    const today = getTodayDate();
    let leads = this.getLeads(branchId);
    return leads.filter(l => l.status !== 'enrolled' && l.status !== 'lost' && l.nextFollowUpDate && l.nextFollowUpDate < today);
  },

  convertLeadToStudent(leadId: string, studentData: { 
    courseId: string; 
    batchTiming?: string; 
    totalFees: number; 
    paidFees: number; 
    paymentMode: PaymentMode;
    collectedBy?: string;
  }): { student: UserProfile; lead: Lead } | null {
    const lead = this.getLeadById(leadId);
    if (!lead) return null;

    const course = this.getCourseById(studentData.courseId);
    const branch = this.getBranchById(lead.branchId);
    const pendingAmount = Math.max(0, studentData.totalFees - studentData.paidFees);
    const feeStatus = pendingAmount === 0 ? 'paid' : studentData.paidFees > 0 ? 'partial' : 'pending';

    const cleanUsername = lead.name.toLowerCase().replace(/[^a-z0-9]/g, '') + Math.floor(100 + Math.random() * 900);
    const studentUser: UserProfile = {
      id: `usr-stu-${Date.now()}`,
      studentId: `STU-${Math.floor(1000 + Math.random() * 9000)}`,
      name: lead.name,
      phone: lead.phone,
      email: lead.email || `${cleanUsername}@cskacademy.com`,
      username: cleanUsername,
      password: 'student123',
      role: 'student',
      branchId: lead.branchId,
      branchName: branch ? `${branch.name} - ${branch.location}` : undefined,
      courseId: studentData.courseId,
      courseName: course?.name || lead.courseName || 'Certificate Course',
      batchTiming: studentData.batchTiming || '10:00 AM - 12:00 PM',
      totalFees: studentData.totalFees,
      paidFees: studentData.paidFees,
      pendingFees: pendingAmount,
      feeStatus: feeStatus,
      lastPaymentMode: studentData.paymentMode,
      lastPaymentCollectedBy: studentData.collectedBy || 'Branch Manager',
      createdAt: getTodayDate(),
      paymentHistory: studentData.paidFees > 0 ? [
        {
          id: `pay-${Date.now()}`,
          amount: studentData.paidFees,
          paymentMode: studentData.paymentMode,
          collectedBy: studentData.collectedBy || 'Branch Manager',
          date: getTodayDate(),
          time: getCurrentTime(),
          notes: 'Initial admission fee payment',
          timestamp: Date.now()
        }
      ] : []
    };

    // Save student
    const users = loadFromStorage<UserProfile[]>(KEY_USERS, INITIAL_USERS);
    users.unshift(studentUser);
    saveToStorage(KEY_USERS, users);
    syncDocumentToCloud('users', studentUser.id, studentUser);

    // If there is pending fee, create installment 2 automatically
    if (pendingAmount > 0) {
      const nextMonthDate = new Date();
      nextMonthDate.setDate(nextMonthDate.getDate() + 30);
      const dueDate = nextMonthDate.toISOString().split('T')[0];
      this.addFeeInstallment({
        studentId: studentUser.id,
        studentName: studentUser.name,
        branchId: studentUser.branchId || lead.branchId,
        installmentNo: 2,
        dueDate: dueDate,
        amount: pendingAmount,
        paidAmount: 0,
        status: 'pending',
        reminderCount: 0,
        notes: `Balance fee for ${studentUser.courseName}`
      });
    }

    // Mark lead as enrolled
    const updatedLead = this.updateLead(leadId, {
      status: 'enrolled',
      enrolledStudentId: studentUser.id,
      notes: `${lead.notes}\n[Enrolled as Student ${studentUser.studentId} on ${getTodayDate()}]`
    });

    return { student: studentUser, lead: updatedLead || lead };
  },

  // ==========================================
  // 2. PENDING FEES & INSTALLMENTS
  // ==========================================
  getFeeInstallments(studentId?: string, branchId?: BranchId | 'all', status?: string): FeeInstallment[] {
    let list = loadFromStorage<FeeInstallment[]>(KEY_FEE_INSTALLMENTS, INITIAL_FEE_INSTALLMENTS);
    if (studentId && studentId !== 'all') {
      list = list.filter(i => i.studentId === studentId);
    }
    if (branchId && branchId !== 'all') {
      list = list.filter(i => i.branchId === branchId);
    }
    if (status && status !== 'all') {
      list = list.filter(i => i.status === status);
    }
    return list.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
  },

  addFeeInstallment(installment: Omit<FeeInstallment, 'id'>): FeeInstallment {
    const list = loadFromStorage<FeeInstallment[]>(KEY_FEE_INSTALLMENTS, INITIAL_FEE_INSTALLMENTS);
    const newInst: FeeInstallment = {
      ...installment,
      id: `inst-${Date.now()}`
    };
    list.push(newInst);
    saveToStorage(KEY_FEE_INSTALLMENTS, list);
    syncDocumentToCloud('fee_installments', newInst.id, newInst);
    return newInst;
  },

  updateFeeInstallment(id: string, updates: Partial<FeeInstallment>): FeeInstallment | null {
    const list = loadFromStorage<FeeInstallment[]>(KEY_FEE_INSTALLMENTS, INITIAL_FEE_INSTALLMENTS);
    const idx = list.findIndex(i => i.id === id);
    if (idx === -1) return null;
    list[idx] = { ...list[idx], ...updates };
    saveToStorage(KEY_FEE_INSTALLMENTS, list);
    syncDocumentToCloud('fee_installments', list[idx].id, list[idx]);
    return list[idx];
  },

  recordFeePayment(
    studentId: string, 
    amount: number, 
    paymentMode: PaymentMode, 
    collectedBy: string, 
    notes?: string, 
    installmentId?: string
  ): { student: UserProfile; record: FeePaymentRecord } | null {
    const users = loadFromStorage<UserProfile[]>(KEY_USERS, INITIAL_USERS);
    const student = users.find(u => u.id === studentId);
    if (!student) return null;

    const paymentRecord: FeePaymentRecord = {
      id: `pay-${Date.now()}`,
      amount: amount,
      paymentMode: paymentMode,
      collectedBy: collectedBy,
      date: getTodayDate(),
      time: getCurrentTime(),
      notes: notes || 'Fee installment payment',
      timestamp: Date.now()
    };

    if (!student.paymentHistory) student.paymentHistory = [];
    student.paymentHistory.push(paymentRecord);
    student.paidFees = (student.paidFees || 0) + amount;
    student.pendingFees = Math.max(0, (student.totalFees || 0) - student.paidFees);
    student.feeStatus = student.pendingFees === 0 ? 'paid' : 'partial';
    student.lastPaymentMode = paymentMode;
    student.lastPaymentCollectedBy = collectedBy;

    saveToStorage(KEY_USERS, users);
    syncDocumentToCloud('users', student.id, student);

    // If installmentId was provided, update that installment
    if (installmentId) {
      const installments = loadFromStorage<FeeInstallment[]>(KEY_FEE_INSTALLMENTS, INITIAL_FEE_INSTALLMENTS);
      const inst = installments.find(i => i.id === installmentId);
      if (inst) {
        inst.paidAmount = (inst.paidAmount || 0) + amount;
        inst.status = inst.paidAmount >= inst.amount ? 'paid' : 'partial';
        inst.paidDate = getTodayDate();
        saveToStorage(KEY_FEE_INSTALLMENTS, installments);
        syncDocumentToCloud('fee_installments', inst.id, inst);
      }
    }

    return { student, record: paymentRecord };
  },

  logFeeReminder(reminder: Omit<FeeReminderLog, 'id' | 'timestamp' | 'sentAt'>): FeeReminderLog {
    const list = loadFromStorage<FeeReminderLog[]>(KEY_FEE_REMINDERS, []);
    const newLog: FeeReminderLog = {
      ...reminder,
      id: `frem-${Date.now()}`,
      sentAt: `${getTodayDate()} ${getCurrentTime()}`,
      timestamp: Date.now()
    };
    list.unshift(newLog);
    saveToStorage(KEY_FEE_REMINDERS, list);
    syncDocumentToCloud('fee_reminders', newLog.id, newLog);
    return newLog;
  },

  getFeeReminderLogs(studentId?: string): FeeReminderLog[] {
    let list = loadFromStorage<FeeReminderLog[]>(KEY_FEE_REMINDERS, []);
    if (studentId && studentId !== 'all') {
      list = list.filter(l => l.studentId === studentId);
    }
    return list;
  },

  generateWhatsAppReminderMessage(studentName: string, courseName: string, pendingAmount: number, dueDate?: string, branchName?: string): string {
    const campus = branchName || 'CSK Academy & InfoSpark';
    const dueTxt = dueDate ? `on or before *${dueDate}*` : 'at your earliest convenience';
    return `Dear *${studentName}*,\n\nGreetings from *${campus}*! 🎓\n\nThis is a friendly reminder regarding your tuition balance of *₹${pendingAmount.toLocaleString('en-IN')}* for *${courseName}*, scheduled ${dueTxt}.\n\nYou can pay online via UPI or visit the branch office directly. For any questions or assistance, please reply to this message.\n\nThank you,\nAccount Desk, ${campus}\nPhone: +91 94432 11001`;
  },

  getPendingFeeAging(branchId?: BranchId | 'all') {
    const students = this.getStudentList(branchId);
    const today = new Date(getTodayDate()).getTime();

    let totalPendingAmount = 0;
    const studentsWithDues = students.filter(s => (s.pendingFees || 0) > 0);
    studentsWithDues.forEach(s => totalPendingAmount += (s.pendingFees || 0));

    const installments = this.getFeeInstallments(undefined, branchId, 'pending').concat(
      this.getFeeInstallments(undefined, branchId, 'overdue')
    );

    const dueIn7Days: any[] = [];
    const overdue1to15Days: any[] = [];
    const overdue16to30Days: any[] = [];
    const overdue30PlusDays: any[] = [];

    studentsWithDues.forEach(stu => {
      const inst = installments.find(i => i.studentId === stu.id);
      const dueDateStr = inst?.dueDate || stu.createdAt || getTodayDate();
      const dueTime = new Date(dueDateStr).getTime();
      const diffDays = Math.floor((today - dueTime) / (1000 * 60 * 60 * 24));

      const entry = {
        student: stu,
        pending: stu.pendingFees || 0,
        course: stu.courseName || 'Course',
        branchId: stu.branchId || 'dadagapatty',
        dueDate: dueDateStr,
        overdueDays: diffDays
      };

      if (diffDays < 0 && Math.abs(diffDays) <= 7) {
        dueIn7Days.push(entry);
      } else if (diffDays >= 0 && diffDays <= 15) {
        overdue1to15Days.push(entry);
      } else if (diffDays > 15 && diffDays <= 30) {
        overdue16to30Days.push(entry);
      } else if (diffDays > 30) {
        overdue30PlusDays.push(entry);
      } else {
        dueIn7Days.push(entry);
      }
    });

    return {
      totalPendingAmount,
      totalStudentsWithDues: studentsWithDues.length,
      dueIn7Days,
      overdue1to15Days,
      overdue16to30Days,
      overdue30PlusDays
    };
  },

  // ==========================================
  // 3. ACCOUNTING & EXPENSES
  // ==========================================
  getExpenses(branchId?: BranchId | 'all', month?: string, category?: string): ExpenseRecord[] {
    let list = loadFromStorage<ExpenseRecord[]>(KEY_EXPENSES, INITIAL_EXPENSES);
    if (branchId && branchId !== 'all') {
      list = list.filter(e => e.branchId === branchId);
    }
    if (month && month !== 'all') {
      list = list.filter(e => e.date.startsWith(month));
    }
    if (category && category !== 'all') {
      list = list.filter(e => e.category === category);
    }
    return list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  },

  addExpense(expense: Omit<ExpenseRecord, 'id' | 'timestamp'>): ExpenseRecord {
    const list = loadFromStorage<ExpenseRecord[]>(KEY_EXPENSES, INITIAL_EXPENSES);
    const newExp: ExpenseRecord = {
      ...expense,
      id: `exp-${Date.now()}`,
      timestamp: Date.now()
    };
    list.unshift(newExp);
    saveToStorage(KEY_EXPENSES, list);
    syncDocumentToCloud('expenses', newExp.id, newExp);
    return newExp;
  },

  deleteExpense(id: string): boolean {
    let list = loadFromStorage<ExpenseRecord[]>(KEY_EXPENSES, INITIAL_EXPENSES);
    const initialLen = list.length;
    list = list.filter(e => e.id !== id);
    if (list.length !== initialLen) {
      saveToStorage(KEY_EXPENSES, list);
      return true;
    }
    return false;
  },

  getBranchPLSummary(branchId?: BranchId | 'all', month?: string) {
    // 1. Calculate revenue from student fees collected
    const students = this.getStudentList(branchId);
    let totalRevenue = 0;
    students.forEach(s => {
      if (s.paymentHistory) {
        s.paymentHistory.forEach(p => {
          if (!month || month === 'all' || p.date.startsWith(month)) {
            totalRevenue += (p.amount || 0);
          }
        });
      }
    });

    // 2. Calculate expenses
    const expenses = this.getExpenses(branchId, month);
    let totalExpenses = 0;
    const categoryTotals: Record<string, number> = {};
    expenses.forEach(e => {
      totalExpenses += (e.amount || 0);
      categoryTotals[e.category] = (categoryTotals[e.category] || 0) + (e.amount || 0);
    });

    const netProfit = totalRevenue - totalExpenses;
    return {
      totalRevenue,
      totalExpenses,
      netProfit,
      categoryTotals,
      profitMargin: totalRevenue > 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : '0.0'
    };
  },

  // ==========================================
  // 4. PAYROLL & SALARY
  // ==========================================
  getSalarySlips(staffId?: string, month?: string, branchId?: BranchId | 'all'): SalarySlip[] {
    let list = loadFromStorage<SalarySlip[]>(KEY_SALARY_SLIPS, INITIAL_SALARY_SLIPS);
    if (staffId && staffId !== 'all') {
      list = list.filter(s => s.staffId === staffId);
    }
    if (month && month !== 'all') {
      list = list.filter(s => s.month === month);
    }
    if (branchId && branchId !== 'all') {
      list = list.filter(s => s.branchId === branchId);
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  },

  generateSalarySlip(staffId: string, month: string): SalarySlip | null {
    const user = this.getUserById(staffId);
    if (!user || user.role !== 'staff') return null;

    // Check if slip already exists for this staff and month
    const list = loadFromStorage<SalarySlip[]>(KEY_SALARY_SLIPS, INITIAL_SALARY_SLIPS);
    const existing = list.find(s => s.staffId === staffId && s.month === month);
    if (existing) return existing;

    // Base salary benchmark based on faculty type
    const basePay = user.jobRole === 'both' ? 28000 : user.jobRole === 'teaching' ? 24000 : 20000;
    const allowances = 2000;

    // Count present days and unpaid leaves from attendance and leaves records
    const attendance = this.getStaffAttendance(undefined, user.branchId, month).filter(a => a.staffId === staffId);
    const presentCount = attendance.filter(a => a.status === 'present').length;
    const halfDayCount = attendance.filter(a => a.status === 'half_day').length;

    const workingDays = 26;
    const estimatedPresent = Math.min(workingDays, Math.max(22, presentCount + halfDayCount * 0.5));
    const unpaidDays = Math.max(0, workingDays - estimatedPresent - 1); // 1 casual leave allowed
    const dailyRate = Math.round(basePay / workingDays);
    const deductions = unpaidDays * dailyRate;
    const netPayable = Math.max(0, basePay + allowances - deductions);

    const newSlip: SalarySlip = {
      id: `sal-${Date.now()}`,
      staffId: user.id,
      staffName: user.name,
      branchId: user.branchId || 'dadagapatty',
      month: month,
      baseSalary: basePay,
      allowances: allowances,
      workingDays: workingDays,
      presentDays: Math.round(estimatedPresent),
      paidLeaveDays: 1,
      unpaidLeaveDays: unpaidDays,
      deductions: deductions,
      deductionReason: unpaidDays > 0 ? `${unpaidDays} unpaid leave day(s) deducted` : undefined,
      netPayable: netPayable,
      status: 'approved',
      timestamp: Date.now()
    };

    list.unshift(newSlip);
    saveToStorage(KEY_SALARY_SLIPS, list);
    syncDocumentToCloud('salary_slips', newSlip.id, newSlip);
    return newSlip;
  },

  saveSalarySlip(slipData: Omit<SalarySlip, 'id' | 'timestamp'> & { id?: string }): SalarySlip {
    const list = loadFromStorage<SalarySlip[]>(KEY_SALARY_SLIPS, INITIAL_SALARY_SLIPS);
    const slipId = slipData.id || `sal-${Date.now()}`;
    const existingIdx = list.findIndex(s => s.id === slipId || (s.staffId === slipData.staffId && s.month === slipData.month));

    const finalSlip: SalarySlip = {
      ...slipData,
      id: existingIdx >= 0 ? list[existingIdx].id : slipId,
      timestamp: existingIdx >= 0 ? list[existingIdx].timestamp : Date.now()
    };

    if (existingIdx >= 0) {
      list[existingIdx] = finalSlip;
    } else {
      list.unshift(finalSlip);
    }

    saveToStorage(KEY_SALARY_SLIPS, list);
    syncDocumentToCloud('salary_slips', finalSlip.id, finalSlip);

    // If paid, also log into Operating Expenses for P&L
    if (finalSlip.status === 'paid') {
      const expenses = loadFromStorage<ExpenseRecord[]>(KEY_EXPENSES, INITIAL_EXPENSES);
      const expExists = expenses.some(e => e.notes?.includes(finalSlip.id));
      if (!expExists) {
        this.addExpense({
          title: `Staff Salary: ${finalSlip.staffName} (${finalSlip.month})`,
          category: 'payroll',
          amount: finalSlip.netPayable,
          date: finalSlip.disbursedDate || getTodayDate(),
          branchId: finalSlip.branchId,
          paymentMode: (finalSlip.paymentMode as PaymentMode) || 'bank_transfer',
          paidTo: finalSlip.staffName,
          approvedBy: finalSlip.disbursedBy || 'Center Admin',
          notes: `Ref: ${finalSlip.paymentRef || finalSlip.id} - Disbursed to ${finalSlip.staffName}`
        });
      }
    }

    return finalSlip;
  },

  updateSalarySlipStatus(id: string, status: 'approved' | 'paid', paymentRef?: string, paymentMode?: PaymentMode | 'bank_transfer', disbursedBy?: string): SalarySlip | null {
    const list = loadFromStorage<SalarySlip[]>(KEY_SALARY_SLIPS, INITIAL_SALARY_SLIPS);
    const slip = list.find(s => s.id === id);
    if (!slip) return null;
    slip.status = status;
    if (paymentRef) slip.paymentRef = paymentRef;
    if (paymentMode) slip.paymentMode = paymentMode;
    if (disbursedBy) slip.disbursedBy = disbursedBy;
    if (status === 'paid') {
      slip.disbursedDate = getTodayDate();
      // Auto-log into Operating Expenses for P&L tracking
      const expenses = loadFromStorage<ExpenseRecord[]>(KEY_EXPENSES, INITIAL_EXPENSES);
      const expExists = expenses.some(e => e.notes?.includes(slip.id));
      if (!expExists) {
        this.addExpense({
          title: `Staff Salary: ${slip.staffName} (${slip.month})`,
          category: 'payroll',
          amount: slip.netPayable,
          date: getTodayDate(),
          branchId: slip.branchId,
          paymentMode: (paymentMode as PaymentMode) || 'bank_transfer',
          paidTo: slip.staffName,
          approvedBy: disbursedBy || 'Center Admin',
          notes: `Ref: ${paymentRef || slip.id} - Disbursed by ${disbursedBy || 'Admin'}`
        });
      }
    }

    saveToStorage(KEY_SALARY_SLIPS, list);
    syncDocumentToCloud('salary_slips', slip.id, slip);
    return slip;
  },

  // ==========================================
  // 5. NOTICES & ANNOUNCEMENTS
  // ==========================================
  getNotices(branchId?: BranchId | 'all', targetRole?: string): CampusNotice[] {
    let list = loadFromStorage<CampusNotice[]>(KEY_NOTICES, INITIAL_NOTICES);
    // Admins see all notices regardless of branch/target filter
    if (targetRole !== 'admin') {
      if (branchId && branchId !== 'all') {
        list = list.filter(n => n.branchId === 'all' || n.branchId === branchId);
      }
      if (targetRole && targetRole !== 'all') {
        list = list.filter(
          n =>
            n.targetRole === 'all' ||
            n.targetRole === targetRole ||
            (targetRole === 'branch_manager' && n.targetRole === 'staff') ||
            (targetRole === 'admission_officer' && n.targetRole === 'staff')
        );
      }
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  },

  addNotice(notice: Omit<CampusNotice, 'id' | 'timestamp'>): CampusNotice {
    const list = loadFromStorage<CampusNotice[]>(KEY_NOTICES, INITIAL_NOTICES);
    const newNotice: CampusNotice = {
      ...notice,
      id: `not-${Date.now()}`,
      timestamp: Date.now()
    };
    list.unshift(newNotice);
    saveToStorage(KEY_NOTICES, list);
    syncDocumentToCloud('campus_notices', newNotice.id, newNotice);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('educenter-new-notice', { detail: { notices: [newNotice], source: 'local' } }));
    }
    return newNotice;
  },

  deleteNotice(id: string): boolean {
    let list = loadFromStorage<CampusNotice[]>(KEY_NOTICES, INITIAL_NOTICES);
    const initialLen = list.length;
    list = list.filter(n => n.id !== id);
    if (list.length !== initialLen) {
      saveToStorage(KEY_NOTICES, list);
      deleteDocumentFromCloud('campus_notices', id);
      return true;
    }
    return false;
  },

  // ==========================================
  // 6. LMS SYLLABUS & STUDY MATERIAL PDFs
  // ==========================================
  getLmsDocuments(courseId?: string, category?: LmsDocumentCategory | 'all'): LmsDocument[] {
    let list = loadFromStorage<LmsDocument[]>(KEY_LMS_DOCUMENTS, []);
    if (courseId && courseId !== 'all') {
      list = list.filter(d => d.courseId === courseId);
    }
    if (category && category !== 'all') {
      list = list.filter(d => d.category === category);
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  },

  addLmsDocument(docInput: Omit<LmsDocument, 'id' | 'timestamp'> & { id?: string }): LmsDocument {
    const list = loadFromStorage<LmsDocument[]>(KEY_LMS_DOCUMENTS, []);
    const newDoc: LmsDocument = {
      ...docInput,
      id: docInput.id || `lms-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: Date.now()
    };
    const metaDoc = stripPdfPayload(newDoc);
    list.unshift(metaDoc);
    saveToStorage(KEY_LMS_DOCUMENTS, list);
    if (newDoc.pdfData) {
      savePdfToCache(newDoc.id, newDoc.pdfData).catch(() => {});
    }
    syncDocumentToCloud('lms_documents', newDoc.id, newDoc);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event('educenter-db-change'));
    }
    return metaDoc;
  },

  deleteLmsDocument(id: string): boolean {
    const list = loadFromStorage<LmsDocument[]>(KEY_LMS_DOCUMENTS, []);
    const target = list.find(d => d.id === id);
    if (!target) return false;
    const updated = list.filter(d => d.id !== id);
    saveToStorage(KEY_LMS_DOCUMENTS, updated);
    deleteDocumentFromCloud('lms_documents', id);
    deleteLmsPdfPayload(target).catch(() => {});
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event('educenter-db-change'));
    }
    return true;
  },

  // ==========================================
  // 7. IMS INVENTORY & ASSETS
  // ==========================================
  getInventory(
    branchId?: BranchId | 'all',
    category?: InventoryItem['category'] | 'all',
    search?: string
  ): InventoryItem[] {
    let list = loadFromStorage<InventoryItem[]>(KEY_INVENTORY, INITIAL_INVENTORY);
    if (branchId && branchId !== 'all') {
      list = list.filter(i => i.branchId === branchId);
    }
    if (category && category !== 'all') {
      list = list.filter(i => i.category === category);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        i =>
          i.itemName.toLowerCase().includes(q) ||
          (i.location || '').toLowerCase().includes(q) ||
          (i.serialNumber || '').toLowerCase().includes(q) ||
          (i.assignedTo || '').toLowerCase().includes(q) ||
          (i.notes || '').toLowerCase().includes(q)
      );
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  },

  saveInventoryItem(
    item: Omit<InventoryItem, 'id' | 'timestamp'> & { id?: string }
  ): InventoryItem {
    const list = loadFromStorage<InventoryItem[]>(KEY_INVENTORY, INITIAL_INVENTORY);
    const existingIdx = item.id ? list.findIndex(i => i.id === item.id) : -1;
    const saved: InventoryItem = {
      ...item,
      id: existingIdx >= 0 ? list[existingIdx].id : (item.id || `inv-${Date.now()}-${Math.floor(Math.random() * 1000)}`),
      quantity: Math.max(0, Number(item.quantity) || 0),
      availableQuantity: Math.max(0, Number(item.availableQuantity) || 0),
      maintenanceQuantity: Math.max(0, Number(item.maintenanceQuantity) || 0),
      timestamp: Date.now()
    };

    if (existingIdx >= 0) {
      list[existingIdx] = saved;
    } else {
      list.unshift(saved);
    }

    saveToStorage(KEY_INVENTORY, list);
    syncDocumentToCloud('inventory', saved.id, saved);
    return saved;
  },

  deleteInventoryItem(id: string): boolean {
    const list = loadFromStorage<InventoryItem[]>(KEY_INVENTORY, INITIAL_INVENTORY);
    const next = list.filter(i => i.id !== id);
    if (next.length === list.length) return false;
    saveToStorage(KEY_INVENTORY, next);
    deleteDocumentFromCloud('inventory', id);
    return true;
  },

  // REAL-TIME FIRESTORE MULTI-DEVICE SYNC
  initCloudListeners(): () => void {
    const unsubUsers = subscribeToCloudCollection('users', (cloudUsers) => {
      if (cloudUsers && cloudUsers.length > 0) {
        const { users: normalized } = normalizeUsers(cloudUsers as UserProfile[]);
        localStorage.setItem(KEY_USERS, JSON.stringify(normalized));
        window.dispatchEvent(new Event('educenter-db-change'));
      }
    });

    const unsubStaffAtt = subscribeToCloudCollection('staff_attendance', (cloudStaffAtt) => {
      if (cloudStaffAtt) {
        const localAtt = loadFromStorage<StaffAttendance[]>(KEY_STAFF_ATTENDANCE, INITIAL_STAFF_ATTENDANCE);
        const merged = cloudStaffAtt.length > 0
          ? mergeAttendanceRecords(localAtt, cloudStaffAtt as StaffAttendance[])
          : [];
        const { list: purged } = purgeExpiredSelfiesInList(merged);
        localStorage.setItem(KEY_STAFF_ATTENDANCE, JSON.stringify(purged));
        window.dispatchEvent(new Event('educenter-db-change'));
      }
    });

    const unsubStaffPerms = subscribeToCloudCollection('staff_permissions', (cloudStaffPerms) => {
      if (cloudStaffPerms) {
        localStorage.setItem(KEY_STAFF_PERMISSIONS, JSON.stringify(cloudStaffPerms));
        window.dispatchEvent(new Event('educenter-db-change'));
      }
    });

    const unsubLeaves = subscribeToCloudCollection('leave_requests', (cloudLeaves) => {
      if (cloudLeaves) {
        localStorage.setItem(KEY_LEAVE_REQUESTS, JSON.stringify(cloudLeaves));
        window.dispatchEvent(new Event('educenter-db-change'));
      }
    });

    const unsubStudentAtt = subscribeToCloudCollection('student_attendance', (cloudStudentAtt) => {
      if (cloudStudentAtt) {
        localStorage.setItem(KEY_STUDENT_ATTENDANCE, JSON.stringify(cloudStudentAtt));
        window.dispatchEvent(new Event('educenter-db-change'));
      }
    });

    const unsubReports = subscribeToCloudCollection('work_reports', (cloudReports) => {
      if (cloudReports) {
        const localReports = loadFromStorage<DailyWorkReport[]>(KEY_WORK_REPORTS, INITIAL_WORK_REPORTS);
        const merged = cloudReports.length > 0
          ? mergeWorkReports(localReports, cloudReports as DailyWorkReport[])
          : [];
        localStorage.setItem(KEY_WORK_REPORTS, JSON.stringify(merged));
        window.dispatchEvent(new Event('educenter-db-change'));
      }
    });

    const unsubManagerReports = subscribeToCloudCollection('manager_reports', (cloudMgrReports) => {
      if (cloudMgrReports) {
        localStorage.setItem(KEY_MANAGER_REPORTS, JSON.stringify(cloudMgrReports));
        window.dispatchEvent(new Event('educenter-db-change'));
      }
    });

    const unsubCourses = subscribeToCloudCollection('courses', (cloudCourses) => {
      if (cloudCourses && cloudCourses.length > 0) {
        const mergedCourses = [...(cloudCourses as Course[])];
        const existingIds = new Set(mergedCourses.map(c => c.id));
        for (const seedCourse of INITIAL_COURSES) {
          if (!existingIds.has(seedCourse.id)) {
            mergedCourses.push(seedCourse);
          }
        }
        localStorage.setItem(KEY_COURSES, JSON.stringify(mergedCourses));
        window.dispatchEvent(new Event('educenter-db-change'));
      }
    });

    let noticesInitialized = false;
    const unsubNotices = subscribeToCloudCollection('campus_notices', (cloudNotices) => {
      if (cloudNotices) {
        const prevList = loadFromStorage<CampusNotice[]>(KEY_NOTICES, INITIAL_NOTICES);
        const prevIds = new Set(prevList.map(n => n.id));
        const incoming = (cloudNotices as CampusNotice[]).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        localStorage.setItem(KEY_NOTICES, JSON.stringify(incoming));
        window.dispatchEvent(new Event('educenter-db-change'));

        // Fire push notification event for any newly published notice
        const newlyAdded = incoming.filter(n => n && n.id && !prevIds.has(n.id));
        if (newlyAdded.length > 0 && noticesInitialized) {
          window.dispatchEvent(new CustomEvent('educenter-new-notice', { detail: { notices: newlyAdded, source: 'cloud' } }));
        }
        noticesInitialized = true;
      }
    });

    const unsubLmsDocs = subscribeToCloudCollection('lms_documents', (cloudDocs) => {
      if (cloudDocs) {
        const metaOnly = (cloudDocs as LmsDocument[]).map(d => {
          if (d.pdfData) {
            savePdfToCache(d.id, d.pdfData).catch(() => {});
          }
          return stripPdfPayload(d);
        });
        localStorage.setItem(KEY_LMS_DOCUMENTS, JSON.stringify(metaOnly));
        window.dispatchEvent(new Event('educenter-db-change'));
      }
    });

    const unsubAppSettings = subscribeToCloudCollection('app_settings', (cloudSettings) => {
      if (cloudSettings && Array.isArray(cloudSettings)) {
        const driveCfg = cloudSettings.find(
          (item: any) => item && item.scriptUrl && isValidAppsScriptUrl(item.scriptUrl)
        ) as LmsDriveConfig | undefined;
        if (driveCfg) {
          saveLocalLmsDriveConfig(driveCfg);
        }
      }
    });

    const unsubInventory = subscribeToCloudCollection('inventory', (cloudInv) => {
      if (cloudInv && cloudInv.length > 0) {
        localStorage.setItem(KEY_INVENTORY, JSON.stringify(cloudInv));
        window.dispatchEvent(new Event('educenter-db-change'));
      }
    });

    return () => {
      if (unsubUsers) unsubUsers();
      if (unsubStaffAtt) unsubStaffAtt();
      if (unsubStaffPerms) unsubStaffPerms();
      if (unsubLeaves) unsubLeaves();
      if (unsubStudentAtt) unsubStudentAtt();
      if (unsubReports) unsubReports();
      if (unsubManagerReports) unsubManagerReports();
      if (unsubCourses) unsubCourses();
      if (unsubNotices) unsubNotices();
      if (unsubLmsDocs) unsubLmsDocs();
      if (unsubAppSettings) unsubAppSettings();
      if (unsubInventory) unsubInventory();
    };
  },

  // Reset to clean seed state (removes all old/demo operational records)
  resetToSeed(): void {
    localStorage.setItem(KEY_USERS, JSON.stringify(INITIAL_USERS));
    localStorage.setItem(KEY_STAFF_ATTENDANCE, JSON.stringify(INITIAL_STAFF_ATTENDANCE));
    localStorage.setItem(KEY_STAFF_PERMISSIONS, JSON.stringify(INITIAL_STAFF_PERMISSIONS));
    localStorage.setItem(KEY_LEAVE_REQUESTS, JSON.stringify(INITIAL_LEAVE_REQUESTS));
    localStorage.setItem(KEY_WORK_REPORTS, JSON.stringify(INITIAL_WORK_REPORTS));
    localStorage.setItem(KEY_MANAGER_REPORTS, JSON.stringify(INITIAL_MANAGER_REPORTS));
    localStorage.setItem(KEY_STUDENT_ATTENDANCE, JSON.stringify(INITIAL_STUDENT_ATTENDANCE));
    localStorage.setItem(KEY_COURSES, JSON.stringify(INITIAL_COURSES));
    localStorage.setItem(KEY_LEADS, JSON.stringify(INITIAL_LEADS));
    localStorage.setItem(KEY_FEE_INSTALLMENTS, JSON.stringify(INITIAL_FEE_INSTALLMENTS));
    localStorage.setItem(KEY_FEE_REMINDERS, JSON.stringify([]));
    localStorage.setItem(KEY_EXPENSES, JSON.stringify(INITIAL_EXPENSES));
    localStorage.setItem(KEY_SALARY_SLIPS, JSON.stringify(INITIAL_SALARY_SLIPS));
    localStorage.setItem(KEY_NOTICES, JSON.stringify(INITIAL_NOTICES));
    localStorage.setItem(KEY_LMS_DOCUMENTS, JSON.stringify([]));
    localStorage.setItem(KEY_INVENTORY, JSON.stringify(INITIAL_INVENTORY));
    window.dispatchEvent(new Event('educenter-db-change'));
  }
};

export interface CSVExportEventDetail {
  filename: string;
  headers: string[];
  rows: (string | number)[][];
  csvContent: string;
  totalRows: number;
}

export function convertToCSV(headers: string[], rows: (string | number)[][]): string {
  const csvRows = [
    headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(','),
    ...rows.map(row =>
      row.map(val => {
        const str = val === null || val === undefined ? '' : String(val);
        return `"${str.replace(/"/g, '""')}"`;
      }).join(',')
    )
  ];
  return '\uFEFF' + csvRows.join('\r\n');
}

/**
 * Universally downloads, shares, or exports CSV across:
 * - Native Android APK (via Capacitor Filesystem + Native Share Sheet)
 * - Mobile Browsers (via Web Share API)
 * - Desktop Browsers (via HTML5 Blob Download)
 * - Dispatches 'csk-csv-downloaded' event so the in-app modal can provide Preview & Copy to Clipboard
 */
export async function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]): Promise<void> {
  const csvContent = convertToCSV(headers, rows);

  // Dispatch event for in-app preview & clipboard modal
  if (typeof window !== 'undefined') {
    const event = new CustomEvent<CSVExportEventDetail>('csk-csv-downloaded', {
      detail: {
        filename,
        headers,
        rows,
        csvContent,
        totalRows: rows.length
      }
    });
    window.dispatchEvent(event);
  }

  // 1. CAPACITOR NATIVE ANDROID / IOS PLATFORM
  if (Capacitor.isNativePlatform()) {
    try {
      const fileResult = await Filesystem.writeFile({
        path: filename,
        data: csvContent,
        directory: Directory.Cache,
        encoding: Encoding.UTF8
      });

      await Share.share({
        title: filename,
        text: `CSK Academy CSV Report: ${filename} (${rows.length} rows)`,
        url: fileResult.uri,
        dialogTitle: `Export & Save ${filename}`
      });
      return;
    } catch (nativeErr) {
      console.warn('Native Capacitor share failed, falling back to web download:', nativeErr);
    }
  }

  // 2. MOBILE WEB BROWSER WITH NAVIGATOR.SHARE
  if (typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const file = new File([blob], filename, { type: 'text/csv;charset=utf-8;' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: filename,
          text: `CSK Academy Report: ${filename}`
        });
        return;
      }
    } catch (shareErr) {
      console.warn('navigator.share failed or dismissed:', shareErr);
    }
  }

  // 3. DESKTOP / STANDARD BROWSER BLOB DOWNLOAD
  try {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.setAttribute('target', '_blank');
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (err) {
    console.error('Blob download failed:', err);
  }
}
