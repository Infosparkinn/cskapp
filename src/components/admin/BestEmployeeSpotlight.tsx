import React from 'react';
import {
  Trophy,
  Award,
  PhoneCall,
  Users,
  GraduationCap,
  Download,
  Sparkles,
  TrendingUp
} from 'lucide-react';
import { dbService, downloadCSV, formatCallDuration } from '../../services/db';
import type { BranchId } from '../../types';

interface BestEmployeeSpotlightProps {
  branchId?: BranchId | 'all';
  selectedMonth?: string;
  startDate?: string;
  endDate?: string;
}

export const BestEmployeeSpotlight: React.FC<BestEmployeeSpotlightProps> = ({
  branchId = 'all',
  selectedMonth = 'all',
  startDate,
  endDate
}) => {
  const effectiveMonth = startDate || endDate ? undefined : (selectedMonth !== 'all' ? selectedMonth : undefined);
  const { ranking, bestOverall, topCalls, topEnquiries, topAdmissions } = dbService.getBestEmployeeRanking(
    branchId,
    effectiveMonth,
    startDate || undefined,
    endDate || undefined
  );

  const periodLabel =
    startDate || endDate
      ? `${startDate || 'Start'} → ${endDate || 'Today'}`
      : selectedMonth !== 'all'
        ? selectedMonth
        : 'All Time';

  const handleExport = () => {
    const headers = [
      'Rank',
      'Employee Name',
      'ID',
      'Role',
      'Campus',
      'Reports',
      'Total Calls',
      'Total Enquiries',
      'Admissions Provided',
      'Conversion %',
      'Follow-Ups',
      'Total Call Duration',
      'Performance Score'
    ];
    const rows = ranking.map(r => [
      r.rank,
      r.staffName,
      r.staffCode,
      r.roleLabel,
      r.branchLocation,
      r.reportsCount,
      r.totalCalls,
      r.totalEnquiries,
      r.totalAdmissions,
      `${r.conversionRate}%`,
      r.totalFollowUps,
      formatCallDuration(r.totalDurationSeconds),
      r.score
    ]);
    downloadCSV(
      `csk-best-employee-ranking-${branchId}-${periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`,
      headers,
      rows
    );
  };

  return (
    <div className="bg-white rounded-3xl p-4 sm:p-5 border border-amber-200/80 shadow-xs space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-start gap-2.5">
          <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-amber-500 to-yellow-400 text-slate-950 shadow-md shadow-amber-500/20 shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">
                Best Employee Leaderboard
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-200">
                {periodLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Ranked by <strong>Admissions (×10)</strong>, <strong>Enquiries (×3)</strong>, and <strong>Calls (×0.1)</strong>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExport}
          className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto shrink-0"
        >
          <Download className="w-3.5 h-3.5" /> Export Ranking CSV
        </button>
      </div>

      {/* #1 Overall Winner Spotlight */}
      {bestOverall ? (
        <div className="bg-gradient-to-r from-amber-950 via-slate-900 to-indigo-950 text-white rounded-2xl p-4 sm:p-5 border border-amber-400/30 shadow-md space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-yellow-400 to-amber-500 text-slate-950 flex items-center justify-center font-black text-xl shadow-lg shrink-0">
                <Trophy className="w-7 h-7" />
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> #1 Best Employee • Overall Winner
                </p>
                <h4 className="text-lg sm:text-xl font-black tracking-tight mt-0.5">
                  {bestOverall.staffName}
                </h4>
                <p className="text-xs text-amber-100/80">
                  {bestOverall.roleLabel} • {bestOverall.branchLocation} ({bestOverall.staffCode})
                </p>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="bg-white/10 rounded-xl px-2.5 py-2 border border-white/10">
                <p className="text-[9px] uppercase font-bold text-blue-200">Calls</p>
                <p className="text-base font-black">{bestOverall.totalCalls}</p>
              </div>
              <div className="bg-white/10 rounded-xl px-2.5 py-2 border border-white/10">
                <p className="text-[9px] uppercase font-bold text-purple-200">Enquiries</p>
                <p className="text-base font-black">{bestOverall.totalEnquiries}</p>
              </div>
              <div className="bg-white/10 rounded-xl px-2.5 py-2 border border-white/10">
                <p className="text-[9px] uppercase font-bold text-emerald-200">Admn</p>
                <p className="text-base font-black text-emerald-300">{bestOverall.totalAdmissions}</p>
              </div>
              <div className="bg-amber-500/25 rounded-xl px-2.5 py-2 border border-amber-400/40">
                <p className="text-[9px] uppercase font-bold text-amber-200">Score</p>
                <p className="text-base font-black text-amber-300">{bestOverall.score}</p>
              </div>
            </div>
          </div>

          {/* Individual Category Champions */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-3 border-t border-white/10 text-xs">
            <div className="flex items-center gap-2 bg-white/5 rounded-xl px-3 py-2">
              <PhoneCall className="w-4 h-4 text-blue-300 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] text-blue-200 font-bold uppercase">Most Calls</p>
                <p className="font-extrabold truncate">
                  {topCalls ? `${topCalls.staffName} (${topCalls.totalCalls})` : '—'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 bg-white/5 rounded-xl px-3 py-2">
              <Users className="w-4 h-4 text-purple-300 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] text-purple-200 font-bold uppercase">Most Enquiries</p>
                <p className="font-extrabold truncate">
                  {topEnquiries ? `${topEnquiries.staffName} (${topEnquiries.totalEnquiries})` : '—'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 bg-white/5 rounded-xl px-3 py-2">
              <GraduationCap className="w-4 h-4 text-emerald-300 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] text-emerald-200 font-bold uppercase">Most Admissions</p>
                <p className="font-extrabold truncate">
                  {topAdmissions ? `${topAdmissions.staffName} (${topAdmissions.totalAdmissions})` : '—'}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-6 bg-amber-50/50 border border-amber-100 rounded-2xl text-center text-xs text-slate-500">
          <Award className="w-8 h-8 mx-auto text-amber-400 mb-1.5" />
          <p className="font-bold text-slate-700">No calls, enquiries, or admissions recorded for {periodLabel}.</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Once employees submit daily work reports, the #1 Best Employee automatically appears here.</p>
        </div>
      )}

      {/* Full Ranked Table */}
      {ranking.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200/80">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <th className="py-2.5 px-3 text-center">Rank</th>
                <th className="py-2.5 px-3">Employee</th>
                <th className="py-2.5 px-2 text-center">Calls</th>
                <th className="py-2.5 px-2 text-center">Enquiries</th>
                <th className="py-2.5 px-2 text-center">Admissions</th>
                <th className="py-2.5 px-2 text-center">Conv. %</th>
                <th className="py-2.5 px-2 text-center">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ranking.map(row => (
                <tr
                  key={row.staffId}
                  className={row.rank === 1 && row.score > 0 ? 'bg-amber-50/70' : 'hover:bg-slate-50'}
                >
                  <td className="py-2.5 px-3 text-center font-black">
                    {row.rank === 1 && row.score > 0 ? '🥇' : row.rank === 2 && row.score > 0 ? '🥈' : row.rank === 3 && row.score > 0 ? '🥉' : `#${row.rank}`}
                  </td>
                  <td className="py-2.5 px-3">
                    <p className="font-extrabold text-slate-900">{row.staffName}</p>
                    <p className="text-[10px] text-slate-500">
                      {row.roleLabel} • {row.branchLocation}
                    </p>
                  </td>
                  <td className="py-2.5 px-2 text-center font-bold text-blue-900">{row.totalCalls}</td>
                  <td className="py-2.5 px-2 text-center font-bold text-purple-800">{row.totalEnquiries}</td>
                  <td className="py-2.5 px-2 text-center font-black text-emerald-700">{row.totalAdmissions}</td>
                  <td className="py-2.5 px-2 text-center font-semibold text-slate-600">
                    <span className="inline-flex items-center gap-0.5">
                      <TrendingUp className="w-3 h-3 text-emerald-500" />
                      {row.conversionRate}%
                    </span>
                  </td>
                  <td className="py-2.5 px-2 text-center">
                    <span className="inline-block px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-200 text-amber-950 font-black font-mono">
                      {row.score}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
