import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { dbService } from '../../services/db';
import {
  noticeMatchesUser,
  getReadNoticeIds,
  markNoticeRead,
  markAllNoticesRead,
  getNotificationPermissionStatus,
  requestNoticeNotificationPermission
} from '../../services/noticeNotifications';
import { 
  GraduationCap, 
  LogOut, 
  UserCheck, 
  Shield, 
  MapPin, 
  ChevronDown, 
  Wifi, 
  Building2,
  Flame,
  Check,
  X,
  Bell,
  AlertTriangle,
  Info
} from 'lucide-react';
import logoImg from '../../assets/logo.png';
import { getBrandForLoggedInUser } from '../../services/brandPortal';
import { getBrandLogoSrc, getBrandLogoFallback } from './brandLogos';

export const Navbar: React.FC<{ onOpenCloudModal?: () => void }> = ({ onOpenCloudModal }) => {
  const { 
    currentUser, 
    role, 
    logout, 
    loginAs, 
    allUsers, 
    currentBranch, 
    setCurrentBranch, 
    branches, 
    currentBranchDetails 
  } = useAuth();

  const [showSwitchMenu, setShowSwitchMenu] = useState(false);
  const [showBranchMenu, setShowBranchMenu] = useState(false);
  const [showNoticesMenu, setShowNoticesMenu] = useState(false);
  const [noticeVersion, setNoticeVersion] = useState(0);
  const [notifPermission, setNotifPermission] = useState<'granted' | 'denied' | 'default' | 'unsupported'>('default');

  useEffect(() => {
    getNotificationPermissionStatus().then(setNotifPermission).catch(() => {});
    const bump = () => setNoticeVersion(v => v + 1);
    window.addEventListener('educenter-db-change', bump);
    window.addEventListener('educenter-notices-read-change', bump);
    window.addEventListener('educenter-new-notice', bump);
    return () => {
      window.removeEventListener('educenter-db-change', bump);
      window.removeEventListener('educenter-notices-read-change', bump);
      window.removeEventListener('educenter-new-notice', bump);
    };
  }, []);

  void noticeVersion;
  const userNotices = currentUser
    ? dbService.getNotices('all', 'all').filter(n => noticeMatchesUser(n, currentUser))
    : [];
  const readSet = currentUser ? getReadNoticeIds(currentUser.id) : new Set<string>();
  const unreadCount = userNotices.filter(n => !readSet.has(n.id)).length;

  const getRoleBadge = (userRole?: string) => {
    switch (userRole) {
      case 'admin':
        return <span className="bg-purple-100 text-purple-800 font-bold px-2 py-0.5 rounded-full text-[10px] flex items-center gap-1 border border-purple-200 shrink-0"><Shield className="w-2.5 h-2.5" /> Admin</span>;
      case 'manager':
        return <span className="bg-indigo-100 text-indigo-900 font-bold px-2 py-0.5 rounded-full text-[10px] flex items-center gap-1 border border-indigo-300 shrink-0"><Shield className="w-2.5 h-2.5 text-indigo-600" /> Manager</span>;
      case 'branch_manager':
        return <span className="bg-amber-100 text-amber-900 font-bold px-2 py-0.5 rounded-full text-[10px] flex items-center gap-1 border border-amber-300 shrink-0"><Building2 className="w-2.5 h-2.5 text-amber-600" /> Branch Manager</span>;
      case 'admission_officer':
        return <span className="bg-teal-100 text-teal-900 font-bold px-2 py-0.5 rounded-full text-[10px] flex items-center gap-1 border border-teal-300 shrink-0"><UserCheck className="w-2.5 h-2.5 text-teal-600" /> Admission Officer</span>;
      case 'staff':
        return <span className="bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full text-[10px] flex items-center gap-1 border border-emerald-200 shrink-0"><UserCheck className="w-2.5 h-2.5" /> Staff</span>;
      case 'student':
        return <span className="bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full text-[10px] flex items-center gap-1 border border-blue-200 shrink-0"><GraduationCap className="w-2.5 h-2.5" /> Student</span>;
      default:
        return null;
    }
  };

  const currentBranchShort = currentBranch === 'all' 
    ? 'All 4 Branches' 
    : (currentBranchDetails?.shortCode || currentBranchDetails?.location || currentBranch);

  const studentBrand = getBrandForLoggedInUser(role, currentUser?.branchId);
  const studentBranchObj = studentBrand?.branches.find(b => b.id === currentUser?.branchId) || studentBrand?.branches[0];

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-xs">
      <div className="max-w-7xl mx-auto px-2.5 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-1.5 sm:gap-3">
        {/* Brand Crest & Title */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl overflow-hidden shadow-md shadow-slate-900/20 shrink-0 border border-slate-200/80 bg-[#091428] flex items-center justify-center">
            <img 
              src={studentBrand ? getBrandLogoSrc(studentBrand.id) : logoImg} 
              alt={studentBrand ? `${studentBrand.name} Logo` : 'CSK Academy Logo'} 
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = studentBrand
                  ? getBrandLogoFallback(studentBrand.id)
                  : './logo.png';
              }}
            />
          </div>
          {studentBrand ? (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 leading-none">
                <span className="font-black text-slate-900 text-xs sm:text-sm tracking-tight truncate">
                  {studentBrand.name}
                </span>
              </div>
              <div className="flex items-center gap-1 mt-1 text-[10px] text-slate-500 leading-none">
                <MapPin className={`w-2.5 h-2.5 shrink-0 ${studentBrand.id === 'infospark' ? 'text-cyan-600' : 'text-amber-600'}`} />
                <span className="truncate font-medium text-slate-600">
                  {studentBranchObj?.location || studentBrand.city}
                </span>
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              <div className="flex items-center gap-1 sm:gap-1.5 leading-none">
                <span className="font-black text-slate-900 text-xs sm:text-sm tracking-tight truncate">
                  CSK Academy
                </span>
                <span className="text-slate-300 font-light hidden xs:inline">/</span>
                <span className="font-semibold text-blue-700 text-[11px] sm:text-xs truncate hidden xs:inline">
                  InfoSpark
                </span>
              </div>
              <div className="flex items-center gap-1 mt-1 text-[10px] text-slate-500 leading-none">
                <MapPin className="w-2.5 h-2.5 text-rose-500 shrink-0" />
                <span className="truncate font-medium text-slate-600">Salem, TN</span>
                <span className="hidden md:inline-flex items-center gap-0.5 text-[9px] text-amber-800 bg-amber-50 px-1.5 py-0.2 rounded-full border border-amber-200 font-semibold ml-1">
                  <Flame className="w-2.5 h-2.5 text-amber-500" /> Spark Cloud
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Right Actions: Branch Switcher + User Profile + Cloud */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Branch Filter Dropdown Pill (Hidden for students; shows static campus badge) */}
          {studentBrand ? (
            <div className={`hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border ${
              studentBrand.id === 'infospark'
                ? 'bg-cyan-50 text-cyan-900 border-cyan-200'
                : 'bg-amber-50 text-amber-900 border-amber-200'
            }`}>
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[160px]">{studentBranchObj?.shortCode || studentBrand.shortName}</span>
            </div>
          ) : (
          <div className="relative">
            <button
              onClick={() => {
                setShowBranchMenu(!showBranchMenu);
                setShowSwitchMenu(false);
                setShowNoticesMenu(false);
              }}
              className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-800 rounded-xl text-xs font-semibold border border-slate-200 transition-colors shadow-2xs"
              title="Select Branch"
            >
              <Building2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span className="truncate max-w-[75px] xs:max-w-[110px] sm:max-w-[160px] text-[11px] sm:text-xs font-bold text-slate-800">
                {currentBranchShort}
              </span>
              <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
            </button>

            {showBranchMenu && (
              <>
                {/* Backdrop overlay on mobile */}
                <div 
                  className="fixed inset-0 z-40 bg-black/20 sm:hidden" 
                  onClick={() => setShowBranchMenu(false)} 
                />
                <div 
                  className="fixed sm:absolute top-14 sm:top-full left-3 right-3 sm:left-auto sm:right-0 mt-1 max-w-sm sm:w-80 bg-white rounded-2xl shadow-2xl border border-slate-200 py-2 z-50 animate-in fade-in zoom-in-95 duration-100 max-h-[80vh] overflow-y-auto"
                >
                  <div className="px-3 py-1.5 border-b border-slate-100 mb-1 flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        Salem Campuses ({branches.length})
                      </p>
                      <p className="text-[11px] text-slate-500">Filter data across branches</p>
                    </div>
                    <button 
                      onClick={() => setShowBranchMenu(false)}
                      className="p-1 text-slate-400 hover:text-slate-600 sm:hidden"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Option: All branches */}
                  <button
                    onClick={() => {
                      setCurrentBranch('all');
                      setShowBranchMenu(false);
                    }}
                    className={`w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between text-xs transition-colors ${
                      currentBranch === 'all' ? 'bg-blue-50/80 text-blue-800 font-bold' : 'text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-blue-600"></span>
                      <div>
                        <p className="font-bold text-slate-900 text-xs">All 4 Salem Campuses</p>
                        <p className="text-[10px] text-slate-400">Combined view across Salem</p>
                      </div>
                    </div>
                    {currentBranch === 'all' && <Check className="w-4 h-4 text-blue-600" />}
                  </button>

                  <div className="border-t border-slate-100 my-1"></div>

                  {/* Individual Salem Branches */}
                  {branches.map(b => (
                    <button
                      key={b.id}
                      onClick={() => {
                        setCurrentBranch(b.id);
                        setShowBranchMenu(false);
                      }}
                      className={`w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between text-xs transition-colors ${
                        currentBranch === b.id ? 'bg-blue-50/80 text-blue-800 font-bold' : 'text-slate-700'
                      }`}
                    >
                      <div className="truncate pr-2">
                        <p className="font-bold text-slate-900 text-xs">{b.name}</p>
                        <p className="text-[11px] text-blue-700 font-medium">{b.location}</p>
                        <p className="text-[10px] text-slate-400 truncate">{b.address}</p>
                      </div>
                      {currentBranch === b.id && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          )}

          {/* Push Notification Bell & Circulars Dropdown */}
          <div className="relative">
            <button
              onClick={() => {
                setShowNoticesMenu(!showNoticesMenu);
                setShowBranchMenu(false);
                setShowSwitchMenu(false);
              }}
              className="relative p-1.5 sm:p-2 text-slate-600 hover:text-sky-700 hover:bg-sky-50 rounded-xl text-xs transition-colors border border-slate-200/80 bg-slate-50 cursor-pointer"
              title="Campus Circulars & Push Notifications"
            >
              <Bell className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${unreadCount > 0 ? 'text-sky-600 animate-pulse' : 'text-slate-600'}`} />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-black flex items-center justify-center shadow-sm">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {showNoticesMenu && (
              <>
                <div
                  className="fixed inset-0 z-40 bg-black/20 sm:hidden"
                  onClick={() => setShowNoticesMenu(false)}
                />
                <div className="fixed sm:absolute top-14 sm:top-full left-3 right-3 sm:left-auto sm:right-0 mt-1 max-w-sm sm:w-80 bg-white rounded-2xl shadow-2xl border border-slate-200 py-2 z-50 animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3.5 py-2 border-b border-slate-100 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-extrabold text-slate-900 text-xs flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5 text-sky-600" />
                        Circulars &amp; Alerts
                        {unreadCount > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-700 text-[10px] font-black">
                            {unreadCount} new
                          </span>
                        )}
                      </p>
                    </div>
                    {unreadCount > 0 && currentUser && (
                      <button
                        type="button"
                        onClick={() => markAllNoticesRead(currentUser.id, userNotices.map(n => n.id))}
                        className="text-[10px] font-bold text-sky-700 hover:underline cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
                    <div className="mx-2.5 my-2 p-2 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-between gap-2 text-[10px]">
                      <span className="text-sky-900 font-semibold">Turn on device push alerts</span>
                      <button
                        type="button"
                        onClick={() => requestNoticeNotificationPermission().then(setNotifPermission)}
                        className="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer shrink-0"
                      >
                        Enable
                      </button>
                    </div>
                  )}

                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {userNotices.length === 0 ? (
                      <p className="text-center text-slate-400 text-xs py-6">No circulars yet.</p>
                    ) : (
                      userNotices.slice(0, 10).map(n => {
                        const isUnread = !readSet.has(n.id);
                        const isUrgent = n.priority === 'urgent';
                        const isWarning = n.priority === 'warning';
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              if (currentUser) markNoticeRead(currentUser.id, n.id);
                            }}
                            className={`w-full text-left px-3.5 py-2.5 hover:bg-slate-50 transition-colors cursor-pointer ${
                              isUnread ? 'bg-sky-50/60' : ''
                            }`}
                          >
                            <div className="flex items-start gap-2">
                              <span className={`mt-0.5 p-1 rounded-lg shrink-0 ${
                                isUrgent
                                  ? 'bg-rose-100 text-rose-700'
                                  : isWarning
                                    ? 'bg-amber-100 text-amber-700'
                                    : 'bg-sky-100 text-sky-700'
                              }`}>
                                {isUrgent ? <AlertTriangle className="w-3 h-3" /> : <Info className="w-3 h-3" />}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-1">
                                  <p className={`text-xs truncate ${isUnread ? 'font-black text-slate-900' : 'font-bold text-slate-700'}`}>
                                    {n.title}
                                  </p>
                                  {isUnread && <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />}
                                </div>
                                <p className="text-[11px] text-slate-600 line-clamp-2 mt-0.5">{n.content}</p>
                                <p className="text-[10px] text-slate-400 mt-1">
                                  {n.postedBy} • {n.date}
                                </p>
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Cloud Sync Button */}
          {onOpenCloudModal && (
            <button
              onClick={onOpenCloudModal}
              className="p-1.5 sm:p-2 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-xl text-xs transition-colors border border-slate-200/80 bg-slate-50"
              title="Cloud Sync Active"
            >
              <Wifi className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600" />
            </button>
          )}

          {/* User Profile / Menu */}
          <div className="relative">
            <button
              onClick={() => {
                setShowSwitchMenu(!showSwitchMenu);
                setShowBranchMenu(false);
                setShowNoticesMenu(false);
              }}
              className="flex items-center gap-1.5 p-1 sm:px-2 sm:py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium transition-colors border border-slate-200"
              title="User Account"
            >
              <div className={`w-6 h-6 rounded-lg text-white flex items-center justify-center font-bold text-[11px] ${
                role === 'admin'
                  ? 'bg-purple-600'
                  : role === 'manager'
                    ? 'bg-indigo-600'
                    : role === 'branch_manager'
                      ? 'bg-amber-600'
                      : role === 'admission_officer'
                        ? 'bg-teal-600'
                        : role === 'staff'
                          ? 'bg-emerald-600'
                          : 'bg-blue-600'
              }`}>
                {currentUser?.name?.charAt(0) || 'U'}
              </div>
              <span className="hidden md:block max-w-[80px] truncate text-[11px] font-bold text-slate-800">
                {currentUser?.name}
              </span>
              <ChevronDown className="w-3 h-3 text-slate-500 hidden sm:block" />
            </button>

            {showSwitchMenu && (
              <>
                <div 
                  className="fixed inset-0 z-40 bg-black/20 sm:hidden" 
                  onClick={() => setShowSwitchMenu(false)} 
                />
                <div 
                  className="fixed sm:absolute top-14 sm:top-full left-3 right-3 sm:left-auto sm:right-0 mt-1 max-w-sm sm:w-72 bg-white rounded-2xl shadow-2xl border border-slate-200 py-2 z-50 animate-in fade-in zoom-in-95 duration-100"
                >
                  <div className="px-3.5 py-2 border-b border-slate-100">
                    <p className="font-extrabold text-slate-900 text-xs truncate">{currentUser?.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{currentUser?.email}</p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      {getRoleBadge(currentUser?.role)}
                      <span className="text-[10px] text-slate-500 font-medium truncate">
                        {currentBranchDetails?.name || 'All Campuses'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-1.5 px-2">
                    <button
                      onClick={() => {
                        setShowSwitchMenu(false);
                        logout();
                      }}
                      className="w-full text-left px-2.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" /> Log Out
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
