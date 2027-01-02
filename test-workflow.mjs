// End-to-End Workflow Verification Script for CSK Academy & InfoSpark ERP/CRM
// Verifies all business lifecycle workflows in Node.js

// Polyfill localStorage & window for Node environment (NEVER write test data to live Firestore!)
globalThis.__DISABLE_CLOUD_SYNC__ = true;
const storage = {};
global.localStorage = {
  getItem: (key) => storage[key] ?? null,
  setItem: (key, val) => { storage[key] = String(val); },
  removeItem: (key) => { delete storage[key]; },
  clear: () => { Object.keys(storage).forEach(k => delete storage[k]); }
};
global.window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {}
};

import { dbService, getTodayDate, getAvailableMonths, BRANCHES, formatCallDuration, parseDurationTextToSeconds, computeTeachingSummary } from './src/services/db.js';
import { parseDialerScreenshotText } from './src/services/callLogOcr.js';
import { noticeMatchesUser, getUnreadNotices, markNoticeRead } from './src/services/noticeNotifications.js';
import {
  isPdfFile,
  validatePdfFile,
  canUserUploadLms,
  canUserDeleteLmsDoc,
  splitBase64Chunks,
  joinBase64Chunks,
  normalizePdfFileName,
  normalizePdfExternalUrl,
  getEmbeddableExternalPdfUrl,
  stripPdfPayload,
  MAX_DIRECT_PDF_BYTES
} from './src/services/lmsPdfStorage.js';
import {
  getPortalContextFromLocation,
  getBrandFromBranchId,
  getBrandMeta,
  getStudentPortalUrls,
  getBrandForLoggedInUser
} from './src/services/brandPortal.js';
import {
  isValidAppsScriptUrl,
  buildGoogleDriveUrlsFromFileId,
  GOOGLE_DRIVE_UPLOAD_APPS_SCRIPT,
  MAX_DRIVE_PDF_BYTES
} from './src/services/googleDriveUpload.js';

console.log('========================================================');
console.log('CSK ACADEMY & INFOSPARK ERP - END-TO-END WORKFLOW VERIFIER');
console.log('========================================================\n');

let passCount = 0;
let failCount = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`✅ PASS: ${message}`);
    passCount++;
  } else {
    console.error(`❌ FAIL: ${message}`);
    failCount++;
  }
}

// STAGE 0: STAFF ROSTER & 4-TIER HIERARCHY VERIFICATION
console.log('--- STAGE 0: STAFF ROSTER & 4-TIER HIERARCHY ---');
const admins = dbService.getAdminList();
const managers = dbService.getGeneralManagerList();
const branchManagers = dbService.getBranchManagerList();
const staffList = dbService.getStaffList();

assert(admins.length === 3, `Exactly 3 named Admins loaded (found ${admins.length})`);
assert(
  ['Kalaiselvi', 'Prabu', 'Vimal'].every(n => admins.some(a => a.name === n)),
  'All 3 Admins present: Kalaiselvi, Prabu, Vimal'
);
assert(managers.some(m => m.name === 'Raja Cyril'), 'Manager Raja Cyril present');
assert(
  !branchManagers.some(b => b.id === 'usr-mgr-1' || b.id === 'usr-mgr-2' || b.name === 'Ramesh Kumar' || b.name === 'Suresh K'),
  'Removed branch managers (Ramesh Kumar, Suresh K) are gone'
);
assert(staffList.length === 9, `All 9 staff accounts loaded (8 staff + Raja Cyril staff login) (found ${staffList.length})`);
assert(
  staffList.some(s => s.id === 'usr-stf-raja' && s.username === 'rajacyril_staff' && s.role === 'staff'),
  'Raja Cyril staff login (rajacyril_staff / INF-NBS-005) present alongside GM-001 manager login'
);

const expectedEmails = [
  'anand040593@gmail.com',
  'gunalanaswini29@gmail.com',
  'dharshinidharshini102@gmail.com',
  'lavanyasowmiya31@gmail.com',
  'priya9092335829@gmail.com',
  'logulogesh18001@gmail.com',
  'sowndharyaguna23@gmail.com',
  'sonalithiyagarajan@gmail.com'
];
assert(
  expectedEmails.every(e => staffList.some(s => s.email.toLowerCase() === e)),
  'All 8 specified staff emails present'
);
assert(
  !staffList.some(s => s.name === 'Kavitha R' || s.email === 'staff@cskacademy.com' || s.id === 'usr-stf-1'),
  'Old mock staff removed'
);

const admissionOfficers = dbService.getAdmissionOfficerList();
assert(admissionOfficers.some(a => a.name === 'Karthick'), 'Admission Officer Karthick present');
const telecallers = dbService.getTelecallerList();
assert(telecallers.length === 5, `Admission Officer scope strictly matches 5 telecallers (incl. Aswini G.V) (found ${telecallers.length})`);
assert(
  telecallers.some(t => t.id === 'usr-stf-aswini' && t.jobRole === 'both'),
  'Aswini G.V is included as Trainer & Telecaller (both)'
);
assert(
  telecallers.every(t => t.jobRole === 'telecalling' || t.jobRole === 'both'),
  'Telecaller list excludes Trainer-only staff'
);

