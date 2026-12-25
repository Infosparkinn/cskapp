import type { CallLogEntry } from '../types';
import { parseDurationTextToSeconds } from './db';

export interface ParsedCallLogResult {
  entries: CallLogEntry[];
  totalCalls: number;
  totalDurationSeconds: number;
  outgoingCalls: number;
  incomingCalls: number;
  missedCalls: number;
  callsWithDuration: number;
  callsMissingDuration: number;
  rawText: string;
}

const NOISE_LINE_REGEX = /^(?:today|yesterday|older|earlier|recents|keypad|contacts|favorites|favourites|all calls|search|missed|calls|mobile\b|sim\b|voicemail|whatsapp|video call|message|info|details|block|save|delete|call\s+history|phone|\d{1,2}%|\d{1,2}:\d{2}\s*(?:am|pm)?\s*[12]?|\+?\d[\d\s\-()]{6,}|\[?\s*\]?)$/i;
const DATE_HEADER_STOP_REGEX = /^(?:yesterday|older|earlier|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
const TIME_ONLY_REGEX = /\b(\d{1,2}:\d{2})\s*(am|pm)\b/i;
const DURATION_DETAIL_REGEX = /(outgoing|incoming|missed|cancelled|declined|rejected|no answer)?\s*(?:call|voice call|video call)?[,:\-\s]*((?:\d+\s*(?:h|hr|hrs|hour|hours)\s*)?(?:\d+\s*(?:m|min|mins|minute|minutes)\s*)?(?:\d+\s*(?:s|sec|secs|second|seconds)))\b/i;
const COLON_DURATION_REGEX = /\b(\d+:\d{2}(?::\d{2})?)\b(?!\s*(?:am|pm))/i;

function cleanLine(raw: string): string {
  return raw
    .replace(/[|•·▪▸▹►▶◀◁■□◆◇●○✓✔✕✖®™©~`^_]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function detectCallTypeFromLine(line: string): 'outgoing' | 'incoming' | 'missed' | null {
  const lower = line.toLowerCase();
  if (lower.includes('outgoing') || lower.includes('dialled') || lower.includes('dialed') || /[↗↗↑]/.test(line)) {
    return 'outgoing';
  }
  if (lower.includes('missed') || lower.includes('declined') || lower.includes('rejected') || lower.includes('no answer')) {
    return 'missed';
  }
  if (lower.includes('incoming') || lower.includes('received') || /[↙↙↓]/.test(line)) {
    return 'incoming';
  }
  return null;
}

function extractGroupedCount(line: string): { cleanName: string; count: number } {
  // Matches grouped dialer entries like "Karthick Csk (4)", "Amma Idea Sim (2)"
  const match = line.match(/^(.*?)\s*\((\d{1,3})\)\s*$/);
  if (match) {
    const count = parseInt(match[2], 10);
    if (count >= 1 && count <= 200) {
      return { cleanName: match[1].trim(), count };
    }
  }
  return { cleanName: line.trim(), count: 1 };
}

/**
 * Parses raw OCR text extracted from Android / Samsung / iPhone Phone Dialer screenshots.
 * - Stops at "Yesterday" / older date headers when "Today" was seen so old calls aren't double-counted.
 * - Extracts grouped counts such as "Karthick Csk (4)" => 4 calls.
 * - Extracts durations such as "Outgoing call, 1 min 41 secs", "2m 15s", "01:41", "45 secs".
 */
export function parseDialerScreenshotText(rawText: string, onlyTodaySection = true): ParsedCallLogResult {
  const lines = rawText
    .split(/\r?\n/)
    .map(cleanLine)
    .filter(l => l.length >= 2);

  let sawToday = false;
  const filteredLines: string[] = [];

  for (const line of lines) {
    if (/^today\b/i.test(line)) {
      sawToday = true;
      continue;
    }
    if (onlyTodaySection && sawToday && DATE_HEADER_STOP_REGEX.test(line)) {
      break;
    }
    // Skip bottom navigation bar text
    if (/keypad.*recents|recents.*contacts|keypad.*contacts/i.test(line)) {
      break;
    }
    filteredLines.push(line);
  }

  const entries: CallLogEntry[] = [];
  let lastEntry: CallLogEntry | null = null;
  let pendingTime: string | undefined;

  for (let i = 0; i < filteredLines.length; i++) {
    const line = filteredLines[i];

    // Check if this line is a call duration / status detail line belonging to the previous entry
    const durMatch = line.match(DURATION_DETAIL_REGEX);
    const hasExplicitDurUnit = durMatch && durMatch[2] && /\d/.test(durMatch[2]);
    if (hasExplicitDurUnit) {
      const secs = parseDurationTextToSeconds(durMatch![2]);
      const detectedType = detectCallTypeFromLine(line) || 'outgoing';
      if (lastEntry) {
        if (lastEntry.durationSeconds === 0 && secs > 0) {
          lastEntry.durationSeconds = secs;
        }
        lastEntry.callType = detectedType;
      } else {
        const entry: CallLogEntry = {
          id: 'ocr-' + i + '-' + Math.random().toString(36).slice(2, 6),
          contactName: `Call #${entries.length + 1}`,
          callType: detectedType,
          callCount: 1,
          durationSeconds: secs,
          time: pendingTime
        };
        entries.push(entry);
        lastEntry = entry;
        pendingTime = undefined;
      }
      continue;
    }

    // Check if line contains missed/declined status without duration
    if (/\b(?:missed call|declined|no answer|cancelled|canceled|unanswered)\b/i.test(line)) {
      if (lastEntry) {
        lastEntry.callType = 'missed';
      }
      continue;
    }

    // Skip "Mobile +91 ..." phone subtitle lines, attaching phoneNumber to previous entry
    const phoneOnly = line.match(/(?:mobile|phone|home|work|other)?\s*(\+?\d[\d\s\-]{7,}\d)/i);
    if (phoneOnly && (/^(?:mobile|phone|home|work|other)\b/i.test(line) || line.replace(/[\d\s\-+()]/g, '').length <= 2)) {
      if (lastEntry && !lastEntry.phoneNumber) {
        lastEntry.phoneNumber = phoneOnly[1].replace(/\s+/g, ' ').trim();
      }
      continue;
    }

    // Capture timestamp line (e.g. "3:31 pm")
    const timeMatch = line.match(TIME_ONLY_REGEX);
    if (timeMatch && line.replace(TIME_ONLY_REGEX, '').replace(/[\d\s\[\]]/g, '').length <= 2) {
      const formattedTime = `${timeMatch[1]} ${timeMatch[2].toUpperCase()}`;
      if (lastEntry && !lastEntry.time) {
        lastEntry.time = formattedTime;
      } else {
        pendingTime = formattedTime;
      }
      continue;
    }

    // Skip obvious UI chrome/noise
    if (NOISE_LINE_REGEX.test(line)) {
      continue;
    }

    // Look for inline duration (e.g. "Karthick Csk 2m 15s" or "Raja 01:41")
    let inlineDurationSecs = 0;
    let nameCandidate = line;
    let inlineTime: string | undefined;

    const inlineTimeMatch = nameCandidate.match(TIME_ONLY_REGEX);
    if (inlineTimeMatch) {
      inlineTime = `${inlineTimeMatch[1]} ${inlineTimeMatch[2].toUpperCase()}`;
      nameCandidate = nameCandidate.replace(TIME_ONLY_REGEX, '').trim();
    }

    // Remove trailing single SIM badge digit like " 1" or " 2" if it follows time removal
    nameCandidate = nameCandidate.replace(/\s+[12]\s*$/, '').trim();

    const inlineColon = nameCandidate.match(COLON_DURATION_REGEX);
    if (inlineColon) {
      inlineDurationSecs = parseDurationTextToSeconds(inlineColon[1]);
      nameCandidate = nameCandidate.replace(inlineColon[1], '').trim();
    }

    const detectedType = detectCallTypeFromLine(nameCandidate) || 'outgoing';
    // Strip leading arrow symbols or call direction words from name
    nameCandidate = nameCandidate
      .replace(/^[↗↙↑↓<>\\/\-–—\s]+/, '')
      .replace(/\b(?:outgoing|incoming|missed|call)\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    const { cleanName, count } = extractGroupedCount(nameCandidate);

    // Must contain at least 2 letters OR 6+ digits to be a real contact/number row
    const letterCount = (cleanName.match(/[a-zA-Z]/g) || []).length;
    const digitCount = (cleanName.match(/\d/g) || []).length;
    if (letterCount < 2 && digitCount < 6) {
      continue;
    }

    const entry: CallLogEntry = {
      id: 'ocr-' + i + '-' + Math.random().toString(36).slice(2, 6),
      contactName: cleanName,
      callType: detectedType,
      callCount: count,
      durationSeconds: inlineDurationSecs,
      time: inlineTime || pendingTime
    };
    entries.push(entry);
    lastEntry = entry;
    pendingTime = undefined;
  }

  return summarizeCallEntries(entries, rawText);
}

