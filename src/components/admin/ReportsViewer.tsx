import React, { useState, useEffect } from 'react';
import { 
  FileText, 
  Download, 
  Calendar, 
  PhoneCall, 
  BookOpen, 
  Users, 
  Filter, 
  Clock,
  CheckCircle,
  TrendingUp,
  Search,
  Building2,
  UserCheck,
  IdCard,
  Ticket,
  MapPin,
  Camera,
  Lock,
  ExternalLink,
  X,
  ScanLine
} from 'lucide-react';
import { dbService, getTodayDate, getAvailableMonths, BRANCHES, downloadCSV, formatCallDuration } from '../../services/db';
import { useAuth } from '../../context/AuthContext';
import type { DailyWorkReport, StudentAttendance, ManagerDailyReport, BranchId, StaffAttendance } from '../../types';
import { LeavesPermissionsManager } from '../common/LeavesPermissionsManager';
import { TelecallerCallSummaryPanel, CallDurationVerifyModal } from '../common/TelecallerCallSummaryPanel';
import { BestEmployeeSpotlight } from './BestEmployeeSpotlight';

export const ReportsViewer: React.FC<{
  initialBranch?: BranchId | 'all';
  initialMonth?: string;
  initialStartDate?: string;
  initialEndDate?: string;
  viewerRole?: 'admin' | 'manager' | 'branch_manager' | 'admission_officer';
}> = ({
  initialBranch = 'all',
  initialMonth = 'all',
  initialStartDate = '',
  initialEndDate = '',
  viewerRole
}) => {
  const { role: authRole, currentUser } = useAuth();
  const effectiveRole = viewerRole || authRole;
  const isAdminViewer = effectiveRole === 'admin';
  const canViewCallScreenshots = effectiveRole === 'admin' || effectiveRole === 'admission_officer';
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonth);
  const [startDate, setStartDate] = useState<string>(initialStartDate);
  const [endDate, setEndDate] = useState<string>(initialEndDate);
  const [selectedBranch, setSelectedBranch] = useState<BranchId | 'all'>(initialBranch);
  const [selectedStaffId, setSelectedStaffId] = useState<string>('all');
  const [reportSection, setReportSection] = useState<'work_reports' | 'manager_reports' | 'staff_attendance' | 'student_attendance' | 'leaves_permissions'>('work_reports');
  const [previewSelfie, setPreviewSelfie] = useState<{
    attendanceId: string;
    which: 'check_in' | 'check_out';
    src: string;
    title: string;
    subtitle: string;
  } | null>(null);
  const [previewScreenshot, setPreviewScreenshot] = useState<{
    src: string;
    title: string;
    subtitle: string;
  } | null>(null);
  const [verifyReport, setVerifyReport] = useState<DailyWorkReport | null>(null);
  const [dbVersion, setDbVersion] = useState(0);

  const closeAndDeleteSelfie = () => {
    if (previewSelfie && isAdminViewer) {
      dbService.deleteAttendanceSelfieAfterView(
        previewSelfie.attendanceId,
        previewSelfie.which,
        currentUser?.name || 'Admin'
      );
    }
    setPreviewSelfie(null);
  };

  const getRemainingSelfieLabel = (capturedAt?: number, fallbackTs?: number): string => {
    const base = capturedAt || fallbackTs;
    if (!base) return 'Expires in 12h';
    const remainingMs = Math.max(0, base + 12 * 60 * 60 * 1000 - Date.now());
    const hrs = Math.floor(remainingMs / (60 * 60 * 1000));
    const mins = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
    return hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left`;
  };

  // Sync branch and month when parent changes
  useEffect(() => {
    setSelectedBranch(initialBranch);
  }, [initialBranch]);

  useEffect(() => {
    if (initialMonth) setSelectedMonth(initialMonth);
  }, [initialMonth]);

  useEffect(() => {
    setStartDate(initialStartDate || '');
  }, [initialStartDate]);

  useEffect(() => {
    setEndDate(initialEndDate || '');
  }, [initialEndDate]);

  // Live listener for new reports and attendance
  useEffect(() => {
    const handleDbChange = () => setDbVersion(v => v + 1);
    window.addEventListener('educenter-db-change', handleDbChange);
    return () => window.removeEventListener('educenter-db-change', handleDbChange);
  }, []);

  const availableMonths = getAvailableMonths();
  const hasDateRange = Boolean(startDate || endDate);
  const effectiveMonth = hasDateRange ? undefined : (selectedMonth !== 'all' ? selectedMonth : undefined);
  const effectiveStartDate = startDate || undefined;
  const effectiveEndDate = endDate || undefined;
  const periodLabel = hasDateRange
    ? `${startDate || 'Start'} → ${endDate || 'Today'}`
    : selectedDate
      ? selectedDate
      : selectedMonth !== 'all'
        ? selectedMonth
        : 'All Dates';
  const periodSlug = (hasDateRange
    ? `${startDate || 'start'}_to_${endDate || 'today'}`
    : selectedDate || (selectedMonth !== 'all' ? selectedMonth : 'all')
  ).replace(/[^a-zA-Z0-9_-]/g, '_');

  const applyPresetRange = (preset: 'all' | 'this_month' | 'last_7' | 'today') => {
    const today = getTodayDate();
    if (preset === 'all') {
      setSelectedMonth('all');
      setSelectedDate('');
      setStartDate('');
      setEndDate('');
    } else if (preset === 'this_month') {
      setSelectedMonth(today.slice(0, 7));
      setSelectedDate('');
      setStartDate('');
      setEndDate('');
    } else if (preset === 'today') {
      setSelectedMonth('all');
      setSelectedDate('');
      setStartDate(today);
      setEndDate(today);
    } else if (preset === 'last_7') {
      const d = new Date(`${today}T00:00:00`);
      d.setDate(d.getDate() - 6);
      const pad = (n: number) => String(n).padStart(2, '0');
      const from = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      setSelectedMonth('all');
      setSelectedDate('');
      setStartDate(from);
      setEndDate(today);
    }
  };

  const staffList = dbService.getStaffList(selectedBranch);
  const workReports = dbService.getWorkReports(
    selectedDate ? selectedDate : undefined,
    selectedStaffId !== 'all' ? selectedStaffId : undefined,
    selectedBranch,
    effectiveMonth,
    effectiveStartDate,
    effectiveEndDate
  );
  const managerReports = dbService.getManagerDailyReports(
    selectedDate ? selectedDate : undefined,
    undefined,
    selectedBranch,
    effectiveMonth,
    effectiveStartDate,
    effectiveEndDate
  );
  const staffAttendance = dbService.getStaffAttendance(
    selectedDate ? selectedDate : undefined,
    selectedBranch,
    effectiveMonth,
    effectiveStartDate,
    effectiveEndDate
  );
  const studentAttendance = dbService.getStudentAttendance(
    undefined,
    selectedDate ? selectedDate : undefined,
    selectedBranch,
    effectiveMonth,
    effectiveStartDate,
    effectiveEndDate
  );
  const allLeaves = dbService.getLeaves(
    undefined,
    selectedBranch as BranchId | 'all',
    effectiveMonth,
    'all',
    effectiveStartDate,
    effectiveEndDate
  );
  const allPermissions = dbService.getStaffPermissions(
    undefined,
    effectiveMonth,
    selectedBranch as BranchId | 'all',
    'all',
    effectiveStartDate,
    effectiveEndDate
  );

  // Totals for selected date & branch
  let totalCalls = 0;
  let totalFollowUp = 0;
  let totalEnquiries = 0;
  let totalAdmissions = 0;
  let totalTeachingSessions = 0;
  let totalStudentsTaught = 0;

  workReports.forEach(r => {
    if (r.telecalling) {
      totalCalls += r.telecalling.verifiedCalls !== undefined ? r.telecalling.verifiedCalls : (r.telecalling.todayCalls || 0);
      totalFollowUp += r.telecalling.todayFollowUp || 0;
      totalEnquiries += r.telecalling.todayEnquiry || 0;
      totalAdmissions += r.telecalling.todayAdmission || 0;
    }
    if (r.teachingItems) {
      totalTeachingSessions += r.teachingItems.length;
      r.teachingItems.forEach(ti => {
        totalStudentsTaught += ti.studentCount || 0;
      });
    }
  });

  const exportWorkReportsCSV = () => {
    const headers = ['Report ID', 'Branch', 'Date', 'Staff Name', 'Role', 'Job Type', 'Effective Calls', 'Reported Calls', 'Total Call Duration', 'Avg Call Duration', 'Follow Up', 'Enquiry', 'Admission', 'Call Screenshots', 'Verified By', 'Total Teaching Done', 'Teaching Details', 'Other Work', 'Remarks'];
    const rows = workReports.map(r => {
      const b = BRANCHES.find(br => br.id === r.branchId);
      const tc = r.telecalling;
      const effCalls = tc?.verifiedCalls !== undefined ? tc.verifiedCalls : (tc?.todayCalls || 0);
      const effDur = tc?.verifiedDurationSeconds !== undefined ? tc.verifiedDurationSeconds : (tc?.totalCallDurationSeconds || 0);
      const teachDetails = r.teachingItems 
        ? r.teachingItems.map(ti => `${ti.courseName} (${ti.studentCount || 0} students)${ti.topicCovered ? ` - Topic: ${ti.topicCovered}` : ''}`).join(' | ')
        : 'N/A';
      const otherWorkText = r.otherWorkItems && r.otherWorkItems.length > 0
        ? r.otherWorkItems.map(ow => `${ow.workType}${ow.location ? ` @ ${ow.location}` : ''}${ow.details ? `: ${ow.details}` : ''}`).join(' | ')
        : 'N/A';
      return [
        r.id,
        b?.fullName || 'Salem',
        r.date,
        r.staffName,
        r.reporterRole || 'staff',
        r.reportType,
        effCalls,
        tc?.todayCalls || 0,
        formatCallDuration(effDur),
        formatCallDuration(effCalls > 0 ? Math.round(effDur / effCalls) : 0),
        tc?.todayFollowUp || 0,
        tc?.todayEnquiry || 0,
        tc?.todayAdmission || 0,
        tc?.callScreenshots?.length ? `Yes (${tc.callScreenshots.length})` : 'No',
        tc?.verifiedBy || 'Not Verified',
        r.totalTeachingSummary || 'N/A',
        teachDetails,
        otherWorkText,
        r.overallRemarks || ''
      ];
    });

    downloadCSV(
      `csk-staff-reports-${selectedBranch}-${periodSlug}.csv`,
      headers,
      rows
    );
  };

  const exportManagerReportsCSV = () => {
    const headers = ['Report ID', 'Branch', 'Date', 'Manager Name', 'Enquiries', 'Admissions', 'Fees Pending (Rs)', 'Pending Breakdown', 'Total Students', 'Absent Students', 'Absent Staff', 'Courses Taught', 'Other Work', 'Notes'];
    const rows = managerReports.map(r => {
      const b = BRANCHES.find(br => br.id === r.branchId);
      const teachDetails = r.teachingItems && r.teachingItems.length > 0
        ? r.teachingItems.map(ti => `${ti.courseName} (${ti.studentCount} students)${ti.topicCovered ? ` - ${ti.topicCovered}` : ''}`).join(' | ')
        : 'N/A';
      const otherWorkText = r.otherWorkItems && r.otherWorkItems.length > 0
        ? r.otherWorkItems.map(ow => `${ow.workType}${ow.location ? ` @ ${ow.location}` : ''}${ow.details ? `: ${ow.details}` : ''}`).join(' | ')
        : 'N/A';
      return [
        r.id,
        b?.fullName || 'Salem',
        r.date,
        r.managerName,
        r.noOfEnquiry,
        r.noOfAdmission,
        r.feesPendingAmount,
        r.feesPendingDetails || '',
        r.totalStudentsInBranch,
        r.noOfAbsentStudents,
        r.noOfAbsentStaff || 0,
        teachDetails,
        otherWorkText,
        r.notes || ''
      ];
    });

    downloadCSV(
      `csk-manager-reports-${selectedBranch}-${periodSlug}.csv`,
      headers,
      rows
    );
  };

  const exportStaffAttendanceCSV = () => {
    const headers = [
      'Attendance ID',
      'Date',
      'Branch / Campus',
      'Full Name',
      'Role',
      'Staff / Manager ID',
      'Phone Number',
      'Shift Login Time',
      'Shift Logout Time',
      'Total Hours / Shift Log',
      'Attendance Status',
      'Permission Details',
      'Leave Details',
      'Leave Category',
      'Leave Status',
      'Leave Days',
      'Check-In Location',
      'Check-Out Location',
      'Selfie Attached (Admin Only)'
    ];

    // 1. Map existing attendance punches with attached leave/permission details
    const punchedRows = staffAttendance.map(a => {
      const u = dbService.getUserById(a.staffId);
      const b = BRANCHES.find(br => br.id === (a.branchId || u?.branchId));
      const isGM = u?.role === 'manager';
      const isBranchMgr = u?.role === 'branch_manager';
      const isAO = u?.role === 'admission_officer';
      const roleText = isGM ? 'Manager' : isBranchMgr ? 'Branch Manager' : isAO ? 'Admission Officer' : (u?.designation || 'Staff / Faculty');

      // Check for matching permission
      const perm = allPermissions.find(p => 
        (p.staffId === a.staffId || p.staffName.toLowerCase() === a.staffName.toLowerCase()) && 
        p.date === a.date
      );
      const permText = perm 
        ? `${perm.permissionType.replace('_', ' ')} (${perm.durationHours} hrs: ${perm.startTime} - ${perm.endTime}) - ${perm.reason} [${perm.status}]`
        : (a.hasPermission || a.permissionReason ? `Permission: ${a.permissionReason} (${a.permissionHours || 1.5} hrs)` : 'None');

      // Check for matching leave
      const leave = allLeaves.find(l => 
        (l.userId === a.staffId || l.userName.toLowerCase() === a.staffName.toLowerCase()) && 
        (a.date >= l.startDate && a.date <= l.endDate)
      );

      const leaveDetails = leave 
        ? `${leave.leaveType.toUpperCase()} Leave (${leave.totalDays} day${leave.totalDays > 1 ? 's' : ''}${leave.isHalfDay ? ' - Half Day' : ''}): ${leave.reason}`
        : 'None';
      const leaveType = leave ? `${leave.leaveType.toUpperCase()} LEAVE` : 'None';
      const leaveStatus = leave ? leave.status.toUpperCase() : 'N/A';
      const leaveDays = leave ? leave.totalDays : 0;

      let attStatus = a.status === 'present' ? 'Present' : (a.status || 'Present');
      if (leave) {
        attStatus = leave.isHalfDay ? 'Half-Day Leave' : 'Present (Leave on Record)';
      }

      return [
        a.id,
        a.date,
        b?.fullName || 'CSK Academy',
        a.staffName,
        roleText,
        u?.staffId || u?.managerId || a.staffId,
        u?.phone || 'N/A',
        a.loginTime || '--:--',
        a.logoutTime || '--:--',
        a.totalHours || (a.status === 'present' ? 'Shift Active / Present' : 'Absent'),
        attStatus,
        permText,
        leaveDetails,
        leaveType,
        leaveStatus,
        leaveDays,
        a.checkInLocation ? `${a.checkInLocation.address || ''} (${a.checkInLocation.latitude}, ${a.checkInLocation.longitude})`.trim() : 'Not captured',
        a.checkOutLocation ? `${a.checkOutLocation.address || ''} (${a.checkOutLocation.latitude}, ${a.checkOutLocation.longitude})`.trim() : 'Not captured',
        (a.checkInSelfie || a.checkOutSelfie) ? 'Yes (Admin Only)' : 'No'
      ];
    });

    // 2. Include any approved/pending leaves that did not have a punch record on that date
    const leaveRows: (string | number)[][] = [];
    allLeaves.forEach(l => {
      // If a specific date is selected, ensure the leave covers this date
      if (selectedDate && (selectedDate < l.startDate || selectedDate > l.endDate)) {
        return;
      }
      const leaveDate = selectedDate || l.startDate;
      // Check if already accounted for in punchedRows on this date
      const alreadyPunched = staffAttendance.some(a => 
        (a.staffId === l.userId || a.staffName.toLowerCase() === l.userName.toLowerCase()) && 
        a.date === leaveDate
      );
      if (!alreadyPunched) {
        const u = dbService.getUserById(l.userId);
        const b = BRANCHES.find(br => br.id === (l.branchId || u?.branchId));
        const roleText = l.userRole === 'manager' ? 'Manager' : l.userRole === 'branch_manager' ? 'Branch Manager' : l.userRole === 'admission_officer' ? 'Admission Officer' : (u?.designation || 'Staff / Faculty');

        leaveRows.push([
          `LEAVE-${l.id}`,
          leaveDate,
          b?.fullName || 'CSK Academy',
          l.userName,
          roleText,
          u?.staffId || u?.managerId || l.userId,
          u?.phone || 'N/A',
          '--:--',
          '--:--',
          '0.0 hrs (On Leave)',
          l.isHalfDay ? 'Half-Day Leave' : 'On Leave',
          'None',
          `${l.leaveType.toUpperCase()} Leave (${l.totalDays} day${l.totalDays > 1 ? 's' : ''}${l.isHalfDay ? ' - Half Day' : ''}): ${l.reason}`,
          `${l.leaveType.toUpperCase()} LEAVE`,
          l.status.toUpperCase(),
          l.totalDays,
          'N/A',
          'N/A',
          'No'
        ]);
      }
    });

    const rows = [...punchedRows, ...leaveRows];

    downloadCSV(
      `csk-staff-and-manager-attendance-${selectedBranch}-${periodSlug}.csv`,
      headers,
      rows
    );
  };

  const exportStudentAttendanceCSV = () => {
    const headers = ['Record ID', 'Branch', 'Date', 'Student Name', 'Course Name', 'In Time', 'Out Time', 'Topic Covered', 'Status', 'Remarks'];
    const rows = studentAttendance.map(a => {
      const b = BRANCHES.find(br => br.id === a.branchId);
      return [
        a.id,
        b?.fullName || 'Salem',
        a.date,
        a.studentName,
        a.courseName,
        a.inTime,
        a.outTime,
        a.topicCovered,
        a.present ? 'Present' : 'Absent',
        a.remarks || ''
      ];
    });

    downloadCSV(
      `csk-student-attendance-${selectedBranch}-${periodSlug}.csv`,
      headers,
      rows
    );
  };

  return (
    <div className="space-y-5">
      {/* Filters Bar */}
      <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-xs flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {/* Section switcher */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-2xl overflow-x-auto no-scrollbar">
            <button
              onClick={() => setReportSection('work_reports')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                reportSection === 'work_reports' 
                  ? 'bg-white text-blue-700 shadow-xs font-bold' 
                  : 'text-slate-600'
              }`}
            >
              Staff Daily Reports ({workReports.length})
            </button>
            <button
              onClick={() => setReportSection('manager_reports')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                reportSection === 'manager_reports' 
                  ? 'bg-white text-amber-800 shadow-xs font-bold' 
                  : 'text-slate-600'
              }`}
            >
              Manager Daily Reports ({managerReports.length})
            </button>
            <button
              onClick={() => setReportSection('staff_attendance')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                reportSection === 'staff_attendance' 
                  ? 'bg-white text-emerald-800 shadow-xs font-bold' 
                  : 'text-slate-600'
              }`}
            >
              <span>Staff &amp; Manager Attendance ({staffAttendance.length})</span>
              {isAdminViewer && (() => {
                const count = staffAttendance.reduce((acc, a) => acc + (a.checkInSelfie ? 1 : 0) + (a.checkOutSelfie ? 1 : 0), 0);
                return count > 0 ? (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-purple-600 text-white text-[10px] font-black">
                    <Camera className="w-2.5 h-2.5" /> {count}
                  </span>
                ) : null;
              })()}
            </button>
            <button
              onClick={() => setReportSection('student_attendance')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                reportSection === 'student_attendance' 
                  ? 'bg-white text-blue-700 shadow-xs font-bold' 
                  : 'text-slate-600'
              }`}
            >
              Student Attendance Logs ({studentAttendance.length})
            </button>
            <button
              onClick={() => setReportSection('leaves_permissions')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                reportSection === 'leaves_permissions' 
                  ? 'bg-white text-purple-700 shadow-xs font-bold' 
                  : 'text-slate-600'
              }`}
            >
              Leaves & Permissions
            </button>
          </div>

          {/* Branch Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-2.5 py-1.5 rounded-xl text-xs">
            <Building2 className="w-3.5 h-3.5 text-blue-600" />
            <select
              value={selectedBranch}
              onChange={e => setSelectedBranch(e.target.value as any)}
              className="bg-transparent outline-hidden font-semibold text-slate-800"
            >
              <option value="all">All 4 Salem Branches</option>
              {BRANCHES.map(b => (
                <option key={b.id} value={b.id}>{b.name} - {b.location}</option>
              ))}
            </select>
          </div>

          {/* Month Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-2.5 py-1.5 rounded-xl text-xs">
            <Calendar className="w-3.5 h-3.5 text-amber-600" />
            <span className="text-slate-500 font-medium">Month:</span>
            <select
              value={hasDateRange ? 'all' : selectedMonth}
              onChange={e => {
                setSelectedMonth(e.target.value);
                setStartDate('');
                setEndDate('');
                setSelectedDate('');
              }}
              className="bg-transparent outline-hidden font-bold text-slate-800"
            >
              <option value="all">All Months</option>
              {availableMonths.map(m => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </div>

          {/* From Date → To Date Range Filter */}
          <div className="flex flex-wrap items-center gap-1.5 bg-blue-50/70 border border-blue-200 px-2.5 py-1.5 rounded-xl text-xs">
            <Filter className="w-3.5 h-3.5 text-blue-600" />
            <span className="text-blue-800 font-bold">From:</span>
            <input
              type="date"
              value={startDate}
              onChange={e => {
                setStartDate(e.target.value);
                setSelectedDate('');
              }}
              max={endDate || undefined}
              className="bg-white border border-blue-200 rounded-lg px-1.5 py-0.5 outline-hidden text-slate-800 font-semibold text-[11px]"
              aria-label="From date"
            />
            <span className="text-blue-800 font-bold">To:</span>
            <input
              type="date"
              value={endDate}
              onChange={e => {
                setEndDate(e.target.value);
                setSelectedDate('');
              }}
              min={startDate || undefined}
              className="bg-white border border-blue-200 rounded-lg px-1.5 py-0.5 outline-hidden text-slate-800 font-semibold text-[11px]"
              aria-label="To date"
            />
            {(startDate || endDate || selectedDate) && (
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                  setSelectedDate('');
                }}
                className="text-[10px] text-rose-600 hover:text-rose-800 font-extrabold ml-0.5 cursor-pointer"
                title="Clear date range filter"
              >
                Clear
              </button>
            )}
          </div>

          {/* Quick Range Presets */}
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl text-[10px] font-bold">
            <button
              type="button"
              onClick={() => applyPresetRange('all')}
              className={`px-2 py-1 rounded-lg cursor-pointer transition-all ${
                !hasDateRange && !selectedDate && selectedMonth === 'all'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => applyPresetRange('this_month')}
              className={`px-2 py-1 rounded-lg cursor-pointer transition-all ${
                !hasDateRange && !selectedDate && selectedMonth === getTodayDate().slice(0, 7)
                  ? 'bg-white text-blue-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => applyPresetRange('last_7')}
              className="px-2 py-1 rounded-lg text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Last 7d
            </button>
            <button
              type="button"
              onClick={() => applyPresetRange('today')}
              className={`px-2 py-1 rounded-lg cursor-pointer transition-all ${
                startDate === getTodayDate() && endDate === getTodayDate()
                  ? 'bg-white text-emerald-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Today
            </button>
          </div>

          {/* Staff filter */}
          {reportSection === 'work_reports' && (
            <select
              value={selectedStaffId}
              onChange={e => setSelectedStaffId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-xl bg-slate-50 outline-hidden font-medium"
            >
              <option value="all">All Staff ({staffList.length})</option>
              {staffList.map(s => (
                <option key={s.id} value={s.id}>{s.name} ({s.jobRole})</option>
              ))}
            </select>
          )}
        </div>

        {/* Export CSV button */}
        {reportSection !== 'leaves_permissions' && (
          <button
            onClick={
              reportSection === 'work_reports' 
                ? exportWorkReportsCSV 
                : reportSection === 'manager_reports' 
                  ? exportManagerReportsCSV 
                  : reportSection === 'staff_attendance'
                    ? exportStaffAttendanceCSV
                    : exportStudentAttendanceCSV
            }
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all shrink-0 self-end lg:self-auto cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>
              {reportSection === 'work_reports'
                ? 'Export Staff Reports CSV'
                : reportSection === 'manager_reports'
                  ? 'Export Manager Reports CSV'
                  : reportSection === 'staff_attendance'
                    ? 'Export Staff & Manager Attendance CSV'
                    : 'Export Student Attendance CSV'}
            </span>
          </button>
        )}
      </div>

      {/* Aggregate KPI ribbon for the selected filter */}
      {reportSection === 'work_reports' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-xs">
            <p className="text-[10px] uppercase font-bold text-slate-400">Total Calls</p>
            <p className="text-xl font-extrabold text-blue-600 mt-0.5">{totalCalls}</p>
            <span className="text-[10px] text-slate-500">Telecalling</span>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-xs">
            <p className="text-[10px] uppercase font-bold text-slate-400">Follow-ups</p>
            <p className="text-xl font-extrabold text-amber-600 mt-0.5">{totalFollowUp}</p>
            <span className="text-[10px] text-slate-500">Scheduled</span>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-xs">
            <p className="text-[10px] uppercase font-bold text-slate-400">Enquiries</p>
            <p className="text-xl font-extrabold text-purple-600 mt-0.5">{totalEnquiries}</p>
            <span className="text-[10px] text-slate-500">Fresh Leads</span>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-xs">
            <p className="text-[10px] uppercase font-bold text-slate-400">Admissions</p>
            <p className="text-xl font-extrabold text-emerald-600 mt-0.5">{totalAdmissions}</p>
            <span className="text-[10px] text-slate-500">Enrolled Today</span>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-xs">
            <p className="text-[10px] uppercase font-bold text-slate-400">Classes Taught</p>
            <p className="text-xl font-extrabold text-indigo-600 mt-0.5">{totalTeachingSessions}</p>
            <span className="text-[10px] text-slate-500">Sessions</span>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-xs">
            <p className="text-[10px] uppercase font-bold text-slate-400">Students Attended</p>
            <p className="text-xl font-extrabold text-teal-600 mt-0.5">{totalStudentsTaught}</p>
            <span className="text-[10px] text-slate-500">In Class Lab</span>
          </div>
        </div>
      )}

      {/* Main List Table */}
      {reportSection === 'leaves_permissions' ? (
        <LeavesPermissionsManager
          viewerRole={
            effectiveRole === 'manager' || effectiveRole === 'branch_manager'
              ? effectiveRole
              : 'admin'
          }
          initialMonth={selectedMonth}
          startDate={startDate}
          endDate={endDate}
        />
      ) : (
      <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-xs space-y-4">
        {reportSection === 'work_reports' ? (
          <div className="space-y-4">
            {isAdminViewer && (
              <BestEmployeeSpotlight
                branchId={selectedBranch}
                selectedMonth={selectedMonth}
                startDate={startDate}
                endDate={endDate}
              />
            )}

            {canViewCallScreenshots && (
              <TelecallerCallSummaryPanel
                branchId={selectedBranch}
                selectedDate={selectedDate || undefined}
                selectedMonth={selectedMonth}
                startDate={startDate}
                endDate={endDate}
                viewerRole={effectiveRole === 'admin' ? 'admin' : 'admission_officer'}
              />
            )}

            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <h3 className="font-bold text-slate-900 text-sm">
                Staff Daily Reports ({workReports.length} records)
              </h3>
              <span className="text-xs text-slate-400 font-semibold">{periodLabel}</span>
            </div>

            {workReports.length === 0 ? (
              <p className="text-xs text-slate-400 py-10 text-center">No reports match the selected branch and date filter.</p>
            ) : (
              <div className="space-y-3">
                {workReports.map(report => {
                  const rBranch = BRANCHES.find(b => b.id === report.branchId);

                  return (
                    <div key={report.id} className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 pb-2">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-xl bg-blue-600 text-white font-bold flex items-center justify-center text-xs">
                            {report.staffName.charAt(0)}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-bold text-slate-900 text-sm">{report.staffName}</p>
                              {rBranch && (
                                <span className="text-[10px] font-bold text-blue-800 bg-blue-100 px-2 py-0.5 rounded-full">
                                  {rBranch.name} ({rBranch.location})
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-500">{report.date}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 self-start sm:self-auto flex-wrap">
                          {(report.reporterRole === 'manager' || report.reporterRole === 'branch_manager') && (
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                              {report.reporterRole === 'manager' ? 'Manager' : 'Branch Manager'}
                            </span>
                          )}
                          <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-700">
                            {report.reportType}
                          </span>
                        </div>
                      </div>

                      {/* Telecalling Box */}
                      {report.telecalling && (() => {
                        const tc = report.telecalling;
                        const effCalls = tc.verifiedCalls !== undefined ? tc.verifiedCalls : (tc.todayCalls || 0);
                        const effDur = tc.verifiedDurationSeconds !== undefined ? tc.verifiedDurationSeconds : (tc.totalCallDurationSeconds || 0);
                        const avgDur = effCalls > 0 ? Math.round(effDur / effCalls) : 0;
                        const isVerified = tc.verifiedCalls !== undefined || tc.verifiedDurationSeconds !== undefined;
                        return (
                        <div className="bg-white p-3 rounded-xl border border-slate-100">
                          <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700 flex-wrap">
                              <PhoneCall className="w-3.5 h-3.5" />
                              <span>Telecalling Performance</span>
                              {isVerified && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full border border-emerald-200">
                                  <CheckCircle className="w-3 h-3" /> Verified by {tc.verifiedBy || 'Admin'}
                                </span>
                              )}
                            </div>
                            {canViewCallScreenshots && (
                              <button
                                type="button"
                                onClick={() => setVerifyReport(report)}
                                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <ScanLine className="w-3 h-3" />
                                {tc.callScreenshots?.length ? 'Calculate from Screenshot' : 'Verify Calls & Duration'}
                              </button>
                            )}
                          </div>
                          <div className={`grid ${canViewCallScreenshots ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-4'} gap-2 text-center text-xs`}>
                            <div className="bg-blue-50/50 p-2 rounded-lg">
                              <p className="text-[10px] text-slate-400">Calls</p>
                              <p className="text-base font-bold text-blue-700">{effCalls}</p>
                              {tc.verifiedCalls !== undefined && tc.verifiedCalls !== tc.todayCalls && (
                                <p className="text-[9px] text-slate-400">rep: {tc.todayCalls}</p>
                              )}
                            </div>
                            {canViewCallScreenshots && (
                              <div className="bg-indigo-50/70 p-2 rounded-lg border border-indigo-200">
                                <p className="text-[10px] text-indigo-700 font-bold">Duration</p>
                                <p className="text-sm font-black text-indigo-950 font-mono mt-0.5">{formatCallDuration(effDur)}</p>
                                <p className="text-[9px] text-indigo-600 font-mono">Avg: {formatCallDuration(avgDur)}</p>
                              </div>
                            )}
                            <div className="bg-amber-50/50 p-2 rounded-lg">
                              <p className="text-[10px] text-slate-400">Follow-up</p>
                              <p className="text-base font-bold text-amber-700">{tc.todayFollowUp}</p>
                            </div>
                            <div className="bg-purple-50/50 p-2 rounded-lg">
                              <p className="text-[10px] text-slate-400">Enquiry</p>
                              <p className="text-base font-bold text-purple-700">{tc.todayEnquiry}</p>
                            </div>
                            <div className="bg-emerald-50/50 p-2 rounded-lg">
                              <p className="text-[10px] text-slate-400">Admission</p>
                              <p className="text-base font-bold text-emerald-700">{tc.todayAdmission}</p>
                            </div>
                          </div>
                          {tc.notes && (
                            <p className="text-[11px] text-slate-600 mt-2 bg-slate-50 p-2 rounded-lg">
                              <span className="font-semibold text-slate-700">Notes:</span> {tc.notes}
                            </p>
                          )}

                          {/* Phone Call Log Screenshots — Strictly visible ONLY to Admins & Admission Officer */}
                          {tc.callScreenshots && tc.callScreenshots.length > 0 && (
                            canViewCallScreenshots ? (
                              <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-1.5">
                                <div className="flex items-center justify-between flex-wrap gap-1">
                                  <span className="text-[10px] font-extrabold uppercase text-indigo-800 flex items-center gap-1">
                                    <Lock className="w-3 h-3 text-indigo-600" />
                                    Phone Call Log Screenshots ({tc.callScreenshots.length})
                                  </span>
                                  <span className="text-[9px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                                    Admin &amp; Admission Officer Only
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {tc.callScreenshots.map((src, sIdx) => (
                                    <button
                                      key={sIdx}
                                      type="button"
                                      onClick={() => setPreviewScreenshot({
                                        src,
                                        title: `${report.staffName} — Call Log Screenshot #${sIdx + 1}`,
                                        subtitle: `${report.date} • ${effCalls} calls • ${rBranch?.location || 'Salem'}`
                                      })}
                                      className="group relative rounded-xl overflow-hidden border border-indigo-200 hover:border-indigo-400 bg-slate-900 shadow-2xs cursor-pointer transition-all"
                                      title="Tap to inspect full call log screenshot"
                                    >
                                      <img
                                        src={src}
                                        alt={`Call log #${sIdx + 1}`}
                                        className="w-16 h-20 object-cover opacity-95 group-hover:opacity-100"
                                      />
                                      <span className="absolute bottom-0 inset-x-0 bg-black/70 text-white text-[9px] font-bold py-0.5 text-center">
                                        #{sIdx + 1} Zoom
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <div className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 border border-indigo-200 rounded-xl text-[10px] font-bold text-indigo-800">
                                <Lock className="w-3 h-3" />
                                {tc.callScreenshots.length} Phone Screenshot(s) Attached (Admin &amp; Admission Officer Only)
                              </div>
                            )
                          )}
                          {tc.callScreenshotsDeletedReason === 'auto_eod_scanned' && (!tc.callScreenshots || tc.callScreenshots.length === 0) && (
                            <div className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-xl text-[10px] font-semibold text-slate-600">
                              <CheckCircle className="w-3 h-3 text-emerald-600" />
                              {tc.callScreenshotsDeletedCount || 1} Screenshot(s) auto-scanned &amp; permanently deleted (End of Day)
                            </div>
                          )}
                        </div>
                        );
                      })()}

                      {/* Total Teaching Done Summary */}
                      {report.totalTeachingSummary && (
                        <div className="bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl text-xs flex items-center justify-between">
                          <span className="font-extrabold text-emerald-950 text-xs">Total Teaching Done on that day:</span>
                          <span className="font-mono font-bold text-xs bg-white text-emerald-900 px-2.5 py-1 rounded-lg border border-emerald-300 shadow-2xs">
                            {report.totalTeachingSummary}
                          </span>
                        </div>
                      )}

                      {/* Teaching Classes Box */}
                      {report.teachingItems && (
                        <div className="bg-white p-3 rounded-xl border border-slate-100 space-y-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                            <BookOpen className="w-3.5 h-3.5" />
                            <span>Classes Taught ({report.teachingItems.length})</span>
                          </div>
                          {report.teachingItems.map((item, idx) => (
                            <div key={idx} className="p-2.5 bg-emerald-50/40 border border-emerald-100 rounded-xl text-xs space-y-1">
                              <div className="flex justify-between items-center font-bold text-emerald-900">
                                <span>{item.courseName}</span>
                                <span className="text-[11px] font-mono font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                                  {item.studentCount} Students
                                </span>
                              </div>
                              {item.topicCovered && (
                                <p className="text-[11px] text-slate-700">
                                  <span className="font-semibold text-slate-800">Topic:</span> {item.topicCovered}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Other Work Box (College Visit, Workshop, etc.) */}
                      {report.otherWorkItems && report.otherWorkItems.length > 0 && (
                        <div className="bg-amber-50/70 p-3 rounded-xl border border-amber-200 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                            <MapPin className="w-3.5 h-3.5 text-amber-700" />
                            <span>Other Work Done ({report.otherWorkItems.length})</span>
                          </div>
                          {report.otherWorkItems.map((ow, idx) => (
                            <div key={idx} className="bg-white p-2.5 rounded-xl border border-amber-100 text-xs space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-extrabold text-amber-900">{ow.workType}</span>
                                {ow.location && (
                                  <span className="text-[10px] font-semibold bg-amber-50 text-amber-800 px-2 py-0.5 rounded-full border border-amber-200">
                                    {ow.location}
                                  </span>
                                )}
                              </div>
                              {ow.details && <p className="text-[11px] text-slate-700">{ow.details}</p>}
                            </div>
                          ))}
                        </div>
                      )}

                      {report.overallRemarks && (
                        <p className="text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-700">Remarks:</span> {report.overallRemarks}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : reportSection === 'manager_reports' ? (
          /* Manager Daily Reports Table */
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <h3 className="font-bold text-slate-900 text-sm">
                Manager Daily Reports ({managerReports.length} records)
              </h3>
              <span className="text-xs text-slate-400 font-semibold">{periodLabel}</span>
            </div>

            {managerReports.length === 0 ? (
              <p className="text-xs text-slate-400 py-10 text-center">No manager reports match the selected branch and month filter.</p>
            ) : (
              <div className="space-y-3">
                {managerReports.map(rep => {
                  const b = BRANCHES.find(br => br.id === rep.branchId);

                  return (
                    <div key={rep.id} className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 pb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900">{rep.date}</span>
                          <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                            {b?.name} ({b?.location})
                          </span>
                        </div>
                        <span className="text-xs text-slate-500 font-medium">
                          Manager: <strong className="text-slate-800">{rep.managerName}</strong>
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs">
                        <div className="bg-white p-2.5 rounded-xl border border-blue-100">
                          <p className="text-[10px] text-blue-600 font-semibold">Total Students</p>
                          <p className="text-base font-black text-blue-800">{rep.totalStudentsInBranch}</p>
                        </div>
                        <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                          <p className="text-[10px] text-slate-400 font-semibold">Enquiries</p>
                          <p className="text-base font-black text-amber-600">{rep.noOfEnquiry}</p>
                        </div>
                        <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                          <p className="text-[10px] text-slate-400 font-semibold">Admissions</p>
                          <p className="text-base font-black text-emerald-600">{rep.noOfAdmission}</p>
                        </div>
                        <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                          <p className="text-[10px] text-slate-400 font-semibold">Pending Fees</p>
                          <p className="text-sm font-black text-rose-600 font-mono">₹{rep.feesPendingAmount.toLocaleString()}</p>
                        </div>
                        <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                          <p className="text-[10px] text-slate-400 font-semibold">Absent (Stu/Stf)</p>
                          <p className="text-sm font-bold text-slate-700">{rep.noOfAbsentStudents} / {rep.noOfAbsentStaff || 0}</p>
                        </div>
                      </div>

                      {rep.feesPendingDetails && (
                        <div className="p-2.5 bg-white rounded-xl border border-slate-100 text-xs">
                          <span className="font-bold text-slate-800">Fees Pending Details:</span>
                          <p className="text-[11px] text-slate-600 mt-0.5">{rep.feesPendingDetails}</p>
                        </div>
                      )}

                      {rep.teachingItems && rep.teachingItems.length > 0 && (
                        <div className="bg-emerald-50/60 p-3 rounded-xl border border-emerald-200 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between font-bold text-emerald-900">
                            <span className="flex items-center gap-1.5">
                              <BookOpen className="w-3.5 h-3.5 text-emerald-700" />
                              Courses Taught ({rep.teachingItems.length})
                            </span>
                            {rep.totalTeachingSummary && (
                              <span className="font-mono text-[10px] bg-white px-2 py-0.5 rounded-md border border-emerald-200">
                                {rep.totalTeachingSummary}
                              </span>
                            )}
                          </div>
                          {rep.teachingItems.map((ti, idx) => (
                            <div key={idx} className="flex justify-between gap-2 bg-white p-2 rounded-lg border border-emerald-100">
                              <span className="font-semibold text-slate-800">
                                {ti.courseName}{ti.topicCovered ? ` — ${ti.topicCovered}` : ''}
                              </span>
                              <span className="font-bold text-emerald-800 shrink-0">{ti.studentCount} Students</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {rep.otherWorkItems && rep.otherWorkItems.length > 0 && (
                        <div className="bg-amber-50/70 p-3 rounded-xl border border-amber-200 space-y-1.5 text-xs">
                          <p className="font-bold text-amber-900 flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-amber-700" />
                            Other Work Done ({rep.otherWorkItems.length})
                          </p>
                          {rep.otherWorkItems.map((ow, idx) => (
                            <div key={idx} className="bg-white p-2 rounded-lg border border-amber-100">
                              <span className="font-extrabold text-amber-900">{ow.workType}</span>
                              {ow.location && <span className="text-[11px] text-amber-800"> • {ow.location}</span>}
                              {ow.details && <p className="text-[11px] text-slate-700 mt-0.5">{ow.details}</p>}
                            </div>
                          ))}
                        </div>
                      )}

                      {rep.notes && (
                        <p className="text-[11px] text-slate-600 italic">
                          <strong className="not-italic text-slate-700 font-semibold">Manager Remarks:</strong> {rep.notes}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : reportSection === 'staff_attendance' ? (
          /* Staff & Manager Shift Attendance Table */
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Staff & Manager Shift Attendance ({staffAttendance.length} records)
                </h3>
                <p className="text-xs text-slate-500">
                  Daily shift punch logs for all branch managers and teaching/telecalling staff
                </p>
              </div>
              <span className="text-xs text-slate-400 font-semibold">{periodLabel}</span>
            </div>

            {staffAttendance.length === 0 ? (
              <p className="text-xs text-slate-400 py-10 text-center">No staff or manager shift attendance logs for this branch and date.</p>
            ) : (
              <div className="space-y-3">
                {staffAttendance.map(att => {
                  const u = dbService.getUserById(att.staffId);
                  const sBranch = BRANCHES.find(b => b.id === (att.branchId || u?.branchId));
                  const isGM = u?.role === 'manager';
                  const isBranchMgr = u?.role === 'branch_manager';
                  const isAO = u?.role === 'admission_officer';
                  const matchingLeave = allLeaves.find(l => 
                    (l.userId === att.staffId || l.userName.toLowerCase() === att.staffName.toLowerCase()) && 
                    (att.date >= l.startDate && att.date <= l.endDate)
                  );

                  return (
                    <div key={att.id} className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-slate-900 text-sm">{att.staffName}</span>
                          <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                            isGM
                              ? 'bg-indigo-100 text-indigo-900 border border-indigo-200'
                              : isBranchMgr
                                ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                : isAO
                                  ? 'bg-teal-100 text-teal-900 border border-teal-200'
                                  : 'bg-blue-100 text-blue-900 border border-blue-200'
                          }`}>
                            {isGM ? 'Manager' : isBranchMgr ? 'Branch Manager' : isAO ? 'Admission Officer' : (u?.designation || 'Staff Faculty')}
                          </span>
                          {sBranch && (
                            <span className="text-[10px] font-semibold text-slate-600 bg-white px-2 py-0.5 rounded-full border border-slate-200">
                              {sBranch.name} ({sBranch.location})
                            </span>
                          )}
                          <span className="text-[10px] text-slate-400">• {att.date}</span>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          <span className="font-mono">ID: {u?.staffId || u?.managerId || att.staffId}</span>
                          {u?.phone && <span>Phone: <strong className="text-slate-700 font-mono">{u.phone}</strong></span>}
                          {u?.email && <span>Email: <strong className="text-slate-700">{u.email}</strong></span>}
                        </div>

                        {(att.hasPermission || att.permissionReason) && (
                          <div className="mt-1 p-2 bg-purple-50 border border-purple-200/80 rounded-xl text-[11px] text-purple-900">
                            <strong>🎫 Permission Taken:</strong> {att.permissionReason} ({att.permissionHours || 1.5} hrs)
                          </div>
                        )}

                        {matchingLeave && (
                          <div className="mt-1 p-2 bg-amber-50 border border-amber-200/80 rounded-xl text-[11px] text-amber-900">
                            <strong>🏖️ Leave on Record:</strong> {matchingLeave.leaveType.toUpperCase()} ({matchingLeave.totalDays} day{matchingLeave.totalDays > 1 ? 's' : ''}{matchingLeave.isHalfDay ? ' - Half Day' : ''}) • Status: <span className="font-bold uppercase">{matchingLeave.status}</span> • Reason: {matchingLeave.reason}
                          </div>
                        )}

                        {/* GPS Locations (Check-in & Check-out) */}
                        {(att.checkInLocation || att.checkOutLocation) && (
                          <div className="mt-1.5 flex flex-wrap gap-2">
                            {att.checkInLocation && (
                              <a
                                href={`https://maps.google.com/?q=${att.checkInLocation.latitude},${att.checkInLocation.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl text-[11px] text-rose-900 font-semibold transition-colors"
                              >
                                <MapPin className="w-3 h-3 text-rose-600 shrink-0" />
                                <span className="truncate max-w-[200px]">
                                  In: {att.checkInLocation.address || `${att.checkInLocation.latitude}, ${att.checkInLocation.longitude}`}
                                </span>
                                <ExternalLink className="w-2.5 h-2.5 text-rose-500 shrink-0" />
                              </a>
                            )}
                            {att.checkOutLocation && (
                              <a
                                href={`https://maps.google.com/?q=${att.checkOutLocation.latitude},${att.checkOutLocation.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl text-[11px] text-amber-900 font-semibold transition-colors"
                              >
                                <MapPin className="w-3 h-3 text-amber-600 shrink-0" />
                                <span className="truncate max-w-[200px]">
                                  Out: {att.checkOutLocation.address || `${att.checkOutLocation.latitude}, ${att.checkOutLocation.longitude}`}
                                </span>
                                <ExternalLink className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                              </a>
                            )}
                          </div>
                        )}

                        {/* Selfie Photos — STRICTLY VISIBLE ONLY TO ADMINS; AUTO-DELETED AFTER 12H OR AFTER VIEW */}
                        {(att.checkInSelfie || att.checkOutSelfie || att.checkInSelfieDeletedReason || att.checkOutSelfieDeletedReason) && (
                          isAdminViewer ? (
                            <div className="mt-2 flex flex-wrap items-center gap-2.5">
                              {att.checkInSelfie && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewSelfie({
                                    attendanceId: att.id,
                                    which: 'check_in',
                                    src: att.checkInSelfie!,
                                    title: `${att.staffName} — Check-In Selfie`,
                                    subtitle: `${att.date} at ${att.loginTime}${att.checkInLocation?.address ? ` • ${att.checkInLocation.address}` : ''}`
                                  })}
                                  className="group relative flex items-center gap-2 p-1.5 pr-2.5 bg-white border border-purple-200 hover:border-purple-400 rounded-xl transition-all cursor-pointer shadow-2xs"
                                >
                                  <img
                                    src={att.checkInSelfie}
                                    alt={`${att.staffName} Check-In`}
                                    className="w-11 h-11 rounded-lg object-cover border border-slate-200"
                                  />
                                  <div className="text-left">
                                    <span className="text-[10px] font-extrabold text-purple-800 flex items-center gap-1">
                                      <Camera className="w-3 h-3" /> In Selfie
                                    </span>
                                    <span className="text-[9px] text-rose-600 font-semibold block">
                                      {getRemainingSelfieLabel(att.checkInSelfieCapturedAt, att.timestamp)}
                                    </span>
                                    <span className="text-[9px] text-slate-400 group-hover:text-purple-600">View once &amp; delete</span>
                                  </div>
                                </button>
                              )}
                              {!att.checkInSelfie && att.checkInSelfieDeletedReason && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-xl text-[10px] font-semibold text-slate-600">
                                  <Lock className="w-3 h-3 text-slate-400" />
                                  {att.checkInSelfieDeletedReason === 'viewed_by_admin'
                                    ? `In Selfie viewed & deleted by ${att.checkInSelfieViewedBy || 'Admin'}`
                                    : 'In Selfie auto-deleted (12h expired)'}
                                </span>
                              )}

                              {att.checkOutSelfie && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewSelfie({
                                    attendanceId: att.id,
                                    which: 'check_out',
                                    src: att.checkOutSelfie!,
                                    title: `${att.staffName} — Check-Out Selfie`,
                                    subtitle: `${att.date} at ${att.logoutTime || '--:--'}${att.checkOutLocation?.address ? ` • ${att.checkOutLocation.address}` : ''}`
                                  })}
                                  className="group relative flex items-center gap-2 p-1.5 pr-2.5 bg-white border border-amber-200 hover:border-amber-400 rounded-xl transition-all cursor-pointer shadow-2xs"
                                >
                                  <img
                                    src={att.checkOutSelfie}
                                    alt={`${att.staffName} Check-Out`}
                                    className="w-11 h-11 rounded-lg object-cover border border-slate-200"
                                  />
                                  <div className="text-left">
                                    <span className="text-[10px] font-extrabold text-amber-800 flex items-center gap-1">
                                      <Camera className="w-3 h-3" /> Out Selfie
                                    </span>
                                    <span className="text-[9px] text-rose-600 font-semibold block">
                                      {getRemainingSelfieLabel(att.checkOutSelfieCapturedAt, att.timestamp)}
                                    </span>
                                    <span className="text-[9px] text-slate-400 group-hover:text-amber-600">View once &amp; delete</span>
                                  </div>
                                </button>
                              )}
                              {!att.checkOutSelfie && att.checkOutSelfieDeletedReason && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-xl text-[10px] font-semibold text-slate-600">
                                  <Lock className="w-3 h-3 text-slate-400" />
                                  {att.checkOutSelfieDeletedReason === 'viewed_by_admin'
                                    ? `Out Selfie viewed & deleted by ${att.checkOutSelfieViewedBy || 'Admin'}`
                                    : 'Out Selfie auto-deleted (12h expired)'}
                                </span>
                              )}
                            </div>
                          ) : (att.checkInSelfie || att.checkOutSelfie) ? (
                            <div className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 bg-purple-50 border border-purple-200 rounded-xl text-[10px] font-bold text-purple-800">
                              <Lock className="w-3 h-3" />
                              Selfie Attached (Admin Only • Auto-deletes in 12h)
                            </div>
                          ) : null
                        )}
                      </div>

                      <div className="flex items-center gap-3 sm:text-right shrink-0">
                        <div className="bg-white p-2.5 rounded-xl border border-slate-200 font-mono text-xs space-y-0.5">
                          <div className="flex sm:justify-end gap-2">
                            <span className="text-slate-400">Shift In:</span>
                            <span className="font-bold text-slate-800">{att.loginTime || '--:--'}</span>
                          </div>
                          <div className="flex sm:justify-end gap-2">
                            <span className="text-slate-400">Shift Out:</span>
                            <span className="font-bold text-slate-800">{att.logoutTime || '--:--'}</span>
                          </div>
                        </div>

                        <span className={`text-[10px] font-bold px-2.5 py-1.5 rounded-xl border shrink-0 ${
                          att.logoutTime 
                            ? 'bg-slate-100 text-slate-700 border-slate-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}>
                          {att.logoutTime ? 'Shift Completed' : 'Shift Active / Present'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Student Attendance Table */
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <h3 className="font-bold text-slate-900 text-sm">
                Student Attendance Logs ({studentAttendance.length} records)
              </h3>
              <span className="text-xs text-slate-400 font-semibold">{periodLabel}</span>
            </div>

            {studentAttendance.length === 0 ? (
              <p className="text-xs text-slate-400 py-10 text-center">No student attendance logs for this branch and date.</p>
            ) : (
              <div className="space-y-2.5">
                {studentAttendance.map(att => {
                  const sBranch = BRANCHES.find(b => b.id === att.branchId);

                  return (
                    <div key={att.id} className="p-3 bg-slate-50 border border-slate-100 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900">{att.studentName}</span>
                          {sBranch && (
                            <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">
                              {sBranch.name} ({sBranch.location})
                            </span>
                          )}
                          <span className="text-[10px] text-slate-500">• {att.date}</span>
                          <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                            att.present ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
                          }`}>
                            {att.present ? 'Present' : 'Absent'}
                          </span>
                        </div>
                        <p className="text-blue-700 font-semibold">{att.courseName}</p>
                        <p className="text-slate-600">
                          <span className="font-medium text-slate-800">Topic Covered:</span> {att.topicCovered}
                        </p>
                        {att.remarks && <p className="text-[10px] text-slate-400">{att.remarks}</p>}
                      </div>

                      <div className="text-left sm:text-right shrink-0 font-mono text-[11px] bg-white sm:bg-transparent p-2 sm:p-0 rounded-xl border sm:border-0 border-slate-200">
                        <p>In: <span className="font-bold text-slate-800">{att.inTime}</span></p>
                        <p>Out: <span className="font-bold text-slate-800">{att.outTime}</span></p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* ADMIN-ONLY SELFIE PREVIEW LIGHTBOX (Deletes immediately on close) */}
      {isAdminViewer && previewSelfie && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeAndDeleteSelfie}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full p-4 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-200">
                  <Lock className="w-2.5 h-2.5" /> Admin Only • View-Once Photo
                </span>
                <h4 className="font-extrabold text-slate-900 text-sm mt-1">{previewSelfie.title}</h4>
                <p className="text-[11px] text-slate-500">{previewSelfie.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={closeAndDeleteSelfie}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full cursor-pointer"
                title="Close & permanently delete photo"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-2xl overflow-hidden bg-slate-900 border border-slate-200">
              <img src={previewSelfie.src} alt={previewSelfie.title} className="w-full max-h-[60vh] object-contain" />
            </div>
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-[11px] text-rose-800 font-semibold">
              This selfie will be <strong>permanently deleted</strong> from this device and cloud once you close this preview (it also auto-expires after 12 hours).
            </div>
            <button
              type="button"
              onClick={closeAndDeleteSelfie}
              className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-extrabold cursor-pointer transition-colors"
            >
              Done &amp; Permanently Delete Photo
            </button>
          </div>
        </div>
      )}

      {/* CALL LOG SCREENSHOT LIGHTBOX (ADMIN & ADMISSION OFFICER ONLY) */}
      {canViewCallScreenshots && previewScreenshot && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewScreenshot(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-4 shadow-2xl space-y-3 max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 shrink-0">
              <div>
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                  <Lock className="w-2.5 h-2.5" /> Admin &amp; Admission Officer Only
                </span>
                <h4 className="font-extrabold text-slate-900 text-sm mt-1">{previewScreenshot.title}</h4>
                <p className="text-[11px] text-slate-500">{previewScreenshot.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewScreenshot(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-2xl overflow-auto bg-slate-900 border border-slate-200 flex-1 flex items-center justify-center">
              <img src={previewScreenshot.src} alt={previewScreenshot.title} className="w-full max-h-[70vh] object-contain" />
            </div>
          </div>
        </div>
      )}

      {/* Call Count & Duration OCR Calculator Modal */}
      {canViewCallScreenshots && verifyReport && (
        <CallDurationVerifyModal
          report={verifyReport}
          verifierName={currentUser?.name || (effectiveRole === 'admin' ? 'Admin' : 'Admission Officer')}
          onClose={() => setVerifyReport(null)}
          onSaved={() => setDbVersion(v => v + 1)}
        />
      )}
    </div>
  );
};