// Verify promoting staff to Branch Manager keeps ALL 9 staff & ALL 5 telecallers visible
const origAswini = dbService.getUserById('usr-stf-aswini');
const origLavanya = dbService.getUserById('usr-stf-lavanya');
dbService.saveUser({ ...origAswini, role: 'branch_manager', branchId: 'kondalampatty' });
dbService.saveUser({ ...origLavanya, role: 'branch_manager', branchId: 'dadagapatty' });
assert(
  dbService.getStaffList().length === 9,
  `Promoted staff remain visible in getStaffList() (expected 9, got ${dbService.getStaffList().length})`
);
assert(
  dbService.getTelecallerList().length === 5 &&
  dbService.getTelecallerList().some(t => t.id === 'usr-stf-aswini'),
  'Promoted telecaller (Aswini G.V) remains visible in getTelecallerList() (all 5)'
);
assert(
  dbService.getBranchManagerList().length === 2,
  'Promoted staff appear in getBranchManagerList() as well'
);
assert(
  !dbService.getStaffList().some(s => s.id === 'usr-gm-raja'),
  'Pure General Manager account (GM-001) is not duplicated inside getStaffList()'
);
// Restore for remaining stages
dbService.saveUser(origAswini);
dbService.saveUser(origLavanya);

// Verify all old demo records are cleared on fresh state
assert(dbService.getLeaves().length === 0, 'Old demo leaves removed (0 initial leaves)');
assert(dbService.getStaffPermissions().length === 0, 'Old demo permissions removed (0 initial permissions)');
assert(dbService.getLeads().length === 0, 'Old demo CRM leads removed (0 initial leads)');
assert(dbService.getFeeInstallments().length === 0, 'Old demo fee installments removed (0 initial installments)');
assert(dbService.getExpenses().length === 0, 'Old demo expenses removed (0 initial expenses)');
assert(dbService.getNotices().length === 0, 'Old demo notices removed (0 initial notices)');

// STAGE 1: CRM & ADMISSIONS WORKFLOW
console.log('\n--- STAGE 1: CRM LEAD CAPTURE & PIPELINE ---');
const newLead = dbService.addLead({
  name: 'Anitha Ramesh',
  phone: '9842199881',
  email: 'anitha.test@gmail.com',
  courseName: 'Full Stack Web Development (MERN / Python)',
  branchId: 'dadagapatty',
  status: 'new',
  priority: 'hot',
  source: 'walk_in',
  assignedStaffId: 'usr-stf-lavanya',
  assignedStaffName: 'Lavanya. S',
  notes: 'Inquired about weekend batches',
  nextFollowUpDate: getTodayDate(),
  nextFollowUpTime: '04:00 PM'
});

assert(newLead && newLead.id, 'Lead successfully created in CRM');
assert(newLead.status === 'new', 'Lead is initially at "new" stage');

// Lead transition to counseling
const updatedLead = dbService.updateLead(newLead.id, {
  status: 'counseling',
  notes: 'Attended counseling with parents'
});
assert(updatedLead.status === 'counseling', 'Lead advanced to "In Counseling / Demo" stage');

// STAGE 2: 1-CLICK ENROLLMENT TO STUDENT
console.log('\n--- STAGE 2: 1-CLICK CONVERSION TO ENROLLED STUDENT ---');
const enrollResult = dbService.convertLeadToStudent(newLead.id, {
  standard: '12th Standard',
  batchTiming: 'Morning (10:00 AM - 12:30 PM)',
  totalFees: 30000, // Total Fee
  paidFees: 10000, // Initial Paid
  paymentMode: 'cash',
  collectedBy: 'Lavanya. S'
});

assert(enrollResult !== null, 'Lead converted into student');
assert(enrollResult.student.role === 'student', 'Student profile created');
assert(enrollResult.student.studentId.startsWith('STU-'), 'Roll number assigned');
assert(enrollResult.student.paidFees === 10000, 'Initial payment recorded: ₹10,000');
assert(enrollResult.student.pendingFees === 20000, 'Pending balance calculated: ₹20,000');
assert(enrollResult.lead.status === 'enrolled', 'Lead status marked as enrolled');

// STAGE 3: PENDING FEES & RECOVERY WORKFLOW
console.log('\n--- STAGE 3: PENDING FEES & AGING RECOVERY ---');
const aging = dbService.getPendingFeeAging('dadagapatty');
assert(aging.totalPendingAmount >= 20000, 'Pending fee registered in aging system');

// Send WhatsApp Reminder
const reminderLog = dbService.logFeeReminder({
  studentId: enrollResult.student.id,
  studentName: enrollResult.student.name,
  phone: enrollResult.student.phone,
  amountDue: enrollResult.student.pendingFees,
  dueDate: getTodayDate(),
  channel: 'whatsapp',
  messageText: 'Dear Anitha, kindly pay your fee balance of Rs. 20,000.',
  sentBy: 'Anand'
});
assert(reminderLog && reminderLog.id, 'Fee reminder notice dispatched and logged');

// Collect 2nd Installment
const paymentRes = dbService.recordFeePayment(
  enrollResult.student.id,
  10000,
  'upi',
  'Anand',
  'UPI Ref: 48192019401'
);
assert(paymentRes !== null, 'Fee installment collected');
assert(paymentRes.student.paidFees === 20000, 'Student paid fees updated to ₹20,000');
assert(paymentRes.student.pendingFees === 10000, 'Student pending fees updated to ₹10,000');
assert(paymentRes.student.paymentHistory.length === 2, '2 Payment receipts logged in ledger');