export function summarizeCallEntries(entries: CallLogEntry[], rawText = ''): ParsedCallLogResult {
  const totalCalls = entries.reduce((sum, e) => sum + (Number(e.callCount) || 1), 0);
  const totalDurationSeconds = entries.reduce((sum, e) => sum + (Number(e.durationSeconds) || 0), 0);
  const outgoingCalls = entries
    .filter(e => e.callType === 'outgoing')
    .reduce((sum, e) => sum + (Number(e.callCount) || 1), 0);
  const incomingCalls = entries
    .filter(e => e.callType === 'incoming')
    .reduce((sum, e) => sum + (Number(e.callCount) || 1), 0);
  const missedCalls = entries
    .filter(e => e.callType === 'missed')
    .reduce((sum, e) => sum + (Number(e.callCount) || 1), 0);
  const callsWithDuration = entries
    .filter(e => e.durationSeconds > 0)
    .reduce((sum, e) => sum + (Number(e.callCount) || 1), 0);
  const callsMissingDuration = Math.max(0, totalCalls - callsWithDuration);

  return {
    entries,
    totalCalls,
    totalDurationSeconds,
    outgoingCalls,
    incomingCalls,
    missedCalls,
    callsWithDuration,
    callsMissingDuration,
    rawText
  };
}

