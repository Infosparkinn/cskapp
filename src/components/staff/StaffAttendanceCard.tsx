import React, { useState, useEffect, useRef } from 'react';
import {
  Clock,
  LogIn,
  LogOut,
  CheckCircle2,
  Calendar,
  History,
  MapPin,
  Camera,
  RefreshCw,
  X,
  Lock,
  Loader2,
  AlertCircle,
  ExternalLink
} from 'lucide-react';
import { dbService, getCurrentTime, captureCurrentLocation } from '../../services/db';
import type { StaffAttendance, BranchId, AttendanceLocation } from '../../types';

interface StaffAttendanceCardProps {
  staffId: string;
  staffName: string;
  branchId?: BranchId;
  onViewDetailedAttendance?: () => void;
}

// Helper to compress any captured image to a lightweight JPEG data URL (~25-45 KB)
function compressImageToDataUrl(source: HTMLVideoElement | HTMLImageElement, maxWidth = 420): string | null {
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!srcW || !srcH) return null;
  const scale = srcW > maxWidth ? maxWidth / srcW : 1;
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (source instanceof HTMLVideoElement) {
    // Mirror front camera horizontally for natural selfie orientation
    ctx.translate(targetW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, 0, 0, targetW, targetH);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
  return dataUrl && dataUrl.startsWith('data:image/') && dataUrl.length > 500 ? dataUrl : null;
}