// STAGE 4: SHIFT ATTENDANCE & PUNCH WORKFLOW
console.log('\n--- STAGE 4: SHIFT PUNCH WORKFLOW ---');
const todayStr = getTodayDate();
const checkIn = dbService.staffCheckIn('usr-stf-anand', 'Anand sivakumar', 'new_bus_stand', {
  location: {
    latitude: 11.6643,
    longitude: 78.146,
    accuracy: 12,
    address: 'New Bus Stand, Salem',
    capturedAt: '09:15 AM'
  },
  selfie: 'data:image/jpeg;base64,/9j/test'
});
assert(checkIn.loginTime !== undefined, 'Staff check-in recorded punch loginTime');
assert(checkIn.checkInLocation?.latitude === 11.6643, 'Check-in GPS location saved');
assert(checkIn.checkInSelfie === 'data:image/jpeg;base64,/9j/test', 'Optional check-in selfie saved for Admin only');

const checkOut = dbService.staffCheckOut('usr-stf-anand', {
  location: {
    latitude: 11.6645,
    longitude: 78.1462,
    accuracy: 15,
    address: 'New Bus Stand, Salem',
    capturedAt: '06:15 PM'
  }
});
assert(checkOut.logoutTime !== undefined, 'Staff check-out recorded punch logoutTime');
assert(checkOut.checkOutLocation?.latitude === 11.6645, 'Check-out GPS location saved');
assert(checkOut.totalHours !== undefined, 'Shift duration computed');

// Verify Admin view-once auto-deletion
const afterView = dbService.deleteAttendanceSelfieAfterView(checkIn.id, 'check_in', 'Kalaiselvi');
assert(!afterView.checkInSelfie, 'Selfie deleted immediately after Admin views it');
assert(afterView.checkInSelfieDeletedReason === 'viewed_by_admin', 'Deletion reason recorded as viewed_by_admin');
assert(afterView.checkInSelfieViewedBy === 'Kalaiselvi', 'Viewing Admin name recorded (Kalaiselvi)');

// Verify 12-hour TTL expiry auto-deletion
const attKey = 'csk_staff_attendance_v7';
const storedAtt = JSON.parse(global.localStorage.getItem(attKey));
storedAtt[0].checkOutSelfie = 'data:image/jpeg;base64,/9j/expired';
storedAtt[0].checkOutSelfieCapturedAt = Date.now() - (13 * 60 * 60 * 1000); // 13 hours ago
global.localStorage.setItem(attKey, JSON.stringify(storedAtt));
const purgedCount = dbService.purgeExpiredSelfies();
const afterExpiry = dbService.getStaffAttendance()[0];
assert(purgedCount >= 1 && !afterExpiry.checkOutSelfie, 'Selfie older than 12 hours auto-deleted');
assert(afterExpiry.checkOutSelfieDeletedReason === 'expired_12h', 'Deletion reason recorded as expired_12h');

// Verify Telecaller Daily Work Report with Phone Call Log Screenshot
const tcReport = dbService.saveWorkReport({
  staffId: 'usr-stf-priya',
  staffName: 'S.Priya',
  branchId: 'dadagapatty',
  date: todayStr,
  reportType: 'telecalling',
  telecalling: {
    todayCalls: 42,
    todayFollowUp: 5,
    todayEnquiry: 3,
    todayAdmission: 1,
    notes: 'Verified call log uploaded',
    callScreenshots: ['data:image/jpeg;base64,/9j/calllog'],
    callScreenshotsUploadedAt: Date.now()
  }
});
const savedTcReport = dbService.getWorkReports(todayStr, 'usr-stf-priya')[0];
assert(
  tcReport && savedTcReport?.telecalling?.callScreenshots?.length === 1,
  'Telecaller report saves phone call log screenshot proof'
);

// Verify Dialer Screenshot OCR Text Parser (matches uploaded Samsung dialer format)
const sampleDialerOcr = `
Today
Pondati
Mobile +91 75503 37344
Outgoing call, 1 min 41 secs
3:31 pm
Karthick Csk (4)
3:09 pm
Pondati
2:46 pm
Karthick Csk (3)
2:43 pm
Amma Idea Sim (2)
12:32 pm
Raja Csk Center
8:05 am
Pondati
7:58 am
Raja Csk Center
7:55 am
Yesterday
Pondati
9:15 pm
`;
const parsedDialer = parseDialerScreenshotText(sampleDialerOcr, true);
assert(parsedDialer.totalCalls === 14, `Dialer screenshot parser sums Today calls including grouped (N) & ignores Yesterday (expected 14, got ${parsedDialer.totalCalls})`);
assert(parsedDialer.totalDurationSeconds === 101, `Dialer screenshot parser extracts 1 min 41 secs = 101s (got ${parsedDialer.totalDurationSeconds})`);
assert(parsedDialer.callsMissingDuration === 13, `Dialer screenshot parser flags collapsed rows missing duration (expected 13, got ${parsedDialer.callsMissingDuration})`);
assert(formatCallDuration(101) === '1m 41s', 'formatCallDuration formats 101s as 1m 41s');
assert(parseDurationTextToSeconds('1m 41s + 3m 20s + 00:45') === 346, 'parseDurationTextToSeconds sums mixed formats (346s)');

