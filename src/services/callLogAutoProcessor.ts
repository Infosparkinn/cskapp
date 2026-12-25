import { dbService } from './db';
import { analyzeCallScreenshotsWithOcr } from './callLogOcr';

export const EOD_SCAN_HOUR = 20; // 8:00 PM local time

export interface EodScanStatusEvent {
  running: boolean;
  message: string;
  processedCount: number;
  totalCount: number;
  deletedImagesCount: number;
}

let isRunning = false;

function emitStatus(detail: EodScanStatusEvent) {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('educenter-eod-scan-status', { detail }));
  }
}

/**
 * Automatically scans all telecaller phone call log screenshots due for End-of-Day processing
 * (any report from a previous date, OR today's report at/after 8:00 PM local time, OR all when forceAll=true).
 * Saves calculated calls & durations, then permanently deletes the screenshots from localStorage & Firestore.
 */
export async function runEndOfDayScreenshotAutoScan(options?: {
  forceAll?: boolean;
  now?: Date;
}): Promise<{ processedReports: number; deletedImages: number }> {
  if (isRunning) {
    return { processedReports: 0, deletedImages: 0 };
  }

  const dueReports = dbService.getReportsPendingEndOfDayScan(
    options?.now || new Date(),
    EOD_SCAN_HOUR,
    Boolean(options?.forceAll)
  );

  if (dueReports.length === 0) {
    return { processedReports: 0, deletedImages: 0 };
  }

  isRunning = true;
  let processedReports = 0;
  let deletedImages = 0;

  try {
    for (let i = 0; i < dueReports.length; i++) {
      const rep = dueReports[i];
      const shots = rep.telecalling?.callScreenshots || [];
      if (shots.length === 0) continue;

      emitStatus({
        running: true,
        message: `End-of-day scan: reading ${rep.staffName} (${rep.date}) [${i + 1}/${dueReports.length}]...`,
        processedCount: processedReports,
        totalCount: dueReports.length,
        deletedImagesCount: deletedImages
      });

      let scannedCalls = 0;
      let scannedDurationSeconds = 0;
      let outgoingCalls = 0;
      let incomingCalls = 0;
      let missedCalls = 0;
      let callLogEntries = undefined;

      try {
        const res = await analyzeCallScreenshotsWithOcr(shots);
        scannedCalls = res.totalCalls;
        scannedDurationSeconds = res.totalDurationSeconds;
        outgoingCalls = res.outgoingCalls;
        incomingCalls = res.incomingCalls;
        missedCalls = res.missedCalls;
        callLogEntries = res.entries;
      } catch (err) {
        console.warn(`Auto EOD OCR note for report ${rep.id}:`, err);
      }

      // Always finalize & permanently delete screenshot images once EOD scan completes
      const updated = dbService.finalizeEndOfDayScreenshotScan(rep.id, {
        scannedCalls,
        scannedDurationSeconds,
        outgoingCalls,
        incomingCalls,
        missedCalls,
        callLogEntries
      });

      if (updated) {
        processedReports += 1;
        deletedImages += shots.length;
      }
    }

    emitStatus({
      running: false,
      message: `End-of-day auto-scan done: ${processedReports} report(s) calculated & ${deletedImages} screenshot(s) permanently deleted.`,
      processedCount: processedReports,
      totalCount: dueReports.length,
      deletedImagesCount: deletedImages
    });
  } finally {
    isRunning = false;
  }

  return { processedReports, deletedImages };
}
