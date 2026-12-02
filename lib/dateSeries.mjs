const MS_PER_DAY = 1000 * 60 * 60 * 24;
const MAX_CALENDAR_SPAN_DAYS = 1825; // 5-year safety cap against malformed outlier dates

/**
 * Formats a Date object as YYYY-MM-DD using its calendar year, month, and day.
 */
export function formatYmdFromDate(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return '';
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses a YYYY-MM-DD string into a UTC midnight Date object.
 */
export function parseYmdToUtc(ymdStr) {
  const m = String(ymdStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * Formats YYYY-MM-DD as a clean display label (e.g. "Aug 15" or "Aug 15, 2026")
 * without timezone drift.
 */
export function formatYmdDisplay(ymdStr, { includeYear = false } = {}) {
  const utcDate = parseYmdToUtc(ymdStr);
  if (!utcDate) return String(ymdStr || '');
  const month = utcDate.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const day = utcDate.getUTCDate();
  if (includeYear) {
    return `${month} ${day}, ${utcDate.getUTCFullYear()}`;
  }
  return `${month} ${day}`;
}

/**
 * Expands a list of YYYY-MM-DD keys into a contiguous daily YYYY-MM-DD sequence
 * between the earliest and latest valid date so missing / zero-activity days
 * render cleanly on time-series charts rather than bridging across gaps.
 */
export function expandContiguousYmdDates(ymdKeys = []) {
  const validSorted = Array.from(new Set(
    (ymdKeys || []).filter(k => Boolean(parseYmdToUtc(k)))
  )).sort();

  if (validSorted.length <= 1) return validSorted;

  const startUtc = parseYmdToUtc(validSorted[0]);
  const endUtc = parseYmdToUtc(validSorted[validSorted.length - 1]);
  if (!startUtc || !endUtc || endUtc < startUtc) return validSorted;

  const totalDays = Math.round((endUtc.getTime() - startUtc.getTime()) / MS_PER_DAY);
  if (totalDays > MAX_CALENDAR_SPAN_DAYS) {
    return validSorted;
  }

  const expanded = [];
  for (let ms = startUtc.getTime(); ms <= endUtc.getTime(); ms += MS_PER_DAY) {
    expanded.push(new Date(ms).toISOString().slice(0, 10));
  }
  return expanded;
}

/**
 * Fills missing calendar days in a Map<ymd, row> using buildZeroRow(ymd, utcDate),
 * returning an array sorted chronologically from earliest to latest date.
 */
export function buildContiguousDailySeries(rowMap, buildZeroRow) {
  if (!(rowMap instanceof Map) || rowMap.size === 0) return [];
  const allDays = expandContiguousYmdDates(Array.from(rowMap.keys()));
  return allDays.map(ymd => {
    if (rowMap.has(ymd)) return rowMap.get(ymd);
    return buildZeroRow(ymd, parseYmdToUtc(ymd));
  });
}