// Save verified screenshot totals and check per-telecaller summary aggregation
dbService.verifyTelecallerReportCalls(savedTcReport.id, {
  verifiedCalls: parsedDialer.totalCalls,
  verifiedDurationSeconds: parsedDialer.totalDurationSeconds,
  outgoingCalls: parsedDialer.outgoingCalls,
  incomingCalls: parsedDialer.incomingCalls,
  missedCalls: parsedDialer.missedCalls,
  callLogEntries: parsedDialer.entries,
  verifiedBy: 'Karthick'
});
const tcSummary = dbService.getTelecallerCallSummary('all', todayStr);
const priyaRow = tcSummary.rows.find(r => r.staffId === 'usr-stf-priya');
assert(priyaRow && priyaRow.totalCalls === 14, `Per-telecaller summary uses verified screenshot calls (expected 14, got ${priyaRow?.totalCalls})`);
assert(priyaRow && priyaRow.totalDurationSeconds === 101, `Per-telecaller summary uses verified screenshot duration (expected 101s, got ${priyaRow?.totalDurationSeconds})`);
assert(tcSummary.grandTotals.totalCalls === 14 && tcSummary.grandTotals.totalDurationSeconds === 101, 'Grand totals aggregate calls and duration across telecallers');

// Verify End-of-Day automatic scan eligibility & permanent screenshot deletion
const beforeEod = new Date(`${todayStr}T17:30:00`); // 5:30 PM
const atEod = new Date(`${todayStr}T20:05:00`); // 8:05 PM
assert(
  dbService.getReportsPendingEndOfDayScan(beforeEod, 20).length === 0,
  'Today screenshot is NOT auto-deleted before 8:00 PM'
);
assert(
  dbService.getReportsPendingEndOfDayScan(atEod, 20).length === 1,
  'Today screenshot IS queued for auto-scan & deletion at/after 8:00 PM'
);
const eodReport = dbService.saveWorkReport({
  staffId: 'usr-stf-sonali',
  staffName: 'SONALI T',
  branchId: 'new_bus_stand',
  date: todayStr,
  reportType: 'telecalling',
  telecalling: {
    todayCalls: 12,
    todayFollowUp: 2,
    todayEnquiry: 1,
    todayAdmission: 0,
    callScreenshots: ['data:image/jpeg;base64,/9j/eodproof'],
    callScreenshotsUploadedAt: Date.now()
  }
});
const finalizedEod = dbService.finalizeEndOfDayScreenshotScan(eodReport.id, {
  scannedCalls: 16,
  scannedDurationSeconds: 245,
  outgoingCalls: 12,
  incomingCalls: 4,
  missedCalls: 0
});
assert(
  finalizedEod &&
  !finalizedEod.telecalling?.callScreenshots &&
  finalizedEod.telecalling?.callScreenshotsDeletedReason === 'auto_eod_scanned' &&
  finalizedEod.telecalling?.callScreenshotsDeletedCount === 1,
  'End-of-day finalization permanently deletes screenshot images & records deletion metadata'
);
assert(
  finalizedEod?.telecalling?.verifiedCalls === 16 &&
  finalizedEod?.telecalling?.verifiedDurationSeconds === 245 &&
  finalizedEod?.telecalling?.verifiedBy === 'Auto-Scan (End of Day)',
  'End-of-day auto-scan preserves calculated calls & duration after deleting images'
);

// STAGE 5: OPERATING EXPENSES & MULTI-BRANCH P&L
console.log('\n--- STAGE 5: EXPENSES & PROFIT & LOSS WORKFLOW ---');
const exp = dbService.addExpense({
  title: 'Salem Office Electricity Bill',
  category: 'utilities',
  amount: 4500,
  date: todayStr,
  branchId: 'dadagapatty',
  paymentMode: 'bank_transfer',
  recordedBy: 'Anand'
});
assert(exp && exp.id, 'Branch operating expense logged');

const plSummary = dbService.getBranchPLSummary('dadagapatty', todayStr.slice(0, 7));
assert(plSummary.totalRevenue > 0, 'Total revenue dynamically calculated from student fee receipts');
assert(plSummary.totalExpenses >= 4500, 'Total expenses dynamically aggregated');
assert(typeof plSummary.netProfit === 'number', 'Net Profit calculated');
assert(typeof plSummary.profitMargin === 'string', 'Profit Margin computed as percentage');

// STAGE 6: STAFF PAYROLL WORKFLOW
console.log('\n--- STAGE 6: PAYROLL & SALARY DISBURSEMENT ---');
const salarySlip = dbService.generateSalarySlip('usr-stf-anand', todayStr.slice(0, 7));
assert(salarySlip !== null, 'Monthly salary slip generated');
assert(salarySlip.baseSalary > 0, 'Base salary calculated from staff role');
assert(salarySlip.netPayable > 0, 'Net payable computed after attendance deductions');

// STAGE 7: CAMPUS NOTICE BOARD BROADCAST
console.log('\n--- STAGE 7: CAMPUS NOTICE BOARD BROADCAST ---');
const notice = dbService.addNotice({
  title: 'Semester Project Submissions',
  content: 'All final year batch students must submit project synopses by Friday.',
  priority: 'urgent',
  targetRole: 'all',
  branchId: 'all',
  postedBy: 'Headquarters Admin'
});
assert(notice && notice.id, 'Circular broadcast to all Salem campuses');
const activeNotices = dbService.getNotices('dadagapatty', 'student');
assert(activeNotices.some(n => n.id === notice.id), 'Circular accessible to branch students');

