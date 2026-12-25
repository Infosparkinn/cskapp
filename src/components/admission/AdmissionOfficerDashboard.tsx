import React, { useState, useEffect } from 'react';
import {
  PhoneCall,
  Users,
  FileText,
  Clock,
  Building2,
  Search,
  Calendar,
  Download,
  Phone,
  Mail,
  IdCard,
  Award,
  MapPin,
  Lock,
  ExternalLink,
  Bell,
  BarChart3,
  TrendingUp,
  CheckCircle2,
  ShieldCheck,
  Image as ImageIcon,
  X,
  ScanLine,
  ClipboardList
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { dbService, BRANCHES, getTodayDate, downloadCSV, formatCallDuration } from '../../services/db';
import { CRMManager } from '../crm/CRMManager';
import { NoticeBoardManager } from '../erp/NoticeBoardManager';
import { StaffAttendanceCard } from '../staff/StaffAttendanceCard';
import { StaffDailyReportForm } from '../staff/StaffDailyReportForm';
import { TelecallerCallSummaryPanel, CallDurationVerifyModal } from '../common/TelecallerCallSummaryPanel';
import type { BranchId, DailyWorkReport } from '../../types';

export const AdmissionOfficerDashboard: React.FC = () => {
  const { currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState<'overview' | 'my_report' | 'crm' | 'telecallers' | 'reports' | 'attendance' | 'notices'>('overview');
  const [selectedBranch, setSelectedBranch] = useState<BranchId | 'all'>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewScreenshot, setPreviewScreenshot] = useState<{ src: string; title: string; subtitle: string } | null>(null);
  const [verifyReport, setVerifyReport] = useState<DailyWorkReport | null>(null);
  const [dbVersion, setDbVersion] = useState(0);

  useEffect(() => {
    const handleDbChange = () => setDbVersion(v => v + 1);
    window.addEventListener('educenter-db-change', handleDbChange);
    return () => window.removeEventListener('educenter-db-change', handleDbChange);
  }, []);

  if (!currentUser) return null;

  const todayStr = getTodayDate();

  // STRICT SCOPE: ONLY Telecallers (staff with jobRole === 'telecalling' or 'both')
  const telecallers = dbService.getTelecallerList(selectedBranch);
  const telecallerIds = new Set(telecallers.map(t => t.id));

  // Filter reports strictly to telecallers
  const telecallerReports = dbService
    .getWorkReports(
      selectedDate || undefined,
      undefined,
      selectedBranch,
      selectedMonth !== 'all' ? selectedMonth : undefined
    )
    .filter(r => telecallerIds.has(r.staffId) || r.reportType === 'telecalling');

  // Filter attendance strictly to telecallers
  const telecallerAttendance = dbService
    .getStaffAttendance(
      selectedDate || undefined,
      selectedBranch,
      selectedMonth !== 'all' ? selectedMonth : undefined
    )
    .filter(a => telecallerIds.has(a.staffId));

  const todayTelecallerAttendance = dbService
    .getStaffAttendance(todayStr, selectedBranch)
    .filter(a => telecallerIds.has(a.staffId));

  // Aggregate KPIs for telecallers (prefers verified screenshot totals when calculated)
  let totalCalls = 0;
  let totalCallDurationSeconds = 0;
  let totalFollowUps = 0;
  let totalEnquiries = 0;
  let totalAdmissions = 0;
  telecallerReports.forEach(r => {
    if (r.telecalling) {
      totalCalls += r.telecalling.verifiedCalls !== undefined ? r.telecalling.verifiedCalls : (r.telecalling.todayCalls || 0);
      totalCallDurationSeconds += r.telecalling.verifiedDurationSeconds !== undefined
        ? r.telecalling.verifiedDurationSeconds
        : (r.telecalling.totalCallDurationSeconds || 0);
      totalFollowUps += r.telecalling.todayFollowUp || 0;
      totalEnquiries += r.telecalling.todayEnquiry || 0;
      totalAdmissions += r.telecalling.todayAdmission || 0;
    }
  });

  const conversionRate = totalEnquiries > 0 ? ((totalAdmissions / totalEnquiries) * 100).toFixed(1) : '0.0';

  const filteredTelecallers = telecallers.filter(t =>
    t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    t.phone.includes(searchQuery) ||
    t.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (t.staffId && t.staffId.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const handleExportTelecallerReports = () => {
    const headers = ['Report ID', 'Date', 'Campus', 'Telecaller Name', 'Staff ID', 'Effective Calls', 'Reported Calls', 'Total Call Duration', 'Avg Call Duration', 'Follow-Ups', 'Enquiries', 'Admissions', 'Call Screenshots', 'Verified By', 'Remarks'];
    const rows = telecallerReports.map(r => {
      const b = BRANCHES.find(br => br.id === r.branchId);
      const u = telecallers.find(t => t.id === r.staffId);
      const tc = r.telecalling;
      const effCalls = tc?.verifiedCalls !== undefined ? tc.verifiedCalls : (tc?.todayCalls || 0);
      const effDur = tc?.verifiedDurationSeconds !== undefined ? tc.verifiedDurationSeconds : (tc?.totalCallDurationSeconds || 0);
      return [
        r.id,
        r.date,
        b?.fullName || 'CSK Academy',
        r.staffName,
        u?.staffId || r.staffId,
        effCalls,
        tc?.todayCalls || 0,
        formatCallDuration(effDur),
        formatCallDuration(effCalls > 0 ? Math.round(effDur / effCalls) : 0),
        tc?.todayFollowUp || 0,
        tc?.todayEnquiry || 0,
        tc?.todayAdmission || 0,
        tc?.callScreenshots?.length ? `Yes (${tc.callScreenshots.length})` : 'No',
        tc?.verifiedBy || 'Not Verified',
        r.overallRemarks || ''
      ];
    });
    downloadCSV(`csk-telecaller-reports-${selectedBranch}-${selectedMonth || 'all'}.csv`, headers, rows);
  };

  const handleExportTelecallerAttendance = () => {
    const headers = ['Attendance ID', 'Date', 'Campus', 'Telecaller Name', 'Staff ID', 'Phone', 'Login Time', 'Logout Time', 'Total Hours', 'Check-In Location', 'Check-Out Location'];
    const rows = telecallerAttendance.map(a => {
      const b = BRANCHES.find(br => br.id === a.branchId);
      const u = telecallers.find(t => t.id === a.staffId);
      return [
        a.id,
        a.date,
        b?.fullName || 'CSK Academy',
        a.staffName,
        u?.staffId || a.staffId,
        u?.phone || 'N/A',
        a.loginTime || '--:--',
        a.logoutTime || '--:--',
        a.totalHours || 'In Progress',
        a.checkInLocation ? `${a.checkInLocation.address || ''} (${a.checkInLocation.latitude}, ${a.checkInLocation.longitude})`.trim() : 'Not captured',
        a.checkOutLocation ? `${a.checkOutLocation.address || ''} (${a.checkOutLocation.latitude}, ${a.checkOutLocation.longitude})`.trim() : 'Not captured'
      ];
    });
    downloadCSV(`csk-telecaller-attendance-${selectedBranch}-${selectedMonth || 'all'}.csv`, headers, rows);
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-teal-700 via-cyan-800 to-slate-900 rounded-3xl p-5 sm:p-6 text-white shadow-xl relative overflow-hidden">
        <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-white/10 blur-xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center text-white text-2xl font-black shadow-inner">
              {currentUser.name.charAt(0)}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">{currentUser.name}</h2>
                <span className="bg-teal-300 text-teal-950 text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" /> Admission Officer
                </span>
                <span className="bg-white/20 text-white border border-white/30 text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full">
                  Telecaller Team Only
                </span>
              </div>
              <p className="text-cyan-100 text-xs sm:text-sm font-medium mt-0.5">
                {currentUser.designation || 'Admission Officer (Telecalling Head)'} • Salem Campuses
              </p>
              <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-cyan-100/90">
                <span className="flex items-center gap-1 font-mono">
                  <IdCard className="w-3.5 h-3.5" /> ID: {currentUser.managerId || currentUser.id}
                </span>
                <span className="flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5" /> {currentUser.phone}
                </span>
                <span className="flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5" /> {currentUser.email}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 bg-black/20 backdrop-blur-md p-3 rounded-2xl border border-white/15 text-xs w-full md:w-auto">
            <div>
              <p className="text-cyan-200 text-[10px] font-semibold uppercase">Telecallers</p>
              <p className="text-base font-bold text-white mt-0.5">{telecallers.length} Staff</p>
            </div>
            <div>
              <p className="text-cyan-200 text-[10px] font-semibold uppercase">Present Today</p>
              <p className="text-base font-bold text-emerald-300 mt-0.5">{todayTelecallerAttendance.length} / {telecallers.length}</p>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="relative z-10 mt-5 flex items-center gap-1 bg-black/20 p-1.5 rounded-2xl max-w-full border border-white/15 overflow-x-auto no-scrollbar">
          {[
            { key: 'overview', label: 'Overview & KPIs', icon: BarChart3 },
            { key: 'my_report', label: 'My Work Report', icon: ClipboardList },
            { key: 'crm', label: 'CRM & Follow-ups', icon: PhoneCall },
            { key: 'telecallers', label: `Telecaller Staff (${telecallers.length})`, icon: Users },
            { key: 'reports', label: `Telecaller Reports (${telecallerReports.length})`, icon: FileText },
            { key: 'attendance', label: 'Shift Attendance', icon: Clock },
            { key: 'notices', label: 'Notice Board', icon: Bell }
          ].map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key as any)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  activeTab === tab.key
                    ? 'bg-white text-teal-900 shadow-md'
                    : 'text-cyan-100 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Shared Filters Bar (Branch, Month, Date) */}
      {activeTab !== 'crm' && activeTab !== 'notices' && activeTab !== 'my_report' && (
        <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
              <Building2 className="w-3.5 h-3.5 text-teal-600" />
              <select
                value={selectedBranch}
                onChange={e => setSelectedBranch(e.target.value as BranchId | 'all')}
                className="bg-transparent font-bold text-slate-800 outline-hidden cursor-pointer"
              >
                <option value="all">All 4 Salem Campuses</option>
                {BRANCHES.map(b => (
                  <option key={b.id} value={b.id}>{b.name} - {b.location}</option>
                ))}
              </select>
            </div>

            {activeTab !== 'telecallers' && (
              <>
                <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="month"
                    value={selectedMonth === 'all' ? '' : selectedMonth}
                    onChange={e => setSelectedMonth(e.target.value || 'all')}
                    className="bg-transparent font-bold text-slate-800 outline-hidden"
                  />
                </div>
                <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={e => setSelectedDate(e.target.value)}
                    className="bg-transparent font-bold text-slate-800 outline-hidden"
                  />
                  {selectedDate && (
                    <button
                      onClick={() => setSelectedDate('')}
                      className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-800 bg-teal-50 px-3 py-1 rounded-xl border border-teal-200">
            <Lock className="w-3 h-3" /> Scope: Telecallers Only • Selfies Admin Only
          </span>
        </div>
      )}

      {/* TAB 1: OVERVIEW & KPIs */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-slate-500">Total Calls Logged</p>
              <p className="text-2xl font-black text-blue-900 mt-1">{totalCalls}</p>
              <p className="text-[10px] text-indigo-700 font-bold mt-0.5 font-mono">
                Talk time: {formatCallDuration(totalCallDurationSeconds)}
              </p>
            </div>
            <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-slate-500">Follow-Ups</p>
              <p className="text-2xl font-black text-amber-700 mt-1">{totalFollowUps}</p>
              <p className="text-[10px] text-amber-600 font-semibold mt-0.5">Scheduled &amp; done</p>
            </div>
            <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-slate-500">Enquiries</p>
              <p className="text-2xl font-black text-purple-800 mt-1">{totalEnquiries}</p>
              <p className="text-[10px] text-purple-600 font-semibold mt-0.5">Interested leads</p>
            </div>
            <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-slate-500">Admissions ({conversionRate}%)</p>
              <p className="text-2xl font-black text-emerald-700 mt-1 flex items-center gap-1.5">
                {totalAdmissions} <TrendingUp className="w-5 h-5 text-emerald-500" />
              </p>
              <p className="text-[10px] text-emerald-600 font-semibold mt-0.5">Enquiry conversion</p>
            </div>
          </div>

          {/* Per-Telecaller Total Calls & Call Duration Summary */}
          <TelecallerCallSummaryPanel
            branchId={selectedBranch}
            selectedDate={selectedDate || undefined}
            selectedMonth={selectedMonth}
            viewerRole="admission_officer"
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Admission Officer's own attendance with GPS & optional selfie */}
            <StaffAttendanceCard
              staffId={currentUser.id}
              staffName={currentUser.name}
              branchId={currentUser.branchId}
            />

            {/* Quick Telecaller Summary List */}
            <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h3 className="font-extrabold text-slate-900 text-sm">Telecallers Under Your Supervision</h3>
                <button
                  onClick={() => setActiveTab('telecallers')}
                  className="text-xs font-bold text-teal-700 hover:underline cursor-pointer"
                >
                  View All →
                </button>
              </div>
              <div className="space-y-2">
                {telecallers.map(tc => {
                  const br = BRANCHES.find(b => b.id === tc.branchId);
                  const att = todayTelecallerAttendance.find(a => a.staffId === tc.id);
                  return (
                    <div key={tc.id} className="p-3 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between text-xs gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{tc.name}</p>
                        <p className="text-[11px] text-slate-500 truncate">{br?.location} • {tc.phone}</p>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        att ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {att ? `In: ${att.loginTime}` : 'Not Checked In'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: ADMISSION OFFICER'S OWN DAILY WORK REPORT (same form as Staff) */}
      {activeTab === 'my_report' && (
        <StaffDailyReportForm
          staffId={currentUser.id}
          staffName={currentUser.name}
          branchId={currentUser.branchId}
          defaultJobRole="telecalling"
        />
      )}

      {/* TAB 2: CRM & FOLLOW-UPS */}
      {activeTab === 'crm' && (
        <CRMManager
          viewerRole="admission_officer"
          currentBranchId={selectedBranch === 'all' ? undefined : selectedBranch}
          currentUserId={currentUser.id}
          currentUserName={currentUser.name}
        />
      )}

      {/* TAB 3: TELECALLER STAFF DETAILS */}
      {activeTab === 'telecallers' && (
        <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-extrabold text-slate-900 text-base">Telecaller Staff Directory</h3>
              <p className="text-xs text-slate-500">Details &amp; live attendance status of Telecallers only (Trainers excluded)</p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search telecaller name, phone..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-hidden focus:border-teal-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTelecallers.map(tc => {
              const br = BRANCHES.find(b => b.id === tc.branchId);
              const att = todayTelecallerAttendance.find(a => a.staffId === tc.id);
              const tcReports = telecallerReports.filter(r => r.staffId === tc.id);
              const tcCalls = tcReports.reduce((sum, r) => sum + (r.telecalling?.verifiedCalls !== undefined ? r.telecalling.verifiedCalls : (r.telecalling?.todayCalls || 0)), 0);
              const tcDur = tcReports.reduce((sum, r) => sum + (r.telecalling?.verifiedDurationSeconds !== undefined ? r.telecalling.verifiedDurationSeconds : (r.telecalling?.totalCallDurationSeconds || 0)), 0);
              const tcAdmn = tcReports.reduce((sum, r) => sum + (r.telecalling?.todayAdmission || 0), 0);

              return (
                <div key={tc.id} className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-xl bg-teal-600 text-white font-black flex items-center justify-center text-sm">
                        {tc.name.charAt(0)}
                      </div>
                      <div>
                        <h4 className="font-extrabold text-slate-900 text-sm">{tc.name}</h4>
                        <p className="text-[10px] font-mono text-slate-500">{tc.staffId || tc.id}</p>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                      Telecaller
                    </span>
                  </div>

                  <div className="bg-white p-3 rounded-xl border border-slate-100 space-y-1">
                    <p className="flex items-center gap-1.5 text-slate-700 font-semibold">
                      <Building2 className="w-3.5 h-3.5 text-teal-600" /> {br?.name} - {br?.location}
                    </p>
                    <p className="flex items-center gap-1.5 text-slate-600 font-mono">
                      <Phone className="w-3.5 h-3.5 text-slate-400" /> {tc.phone}
                    </p>
                    <p className="flex items-center gap-1.5 text-slate-600 truncate">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" /> {tc.email}
                    </p>
                    <p className="flex items-center gap-1.5 text-slate-600">
                      <Award className="w-3.5 h-3.5 text-slate-400" /> {tc.qualification || 'N/A'}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="bg-white p-2 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 font-bold block">Calls</span>
                      <span className="font-black text-blue-900 text-sm">{tcCalls}</span>
                    </div>
                    <div className="bg-white p-2 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 font-bold block">Duration</span>
                      <span className="font-black text-indigo-800 text-xs font-mono">{formatCallDuration(tcDur)}</span>
                    </div>
                    <div className="bg-white p-2 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 font-bold block">Admissions</span>
                      <span className="font-black text-emerald-700 text-sm">{tcAdmn}</span>
                    </div>
                  </div>

                  <div className="p-2.5 bg-white rounded-xl border border-slate-100 flex items-center justify-between">
                    <span className="text-[11px] text-slate-500 font-semibold">Today:</span>
                    {att ? (
                      <span className="text-[11px] font-bold text-emerald-700">
                        In: {att.loginTime} {att.logoutTime ? `• Out: ${att.logoutTime}` : '(Active)'}
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium text-amber-600">Not Checked In</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: TELECALLER DAILY WORK REPORTS */}
      {activeTab === 'reports' && (
        <div className="space-y-4">
          <TelecallerCallSummaryPanel
            branchId={selectedBranch}
            selectedDate={selectedDate || undefined}
            selectedMonth={selectedMonth}
            viewerRole="admission_officer"
          />

          <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-extrabold text-slate-900 text-base">Telecaller Daily Work Reports ({telecallerReports.length})</h3>
              <p className="text-xs text-slate-500">Calls, durations calculated from screenshots, follow-ups, enquiries, and admissions</p>
            </div>
            <button
              onClick={handleExportTelecallerReports}
              className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" /> Export Reports CSV
            </button>
          </div>

          {telecallerReports.length === 0 ? (
            <p className="text-xs text-slate-400 py-10 text-center">No telecaller daily work reports found for the selected filter.</p>
          ) : (
            <div className="space-y-3">
              {telecallerReports.map(rep => {
                const br = BRANCHES.find(b => b.id === rep.branchId);
                const tc = rep.telecalling;
                const effCalls = tc?.verifiedCalls !== undefined ? tc.verifiedCalls : (tc?.todayCalls || 0);
                const effDur = tc?.verifiedDurationSeconds !== undefined ? tc.verifiedDurationSeconds : (tc?.totalCallDurationSeconds || 0);
                const avgDur = effCalls > 0 ? Math.round(effDur / effCalls) : 0;
                const isVerified = tc?.verifiedCalls !== undefined || tc?.verifiedDurationSeconds !== undefined;
                return (
                  <div key={rep.id} className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-slate-900 text-sm">{rep.staffName}</span>
                        <span className="text-[10px] font-bold bg-teal-100 text-teal-900 px-2 py-0.5 rounded-full">
                          {br?.location || 'Salem'}
                        </span>
                        {isVerified && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" /> Verified by {tc?.verifiedBy || 'Officer'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setVerifyReport(rep)}
                          className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <ScanLine className="w-3 h-3" />
                          {tc?.callScreenshots?.length ? 'Calculate from Screenshot' : 'Verify Calls & Duration'}
                        </button>
                        <span className="text-[11px] font-mono text-slate-500">{rep.date}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                      <div className="bg-white p-2 rounded-xl border border-slate-100">
                        <p className="text-[10px] text-slate-400 font-bold">Calls</p>
                        <p className="text-base font-black text-blue-900">{effCalls}</p>
                        {tc?.verifiedCalls !== undefined && tc.verifiedCalls !== tc.todayCalls && (
                          <p className="text-[9px] text-slate-400">reported: {tc.todayCalls}</p>
                        )}
                      </div>
                      <div className="bg-indigo-50/70 p-2 rounded-xl border border-indigo-200">
                        <p className="text-[10px] text-indigo-700 font-bold">Duration</p>
                        <p className="text-sm font-black text-indigo-950 font-mono mt-0.5">{formatCallDuration(effDur)}</p>
                        <p className="text-[9px] text-indigo-600 font-mono">Avg: {formatCallDuration(avgDur)}</p>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-slate-100">
                        <p className="text-[10px] text-slate-400 font-bold">Follow-Ups</p>
                        <p className="text-base font-black text-amber-700">{tc?.todayFollowUp || 0}</p>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-slate-100">
                        <p className="text-[10px] text-slate-400 font-bold">Enquiries</p>
                        <p className="text-base font-black text-purple-800">{tc?.todayEnquiry || 0}</p>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-slate-100">
                        <p className="text-[10px] text-slate-400 font-bold">Admissions</p>
                        <p className="text-base font-black text-emerald-700">{tc?.todayAdmission || 0}</p>
                      </div>
                    </div>

                    {rep.overallRemarks && (
                      <p className="text-[11px] text-slate-600 bg-white p-2 rounded-xl border border-slate-100">
                        <strong>Remarks:</strong> {rep.overallRemarks}
                      </p>
                    )}

                    {/* Phone Call Log Screenshots — Visible to Admission Officer & Admins */}
                    {rep.telecalling?.callScreenshots && rep.telecalling.callScreenshots.length > 0 && (
                      <div className="pt-2 border-t border-slate-200/60 space-y-1.5">
                        <div className="flex items-center justify-between flex-wrap gap-1">
                          <span className="text-[10px] font-extrabold uppercase text-indigo-800 flex items-center gap-1">
                            <ImageIcon className="w-3 h-3 text-indigo-600" />
                            Phone Call Log Screenshots ({rep.telecalling.callScreenshots.length})
                          </span>
                          <span className="text-[9px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200 flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" /> Admin &amp; Admission Officer Only
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {rep.telecalling.callScreenshots.map((src, sIdx) => (
                            <button
                              key={sIdx}
                              type="button"
                              onClick={() => setPreviewScreenshot({
                                src,
                                title: `${rep.staffName} — Call Log Screenshot #${sIdx + 1}`,
                                subtitle: `${rep.date} • ${rep.telecalling?.todayCalls || 0} calls • ${br?.location || 'Salem'}`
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
                    )}
                    {tc?.callScreenshotsDeletedReason === 'auto_eod_scanned' && (!tc.callScreenshots || tc.callScreenshots.length === 0) && (
                      <div className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-xl text-[10px] font-semibold text-slate-600">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        {tc.callScreenshotsDeletedCount || 1} Screenshot(s) auto-scanned &amp; permanently deleted (End of Day)
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          </div>
        </div>
      )}

      {/* TAB 5: TELECALLER SHIFT ATTENDANCE (NO SELFIE IMAGES — ADMIN ONLY!) */}
      {activeTab === 'attendance' && (
        <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-extrabold text-slate-900 text-base">Telecaller Attendance &amp; Shift Logs ({telecallerAttendance.length})</h3>
              <p className="text-xs text-slate-500">Punch times &amp; GPS locations (Selfie photos are restricted to Admins only)</p>
            </div>
            <button
              onClick={handleExportTelecallerAttendance}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" /> Export Attendance CSV
            </button>
          </div>

          {telecallerAttendance.length === 0 ? (
            <p className="text-xs text-slate-400 py-10 text-center">No telecaller attendance records for this filter.</p>
          ) : (
            <div className="space-y-3">
              {telecallerAttendance.map(att => {
                const br = BRANCHES.find(b => b.id === att.branchId);
                return (
                  <div key={att.id} className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-slate-900 text-sm">{att.staffName}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">Telecaller</span>
                        {br && <span className="text-[10px] font-semibold text-slate-600 bg-white px-2 py-0.5 rounded-full border border-slate-200">{br.location}</span>}
                        <span className="text-[10px] text-slate-400">• {att.date}</span>
                      </div>

                      {(att.checkInLocation || att.checkOutLocation) && (
                        <div className="flex flex-wrap gap-2">
                          {att.checkInLocation && (
                            <a
                              href={`https://maps.google.com/?q=${att.checkInLocation.latitude},${att.checkInLocation.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-50 text-rose-800 border border-rose-200 rounded-lg text-[10px] font-semibold"
                            >
                              <MapPin className="w-3 h-3" /> In: {att.checkInLocation.address || `${att.checkInLocation.latitude}, ${att.checkInLocation.longitude}`}
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                          {att.checkOutLocation && (
                            <a
                              href={`https://maps.google.com/?q=${att.checkOutLocation.latitude},${att.checkOutLocation.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-lg text-[10px] font-semibold"
                            >
                              <MapPin className="w-3 h-3" /> Out: {att.checkOutLocation.address || `${att.checkOutLocation.latitude}, ${att.checkOutLocation.longitude}`}
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                      )}

                      {(att.checkInSelfie || att.checkOutSelfie) && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-purple-50 text-purple-800 border border-purple-200 rounded-lg text-[10px] font-bold">
                          <Lock className="w-2.5 h-2.5" /> Selfie Attached (Admin Only)
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                      <div className="bg-white px-3 py-2 rounded-xl border border-slate-200">
                        <p>In: <strong className="text-slate-900">{att.loginTime}</strong></p>
                        <p>Out: <strong className="text-slate-900">{att.logoutTime || '--:--'}</strong></p>
                      </div>
                      <span className={`px-2.5 py-1.5 rounded-xl text-[10px] font-bold ${
                        att.logoutTime ? 'bg-slate-200 text-slate-700' : 'bg-emerald-100 text-emerald-800'
                      }`}>
                        {att.logoutTime ? att.totalHours || 'Done' : 'Active'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: NOTICE BOARD */}
      {activeTab === 'notices' && (
        <NoticeBoardManager
          viewerRole="admission_officer"
          currentBranchId={selectedBranch === 'all' ? undefined : selectedBranch}
          currentUserName={currentUser.name}
        />
      )}

      {/* CALL LOG SCREENSHOT LIGHTBOX (ADMISSION OFFICER & ADMINS ONLY) */}
      {previewScreenshot && (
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
      {verifyReport && (
        <CallDurationVerifyModal
          report={verifyReport}
          verifierName={currentUser.name}
          onClose={() => setVerifyReport(null)}
          onSaved={() => setDbVersion(v => v + 1)}
        />
      )}
    </div>
  );
};
