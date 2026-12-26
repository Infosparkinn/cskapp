import React, { useState, useEffect } from 'react';
import { useAuth } from './context/AuthContext';
import { Navbar } from './components/common/Navbar';
import { CloudModal } from './components/common/CloudModal';
import { CSVExportModal } from './components/common/CSVExportModal';
import { NoticePushListener } from './components/common/NoticePushListener';
import { LoginScreen } from './components/auth/LoginScreen';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { ManagerDashboard } from './components/manager/ManagerDashboard';
import { StaffDashboard } from './components/staff/StaffDashboard';
import { StudentDashboard } from './components/student/StudentDashboard';
import { AdmissionOfficerDashboard } from './components/admission/AdmissionOfficerDashboard';
import { dbService } from './services/db';
import { runEndOfDayScreenshotAutoScan } from './services/callLogAutoProcessor';

export const App: React.FC = () => {
  const { currentUser, role } = useAuth();
  const [isCloudModalOpen, setIsCloudModalOpen] = useState(false);

  useEffect(() => {
    // Purge any selfies older than 12 hours immediately and every 60 seconds
    dbService.purgeExpiredSelfies();
    const purgeTimer = setInterval(() => {
      dbService.purgeExpiredSelfies();
    }, 60 * 1000);
    // Auto-sync with Firebase Spark Plan on startup
    dbService.syncWithCloud().catch(() => {});
    // Start real-time Firestore multi-device sync listener
    const cleanup = dbService.initCloudListeners();
    return () => {
      clearInterval(purgeTimer);
      if (cleanup) cleanup();
    };
  }, []);

  // End-of-Day automatic OCR scan & screenshot deletion for Admins & Admission Officer
  // (processes previous-day screenshots immediately, or today's screenshots at/after 8:00 PM)
  useEffect(() => {
    if (role !== 'admin' && role !== 'admission_officer') return;
    const initTimer = setTimeout(() => {
      runEndOfDayScreenshotAutoScan().catch(() => {});
    }, 2500);
    const eodTimer = setInterval(() => {
      runEndOfDayScreenshotAutoScan().catch(() => {});
    }, 5 * 60 * 1000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(eodTimer);
    };
  }, [role]);

  if (!currentUser) {
    return <LoginScreen />;
  }

  return (
    <div className="min-h-screen bg-slate-100/70 text-slate-900 flex flex-col font-sans">
      <Navbar onOpenCloudModal={() => setIsCloudModalOpen(true)} />

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {role === 'admin' && (
          <AdminDashboard onOpenCloudModal={() => setIsCloudModalOpen(true)} />
        )}
        {(role === 'manager' || role === 'branch_manager') && (
          <ManagerDashboard />
        )}
        {role === 'admission_officer' && (
          <AdmissionOfficerDashboard />
        )}
        {role === 'staff' && (
          <StaffDashboard />
        )}
        {role === 'student' && (
          <StudentDashboard />
        )}
      </main>

      <CloudModal 
        isOpen={isCloudModalOpen} 
        onClose={() => setIsCloudModalOpen(false)} 
      />

      <CSVExportModal />
      <NoticePushListener />
    </div>
  );
};

export default App;