// Verify notice push targeting & unread tracking
const staffUser = dbService.getUserById('usr-stf-anand');
const adminUser = dbService.getUserById('usr-admin-kalaiselvi');
const dadagapattyStaffOnly = dbService.addNotice({
  title: 'Dadagapatty Staff Meeting',
  content: 'Meeting at 5 PM',
  priority: 'warning',
  targetRole: 'staff',
  branchId: 'dadagapatty',
  postedBy: 'Kalaiselvi'
});
assert(noticeMatchesUser(notice, staffUser), 'All-branch, all-role circular matches every member');
assert(!noticeMatchesUser(dadagapattyStaffOnly, staffUser), 'Branch-scoped notice does NOT alert other branches');
assert(noticeMatchesUser(dadagapattyStaffOnly, adminUser), 'Admin always receives all notices');
assert(
  getUnreadNotices([notice], staffUser).some(n => n.id === notice.id),
  'Newly published notice appears as unread for targeted member'
);
markNoticeRead(staffUser.id, notice.id);
assert(
  !getUnreadNotices([notice], staffUser).some(n => n.id === notice.id),
  'Marking notice read clears it from member unread count'
);

// STAGE 8: DYNAMIC MONTHS, FROM-TO DATE RANGE FILTERING & BEST EMPLOYEE RANKING
console.log('\n--- STAGE 8: DATE RANGE FILTERS & BEST EMPLOYEE LEADERBOARD ---');
const currentMonthStr = todayStr.slice(0, 7);
const availMonths = getAvailableMonths();
assert(
  availMonths.some(m => m.value === currentMonthStr),
  `getAvailableMonths() includes current month (${currentMonthStr})`
);

// Seed two distinct dates & employees to verify startDate/endDate filtering and ranking
const dEarlier = '2026-12-05';
const dLater = '2026-12-15';
dbService.saveWorkReport({
  staffId: 'usr-stf-dharshini',
  staffName: 'R.DHARSHINI',
  branchId: 'new_bus_stand',
  date: dEarlier,
  reportType: 'telecalling',
  telecalling: {
    todayCalls: 120,
    todayFollowUp: 10,
    todayEnquiry: 8,
    todayAdmission: 2,
    notes: 'Range test earlier'
  }
});
dbService.saveWorkReport({
  staffId: 'usr-stf-priya',
  staffName: 'S.Priya',
  branchId: 'dadagapatty',
  date: dLater,
  reportType: 'telecalling',
  telecalling: {
    todayCalls: 60,
    todayFollowUp: 6,
    todayEnquiry: 4,
    todayAdmission: 5,
    notes: 'Range test later'
  }
});
const rangeReportsEarly = dbService.getWorkReports(undefined, undefined, 'all', undefined, '2026-12-01', '2026-12-10');
assert(
  rangeReportsEarly.some(r => r.staffId === 'usr-stf-dharshini' && r.date === dEarlier) &&
  !rangeReportsEarly.some(r => r.staffId === 'usr-stf-priya' && r.date === dLater),
  'getWorkReports filters strictly by startDate and endDate'
);
const bestRange = dbService.getBestEmployeeRanking('all', undefined, '2026-12-01', '2026-12-20');
assert(
  bestRange.bestOverall?.staffId === 'usr-stf-priya',
  `Best Employee ranks S.Priya #1 by score (Admissions×10 + Enquiries×3 + Calls×0.1), got ${bestRange.bestOverall?.staffName}`
);
assert(
  bestRange.topCalls?.staffId === 'usr-stf-dharshini',
  `Most Calls champion is R.DHARSHINI (120 calls), got ${bestRange.topCalls?.staffName}`
);
assert(
  bestRange.topEnquiries?.staffId === 'usr-stf-dharshini',
  `Most Enquiries champion is R.DHARSHINI (8 enquiries), got ${bestRange.topEnquiries?.staffName}`
);
assert(
  bestRange.topAdmissions?.staffId === 'usr-stf-priya',
  `Most Admissions champion is S.Priya (5 admissions), got ${bestRange.topAdmissions?.staffName}`
);

// STAGE 9: LMS PDF-ONLY SYLLABUS & STUDY MATERIALS
console.log('\n--- STAGE 9: LMS PDF SYLLABUS & STUDY MATERIALS ---');
assert(isPdfFile({ name: 'syllabus.pdf', type: 'application/pdf' }), 'Accepts valid .pdf file');
assert(isPdfFile({ name: 'notes.PDF', type: '' }), 'Accepts uppercase .PDF extension even with empty MIME');
assert(!isPdfFile({ name: 'slides.pptx', type: 'application/vnd.ms-powerpoint' }), 'Rejects non-PDF (.pptx)');
assert(validatePdfFile({ name: 'doc.docx', type: 'application/msword', size: 1024 }) !== null, 'validatePdfFile rejects .docx');
assert(validatePdfFile({ name: 'huge.pdf', type: 'application/pdf', size: MAX_DIRECT_PDF_BYTES + 1 }) !== null, 'validatePdfFile rejects PDFs > 5 MB');
assert(validatePdfFile({ name: 'ok.pdf', type: 'application/pdf', size: 250000 }) === null, 'validatePdfFile accepts valid 250 KB PDF');
assert(normalizePdfFileName('React Hooks Notes') === 'React Hooks Notes.pdf', 'normalizePdfFileName appends .pdf');
assert(
  normalizePdfExternalUrl('https://drive.google.com/file/d/ABC123xyz/view?usp=sharing') !== null &&
  getEmbeddableExternalPdfUrl('https://drive.google.com/file/d/ABC123xyz/view?usp=sharing') === 'https://drive.google.com/file/d/ABC123xyz/preview',
  'Google Drive PDF link converts cleanly to embeddable preview URL'
);
assert(normalizePdfExternalUrl('javascript:alert(1)') === null, 'Rejects non-http/https external URLs');

