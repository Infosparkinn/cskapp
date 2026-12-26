import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { CampusNotice, UserProfile } from '../types';

const READ_NOTICES_STORAGE_PREFIX = 'csk_read_notices_v1_';
const ALERTED_NOTICES_STORAGE_PREFIX = 'csk_alerted_notices_v1_';
const ANDROID_CHANNEL_ID = 'csk-circulars';

let channelCreated = false;

export function noticeMatchesUser(notice: CampusNotice, user: UserProfile | null): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;

  const branchOk = notice.branchId === 'all' || !user.branchId || notice.branchId === user.branchId;
  if (!branchOk) return false;

  if (notice.targetRole === 'all') return true;
  if (notice.targetRole === user.role) return true;
  if ((user.role === 'branch_manager' || user.role === 'admission_officer') && notice.targetRole === 'staff') {
    return true;
  }
  return false;
}

function loadIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr) : new Set();
  } catch {
    return new Set();
  }
}

function saveIdSet(key: string, ids: Set<string>) {
  try {
    // Keep most recent 200 IDs
    const arr = Array.from(ids).slice(-200);
    localStorage.setItem(key, JSON.stringify(arr));
  } catch {}
}

export function getReadNoticeIds(userId: string): Set<string> {
  return loadIdSet(`${READ_NOTICES_STORAGE_PREFIX}${userId}`);
}

export function markNoticeRead(userId: string, noticeId: string) {
  const key = `${READ_NOTICES_STORAGE_PREFIX}${userId}`;
  const set = loadIdSet(key);
  set.add(noticeId);
  saveIdSet(key, set);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('educenter-notices-read-change'));
  }
}

export function markAllNoticesRead(userId: string, noticeIds: string[]) {
  const key = `${READ_NOTICES_STORAGE_PREFIX}${userId}`;
  const set = loadIdSet(key);
  noticeIds.forEach(id => set.add(id));
  saveIdSet(key, set);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('educenter-notices-read-change'));
  }
}

export function hasAlreadyAlerted(userId: string, noticeId: string): boolean {
  return loadIdSet(`${ALERTED_NOTICES_STORAGE_PREFIX}${userId}`).has(noticeId);
}

export function markNoticeAlerted(userId: string, noticeId: string) {
  const key = `${ALERTED_NOTICES_STORAGE_PREFIX}${userId}`;
  const set = loadIdSet(key);
  set.add(noticeId);
  saveIdSet(key, set);
}

export function getUnreadNotices(notices: CampusNotice[], user: UserProfile | null): CampusNotice[] {
  if (!user) return [];
  const readSet = getReadNoticeIds(user.id);
  return notices.filter(n => noticeMatchesUser(n, user) && !readSet.has(n.id));
}

async function ensureAndroidChannel() {
  if (!Capacitor.isNativePlatform() || channelCreated) return;
  try {
    await LocalNotifications.createChannel({
      id: ANDROID_CHANNEL_ID,
      name: 'Campus Circulars & Notices',
      description: 'Official announcements and inter-campus circulars from CSK Academy & InfoSpark',
      importance: 5,
      visibility: 1,
      vibration: true
    });
    channelCreated = true;
  } catch (err) {
    console.warn('Notification channel setup note:', err);
  }
}

export async function getNotificationPermissionStatus(): Promise<'granted' | 'denied' | 'default' | 'unsupported'> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await LocalNotifications.checkPermissions();
      if (res.display === 'granted') return 'granted';
      if (res.display === 'denied') return 'denied';
      return 'default';
    } catch {
      return 'unsupported';
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNoticeNotificationPermission(): Promise<'granted' | 'denied' | 'default' | 'unsupported'> {
  if (Capacitor.isNativePlatform()) {
    try {
      await ensureAndroidChannel();
      const res = await LocalNotifications.requestPermissions();
      return res.display === 'granted' ? 'granted' : res.display === 'denied' ? 'denied' : 'default';
    } catch {
      return 'unsupported';
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return 'unsupported';
  }
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.16);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    // Autoplay policy may block chime until user interacts
  }
}

function numericIdFromString(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = ((hash << 5) - hash) + id.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash % 2147483000) || 1;
}

export async function dispatchNoticePushNotification(notice: CampusNotice): Promise<void> {
  const priorityLabel =
    notice.priority === 'urgent'
      ? 'URGENT CIRCULAR'
      : notice.priority === 'warning'
        ? 'IMPORTANT NOTICE'
        : 'New Campus Circular';
  const title = `${priorityLabel}: ${notice.title}`;
  const body = `${notice.content.slice(0, 160)}${notice.content.length > 160 ? '...' : ''} — ${notice.postedBy}`;

  playNotificationChime();

  if (Capacitor.isNativePlatform()) {
    try {
      await ensureAndroidChannel();
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display === 'granted') {
        await LocalNotifications.schedule({
          notifications: [
            {
              id: numericIdFromString(notice.id),
              title,
              body,
              channelId: ANDROID_CHANNEL_ID,
              schedule: { at: new Date(Date.now() + 200) },
              extra: { noticeId: notice.id }
            }
          ]
        });
      }
    } catch (err) {
      console.warn('Native notification note:', err);
    }
    return;
  }

  // Web / Desktop / PWA Browser Notification
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body,
        icon: './logo.png',
        tag: notice.id
      });
    } catch (err) {
      console.warn('Web notification note:', err);
    }
  }
}
