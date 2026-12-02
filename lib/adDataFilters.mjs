const FORMULA_ARTIFACT_VALUES = new Set([
  'false',
  'true',
  '#n/a',
  '#value!',
  '#ref!',
  '#div/0!',
  '#name?',
  '#error!',
  '#null!',
  '#num!'
]);

/**
 * Returns true when a cell value is a spreadsheet boolean or formula error
 * artifact (e.g., `FALSE` emitted by an ArrayFormula down blank sheet rows).
 */
export function isSpreadsheetFormulaArtifact(value) {
  if (value === null || value === undefined) return false;
  return FORMULA_ARTIFACT_VALUES.has(String(value).trim().toLowerCase());
}

/**
 * Cleans a dimension string, replacing blank values and spreadsheet formula
 * artifacts (`FALSE`, `#N/A`, etc.) with the supplied fallback label.
 */
export function sanitizeDimensionValue(value, fallback = 'Unknown') {
  if (value === null || value === undefined) return fallback;
  const trimmed = String(value).trim();
  if (!trimmed || isSpreadsheetFormulaArtifact(trimmed)) return fallback;
  return trimmed;
}

/**
 * Returns true if the value is a valid Date instance.
 */
export function isValidAdDate(dateObj) {
  return dateObj instanceof Date && !Number.isNaN(dateObj.getTime());
}

/**
 * Returns true if a parsed ad row carries any non-zero delivery or conversion metric.
 */
export function hasRowActivity(row) {
  if (!row) return false;
  return (
    (Number(row.cost) || 0) > 0 ||
    (Number(row.impressions) || 0) > 0 ||
    (Number(row.clicks) || 0) > 0 ||
    (Number(row.purchases) || 0) > 0
  );
}

/**
 * Returns true if a parsed ad row represents real data rather than a blank or
 * formula-only trailing row from a Google Sheet (no valid date and zero metrics).
 */
export function isUsableAdRow(row) {
  if (!row) return false;
  return isValidAdDate(row.dateObj) || hasRowActivity(row);
}

/**
 * Checks whether a row's date falls within optional start/end bounds.
 * When any date bound is active, rows without a valid date are excluded so
 * dateless rows can never leak into bounded presets like "Last 7 days".
 */
export function matchesDateBounds(dateObj, startBound, endBound) {
  if (!startBound && !endBound) return true;
  if (!isValidAdDate(dateObj)) return false;
  if (startBound && dateObj < startBound) return false;
  if (endBound && dateObj > endBound) return false;
  return true;
}

/**
 * Returns true when an aggregated table row has at least one non-zero metric.
 */
export function isAggregatedRowNonZero(row) {
  if (!row) return false;
  return (
    (Number(row.spend) || 0) > 0 ||
    (Number(row.impressions) || 0) > 0 ||
    (Number(row.clicks) || 0) > 0 ||
    (Number(row.purchases) || 0) > 0
  );
}

/**
 * Checks whether a parsed ad row's channel passes an event's Section 4 channelFilters config.
 */
export function matchesChannelFilters(channelValue, channelFilters) {
  if (!channelFilters || typeof channelFilters !== 'object') return true;
  const ch = String(channelValue || '').trim().toLowerCase();
  if (!ch) return true;
  if (ch.includes('meta') || ch.includes('facebook') || ch.includes('instagram') || ch === 'fb' || ch === 'ig' || ch.includes('fb + ig') || ch.includes('fb+ig')) {
    return channelFilters.meta !== false;
  }
  if (ch.includes('linkedin')) return channelFilters.linkedin !== false;
  if (ch.includes('google') || ch.includes('youtube') || ch.includes('pmax') || ch.includes('demand gen') || ch === 'search') {
    return channelFilters.google !== false;
  }
  if (ch.includes('tiktok')) return channelFilters.tiktok !== false;
  if (ch === 'x' || ch.startsWith('x ') || ch.includes('twitter')) return channelFilters.x !== false;
  return true;
}

/**
 * Resolves single-event vs multi-event context for Weekly and Event views without
 * falling back to an unrelated default event (e.g. uniqueEvents[0]) when 2+ events
 * are explicitly selected in the global Event filter.
 */
export function resolveScopedEventContext(filterEvents = ['All'], selectedEvent = null, uniqueEvents = []) {
  const rawFilter = Array.isArray(filterEvents) ? filterEvents : [];
  const isAll = rawFilter.length === 0 || rawFilter.includes('All');
  const selectedFilterEvents = isAll ? [] : Array.from(new Set(rawFilter.filter(Boolean)));
  const isMultiEventFiltered = !isAll && selectedFilterEvents.length > 1;

  if (isMultiEventFiltered) {
    return {
      activeEventContext: null,
      isMultiEventFiltered: true,
      selectedFilterEvents
    };
  }

  if (!isAll && selectedFilterEvents.length === 1) {
    return {
      activeEventContext: selectedFilterEvents[0],
      isMultiEventFiltered: false,
      selectedFilterEvents
    };
  }

  const validSelected = selectedEvent && uniqueEvents.includes(selectedEvent) ? selectedEvent : null;
  return {
    activeEventContext: validSelected,
    isMultiEventFiltered: false,
    selectedFilterEvents: validSelected ? [validSelected] : []
  };
}