const bigSample = 'data:application/pdf;base64,' + 'A'.repeat(1_000_000);
const chunks = splitBase64Chunks(bigSample, 450_000);
assert(chunks.length === 3 && joinBase64Chunks(chunks) === bigSample, 'Large PDF chunk split & rejoin is lossless');

// Role-based upload/delete permissions
const teachingStaff = dbService.getUserById('usr-stf-anand'); // teaching
const bothStaff = dbService.getUserById('usr-stf-aswini'); // both (branch_manager/teaching+telecalling)
const telecallerOnly = dbService.getUserById('usr-stf-priya'); // telecalling
const gmUser = dbService.getUserById('usr-gm-raja'); // manager
const aoUser = dbService.getUserById('usr-ao-karthick'); // admission_officer
const studentUser = dbService.getStudentList()[0] || { id: 'stu-test', role: 'student', name: 'Test Student' };

assert(canUserUploadLms(adminUser), 'Admin can upload LMS PDFs');
assert(canUserUploadLms(gmUser), 'Manager (Raja Cyril) can upload LMS PDFs');
assert(canUserUploadLms(bothStaff), 'Branch Manager / Trainer & Telecaller (Aswini) can upload LMS PDFs');
assert(canUserUploadLms(teachingStaff), 'Teaching staff (Anand) can upload LMS PDFs');
assert(!canUserUploadLms(telecallerOnly), 'Telecaller-only staff (S.Priya) CANNOT upload LMS PDFs');
assert(!canUserUploadLms(aoUser), 'Admission Officer (Karthick) CANNOT upload LMS PDFs');
assert(!canUserUploadLms(studentUser), 'Students CANNOT upload LMS PDFs');

const coursesList = dbService.getCourses();
const crsA = coursesList[0];
const crsB = coursesList[1] || coursesList[0];
const uploadedSyllabus = dbService.addLmsDocument({
  courseId: crsA.id,
  courseName: crsA.name,
  category: 'syllabus',
  title: 'Complete Course Syllabus',
  moduleLabel: 'Full Syllabus',
  fileName: 'syllabus.pdf',
  fileSize: 120000,
  mimeType: 'application/pdf',
  storageMode: 'inline',
  pdfData: 'data:application/pdf;base64,JVBERi0xLjQK',
  uploadedBy: teachingStaff.name,
  uploadedById: teachingStaff.id,
  uploadedByRole: 'staff',
  branchId: teachingStaff.branchId,
  date: todayStr
});
assert(!uploadedSyllabus.pdfData, 'localStorage metadata strips raw pdfData to avoid 5MB quota');
const syllabusForA = dbService.getLmsDocuments(crsA.id, 'syllabus');
const syllabusForB = dbService.getLmsDocuments(crsB.id, 'syllabus');
assert(syllabusForA.some(d => d.id === uploadedSyllabus.id), 'Syllabus PDF appears under its assigned course');
assert(crsA.id === crsB.id || !syllabusForB.some(d => d.id === uploadedSyllabus.id), 'Syllabus PDF is scoped strictly to its course');
assert(canUserDeleteLmsDoc(teachingStaff, uploadedSyllabus), 'Teaching staff can delete their own uploaded PDF');
assert(canUserDeleteLmsDoc(gmUser, uploadedSyllabus), 'Manager can delete any uploaded PDF');
assert(canUserDeleteLmsDoc(adminUser, uploadedSyllabus), 'Admin can delete any uploaded PDF');
assert(!canUserDeleteLmsDoc(studentUser, uploadedSyllabus), 'Student CANNOT delete LMS PDF');
assert(!canUserDeleteLmsDoc(telecallerOnly, uploadedSyllabus), 'Telecaller-only staff CANNOT delete LMS PDF');
assert(dbService.deleteLmsDocument(uploadedSyllabus.id), 'deleteLmsDocument removes PDF record cleanly');
assert(dbService.getLmsDocuments(crsA.id, 'syllabus').length === 0, 'Deleted PDF no longer returned for course');
assert(stripPdfPayload({ ...uploadedSyllabus, pdfData: 'data:application/pdf;base64,abc' }).pdfData === undefined, 'stripPdfPayload removes pdfData field');

// STAGE 10: SEPARATE STUDENT LOGIN URLs & INSTITUTE BRANDING
console.log('\n--- STAGE 10: STUDENT PORTAL URLs & INSTITUTE BRANDING ---');
const ctxCskQuery = getPortalContextFromLocation('/cskapp/', '?portal=student&brand=csk', '');
assert(ctxCskQuery.isStudentPortal && ctxCskQuery.brand === 'csk', 'Detects CSK Student Portal from ?portal=student&brand=csk');

const ctxInfoQuery = getPortalContextFromLocation('/cskapp/', '?portal=student&brand=infospark', '');
assert(ctxInfoQuery.isStudentPortal && ctxInfoQuery.brand === 'infospark' && ctxInfoQuery.branchId === 'new_bus_stand', 'Detects InfoSpark Student Portal from ?portal=student&brand=infospark');

const ctxInfoHash = getPortalContextFromLocation('/cskapp/', '', '#/student/infospark');
assert(ctxInfoHash.isStudentPortal && ctxInfoHash.brand === 'infospark', 'Detects InfoSpark Student Portal from #/student/infospark');

