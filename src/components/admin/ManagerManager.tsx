import React, { useState, useEffect } from 'react';
import { 
  Building2, 
  Users, 
  Plus, 
  X, 
  Check, 
  Calendar, 
  PhoneCall, 
  CreditCard, 
  FileText, 
  Search, 
  UserCheck, 
  Shield, 
  TrendingUp,
  AlertCircle,
  MapPin,
  ChevronRight,
  Trash2
} from 'lucide-react';
import { dbService, getTodayDate, BRANCHES } from '../../services/db';
import type { BranchId, UserProfile, ManagerDailyReport } from '../../types';

interface ManagerManagerProps {
  selectedBranch?: BranchId | 'all';
  selectedMonth?: string;
}

export const ManagerManager: React.FC<ManagerManagerProps> = ({ 
  selectedBranch = 'all',
  selectedMonth
}) => {
  const [dbVersion, setDbVersion] = useState(0);
  const [showAddModal, setShowAddModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSubTab, setActiveSubTab] = useState<'branches' | 'reports'>('branches');
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  // New Manager / Branch Manager / Admission Officer Form State
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');
  const [newManager, setNewManager] = useState({
    role: 'branch_manager' as 'manager' | 'branch_manager' | 'admission_officer',
    name: '',
    email: '',
    phone: '',
    branchId: 'dadagapatty' as BranchId,
    designation: 'Branch Manager'
  });

  useEffect(() => {
    const handleDbChange = () => setDbVersion(v => v + 1);
    window.addEventListener('educenter-db-change', handleDbChange);
    return () => window.removeEventListener('educenter-db-change', handleDbChange);
  }, []);

  const adminsList = dbService.getAdminList();
  const generalManagersList = dbService.getGeneralManagerList();
  const branchManagersList = dbService.getBranchManagerList(selectedBranch);
  const admissionOfficersList = dbService.getAdmissionOfficerList();
  const allStaffList = dbService.getStaffList(selectedBranch);
  const allStaffEveryBranch = dbService.getStaffList('all');
  const managersList = [...dbService.getManagerList(selectedBranch), ...admissionOfficersList];
  const managerReports = dbService.getManagerDailyReports(
    undefined, 
    undefined, 
    selectedBranch, 
    selectedMonth !== 'all' ? selectedMonth : undefined
  );

  const handleSelectExistingStaff = (staffId: string) => {
    setSelectedStaffId(staffId);
    if (!staffId) {
      setNewManager(prev => ({ ...prev, name: '', email: '', phone: '' }));
      return;
    }
    const staff = allStaffEveryBranch.find(s => s.id === staffId);
    if (staff) {
      setNewManager(prev => ({
        ...prev,
        name: staff.name,
        email: staff.email || '',
        phone: staff.phone || '',
        branchId: staff.branchId || prev.branchId
      }));
    }
  };

  const handleCreateManager = (e: React.FormEvent) => {
    e.preventDefault();
    const isGM = newManager.role === 'manager';
    const isAO = newManager.role === 'admission_officer';
    const branch = BRANCHES.find(b => b.id === newManager.branchId);
    const existingStaff = selectedStaffId ? allStaffEveryBranch.find(s => s.id === selectedStaffId) : undefined;

    const managerProfile: UserProfile = existingStaff
      ? {
          ...existingStaff,
          role: newManager.role,
          name: newManager.name.trim() || existingStaff.name,
          email: newManager.email.trim() || existingStaff.email,
          phone: newManager.phone.trim() || existingStaff.phone,
          designation:
            newManager.designation.trim() ||
            (isGM
              ? 'General Manager (All Branches)'
              : isAO
                ? 'Admission Officer (Telecalling Head)'
                : `${branch?.location || ''} Branch Manager`),
          branchId: newManager.branchId,
          branchName: isGM || isAO ? 'CSK Academy & InfoSpark Innovation Pvt Ltd' : (branch?.fullName || 'CSK Academy'),
          managerId: existingStaff.managerId || ((isGM ? 'GM-' : isAO ? 'AO-' : 'BM-') + Math.floor(100 + Math.random() * 900))
        }
      : {
          id: (isGM ? 'gm-' : isAO ? 'ao-' : 'bm-') + Date.now(),
          role: newManager.role,
          name: newManager.name.trim(),
          email: newManager.email.trim() || `${newManager.role}.${newManager.branchId}@cskacademy.com`,
          phone: newManager.phone.trim(),
          designation:
            newManager.designation.trim() ||
            (isGM
              ? 'General Manager (All Branches)'
              : isAO
                ? 'Admission Officer (Telecalling Head)'
                : `${branch?.location || ''} Branch Manager`),
          branchId: newManager.branchId,
          branchName: isGM || isAO ? 'CSK Academy & InfoSpark Innovation Pvt Ltd' : (branch?.fullName || 'CSK Academy'),
          managerId: (isGM ? 'GM-' : isAO ? 'AO-' : 'BM-') + Math.floor(100 + Math.random() * 900),
          password: isGM ? 'manager123' : isAO ? 'admission123' : 'branch123',
          createdAt: getTodayDate()
        };

    dbService.saveUser(managerProfile);
    setCreateSuccess(
      isGM
        ? `${existingStaff ? 'Promoted' : 'Added'} ${managerProfile.name} as Manager (oversees all 4 Salem branches)!`
        : isAO
          ? `${existingStaff ? 'Promoted' : 'Added'} ${managerProfile.name} as Admission Officer (responsible for Telecallers only)!`
          : `${existingStaff ? 'Promoted' : 'Assigned'} ${managerProfile.name} as Branch Manager for ${branch?.name} (${branch?.location})!`
    );
    setTimeout(() => {
      setCreateSuccess(null);
      setShowAddModal(false);
      setSelectedStaffId('');
      setNewManager({
        role: 'branch_manager',
        name: '',
        email: '',
        phone: '',
        branchId: 'dadagapatty',
        designation: 'Branch Manager'
      });
    }, 1200);
  };

  const handleDeleteUser = (u: UserProfile) => {
    const isPromotedStaff = Boolean(u.staffId || u.jobRole);
    const roleName = u.role === 'manager' ? 'Manager' : u.role === 'admission_officer' ? 'Admission Officer' : 'Branch Manager';
    if (isPromotedStaff) {
      if (confirm(`Remove ${roleName} role from ${u.name}? They will remain active in the Staff list with their login & history intact.`)) {
        const restoredDesignation =
          u.jobRole === 'both'
            ? 'Trainer & Telecaller'
            : u.jobRole === 'telecalling'
              ? 'Telecaller'
              : 'Trainer';
        const branch = BRANCHES.find(b => b.id === u.branchId);
        dbService.saveUser({
          ...u,
          role: 'staff',
          designation: (u.designation || '').toLowerCase().includes('manager') || (u.designation || '').toLowerCase().includes('admission officer')
            ? restoredDesignation
            : u.designation,
          branchName: branch?.fullName || u.branchName
        });
      }
      return;
    }
    if (confirm(`Remove ${u.name} (${roleName}) from the hierarchy?`)) {
      dbService.deleteUser(u.id);
    }
  };

  const filteredManagers = managersList.filter(m =>
    m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    m.phone.includes(searchQuery) ||
    m.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Organization Hierarchy Ribbon */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-amber-950 rounded-3xl p-5 text-white shadow-lg">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-amber-300">Official Organization Hierarchy</p>
            <h3 className="text-base sm:text-lg font-black tracking-tight">Admins → Manager → Branch Manager → Staff</h3>
          </div>
          <span className="text-[11px] text-slate-300 font-medium">
            {adminsList.length} Admin • {generalManagersList.length} Manager • {branchManagersList.length} Branch Mgrs • {admissionOfficersList.length} Admission Officer • {allStaffList.length} Staff
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          <div className="bg-purple-500/20 border border-purple-400/30 rounded-2xl p-3">
            <span className="text-[10px] font-extrabold uppercase text-purple-200 block">Level 1 • Admins</span>
            <p className="text-lg font-black mt-0.5">{adminsList.length}</p>
            <p className="text-[10px] text-purple-100/80">Full access &amp; selfies</p>
          </div>
          <div className="bg-indigo-500/20 border border-indigo-400/30 rounded-2xl p-3">
            <span className="text-[10px] font-extrabold uppercase text-indigo-200 block">Level 2 • Manager</span>
            <p className="text-lg font-black mt-0.5">{generalManagersList.length}</p>
            <p className="text-[10px] text-indigo-100/80">Oversees all 4 campuses</p>
          </div>
          <div className="bg-amber-500/20 border border-amber-400/30 rounded-2xl p-3">
            <span className="text-[10px] font-extrabold uppercase text-amber-200 block">Level 3 • Branch Mgr</span>
            <p className="text-lg font-black mt-0.5">{branchManagersList.length}</p>
            <p className="text-[10px] text-amber-100/80">Manages assigned campus</p>
          </div>
          <div className="bg-teal-500/20 border border-teal-400/30 rounded-2xl p-3">
            <span className="text-[10px] font-extrabold uppercase text-teal-200 block">Admission Officer</span>
            <p className="text-lg font-black mt-0.5">{admissionOfficersList.length}</p>
            <p className="text-[10px] text-teal-100/80">Telecallers only</p>
          </div>
          <div className="bg-emerald-500/20 border border-emerald-400/30 rounded-2xl p-3">
            <span className="text-[10px] font-extrabold uppercase text-emerald-200 block">Level 4 • Staff</span>
            <p className="text-lg font-black mt-0.5">{allStaffList.length}</p>
            <p className="text-[10px] text-emerald-100/80">Trainers &amp; Telecallers</p>
          </div>
        </div>
      </div>

      {/* Top Header & Sub-Tabs */}
      <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-amber-50 text-amber-700">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-900 text-base">Managers & Branch Managers Assignment</h3>
              <p className="text-xs text-slate-500">Assign General Managers (all campuses) and dedicated Branch Managers per Salem campus</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {/* Sub-tab switcher */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-2xl text-xs font-bold w-full sm:w-auto">
            <button
              onClick={() => setActiveSubTab('branches')}
              className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-xl transition-all ${
                activeSubTab === 'branches' ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-600'
              }`}
            >
              Hierarchy ({managersList.length})
            </button>
            <button
              onClick={() => setActiveSubTab('reports')}
              className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-xl transition-all ${
                activeSubTab === 'reports' ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-600'
              }`}
            >
              Daily Reports ({managerReports.length})
            </button>
          </div>

          <button
            onClick={() => {
              setNewManager({
                role: 'manager',
                name: '',
                email: '',
                phone: '',
                branchId: 'new_bus_stand',
                designation: 'General Manager (All Branches)'
              });
              setShowAddModal(true);
            }}
            className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-md shadow-indigo-600/20 transition-all shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Manager
          </button>

          <button
            onClick={() => {
              setNewManager({
                role: 'branch_manager',
                name: '',
                email: '',
                phone: '',
                branchId: 'dadagapatty',
                designation: 'Branch Manager'
              });
              setShowAddModal(true);
            }}
            className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-md shadow-amber-600/20 transition-all shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Assign Branch Mgr
          </button>
        </div>
      </div>

      {activeSubTab === 'branches' ? (
        <div className="space-y-6">
          {/* Level 2: General Managers Section */}
          <div className="bg-white rounded-3xl p-5 border border-indigo-100 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-indigo-100 text-indigo-800 border border-indigo-200">
                  Level 2
                </span>
                <h4 className="font-extrabold text-slate-900 text-sm">Managers (All 4 Salem Branches)</h4>
              </div>
              <span className="text-xs font-bold text-indigo-700">{generalManagersList.length} Active</span>
            </div>

            {generalManagersList.length === 0 ? (
              <p className="text-xs text-slate-400 italic py-4">No Manager assigned yet. Click "+ Add Manager" above.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {generalManagersList.map(gm => (
                  <div key={gm.id} className="p-4 bg-indigo-50/60 border border-indigo-200/70 rounded-2xl text-xs flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Shield className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        <p className="font-black text-slate-900 text-sm truncate">{gm.name}</p>
                        <span className="text-[10px] font-mono font-bold bg-indigo-100 text-indigo-900 px-1.5 py-0.5 rounded-full">
                          {gm.managerId || 'GM'}
                        </span>
                      </div>
                      <p className="text-[11px] font-semibold text-indigo-800">{gm.designation || 'General Manager'}</p>
                      <p className="text-[11px] text-slate-600 font-mono">{gm.phone}</p>
                      <p className="text-[10px] text-slate-500 truncate">{gm.email}</p>
                    </div>
                    <button
                      onClick={() => handleDeleteUser(gm)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                      title="Remove Manager"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Level 3: 4 Salem Campuses Grid Cards (Branch Managers) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {BRANCHES.map(branch => {
              const assignedManager = branchManagersList.find(m => m.branchId === branch.id);
              const branchStudents = dbService.getStudentList(branch.id);
              const branchStaff = dbService.getStaffList(branch.id);

              return (
                <div key={branch.id} className="bg-white rounded-3xl p-5 border border-slate-100 shadow-xs space-y-3 relative flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between">
                      <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono">
                        {branch.shortCode}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        assignedManager ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {assignedManager ? 'Manager Assigned' : 'Unassigned'}
                      </span>
                    </div>

                    <div className="mt-2.5">
                      <h4 className="font-extrabold text-slate-900 text-sm">{branch.name}</h4>
                      <p className="text-xs text-amber-700 font-semibold flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3" /> {branch.location}
                      </p>
                    </div>

                    {/* Assigned Manager Info */}
                    <div className="mt-3 p-3 bg-slate-50 rounded-2xl border border-slate-100 text-xs space-y-1">
                      {assignedManager ? (
                        <>
                          <p className="font-bold text-slate-900 flex items-center gap-1.5">
                            <Shield className="w-3.5 h-3.5 text-amber-600" />
                            {assignedManager.name}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono">{assignedManager.phone}</p>
                          <p className="text-[10px] text-slate-400 truncate">{assignedManager.email}</p>
                        </>
                      ) : (
                        <p className="text-[11px] text-slate-400 italic py-1">
                          No manager assigned yet. Click button below to assign.
                        </p>
                      )}
                    </div>

                    {/* Staff & Student counts */}
                    <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                      <span>Staff: <strong className="text-slate-800">{branchStaff.length}</strong></span>
                      <span>Students: <strong className="text-slate-800">{branchStudents.length}</strong></span>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      setNewManager({
                        role: 'branch_manager',
                        name: '',
                        email: '',
                        phone: '',
                        branchId: branch.id,
                        designation: 'Branch Manager'
                      });
                      setShowAddModal(true);
                    }}
                    className="w-full mt-3 py-2 px-3 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {assignedManager ? 'Assign Co-Branch Manager' : 'Assign Branch Manager'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* All Assigned Managers Table/Cards */}
          <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <h4 className="font-extrabold text-slate-900 text-sm">All Managers & Branch Managers Directory</h4>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search managers by name..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-hidden bg-slate-50"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredManagers.length === 0 ? (
                <div className="col-span-full py-8 text-center text-slate-400 text-xs">
                  No branch managers created yet. Click <strong>Assign Manager</strong> above to create managers for Salem branches.
                </div>
              ) : (
                filteredManagers.map(mgr => {
                  const b = BRANCHES.find(br => br.id === mgr.branchId);
                  const isGM = mgr.role === 'manager';
                  const isAO = mgr.role === 'admission_officer';
                  return (
                    <div key={mgr.id} className="p-4 bg-slate-50 border border-slate-100 rounded-2xl text-xs space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 text-sm truncate">{mgr.name}</p>
                          <p className={`text-[11px] font-semibold ${isGM ? 'text-indigo-700' : isAO ? 'text-teal-700' : 'text-amber-700'}`}>
                            {isGM ? 'All 4 Salem Campuses' : isAO ? 'Telecallers Only (All Campuses)' : `${b?.name} - ${b?.location}`}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isGM ? 'bg-indigo-100 text-indigo-900' : isAO ? 'bg-teal-100 text-teal-900' : 'bg-amber-100 text-amber-900'
                          }`}>
                            {isGM ? 'Manager' : isAO ? 'Admission Officer' : 'Branch Manager'}
                          </span>
                          <button
                            onClick={() => handleDeleteUser(mgr)}
                            className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Remove"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="space-y-0.5 text-[11px] text-slate-500">
                        <p>Phone: <strong className="text-slate-700 font-mono">{mgr.phone}</strong></p>
                        <p>Email: <span className="text-slate-700">{mgr.email}</span></p>
                        <p>Designation: <span className="text-slate-700">{mgr.designation || (isGM ? 'General Manager' : 'Branch Manager')}</span></p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : (
        /* SUB-TAB 2: MANAGER DAILY WORK REPORTS */
        <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h4 className="font-extrabold text-slate-900 text-sm">Manager Daily Work Reports</h4>
              <p className="text-xs text-slate-500">Enquiries, Admissions, Fees Pending, Total Students & Absentees</p>
            </div>
            <span className="text-xs text-slate-400 font-semibold">{managerReports.length} Reports</span>
          </div>

          {managerReports.length === 0 ? (
            <p className="text-xs text-slate-400 py-10 text-center">
              No manager daily reports submitted for this branch/month selection.
            </p>
          ) : (
            <div className="space-y-3">
              {managerReports.map(rep => {
                const b = BRANCHES.find(br => br.id === rep.branchId);
                return (
                  <div key={rep.id} className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-200/60">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">{rep.date}</span>
                        <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full">
                          {b?.name} ({b?.location})
                        </span>
                      </div>
                      <span className="text-xs text-slate-500 font-medium">
                        Manager: <strong className="text-slate-800">{rep.managerName}</strong>
                      </span>
                    </div>

                    {/* 4 Metric KPI Boxes */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                      <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                        <p className="text-[10px] text-slate-400 font-semibold">Today Enquiries</p>
                        <p className="text-base font-black text-amber-600">{rep.noOfEnquiry}</p>
                      </div>
                      <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                        <p className="text-[10px] text-slate-400 font-semibold">Today Admissions</p>
                        <p className="text-base font-black text-emerald-600">{rep.noOfAdmission}</p>
                      </div>
                      <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                        <p className="text-[10px] text-slate-400 font-semibold">Pending Fees</p>
                        <p className="text-sm font-black text-rose-600 font-mono">₹{rep.feesPendingAmount.toLocaleString()}</p>
                      </div>
                      <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                        <p className="text-[10px] text-slate-400 font-semibold">Absentees (Stu/Stf)</p>
                        <p className="text-sm font-bold text-slate-700">{rep.noOfAbsentStudents} / {rep.noOfAbsentStaff || 0}</p>
                      </div>
                    </div>

                    {rep.feesPendingDetails && (
                      <div className="p-2.5 bg-white rounded-xl border border-slate-100 text-xs">
                        <span className="font-bold text-slate-800">Fees Pending Breakdown:</span>
                        <p className="text-[11px] text-slate-600 mt-0.5">{rep.feesPendingDetails}</p>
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
      )}

      {/* ASSIGN / CREATE MANAGER MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-4 sm:p-6 shadow-2xl border border-slate-100 my-auto max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-2xl bg-amber-50 text-amber-600">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-base">
                    {newManager.role === 'manager'
                      ? 'Add Manager (All Branches)'
                      : newManager.role === 'admission_officer'
                        ? 'Assign Admission Officer'
                        : 'Assign Branch Manager'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Hierarchy: Admins → Manager → Branch Manager → Staff
                  </p>
                </div>
              </div>
              <button 
                onClick={() => { setShowAddModal(false); setSelectedStaffId(''); }}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {createSuccess && (
              <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-2xl flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{createSuccess}</span>
              </div>
            )}

            <form onSubmit={handleCreateManager} className="space-y-3.5 mt-3 overflow-y-auto pr-1 flex-1">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Hierarchy Role *</label>
                <select
                  value={newManager.role}
                  onChange={e => {
                    const nextRole = e.target.value as 'manager' | 'branch_manager' | 'admission_officer';
                    setNewManager({
                      ...newManager,
                      role: nextRole,
                      designation:
                        nextRole === 'manager'
                          ? 'General Manager (All Branches)'
                          : nextRole === 'admission_officer'
                            ? 'Admission Officer (Telecalling Head)'
                            : 'Branch Manager'
                    });
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-hidden bg-white font-bold text-slate-900"
                >
                  <option value="manager">Level 2 • Manager (All 4 Salem Branches)</option>
                  <option value="branch_manager">Level 3 • Branch Manager (Assigned Campus)</option>
                  <option value="admission_officer">Admission Officer (Telecallers Only)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Existing Staff Member <span className="text-slate-400 font-normal">(auto-fills &amp; promotes)</span>
                </label>
                <select
                  value={selectedStaffId}
                  onChange={e => handleSelectExistingStaff(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-amber-300 rounded-xl focus:ring-2 focus:ring-amber-500 outline-hidden bg-amber-50/50 font-bold text-slate-900"
                >
                  <option value="">-- Choose staff member (or enter new below) --</option>
                  {allStaffEveryBranch.map(s => {
                    const br = BRANCHES.find(b => b.id === s.branchId);
                    const currentRoleTag =
                      s.role === 'branch_manager'
                        ? ' [Currently Branch Manager]'
                        : s.role === 'manager'
                          ? ' [Currently Manager]'
                          : s.role === 'admission_officer'
                            ? ' [Currently Admission Officer]'
                            : '';
                    return (
                      <option key={s.id} value={s.id}>
                        {s.name} — {s.designation || s.jobRole || 'Staff'} ({br?.location || 'Salem'}){currentRoleTag}
                      </option>
                    );
                  })}
                </select>
                {selectedStaffId && (
                  <p className="text-[10px] text-emerald-700 font-semibold mt-1">
                    Existing staff selected — their login, attendance &amp; report history will be preserved when promoted.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Senthil Kumar"
                  value={newManager.name}
                  onChange={e => setNewManager({ ...newManager, name: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-hidden"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    placeholder="9443211001"
                    value={newManager.phone}
                    onChange={e => setNewManager({ ...newManager, phone: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-hidden font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email *</label>
                  <input
                    type="email"
                    required
                    placeholder="manager.salem@cskacademy.com"
                    value={newManager.email}
                    onChange={e => setNewManager({ ...newManager, email: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Salem Campus *</label>
                <select
                  value={newManager.branchId}
                  onChange={e => setNewManager({ ...newManager, branchId: e.target.value as BranchId })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-hidden bg-white font-bold text-amber-900"
                >
                  {BRANCHES.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.name} - {b.location} ({b.shortCode})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Designation</label>
                <input
                  type="text"
                  placeholder="Branch Operations Manager"
                  value={newManager.designation}
                  onChange={e => setNewManager({ ...newManager, designation: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 outline-hidden"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => { setShowAddModal(false); setSelectedStaffId(''); }}
                  className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-xl text-xs font-bold shadow-md shadow-amber-600/20 transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" /> Save{' '}
                  {newManager.role === 'manager'
                    ? 'Manager'
                    : newManager.role === 'admission_officer'
                      ? 'Admission Officer'
                      : 'Branch Manager'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
