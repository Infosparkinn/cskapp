import React, { useState } from 'react';
import {
  PhoneCall,
  Clock,
  Download,
  CheckCircle2,
  Calculator,
  Plus,
  Trash2,
  X,
  Image as ImageIcon,
  TrendingUp,
  PhoneOutgoing,
  PhoneIncoming,
  PhoneMissed,
  Lock,
  ScanLine,
  Loader2,
  AlertTriangle
} from 'lucide-react';
import {
  dbService,
  BRANCHES,
  downloadCSV,
  formatCallDuration,
  parseDurationTextToSeconds,
  splitSecondsToHMS
} from '../../services/db';
import { analyzeCallScreenshotsWithOcr } from '../../services/callLogOcr';
import { runEndOfDayScreenshotAutoScan, type EodScanStatusEvent } from '../../services/callLogAutoProcessor';
import type { BranchId, CallLogEntry, DailyWorkReport } from '../../types';

interface TelecallerCallSummaryPanelProps {
  branchId?: BranchId | 'all';
  selectedDate?: string;
  selectedMonth?: string;
  startDate?: string;
  endDate?: string;
  viewerRole: 'admin' | 'admission_officer';
  title?: string;
  compact?: boolean;
}

export const TelecallerCallSummaryPanel: React.FC<TelecallerCallSummaryPanelProps> = ({
  branchId = 'all',
  selectedDate,
  selectedMonth = 'all',
  startDate,
  endDate,
  viewerRole,
  title = 'Telecaller Call Count & Duration Summary',
  compact = false
}) => {
  const [activeVerifyReport, setActiveVerifyReport] = useState<DailyWorkReport | null>(null);
  const [eodStatus, setEodStatus] = useState<EodScanStatusEvent | null>(null);
  const effectiveMonth = startDate || endDate ? undefined : (selectedMonth !== 'all' ? selectedMonth : undefined);
  const summary = dbService.getTelecallerCallSummary(branchId, selectedDate || undefined, effectiveMonth, startDate || undefined, endDate || undefined);
  const { rows, grandTotals } = summary;
  const matchingReports = dbService.getWorkReports(selectedDate || undefined, undefined, branchId, effectiveMonth, startDate || undefined, endDate || undefined);
  const pendingEodReportsCount = matchingReports.filter(rep => (rep.telecalling?.callScreenshots?.length || 0) > 0).length;

  React.useEffect(() => {
    const handleEodStatus = (e: Event) => {
      const detail = (e as CustomEvent<EodScanStatusEvent>).detail;
      if (detail) {
        setEodStatus(detail);
        if (!detail.running) {
          setTimeout(() => setEodStatus(null), 8000);
        }
      }
    };
    window.addEventListener('educenter-eod-scan-status', handleEodStatus);
    return () => window.removeEventListener('educenter-eod-scan-status', handleEodStatus);
  }, []);

  const handleRunEodNow = () => {
    if (eodStatus?.running) return;
    if (window.confirm(`Scan all ${pendingEodReportsCount} report(s) with screenshots, save calculated call count & duration, and permanently delete those screenshot images?`)) {
      runEndOfDayScreenshotAutoScan({ forceAll: true }).catch(() => {});
    }
  };

  const findBestReportForStaff = (staffId: string): DailyWorkReport | undefined => {
    const staffReps = matchingReports.filter(rep => rep.staffId === staffId && rep.telecalling);
    // Prefer an unverified report with screenshots first
    return (
      staffReps.find(rep => (rep.telecalling?.callScreenshots?.length || 0) > 0 && rep.telecalling?.verifiedCalls === undefined) ||
      staffReps.find(rep => (rep.telecalling?.callScreenshots?.length || 0) > 0) ||
      staffReps[0]
    );
  };

  const handleExportSummary = () => {
    const headers = [
      'Telecaller Name',
      'Staff ID',
      'Campus',
      'Phone',
      'Reports',
      'Total Calls',
      'Reported Calls',
      'Total Call Duration',
      'Total Duration (Seconds)',
      'Avg Call Duration',
      'Outgoing Calls',
      'Incoming Calls',
      'Missed Calls',
      'Follow-Ups',
      'Enquiries',
      'Admissions',
      'Conversion %',
      'Screenshots',
      'Verified Reports'
    ];
    const csvRows = rows.map(r => [
      r.staffName,
      r.staffCode,
      r.branchLocation,
      r.phone,
      r.reportsCount,
      r.totalCalls,
      r.reportedCalls,
      formatCallDuration(r.totalDurationSeconds),
      r.totalDurationSeconds,
      formatCallDuration(r.avgDurationSeconds),
      r.outgoingCalls,
      r.incomingCalls,
      r.missedCalls,
      r.totalFollowUps,
      r.totalEnquiries,
      r.totalAdmissions,
      `${r.conversionRate}%`,
      r.screenshotsCount,
      r.verifiedReportsCount
    ]);
    downloadCSV(
      `csk-telecaller-call-duration-summary-${branchId}-${selectedDate || selectedMonth || 'all'}.csv`,
      headers,
      csvRows
    );
  };

  const periodLabel = selectedDate
    ? selectedDate
    : (startDate || endDate)
      ? `${startDate || 'Start'} → ${endDate || 'Today'}`
      : effectiveMonth
        ? effectiveMonth
        : 'All Dates';

  return (
    <div className="bg-white rounded-3xl p-4 sm:p-5 border border-indigo-100 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-start gap-2.5">
          <div className="p-2.5 rounded-2xl bg-indigo-50 text-indigo-700 shrink-0">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">{title}</h3>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200">
                <Lock className="w-2.5 h-2.5" />
                {viewerRole === 'admin' ? 'Admin' : 'Admission Officer'} View
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Total calls, talk time duration, average duration per call, and verified screenshot totals • Filter: <strong>{periodLabel}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
          {pendingEodReportsCount > 0 && (
            <button
              type="button"
              disabled={Boolean(eodStatus?.running)}
              onClick={handleRunEodNow}
              className="px-3 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              title="Auto-runs daily at 8:00 PM & for previous days. Tap to scan & delete screenshots now."
            >
              {eodStatus?.running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ScanLine className="w-3.5 h-3.5" />}
              {eodStatus?.running ? 'Scanning...' : `Scan & Delete (${pendingEodReportsCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={handleExportSummary}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export Call Summary CSV
          </button>
        </div>
      </div>

      {eodStatus && (
        <div className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
          eodStatus.running
            ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
            : 'bg-emerald-50 border-emerald-200 text-emerald-900'
        }`}>
          {eodStatus.running ? (
            <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span>{eodStatus.message}</span>
        </div>
      )}

      <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-100 rounded-xl px-3 py-1.5">
        Auto-cleanup policy: Call log screenshots are <strong>automatically scanned &amp; permanently deleted at end of day (8:00 PM or next day open)</strong>. Calculated call totals &amp; durations remain saved.
      </p>

      {/* Grand Total KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-100">
          <p className="text-[10px] font-bold uppercase text-blue-700 flex items-center gap-1">
            <PhoneCall className="w-3 h-3" /> Total Calls
          </p>
          <p className="text-xl sm:text-2xl font-black text-blue-950 mt-0.5">{grandTotals.totalCalls}</p>
          <p className="text-[10px] text-blue-700/80 font-medium">
            {grandTotals.reportsCount} report{grandTotals.reportsCount === 1 ? '' : 's'} • {grandTotals.verifiedReportsCount} verified
          </p>
        </div>

        <div className="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-100">
          <p className="text-[10px] font-bold uppercase text-indigo-700 flex items-center gap-1">
            <Clock className="w-3 h-3" /> Total Duration
          </p>
          <p className="text-xl sm:text-2xl font-black text-indigo-950 mt-0.5 font-mono">
            {formatCallDuration(grandTotals.totalDurationSeconds)}
          </p>
          <p className="text-[10px] text-indigo-700/80 font-medium">
            Combined talk time
          </p>
        </div>

        <div className="p-3 rounded-2xl bg-purple-50/70 border border-purple-100">
          <p className="text-[10px] font-bold uppercase text-purple-700 flex items-center gap-1">
            <Calculator className="w-3 h-3" /> Avg / Call
          </p>
          <p className="text-xl sm:text-2xl font-black text-purple-950 mt-0.5 font-mono">
            {formatCallDuration(grandTotals.avgDurationSeconds)}
          </p>
          <p className="text-[10px] text-purple-700/80 font-medium">
            Out: {grandTotals.outgoingCalls} • In: {grandTotals.incomingCalls} • Miss: {grandTotals.missedCalls}
          </p>
        </div>

        <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-100">
          <p className="text-[10px] font-bold uppercase text-emerald-700 flex items-center gap-1">
            <TrendingUp className="w-3 h-3" /> Admissions
          </p>
          <p className="text-xl sm:text-2xl font-black text-emerald-950 mt-0.5">
            {grandTotals.totalAdmissions}{' '}
            <span className="text-xs font-bold text-emerald-700">({grandTotals.conversionRate}%)</span>
          </p>
          <p className="text-[10px] text-emerald-700/80 font-medium">
            {grandTotals.totalEnquiries} enquiries • {grandTotals.screenshotsCount} proof img
          </p>
        </div>
      </div>

      {/* Per-Telecaller Breakdown Table */}
      {rows.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-6 bg-slate-50 rounded-2xl">
          No telecallers found for the selected campus filter.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200/80">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <th className="py-2.5 px-3">Telecaller</th>
                <th className="py-2.5 px-2 text-center">Reports</th>
                <th className="py-2.5 px-2 text-center">Total Calls</th>
                <th className="py-2.5 px-2 text-center">Total Duration</th>
                <th className="py-2.5 px-2 text-center">Avg / Call</th>
                {!compact && (
                  <>
                    <th className="py-2.5 px-2 text-center">Out / In / Miss</th>
                    <th className="py-2.5 px-2 text-center">F/U • Enq • Adm</th>
                    <th className="py-2.5 px-2 text-center">Proof</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(r => (
                <tr key={r.staffId} className="hover:bg-indigo-50/30 transition-colors">
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-teal-600 text-white font-black text-[11px] flex items-center justify-center shrink-0">
                        {r.staffName.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <p className="font-extrabold text-slate-900 truncate flex items-center gap-1">
                          <span>{r.staffName}</span>
                          {r.verifiedReportsCount > 0 && (
                            <span title={`${r.verifiedReportsCount} verified report(s)`}>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">
                          {r.branchLocation} • {r.staffCode}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-2 text-center font-bold text-slate-700">{r.reportsCount}</td>
                  <td className="py-2.5 px-2 text-center">
                    <span className="font-black text-blue-900 text-sm">{r.totalCalls}</span>
                    {r.reportedCalls !== r.totalCalls && (
                      <span className="block text-[9px] text-slate-400">rep: {r.reportedCalls}</span>
                    )}
                  </td>
                  <td className="py-2.5 px-2 text-center">
                    <span className="inline-block px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 font-mono font-extrabold">
                      {formatCallDuration(r.totalDurationSeconds)}
                    </span>
                    {r.reportsCount > 0 && r.totalDurationSeconds === 0 && r.screenshotsCount === 0 && (
                      <span className="block text-[9px] text-amber-700 font-semibold mt-0.5">No screenshot</span>
                    )}
                    {r.screenshotsCount > 0 && r.verifiedReportsCount < r.reportsCount && r.totalDurationSeconds === 0 && (
                      <span className="block text-[9px] text-indigo-700 font-semibold mt-0.5">Ready to scan</span>
                    )}
                  </td>
                  <td className="py-2.5 px-2 text-center font-mono font-bold text-purple-800">
                    {formatCallDuration(r.avgDurationSeconds)}
                  </td>
                  {!compact && (
                    <>
                      <td className="py-2.5 px-2 text-center text-[11px] font-semibold">
                        <span className="text-emerald-700">{r.outgoingCalls}</span> /{' '}
                        <span className="text-sky-700">{r.incomingCalls}</span> /{' '}
                        <span className="text-rose-600">{r.missedCalls}</span>
                      </td>
                      <td className="py-2.5 px-2 text-center text-[11px] font-semibold">
                        <span className="text-amber-700">{r.totalFollowUps}</span> •{' '}
                        <span className="text-purple-700">{r.totalEnquiries}</span> •{' '}
                        <span className="text-emerald-700 font-extrabold">{r.totalAdmissions}</span>
                      </td>
                      <td className="py-2.5 px-2 text-center">
                        {(() => {
                          const targetRep = findBestReportForStaff(r.staffId);
                          if (r.screenshotsCount > 0 && targetRep) {
                            return (
                              <button
                                type="button"
                                onClick={() => setActiveVerifyReport(targetRep)}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[10px] font-bold cursor-pointer ${
                                  r.verifiedReportsCount >= r.reportsCount
                                    ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border border-emerald-200'
                                    : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs'
                                }`}
                              >
                                <ScanLine className="w-3 h-3" />
                                {r.verifiedReportsCount >= r.reportsCount ? `View (${r.screenshotsCount})` : `Scan (${r.screenshotsCount})`}
                              </button>
                            );
                          }
                          if (targetRep) {
                            return (
                              <button
                                type="button"
                                onClick={() => setActiveVerifyReport(targetRep)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-bold cursor-pointer"
                              >
                                Verify
                              </button>
                            );
                          }
                          return <span className="text-[10px] text-slate-400">—</span>;
                        })()}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeVerifyReport && (
        <CallDurationVerifyModal
          report={activeVerifyReport}
          verifierName={viewerRole === 'admin' ? 'Admin' : 'Admission Officer'}
          onClose={() => setActiveVerifyReport(null)}
        />
      )}
    </div>
  );
};

// ==========================================
// INTERACTIVE SCREENSHOT CALL & DURATION CALCULATOR MODAL
// (Used by Admins & Admission Officer to verify call count & duration per report)
// ==========================================
interface CallDurationVerifyModalProps {
  report: DailyWorkReport;
  verifierName: string;
  onClose: () => void;
  onSaved?: () => void;
}

export const CallDurationVerifyModal: React.FC<CallDurationVerifyModalProps> = ({
  report,
  verifierName,
  onClose,
  onSaved
}) => {
  const tele = report.telecalling || {
    todayCalls: 0,
    todayFollowUp: 0,
    todayEnquiry: 0,
    todayAdmission: 0
  };
  const branch = BRANCHES.find(b => b.id === report.branchId);
  const screenshots = tele.callScreenshots || [];
  const [activeImgIdx, setActiveImgIdx] = useState(0);

  const [entries, setEntries] = useState<CallLogEntry[]>(tele.callLogEntries || []);
  const [newContact, setNewContact] = useState('');
  const [newType, setNewType] = useState<'outgoing' | 'incoming' | 'missed'>('outgoing');
  const [newCount, setNewCount] = useState<number>(1);
  const [newDurationText, setNewDurationText] = useState('');

  // Quick duration sum helper (e.g. "1m 41s + 3m 20s + 45s")
  const [quickSumText, setQuickSumText] = useState('');

  // OCR Auto-Scan state
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [scanProgress, setScanProgress] = useState(0);
  const [scanError, setScanError] = useState<string | null>(null);
  const [ocrMissingDurCount, setOcrMissingDurCount] = useState(0);
  const [ocrRawText, setOcrRawText] = useState('');
  const [showRawText, setShowRawText] = useState(false);
  const autoScanStartedRef = React.useRef(false);

  // Editable final verified totals (default to verified -> reported)
  const initialDurSec = tele.verifiedDurationSeconds ?? tele.totalCallDurationSeconds ?? 0;
  const initHms = splitSecondsToHMS(initialDurSec);
  const [verifiedCalls, setVerifiedCalls] = useState<number>(tele.verifiedCalls ?? tele.todayCalls ?? 0);
  const [verHours, setVerHours] = useState<number>(initHms.hours);
  const [verMins, setVerMins] = useState<number>(initHms.minutes);
  const [verSecs, setVerSecs] = useState<number>(initHms.seconds);
  const [verOutgoing, setVerOutgoing] = useState<number>(tele.outgoingCalls ?? 0);
  const [verIncoming, setVerIncoming] = useState<number>(tele.incomingCalls ?? 0);
  const [verMissed, setVerMissed] = useState<number>(tele.missedCalls ?? 0);

  const applyEntriesToTotals = (nextEntries: CallLogEntry[]) => {
    const callsSum = nextEntries.reduce((s, e) => s + (Number(e.callCount) || 1), 0);
    const durSum = nextEntries.reduce((s, e) => s + (Number(e.durationSeconds) || 0), 0);
    const outSum = nextEntries.filter(e => e.callType === 'outgoing').reduce((s, e) => s + (Number(e.callCount) || 1), 0);
    const inSum = nextEntries.filter(e => e.callType === 'incoming').reduce((s, e) => s + (Number(e.callCount) || 1), 0);
    const missSum = nextEntries.filter(e => e.callType === 'missed').reduce((s, e) => s + (Number(e.callCount) || 1), 0);
    const hms = splitSecondsToHMS(durSum);
    setVerifiedCalls(callsSum);
    setVerHours(hms.hours);
    setVerMins(hms.minutes);
    setVerSecs(hms.seconds);
    setVerOutgoing(outSum);
    setVerIncoming(inSum);
    setVerMissed(missSum);
    setOcrMissingDurCount(
      nextEntries.filter(e => !e.durationSeconds || e.durationSeconds <= 0).reduce((s, e) => s + (Number(e.callCount) || 1), 0)
    );
  };

  const handleAutoScanScreenshots = async () => {
    if (screenshots.length === 0 || scanning) return;
    setScanning(true);
    setScanError(null);
    setScanStatus('Starting screenshot reader...');
    setScanProgress(0.05);
    try {
      const result = await analyzeCallScreenshotsWithOcr(screenshots, (status, progress) => {
        setScanStatus(status);
        setScanProgress(progress);
      });
      setOcrRawText(result.rawText);
      if (result.entries.length > 0) {
        setEntries(result.entries);
        applyEntriesToTotals(result.entries);
      } else {
        setScanError('No readable call rows detected in this image. Try a clearer screenshot or add entries manually below.');
      }
    } catch (err: any) {
      setScanError(err?.message || 'Could not scan screenshot image.');
    } finally {
      setScanning(false);
    }
  };

  React.useEffect(() => {
    if (!autoScanStartedRef.current && screenshots.length > 0 && entries.length === 0 && tele.verifiedCalls === undefined) {
      autoScanStartedRef.current = true;
      handleAutoScanScreenshots();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddEntry = () => {
    const secs = parseDurationTextToSeconds(newDurationText);
    const count = Math.max(1, Number(newCount) || 1);
    const entry: CallLogEntry = {
      id: 'call-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      contactName: newContact.trim() || `Call Entry #${entries.length + 1}`,
      callType: newType,
      callCount: count,
      durationSeconds: secs
    };
    const next = [...entries, entry];
    setEntries(next);
    applyEntriesToTotals(next);
    setNewContact('');
    setNewCount(1);
    setNewDurationText('');
  };

  const handleRemoveEntry = (id: string) => {
    const next = entries.filter(e => e.id !== id);
    setEntries(next);
    applyEntriesToTotals(next);
  };

  const totalVerSeconds =
    Math.max(0, Number(verHours) || 0) * 3600 +
    Math.max(0, Number(verMins) || 0) * 60 +
    Math.max(0, Number(verSecs) || 0);
  const avgVerSeconds = verifiedCalls > 0 ? Math.round(totalVerSeconds / verifiedCalls) : 0;

  const handleSave = () => {
    dbService.verifyTelecallerReportCalls(report.id, {
      verifiedCalls,
      verifiedDurationSeconds: totalVerSeconds,
      outgoingCalls: verOutgoing,
      incomingCalls: verIncoming,
      missedCalls: verMissed,
      callLogEntries: entries.length > 0 ? entries : undefined,
      verifiedBy: verifierName
    });
    if (onSaved) onSaved();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-5xl w-full p-4 sm:p-5 shadow-2xl space-y-4 max-h-[94vh] flex flex-col my-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 shrink-0">
          <div>
            <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
              <Calculator className="w-3 h-3" /> Call Count &amp; Duration Calculator
            </span>
            <h4 className="font-extrabold text-slate-900 text-base mt-1">
              {report.staffName} — {report.date}
            </h4>
            <p className="text-[11px] text-slate-500">
              {branch?.location || 'Salem'} • Reported: <strong>{tele.todayCalls} calls</strong>
              {tele.totalCallDurationSeconds ? ` (${formatCallDuration(tele.totalCallDurationSeconds)})` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className={`overflow-y-auto flex-1 grid gap-4 pr-1 ${screenshots.length > 0 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
          {/* Left: Uploaded Phone Dialer Screenshot(s) */}
          {screenshots.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-[11px] font-extrabold text-indigo-900 flex items-center gap-1">
                  <ImageIcon className="w-3.5 h-3.5 text-indigo-600" />
                  Phone Screenshot ({activeImgIdx + 1} / {screenshots.length})
                </span>
                {screenshots.length > 1 && (
                  <div className="flex flex-wrap justify-end gap-1">
                    {screenshots.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setActiveImgIdx(i)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer ${
                          activeImgIdx === i ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        #{i + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 flex items-center justify-center max-h-[60vh]">
                <img
                  src={screenshots[activeImgIdx]}
                  alt={`Call log screenshot #${activeImgIdx + 1}`}
                  className="w-full max-h-[60vh] object-contain"
                />
              </div>
              <p className="text-[10px] text-slate-500">
                Tip: Grouped dialer rows like <strong>Name (4)</strong> count as <strong>4</strong> calls — enter 4 in the Count field.
              </p>
            </div>
          )}

          {/* Right: Call Log Calculator & Verified Totals */}
          <div className="space-y-3 text-xs">
            {/* Automatic OCR Scanner Bar */}
            {screenshots.length > 0 && (
              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-2xl space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="font-extrabold text-indigo-950 flex items-center gap-1.5 text-xs">
                      <ScanLine className="w-4 h-4 text-indigo-600" />
                      Auto-Calculate from Screenshot{screenshots.length > 1 ? 's' : ''}
                    </p>
                    <p className="text-[10px] text-indigo-700/85">
                      Reads contact rows, grouped counts like <strong>(4)</strong>, and call durations automatically from dark or light mode phone screenshots.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={handleAutoScanScreenshots}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ScanLine className="w-3.5 h-3.5" />}
                    {scanning ? 'Scanning...' : entries.length > 0 ? 'Re-scan Image(s)' : 'Scan Image(s)'}
                  </button>
                </div>

                {scanning && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] font-bold text-indigo-800">
                      <span>{scanStatus}</span>
                      <span>{Math.round(scanProgress * 100)}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-indigo-200/70 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 transition-all duration-300"
                        style={{ width: `${Math.max(5, Math.round(scanProgress * 100))}%` }}
                      />
                    </div>
                  </div>
                )}

                {scanError && (
                  <p className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1.5 rounded-xl">
                    {scanError}
                  </p>
                )}

                {!scanning && entries.length > 0 && ocrMissingDurCount > 0 && (
                  <div className="flex items-start gap-1.5 text-[10px] text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-xl font-medium">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>{ocrMissingDurCount}</strong> call(s) in this screenshot had no duration text visible (collapsed dialer rows). Ask telecallers to upload screenshots showing expanded call details / durations for full talk-time accuracy.
                    </span>
                  </div>
                )}

                {ocrRawText && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowRawText(v => !v)}
                      className="text-[10px] font-bold text-indigo-700 hover:underline cursor-pointer"
                    >
                      {showRawText ? 'Hide raw scanned text' : 'Show raw scanned text'}
                    </button>
                    {showRawText && (
                      <pre className="mt-1 p-2 bg-white border border-indigo-100 rounded-xl text-[10px] font-mono text-slate-700 max-h-28 overflow-auto whitespace-pre-wrap">
                        {ocrRawText}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Add individual call entry (supports grouped counts!) */}
            <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
              <p className="font-extrabold text-slate-800 text-[11px]">Add Call Entry from Screenshot (Optional)</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  value={newContact}
                  onChange={e => setNewContact(e.target.value)}
                  placeholder="Contact (optional)"
                  className="col-span-2 px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl outline-hidden focus:border-indigo-500"
                />
                <select
                  value={newType}
                  onChange={e => setNewType(e.target.value as 'outgoing' | 'incoming' | 'missed')}
                  className="px-2 py-1.5 bg-white border border-slate-200 rounded-xl outline-hidden font-semibold"
                >
                  <option value="outgoing">Outgoing</option>
                  <option value="incoming">Incoming</option>
                  <option value="missed">Missed</option>
                </select>
                <input
                  type="number"
                  min="1"
                  value={newCount}
                  onChange={e => setNewCount(Math.max(1, parseInt(e.target.value) || 1))}
                  placeholder="Count"
                  title="Grouped call count e.g. 4 for Name (4)"
                  className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl outline-hidden font-bold"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newDurationText}
                  onChange={e => setNewDurationText(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddEntry();
                    }
                  }}
                  placeholder="Duration e.g. 1m 41s, 1 min 41 secs, 01:41, 45s"
                  className="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl outline-hidden focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleAddEntry}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>

              {entries.length > 0 && (
                <div className="max-h-36 overflow-y-auto space-y-1 pt-1">
                  {entries.map(en => (
                    <div key={en.id} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {en.callType === 'outgoing' ? (
                          <PhoneOutgoing className="w-3 h-3 text-emerald-600 shrink-0" />
                        ) : en.callType === 'incoming' ? (
                          <PhoneIncoming className="w-3 h-3 text-sky-600 shrink-0" />
                        ) : (
                          <PhoneMissed className="w-3 h-3 text-rose-600 shrink-0" />
                        )}
                        <span className="font-bold text-slate-800 truncate">{en.contactName}</span>
                        {en.callCount > 1 && (
                          <span className="px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 font-black text-[10px]">
                            ×{en.callCount}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-indigo-800">{formatCallDuration(en.durationSeconds)}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveEntry(en.id)}
                          className="text-rose-500 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Quick Duration Sum Helper */}
            <div className="flex gap-2 items-center">
              <input
                type="text"
                value={quickSumText}
                onChange={e => setQuickSumText(e.target.value)}
                placeholder="Or sum durations: 1m 41s + 3m 20s + 00:45"
                className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl outline-hidden focus:border-indigo-500 text-[11px]"
              />
              <button
                type="button"
                onClick={() => {
                  const summed = parseDurationTextToSeconds(quickSumText);
                  if (summed > 0) {
                    const hms = splitSecondsToHMS(summed);
                    setVerHours(hms.hours);
                    setVerMins(hms.minutes);
                    setVerSecs(hms.seconds);
                    setQuickSumText('');
                  }
                }}
                className="px-3 py-1.5 bg-indigo-100 hover:bg-indigo-200 text-indigo-900 rounded-xl font-bold text-[11px] cursor-pointer shrink-0"
              >
                Sum Time
              </button>
            </div>

            {/* Final Verified Totals */}
            <div className="p-3.5 bg-indigo-50/60 border border-indigo-200 rounded-2xl space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-1">
                <span className="font-extrabold text-indigo-950">Verified Totals for Report</span>
                <span className="font-mono font-bold text-[11px] bg-white px-2.5 py-0.5 rounded-full border border-indigo-200 text-indigo-900">
                  {verifiedCalls} calls • {formatCallDuration(totalVerSeconds)} • Avg {formatCallDuration(avgVerSeconds)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-white p-2 rounded-xl border border-indigo-100">
                  <label className="block text-[10px] font-bold text-slate-500">Verified Calls</label>
                  <input
                    type="number"
                    min="0"
                    value={verifiedCalls}
                    onChange={e => setVerifiedCalls(Math.max(0, parseInt(e.target.value) || 0))}
                    className="w-full text-base font-black text-blue-900 bg-transparent outline-hidden"
                  />
                </div>
                <div className="bg-white p-2 rounded-xl border border-indigo-100">
                  <label className="block text-[10px] font-bold text-slate-500">Hours</label>
                  <input
                    type="number"
                    min="0"
                    value={verHours}
                    onChange={e => setVerHours(Math.max(0, parseInt(e.target.value) || 0))}
                    className="w-full text-base font-black text-indigo-900 bg-transparent outline-hidden"
                  />
                </div>
                <div className="bg-white p-2 rounded-xl border border-indigo-100">
                  <label className="block text-[10px] font-bold text-slate-500">Minutes</label>
                  <input
                    type="number"
                    min="0"
                    max="59"
                    value={verMins}
                    onChange={e => setVerMins(Math.max(0, parseInt(e.target.value) || 0))}
                    className="w-full text-base font-black text-indigo-900 bg-transparent outline-hidden"
                  />
                </div>
                <div className="bg-white p-2 rounded-xl border border-indigo-100">
                  <label className="block text-[10px] font-bold text-slate-500">Seconds</label>
                  <input
                    type="number"
                    min="0"
                    max="59"
                    value={verSecs}
                    onChange={e => setVerSecs(Math.max(0, parseInt(e.target.value) || 0))}
                    className="w-full text-base font-black text-indigo-900 bg-transparent outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="bg-white p-2 rounded-xl border border-emerald-100">
                  <label className="block text-[10px] font-bold text-emerald-700">Outgoing</label>
                  <input
                    type="number"
                    min="0"
                    value={verOutgoing}
                    onChange={e => setVerOutgoing(Math.max(0, parseInt(e.target.value) || 0))}
                    className="w-full text-sm font-black text-emerald-900 bg-transparent outline-hidden"
                  />
                </div>
                <div className="bg-white p-2 rounded-xl border border-sky-100">
                  <label className="block text-[10px] font-bold text-sky-700">Incoming</label>
                  <input
                    type="number"
                    min="0"
                    value={verIncoming}
                    onChange={e => setVerIncoming(Math.max(0, parseInt(e.target.value) || 0))}
                    className="w-full text-sm font-black text-sky-900 bg-transparent outline-hidden"
                  />
                </div>
                <div className="bg-white p-2 rounded-xl border border-rose-100">
                  <label className="block text-[10px] font-bold text-rose-700">Missed</label>
                  <input
                    type="number"
                    min="0"
                    value={verMissed}
                    onChange={e => setVerMissed(Math.max(0, parseInt(e.target.value) || 0))}
                    className="w-full text-sm font-black text-rose-900 bg-transparent outline-hidden"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-md shadow-emerald-600/20"
          >
            <CheckCircle2 className="w-4 h-4" /> Save Verified Calls &amp; Duration
          </button>
        </div>
      </div>
    </div>
  );
};