const ctxCskPath = getPortalContextFromLocation('/cskapp/student/csk', '', '');
assert(ctxCskPath.isStudentPortal && ctxCskPath.brand === 'csk', 'Detects CSK Student Portal from /cskapp/student/csk');

const ctxBranch = getPortalContextFromLocation('/cskapp/', '?portal=student&branch=kondalampatty', '');
assert(ctxBranch.isStudentPortal && ctxBranch.brand === 'csk' && ctxBranch.branchId === 'kondalampatty', 'Resolves branch param to CSK Academy Kondalampatty');

const ctxMain = getPortalContextFromLocation('/cskapp/', '', '');
assert(!ctxMain.isStudentPortal && ctxMain.brand === null, 'Main login URL is not locked to Student Portal');

assert(getBrandFromBranchId('dadagapatty') === 'csk', 'Dadagapatty maps to CSK Academy');
assert(getBrandFromBranchId('kondalampatty') === 'csk', 'Kondalampatty maps to CSK Academy');
assert(getBrandFromBranchId('ammapet') === 'csk', 'Ammapet maps to CSK Academy');
assert(getBrandFromBranchId('new_bus_stand') === 'infospark', 'New Bus Stand maps to InfoSpark Innovation Pvt Ltd');

const cskMeta = getBrandMeta('csk');
const infoMeta = getBrandMeta('infospark');
assert(cskMeta.branches.length === 3 && cskMeta.headOfficeAddress.includes('Dadagapatty'), 'CSK meta has 3 Salem CSK campuses & address');
assert(infoMeta.branches.length === 1 && infoMeta.headOfficeAddress.includes('New Bus Stand'), 'InfoSpark meta has New Bus Stand address');
assert(getBrandForLoggedInUser('student', 'new_bus_stand')?.id === 'infospark', 'Logged-in InfoSpark student receives InfoSpark branding');
assert(getBrandForLoggedInUser('student', 'dadagapatty')?.id === 'csk', 'Logged-in CSK student receives CSK branding');
assert(getBrandForLoggedInUser('admin', 'new_bus_stand') === null, 'Non-student roles keep unified Admin branding');

const urls = getStudentPortalUrls();
assert(urls.csk === 'https://infosparkinn.github.io/cskapp/?portal=student&brand=csk', 'Generates exact CSK student URL');
assert(urls.infospark === 'https://infosparkinn.github.io/cskapp/?portal=student&brand=infospark', 'Generates exact InfoSpark student URL');

// STAGE 11: GOOGLE DRIVE AUTO-UPLOAD FOR LMS PDFs
console.log('\n--- STAGE 11: GOOGLE DRIVE AUTO-UPLOAD CONFIG & URLs ---');
assert(isValidAppsScriptUrl('https://script.google.com/macros/s/AKfycb123456/exec'), 'Accepts valid Apps Script /exec URL');
assert(!isValidAppsScriptUrl('https://script.google.com/macros/s/AKfycb123456/dev'), 'Rejects /dev Apps Script URL');
assert(!isValidAppsScriptUrl('https://evil.example.com/macros/s/abc/exec'), 'Rejects non-Google Apps Script host');
const gdriveUrls = buildGoogleDriveUrlsFromFileId('FILE123');
assert(gdriveUrls.previewUrl === 'https://drive.google.com/file/d/FILE123/preview', 'Builds Google Drive embed preview URL');
assert(gdriveUrls.downloadUrl === 'https://drive.google.com/uc?export=download&id=FILE123', 'Builds Google Drive download URL');
assert(MAX_DRIVE_PDF_BYTES === 20 * 1024 * 1024, 'Google Drive upload limit is 20 MB');
assert(GOOGLE_DRIVE_UPLOAD_APPS_SCRIPT.includes('function doPost(e)') && GOOGLE_DRIVE_UPLOAD_APPS_SCRIPT.includes('ANYONE_WITH_LINK'), 'Apps Script template includes doPost & sharing setup');

const driveDoc = dbService.addLmsDocument({
  courseId: crsA.id,
  courseName: crsA.name,
  category: 'study_material',
  title: 'Module 1 Lecture Notes',
  fileName: 'Module_1.pdf',
  fileSize: 3_200_000,
  mimeType: 'application/pdf',
  storageMode: 'external',
  externalUrl: gdriveUrls.viewUrl,
  driveFileId: 'FILE123',
  uploadedBy: teachingStaff.name,
  uploadedById: teachingStaff.id,
  uploadedByRole: 'staff',
  branchId: teachingStaff.branchId,
  date: todayStr
});
assert(driveDoc.storageMode === 'external' && driveDoc.driveFileId === 'FILE123' && !driveDoc.pdfData, 'Google Drive LMS doc stores 0 PDF bytes in Firebase');
dbService.deleteLmsDocument(driveDoc.id);