export const StaffAttendanceCard: React.FC<StaffAttendanceCardProps> = ({
  staffId,
  staffName,
  branchId,
  onViewDetailedAttendance
}) => {
  const [currentTime, setCurrentTime] = useState(getCurrentTime());
  const [todayRecord, setTodayRecord] = useState<StaffAttendance | undefined>(() =>
    dbService.getStaffTodayAttendance(staffId)
  );
  const [historyList, setHistoryList] = useState<StaffAttendance[]>(() =>
    dbService.getStaffAttendance().filter(a => a.staffId === staffId)
  );
  const [showHistory, setShowHistory] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Punch Verification Modal State (Check-In: Location & Selfie REQUIRED; Check-Out: Both Optional)
  const [punchMode, setPunchMode] = useState<'check_in' | 'check_out' | null>(null);
  const [locLoading, setLocLoading] = useState(false);
  const [capturedLocation, setCapturedLocation] = useState<AttendanceLocation | undefined>(undefined);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Camera / Selfie State
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedSelfie, setCapturedSelfie] = useState<string | undefined>(undefined);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(getCurrentTime());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleDbChange = () => {
      setTodayRecord(dbService.getStaffTodayAttendance(staffId));
      setHistoryList(dbService.getStaffAttendance().filter(a => a.staffId === staffId));
    };
    window.addEventListener('educenter-db-change', handleDbChange);
    return () => window.removeEventListener('educenter-db-change', handleDbChange);
  }, [staffId]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const fetchLocation = async () => {
    setLocLoading(true);
    setLocationError(null);
    const res = await captureCurrentLocation();
    setLocLoading(false);
    if (res.location) {
      setCapturedLocation(res.location);
    } else {
      setLocationError(res.error || 'Could not retrieve GPS location.');
    }
  };

  const openPunchModal = (mode: 'check_in' | 'check_out') => {
    setPunchMode(mode);
    setCapturedLocation(undefined);
    setLocationError(null);
    setCapturedSelfie(undefined);
    setCameraError(null);
    setSubmitError(null);
    stopCamera();
    fetchLocation();
  };

  const closePunchModal = () => {
    stopCamera();
    setPunchMode(null);
    setCapturedSelfie(undefined);
    setCameraError(null);
    setSubmitError(null);
  };

  useEffect(() => {
    if (cameraActive && streamRef.current && videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraActive]);

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Live camera not available here. Use "Take / Upload" button below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      setCameraError(
        punchMode === 'check_in'
          ? 'Camera permission denied or unavailable. Please use the "Take / Upload Photo" button (selfie is required for Check In).'
          : 'Camera permission denied or unavailable. You can use "Take / Upload" or proceed without a selfie.'
      );
    }
  };

  const captureFromVideo = () => {
    if (!videoRef.current) return;
    if (!videoRef.current.videoWidth || !videoRef.current.videoHeight) {
      setCameraError('Camera is still loading — wait 1 second and tap Capture Selfie again, or use "Take / Upload".');
      return;
    }
    const dataUrl = compressImageToDataUrl(videoRef.current);
    if (!dataUrl) {
      setCameraError('Could not capture a valid selfie frame. Please try again or use "Take / Upload".');
      return;
    }
    setCameraError(null);
    setSubmitError(null);
    setCapturedSelfie(dataUrl);
    stopCamera();
  };

  const handleFileSelfie = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const compressed = compressImageToDataUrl(img);
        if (!compressed) {
          setCameraError('Could not process selected photo. Please choose another image.');
          return;
        }
        setCameraError(null);
        setSubmitError(null);
        setCapturedSelfie(compressed);
        stopCamera();
      };
      img.onerror = () => {
        setCameraError('Invalid image file. Please take or select a valid photo.');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const isCheckIn = punchMode === 'check_in';
  const isCheckInReady = Boolean(capturedLocation && capturedSelfie);

  const handleConfirmPunch = () => {
    setSubmitError(null);
    if (punchMode === 'check_in') {
      if (!capturedLocation && !capturedSelfie) {
        setSubmitError('Live GPS location and a selfie photo are both required to check in.');
        return;
      }
      if (!capturedLocation) {
        setSubmitError('Live GPS location is required to check in. Please tap "Refresh GPS".');
        return;
      }
      if (!capturedSelfie) {
        setSubmitError('A selfie photo is required to check in. Please open the camera or tap "Take / Upload".');
        return;
      }

      const record = dbService.staffCheckIn(staffId, staffName, branchId, {
        location: capturedLocation,
        selfie: capturedSelfie
      });
      setTodayRecord({ ...record });
      setHistoryList(dbService.getStaffAttendance().filter(a => a.staffId === staffId));
      setMessage(`Checked in at ${record.loginTime} with GPS location & selfie (Admin only)!`);
    } else if (punchMode === 'check_out') {
      const record = dbService.staffCheckOut(staffId, {
        location: capturedLocation,
        selfie: capturedSelfie
      });
      if (record) {
        setTodayRecord({ ...record });
        setHistoryList(dbService.getStaffAttendance().filter(a => a.staffId === staffId));
        setMessage(
          `Logged out at ${record.logoutTime}` +
          (capturedLocation ? ' with GPS location' : '') +
          (capturedSelfie ? ' & selfie (Admin only)!' : '!')
        );
      }
    }
    closePunchModal();
    setTimeout(() => setMessage(null), 4000);
  };

  const todayStr = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });

  return (
    <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-xs">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-sm">Attendance, GPS Location & Shift</h3>
            <p className="text-xs text-slate-400">{todayStr}</p>
          </div>
        </div>

        <div className="text-right">
          <span className="text-sm font-bold text-slate-800 font-mono tracking-tight">{currentTime}</span>
        </div>
      </div>

      {message && (
        <div className="mt-3 p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* Attendance Status Box */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        {/* Login Time */}
        <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
            <LogIn className="w-3.5 h-3.5 text-emerald-600" />
            <span>Login Time</span>
          </div>
          <p className="text-base font-bold text-slate-900">
            {todayRecord ? todayRecord.loginTime : '--:--'}
          </p>
          <div className="flex flex-wrap items-center gap-1 mt-1">
            <span className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ${
              todayRecord ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'
            }`}>
              {todayRecord ? 'Logged In' : 'Not Started'}
            </span>
            {todayRecord?.checkInSelfie && (
              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-800" title="Selfie saved (visible to Admin only)">
                <Lock className="w-2.5 h-2.5" /> Selfie
              </span>
            )}
          </div>
          {todayRecord?.checkInLocation && (
            <p className="mt-1.5 text-[10px] text-slate-500 flex items-start gap-1 leading-tight">
              <MapPin className="w-3 h-3 text-rose-500 shrink-0 mt-0.5" />
              <span className="truncate">{todayRecord.checkInLocation.address || `${todayRecord.checkInLocation.latitude}, ${todayRecord.checkInLocation.longitude}`}</span>
            </p>
          )}
        </div>

        {/* Logout Time */}
        <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
            <LogOut className="w-3.5 h-3.5 text-amber-600" />
            <span>Logout Time</span>
          </div>
          <p className="text-base font-bold text-slate-900">
            {todayRecord?.logoutTime ? todayRecord.logoutTime : '--:--'}
          </p>
          <div className="flex flex-wrap items-center gap-1 mt-1">
            <span className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ${
              todayRecord?.logoutTime
                ? 'bg-blue-100 text-blue-700'
                : todayRecord
                  ? 'bg-amber-100 text-amber-700 animate-pulse'
                  : 'bg-slate-200 text-slate-600'
            }`}>
              {todayRecord?.logoutTime ? 'Shift Completed' : todayRecord ? 'In Progress' : 'Pending'}
            </span>
            {todayRecord?.checkOutSelfie && (
              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-800" title="Selfie saved (visible to Admin only)">
                <Lock className="w-2.5 h-2.5" /> Selfie
              </span>
            )}
          </div>
          {todayRecord?.checkOutLocation && (
            <p className="mt-1.5 text-[10px] text-slate-500 flex items-start gap-1 leading-tight">
              <MapPin className="w-3 h-3 text-amber-500 shrink-0 mt-0.5" />
              <span className="truncate">{todayRecord.checkOutLocation.address || `${todayRecord.checkOutLocation.latitude}, ${todayRecord.checkOutLocation.longitude}`}</span>
            </p>
          )}
        </div>
      </div>

      {/* Action Buttons */}
      <div className="mt-4 flex items-center gap-2">
        {!todayRecord ? (
          <button
            onClick={() => openPunchModal('check_in')}
            className="flex-1 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>Check In (Photo &amp; GPS Required)</span>
          </button>
        ) : !todayRecord.logoutTime ? (
          <button
            onClick={() => openPunchModal('check_out')}
            className="flex-1 py-3 px-4 bg-amber-600 hover:bg-amber-700 active:scale-[0.98] text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-amber-600/20 transition-all cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Check Out</span>
          </button>
        ) : (
          <div className="flex-1 py-2.5 px-4 bg-slate-100 text-slate-600 rounded-2xl text-xs font-medium text-center flex items-center justify-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Today's Shift Logged
          </div>
        )}

        <button
          onClick={() => setShowHistory(!showHistory)}
          className="p-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl transition-colors cursor-pointer"
          title="Attendance History"
        >
          <History className="w-4 h-4" />
        </button>
      </div>

      {onViewDetailedAttendance && (
        <button
          onClick={onViewDetailedAttendance}
          className="w-full mt-3 py-2 px-3 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors border border-blue-200/60 cursor-pointer"
        >
          <Calendar className="w-3.5 h-3.5" /> View Days Present &amp; Permission Details ➔
        </button>
      )}

      {/* History Drawer (Selfies are NEVER rendered here - Admin only!) */}
      {showHistory && (
        <div className="mt-4 pt-3 border-t border-slate-100">
          <p className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-blue-600" /> Past Attendance Logs
          </p>
          <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
            {historyList.length === 0 ? (
              <p className="text-xs text-slate-400 py-2 text-center">No attendance records yet.</p>
            ) : (
              historyList.map(item => (
                <div key={item.id} className="p-2.5 bg-slate-50 rounded-xl text-xs flex items-start justify-between gap-2 border border-slate-100">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-800">{item.date}</span>
                    <p className="text-[11px] text-slate-500">
                      In: {item.loginTime} {item.logoutTime ? `• Out: ${item.logoutTime}` : '• Active'}
                    </p>
                    {item.checkInLocation && (
                      <p className="text-[10px] text-slate-400 truncate flex items-center gap-1 mt-0.5">
                        <MapPin className="w-2.5 h-2.5 text-rose-400 shrink-0" />
                        {item.checkInLocation.address || `${item.checkInLocation.latitude}, ${item.checkInLocation.longitude}`}
                      </p>
                    )}
                    {(item.checkInSelfie || item.checkOutSelfie) && (
                      <p className="text-[10px] text-purple-700 font-semibold flex items-center gap-1 mt-0.5">
                        <Lock className="w-2.5 h-2.5" /> Selfie captured (Admin only)
                      </p>
                    )}
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 capitalize shrink-0">
                    {item.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* VERIFICATION MODAL: LIVE GPS LOCATION + OPTIONAL SELFIE */}
      {punchMode && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 shadow-2xl border border-slate-100 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className={`p-2 rounded-2xl ${punchMode === 'check_in' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                  {punchMode === 'check_in' ? <LogIn className="w-5 h-5" /> : <LogOut className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-base">
                    {punchMode === 'check_in' ? 'Confirm Check In' : 'Confirm Check Out'}
                  </h3>
                  <p className="text-xs text-slate-500">{staffName} • {currentTime}</p>
                </div>
              </div>
              <button
                onClick={closePunchModal}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 1. GPS Location Section (Required on Check-In, Optional on Check-Out) */}
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-800 flex items-center gap-1.5 flex-wrap">
                  <MapPin className="w-4 h-4 text-rose-500" />
                  1. Live GPS Location
                  {isCheckIn ? (
                    <span className="text-[10px] font-black bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full">
                      Required *
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold text-slate-500">(Optional)</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={fetchLocation}
                  disabled={locLoading}
                  className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${locLoading ? 'animate-spin' : ''}`} />
                  {locLoading ? 'Locating...' : 'Refresh GPS'}
                </button>
              </div>

              {locLoading ? (
                <div className="flex items-center gap-2 text-slate-500 py-1.5">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  <span>Fetching your current location...</span>
                </div>
              ) : capturedLocation ? (
                <div className="space-y-1 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 text-emerald-950">
                  <p className="font-bold flex items-center gap-1 text-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Location Captured
                  </p>
                  <p className="text-[11px] text-slate-700">{capturedLocation.address}</p>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                    <span>{capturedLocation.latitude}, {capturedLocation.longitude}</span>
                    {capturedLocation.accuracy && <span>±{capturedLocation.accuracy}m</span>}
                  </div>
                  <a
                    href={`https://maps.google.com/?q=${capturedLocation.latitude},${capturedLocation.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:underline pt-0.5"
                  >
                    <ExternalLink className="w-3 h-3" /> Open in Google Maps
                  </a>
                </div>
              ) : (
                <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-amber-800">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p className="text-[11px]">
                    {locationError || (isCheckIn
                      ? 'GPS location is required to check in. Please enable Location/GPS on your device and tap "Refresh GPS".'
                      : 'Location not captured. You can retry GPS or check out directly.')}
                  </p>
                </div>
              )}
            </div>

            {/* 2. Selfie Section (Required on Check-In, Optional on Check-Out) */}
            <div className="p-3.5 bg-purple-50/50 rounded-2xl border border-purple-200/70 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-purple-950 flex items-center gap-1.5 flex-wrap">
                  <Camera className="w-4 h-4 text-purple-600" />
                  2. Selfie Photo
                  {isCheckIn ? (
                    <span className="text-[10px] font-black bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full">
                      Required *
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold text-purple-600">(Optional)</span>
                  )}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full">
                  <Lock className="w-2.5 h-2.5" /> Admin Only
                </span>
              </div>

              <p className="text-[11px] text-purple-800/80">
                Selfies taken by Staff, Managers, and Branch Managers are strictly visible <strong>only to Admins</strong> and are <strong>automatically deleted after 12 hours or after Admin views them</strong>.
              </p>

              {/* Hidden native camera input fallback for iPhone/Android */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="user"
                className="hidden"
                onChange={handleFileSelfie}
              />

              {cameraActive ? (
                <div className="space-y-2">
                  <div className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-4/3">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="w-full h-full object-cover scale-x-[-1]"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={captureFromVideo}
                      className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" /> Capture Selfie
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="py-2.5 px-3 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : capturedSelfie ? (
                <div className="space-y-2">
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-emerald-900 font-bold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Selfie captured! Ready to attach securely.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCapturedSelfie(undefined)}
                      className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="flex-1 py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" /> Open Live Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="py-2.5 px-3 bg-white hover:bg-purple-50 text-purple-800 border border-purple-300 rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    Take / Upload
                  </button>
                </div>
              )}

              {cameraError && (
                <p className="text-[11px] text-rose-600 font-medium">{cameraError}</p>
              )}
            </div>

            {submitError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            {/* Confirm Buttons */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={closePunchModal}
                className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmPunch}
                disabled={isCheckIn && !isCheckInReady}
                className={`flex-1 py-2.5 px-4 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 ${
                  isCheckIn
                    ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
                    : 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/20'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                {isCheckIn
                  ? !capturedLocation && !capturedSelfie
                    ? 'Location & Selfie Required'
                    : !capturedLocation
                      ? 'GPS Location Required'
                      : !capturedSelfie
                        ? 'Selfie Photo Required'
                        : 'Confirm Check In'
                  : 'Confirm Check Out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
