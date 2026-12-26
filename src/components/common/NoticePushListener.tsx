import React, { useEffect, useState } from 'react';
import { Bell, AlertTriangle, Info, X, Check } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { dbService } from '../../services/db';
import {
  noticeMatchesUser,
  dispatchNoticePushNotification,
  hasAlreadyAlerted,
  markNoticeAlerted,
  markNoticeRead,
  requestNoticeNotificationPermission
} from '../../services/noticeNotifications';
import type { CampusNotice } from '../../types';

export const NoticePushListener: React.FC = () => {
  const { currentUser } = useAuth();
  const [toastQueue, setToastQueue] = useState<CampusNotice[]>([]);

  // Request OS/browser notification permission once user logs in
  useEffect(() => {
    if (!currentUser) return;
    requestNoticeNotificationPermission().catch(() => {});
  }, [currentUser?.id]);

  // Listen for live newly published notices & deliver push + in-app toast
  useEffect(() => {
    if (!currentUser) return;

    const triggerAlert = (notice: CampusNotice) => {
      if (!noticeMatchesUser(notice, currentUser)) return;
      if (hasAlreadyAlerted(currentUser.id, notice.id)) return;
      markNoticeAlerted(currentUser.id, notice.id);
      dispatchNoticePushNotification(notice).catch(() => {});
      setToastQueue(prev => (prev.some(n => n.id === notice.id) ? prev : [notice, ...prev].slice(0, 3)));
    };

    const handleNewNoticeEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ notices?: CampusNotice[]; source?: string }>).detail;
      const incoming = detail?.notices || [];
      incoming.forEach(n => triggerAlert(n));
    };

    // Check recent unread notices (published in last 24h) once on login/sync so offline members see them too
    const checkRecentUnread = () => {
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const all = dbService.getNotices('all', 'all');
      all
        .filter(n => (n.timestamp || 0) >= cutoff)
        .slice(0, 3)
        .forEach(n => {
          if (noticeMatchesUser(n, currentUser) && !hasAlreadyAlerted(currentUser.id, n.id)) {
            triggerAlert(n);
          }
        });
    };

    const initialTimer = setTimeout(checkRecentUnread, 1500);
    window.addEventListener('educenter-new-notice', handleNewNoticeEvent);
    return () => {
      clearTimeout(initialTimer);
      window.removeEventListener('educenter-new-notice', handleNewNoticeEvent);
    };
  }, [currentUser]);

  if (!currentUser || toastQueue.length === 0) return null;

  const dismiss = (noticeId: string, markRead = false) => {
    if (markRead) {
      markNoticeRead(currentUser.id, noticeId);
    }
    setToastQueue(prev => prev.filter(n => n.id !== noticeId));
  };

  return (
    <div className="fixed top-16 right-3 sm:right-5 z-[60] flex flex-col gap-2.5 w-[calc(100vw-24px)] max-w-sm pointer-events-none">
      {toastQueue.map(notice => {
        const isUrgent = notice.priority === 'urgent';
        const isWarning = notice.priority === 'warning';
        return (
          <div
            key={notice.id}
            className={`pointer-events-auto rounded-2xl shadow-2xl border p-3.5 text-xs space-y-2 animate-in fade-in slide-in-from-top-4 ${
              isUrgent
                ? 'bg-rose-950 text-white border-rose-500/60'
                : isWarning
                  ? 'bg-amber-950 text-white border-amber-500/60'
                  : 'bg-slate-900 text-white border-sky-400/50'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`p-1.5 rounded-xl shrink-0 ${
                    isUrgent
                      ? 'bg-rose-500/30 text-rose-200'
                      : isWarning
                        ? 'bg-amber-500/30 text-amber-200'
                        : 'bg-sky-500/30 text-sky-200'
                  }`}
                >
                  {isUrgent ? (
                    <AlertTriangle className="w-4 h-4" />
                  ) : isWarning ? (
                    <Bell className="w-4 h-4" />
                  ) : (
                    <Info className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <span className="text-[9px] font-black uppercase tracking-wider opacity-80 block">
                    {isUrgent ? 'Urgent Circular' : isWarning ? 'Important Notice' : 'Campus Circular'} • {notice.branchId === 'all' ? 'All Campuses' : notice.branchId}
                  </span>
                  <h4 className="font-extrabold text-xs sm:text-sm truncate">{notice.title}</h4>
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismiss(notice.id, false)}
                className="p-1 rounded-lg hover:bg-white/10 text-white/70 hover:text-white cursor-pointer shrink-0"
                title="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-[11px] text-white/85 leading-relaxed line-clamp-3">
              {notice.content}
            </p>

            <div className="flex items-center justify-between pt-1 border-t border-white/10 text-[10px]">
              <span className="text-white/65 truncate">By {notice.postedBy} • {notice.date}</span>
              <button
                type="button"
                onClick={() => dismiss(notice.id, true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 font-bold text-white cursor-pointer shrink-0"
              >
                <Check className="w-3 h-3" /> Mark Read
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