// STAGE 12: SIMPLIFIED STAFF REPORT, OTHER WORK & MANAGER TEACHING
console.log('\n--- STAGE 12: SIMPLE STAFF REPORT, OTHER WORK & MANAGER TEACHING ---');
const collegeVisitReport = dbService.saveWorkReport({
  staffId: 'usr-stf-anand',
  staffName: 'Anand sivakumar',
  branchId: 'new_bus_stand',
  date: '2026-12-28',
  reportType: 'other',
  reporterRole: 'staff',
  otherWorkItems: [
    {
      id: 'ow-1',
      workType: 'College Visit',
      location: 'Sona College, Salem',
      details: 'Met HOD and discussed AI workshop for final year students'
    }
  ],
  overallRemarks: 'Positive response'
});
const savedCollegeVisit = dbService.getWorkReports('2026-12-28', 'usr-stf-anand')[0];
assert(
  collegeVisitReport &&
  savedCollegeVisit?.reportType === 'other' &&
  savedCollegeVisit?.otherWorkItems?.[0]?.workType === 'College Visit' &&
  savedCollegeVisit?.otherWorkItems?.[0]?.location === 'Sona College, Salem',
  'Staff can submit Other Work only report (e.g., College Visit with place & details)'
);

const mgrTeachReport = dbService.saveManagerDailyReport({
  managerId: 'usr-gm-raja',
  managerName: 'Raja Cyril',
  branchId: 'new_bus_stand',
  date: '2026-12-28',
  noOfEnquiry: 3,
  noOfAdmission: 1,
  feesPendingAmount: 15000,
  totalStudentsInBranch: 40,
  noOfAbsentStudents: 2,
  noOfAbsentStaff: 0,
  teachingItems: [
    {
      id: 'mt-1',
      courseName: 'Full Stack Web Development (MERN / Python)',
      studentCount: 8,
      studentNames: [],
      topicCovered: 'React Hooks'
    }
  ],
  totalTeachingSummary: 'MERN-8',
  otherWorkItems: [
    {
      id: 'mow-1',
      workType: 'College Visit',
      location: 'Government College of Engineering, Salem',
      details: 'Internship MoU discussion'
    }
  ]
});
const savedMgrReport = dbService.getManagerDailyReports('2026-12-28', 'usr-gm-raja')[0];
assert(
  mgrTeachReport &&
  savedMgrReport?.teachingItems?.[0]?.studentCount === 8 &&
  savedMgrReport?.totalTeachingSummary === 'MERN-8' &&
  savedMgrReport?.otherWorkItems?.[0]?.workType === 'College Visit',
  'Manager daily report stores course-wise teaching and Other Work (College Visit)'
);

// STAGE 13: FULL BASIC-TO-ADVANCE COURSE CATALOG
console.log('\n--- STAGE 13: BASIC-TO-ADVANCE COURSE CATALOG ---');
const allCoursesCatalog = dbService.getCourses();
assert(allCoursesCatalog.length >= 22, `Full course catalog loaded (expected >= 22, got ${allCoursesCatalog.length})`);
['Python Programming (Basic to Advance)', 'Java Programming (Core to Advance)', 'C Programming (Basic to Advance)', 'C++ Programming & OOP (Basic to Advance)', 'Data Structures & Algorithms (Basic to Advance)', 'Web Design & Frontend (Basic to Advance)', 'SQL, MySQL & Database Management (Basic to Advance)', 'MS Office, Tally Prime & GST Accounting (Basic to Advance)'].forEach(courseTitle => {
  assert(allCoursesCatalog.some(c => c.name === courseTitle), `Course present: ${courseTitle}`);
});
const multiSummary = computeTeachingSummary([
  { courseName: 'Python Programming (Basic to Advance)', studentCount: 4 },
  { courseName: 'Java Programming (Core to Advance)', studentCount: 2 },
  { courseName: 'C Programming (Basic to Advance)', studentCount: 3 },
  { courseName: 'C++ Programming & OOP (Basic to Advance)', studentCount: 1 }
]);
assert(
  multiSummary === 'Python-4, Java-2, C-3, C++-1',
  `computeTeachingSummary formats cleanly (expected "Python-4, Java-2, C-3, C++-1", got "${multiSummary}")`
);

// STAGE 14: IMS INVENTORY & ASSETS (ADD, EDIT, FILTER, DELETE)
console.log('\n--- STAGE 14: IMS INVENTORY & ASSETS ---');
const initialInv = dbService.getInventory();
assert(initialInv.length >= 6, `Initial inventory seeded (${initialInv.length} items)`);
const addedAsset = dbService.saveInventoryItem({
  branchId: 'new_bus_stand',
  itemName: 'Ubuntu Lab Server Rack',
  category: 'electronics',
  location: 'Server Room',
  serialNumber: 'SRV-NBS-01',
  quantity: 4,
  availableQuantity: 3,
  maintenanceQuantity: 1,
  condition: 'working',
  assignedTo: 'Anand'
});
assert(
  dbService.getInventory('new_bus_stand', 'electronics', 'Ubuntu').some(i => i.id === addedAsset.id),
  'Added IMS asset appears in branch/category/search filter'
);
const editedAsset = dbService.saveInventoryItem({
  ...addedAsset,
  availableQuantity: 4,
  maintenanceQuantity: 0,
  location: 'Main Server Rack'
});
assert(
  editedAsset.id === addedAsset.id &&
  editedAsset.availableQuantity === 4 &&
  editedAsset.location === 'Main Server Rack',
  'Edited IMS asset updates in place without duplicating'
);
assert(dbService.deleteInventoryItem(addedAsset.id), 'deleteInventoryItem removes asset cleanly');
assert(!dbService.getInventory().some(i => i.id === addedAsset.id), 'Deleted asset is no longer returned');

console.log('\n========================================================');
console.log(`WORKFLOW TEST RESULTS: ${passCount} PASSED, ${failCount} FAILED`);
console.log('========================================================');

if (failCount > 0) {
  process.exit(1);
}
process.exit(0);