/**
 * Preprocesses a phone screenshot for Tesseract OCR:
 * - Detects dark-mode backgrounds (like Samsung/Android dark dialer) and inverts them to crisp dark-on-white text
 * - Enhances contrast and grayscale for accurate digit/duration reading
 */
async function preprocessScreenshotForOcr(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const targetW = Math.max(img.naturalWidth, 1000);
      const scale = targetW / Math.max(1, img.naturalWidth);
      const targetH = Math.round(img.naturalHeight * scale);

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }

      ctx.drawImage(img, 0, 0, targetW, targetH);
      const imgData = ctx.getImageData(0, 0, targetW, targetH);
      const d = imgData.data;

      // Measure average luminance to detect dark-mode phone dialer screenshots
      let lumSum = 0;
      const sampleStep = Math.max(1, Math.floor((d.length / 4) / 2000));
      let samples = 0;
      for (let i = 0; i < d.length; i += 4 * sampleStep) {
        lumSum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        samples++;
      }
      const isDarkMode = samples > 0 && lumSum / samples < 115;

      for (let i = 0; i < d.length; i += 4) {
        let gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (isDarkMode) gray = 255 - gray;
        // Boost contrast slightly so light grey timestamps & green outgoing text stay sharp
        gray = Math.min(255, Math.max(0, (gray - 128) * 1.45 + 128));
        d[i] = gray;
        d[i + 1] = gray;
        d[i + 2] = gray;
      }
      ctx.putImageData(imgData, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Runs client-side OCR (Tesseract.js) on all submitted call log screenshots for a report
 * and returns parsed call entries, total calls, and total duration.
 */
export async function analyzeCallScreenshotsWithOcr(
  screenshots: string[],
  onProgress?: (status: string, progress: number) => void
): Promise<ParsedCallLogResult> {
  if (!screenshots || screenshots.length === 0) {
    return summarizeCallEntries([], '');
  }

  const { createWorker } = await import('tesseract.js');
  onProgress?.('Loading screenshot reader...', 0.08);

  const worker = await createWorker('eng', 1, {
    logger: (m: { status?: string; progress?: number }) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.('Reading call log text...', 0.2 + m.progress * 0.65);
      }
    }
  });

  try {
    const allEntries: CallLogEntry[] = [];
    const rawParts: string[] = [];

    for (let idx = 0; idx < screenshots.length; idx++) {
      onProgress?.(`Processing screenshot ${idx + 1} of ${screenshots.length}...`, 0.15 + (idx / screenshots.length) * 0.7);
      const prepped = await preprocessScreenshotForOcr(screenshots[idx]);
      const result = await worker.recognize(prepped);
      const text = result?.data?.text || '';
      rawParts.push(`--- Screenshot #${idx + 1} ---\n${text}`);
      const parsed = parseDialerScreenshotText(text, true);
      parsed.entries.forEach((en, eIdx) => {
        allEntries.push({
          ...en,
          id: `ocr-${idx + 1}-${eIdx + 1}-${Date.now().toString(36)}`
        });
      });
    }

    onProgress?.('Calculation complete!', 1);
    return summarizeCallEntries(allEntries, rawParts.join('\n\n'));
  } finally {
    await worker.terminate();
  }
}
