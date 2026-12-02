const MS_PER_DAY = 1000 * 60 * 60 * 24;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const CHANNELS = ['meta', 'google', 'linkedin', 'tiktok', 'x'];

/**
 * Validates that a non-empty date string uses strict YYYY-MM-DD format and represents a real calendar day.
 */
export function isValidYmd(value) {
  const str = String(value || '').trim();
  if (!YMD_RE.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === str;
}

/**
 * Shifts a YYYY-MM-DD date string by deltaDays using UTC midnight arithmetic.
 */
export function shiftYmdDays(ymdStr, deltaDays) {
  if (!isValidYmd(ymdStr)) return '';
  const [y, m, d] = String(ymdStr).trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + deltaDays * MS_PER_DAY);
  return Number.isNaN(dt.getTime()) ? '' : dt.toISOString().slice(0, 10);
}

export function dayBeforeYmd(ymdStr) {
  return shiftYmdDays(ymdStr, -1);
}

export function dayAfterYmd(ymdStr) {
  return shiftYmdDays(ymdStr, 1);
}

/**
 * Checks whether two event configs share at least one enabled advertising channel.
 */
export function channelsOverlap(evA, evB) {
  return CHANNELS.some(ch => (evA?.channelFilters?.[ch] !== false) && (evB?.channelFilters?.[ch] !== false));
}

export function isEventActiveOrStaging(ev) {
  return Boolean(ev && ev.enabled !== false && ev.status !== 'inactive');
}

/**
 * Checks whether two inclusive [start, end] ranges overlap (empty bounds mean open-ended).
 */
export function rangesOverlap(startA, endA, startB, endB) {
  const sA = String(startA || '').trim() || '0000-01-01';
  const eA = String(endA || '').trim() || '9999-12-31';
  const sB = String(startB || '').trim() || '0000-01-01';
  const eB = String(endB || '').trim() || '9999-12-31';
  return sA <= eB && sB <= eA;
}

/**
 * Validates internal date consistency for a single event configuration.
 */
export function validateEventSelfDates(ev = {}) {
  const errors = [];
  const warnings = [];
  const label = ev.name || ev.id || 'Event';

  const launchDate = String(ev.launchDate || '').trim();
  const startDate = String(ev.startDate || '').trim();
  const endDate = String(ev.endDate || '').trim();
  const nextLaunchDate = String(ev.nextLaunchDate || '').trim();
  const nextEditionStartDate = String(ev.nextEditionStartDate || '').trim();
  const autoPublishDate = String(ev.autoPublishDate || '').trim();

  const dateFields = [
    ['Launch Date', launchDate],
    ['Start Date', startDate],
    ['End Date', endDate],
    ['Next Year Event Date', nextLaunchDate],
    ['Next Edition Start Date', nextEditionStartDate],
    ['Auto-Publish Date', autoPublishDate],
  ];

  for (const [fieldLabel, val] of dateFields) {
    if (val && !isValidYmd(val)) {
      errors.push(`${label}: ${fieldLabel} ("${val}") must be in YYYY-MM-DD format.`);
    }
  }

  if (isValidYmd(startDate) && isValidYmd(endDate) && startDate > endDate) {
    errors.push(`${label}: Start Date (${startDate}) cannot be after End Date (${endDate}).`);
  }
  if (isValidYmd(startDate) && isValidYmd(launchDate) && startDate > launchDate) {
    errors.push(`${label}: Start Date (${startDate}) cannot be after Event Launch Date (${launchDate}).`);
  }
  if (isValidYmd(nextLaunchDate) && isValidYmd(launchDate) && nextLaunchDate <= launchDate) {
    errors.push(`${label}: Next Year Event Date (${nextLaunchDate}) must be later than current Launch Date (${launchDate}).`);
  }
  if (nextEditionStartDate && !nextLaunchDate) {
    warnings.push(`${label}: Next Edition Start Date is set without a Next Year Event Date.`);
  }
  if (isValidYmd(nextEditionStartDate) && isValidYmd(nextLaunchDate) && nextEditionStartDate > nextLaunchDate) {
    errors.push(`${label}: Next Edition Start Date (${nextEditionStartDate}) cannot be after Next Year Event Date (${nextLaunchDate}).`);
  }
  if (isValidYmd(nextEditionStartDate) && isValidYmd(launchDate) && nextEditionStartDate <= launchDate) {
    errors.push(`${label}: Next Edition Start Date (${nextEditionStartDate}) must be after the closed Launch Date (${launchDate}).`);
  }

  if (ev.dateFilterMode === 'year-2026') {
    const hasPost2026 =
      (isValidYmd(launchDate) && launchDate >= '2027-01-01') ||
      (isValidYmd(startDate) && startDate >= '2027-01-01') ||
      (isValidYmd(endDate) && endDate >= '2027-01-01');
    if (hasPost2026) {
      errors.push(`${label}: Date Filter Mode "Full Year 2026 Calendar" excludes 2027+ dates. Switch Date Filter Ingestion Mode to "Min-Date" or "Strict".`);
    }
  }
  if (ev.dateFilterMode === 'strict' && (!startDate || !endDate)) {
    warnings.push(`${label}: Strict date mode is selected, so both Start Date and End Date should be set.`);
  } else if (ev.dateFilterMode === 'min-date' && !startDate) {
    warnings.push(`${label}: Min-Date mode is selected, so a Start Date should be set.`);
  }
  if (isValidYmd(endDate) && isValidYmd(launchDate) && endDate < launchDate) {
    warnings.push(`${label}: End Date (${endDate}) ends ingestion before Event Launch Date (${launchDate}).`);
  }

  return { errors, warnings };
}

/**
 * Analyzes multi-event date overlaps, shared sheet GIDs, prior-edition closure, and post-event gaps.
 * When `autoResolveTransitions` is true, automatically:
 *   1) Marks earlier shared-GID editions as `isClosed = true` and `datesLocked = true`
 *   2) Sets/extends `earlier.endDate` to `dayBeforeYmd(later.startDate)` to prevent double-counting
 *      and capture all post-event rows between the prior edition and new edition start under `Post Event <year>`
 *   3) Clears duplicate `nextLaunchDate` / `nextEditionStartDate` on the prior closed card
 *   4) Enables `forceEventName` on later shared-GID editions
 */
export function reconcileAndValidateEvents(candidateEvents = [], { autoResolveTransitions = true, nowIso = new Date().toISOString() } = {}) {
  const errors = [];
  const warnings = [];
  const adjustments = [];
  const boundaryAdjustedIds = new Set();

  const cloned = (candidateEvents || []).map(ev => ({
    ...ev,
    name: String(ev?.name || '').trim(),
    id: String(ev?.id || '').trim() || String(ev?.name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
    sourceName: String(ev?.sourceName || '').trim() || String(ev?.name || '').trim(),
    gid: String(ev?.gid || '').trim(),
    plannedGid: String(ev?.plannedGid || '').trim(),
    launchDate: String(ev?.launchDate || '').trim(),
    startDate: String(ev?.startDate || '').trim(),
    endDate: String(ev?.endDate || '').trim(),
    nextLaunchDate: String(ev?.nextLaunchDate || '').trim(),
    nextEditionStartDate: String(ev?.nextEditionStartDate || '').trim(),
  }));

  // 1. Duplicate ID / Name check + self date validation
  const seenIds = new Map();
  const seenNames = new Map();
  for (const ev of cloned) {
    if (!ev.name) {
      errors.push('Every event must have a non-empty Event Name.');
      continue;
    }
    if (seenIds.has(ev.id)) {
      errors.push(`Duplicate Event ID "${ev.id}" shared between "${seenIds.get(ev.id).name}" and "${ev.name}".`);
    } else {
      seenIds.set(ev.id, ev);
    }

    const nameKey = ev.name.toLowerCase();
    if (seenNames.has(nameKey)) {
      errors.push(`Duplicate Event Name "${ev.name}" is already configured.`);
    } else {
      seenNames.set(nameKey, ev);
    }

    const selfCheck = validateEventSelfDates(ev);
    errors.push(...selfCheck.errors);
    warnings.push(...selfCheck.warnings);
  }

  // 2. Group active / staging events by Actuals Sheet GID
  const eventsByGid = new Map();
  const eventsByPlannedGid = new Map();
  for (const ev of cloned) {
    if (!isEventActiveOrStaging(ev)) continue;
    if (ev.gid) {
      if (!eventsByGid.has(ev.gid)) eventsByGid.set(ev.gid, []);
      eventsByGid.get(ev.gid).push(ev);
    }
    if (ev.plannedGid) {
      if (!eventsByPlannedGid.has(ev.plannedGid)) eventsByPlannedGid.set(ev.plannedGid, []);
      eventsByPlannedGid.get(ev.plannedGid).push(ev);
    }
  }

  // Warn if multiple active/staging events share the same planned sheet
  for (const [plannedGid, group] of eventsByPlannedGid.entries()) {
    if (group.length > 1) {
      warnings.push(`Planned Sheet GID ${plannedGid} is shared by ${group.map(g => `"${g.name}"`).join(' and ')} — planned budgets are undated and may duplicate.`);
    }
  }

  // 3. Reconcile sequential editions and validate pairwise date overlaps on shared Actuals GIDs
  for (const [gid, group] of eventsByGid.entries()) {
    if (group.length < 2) continue;

    // Sort chronologically so older edition is before newer edition
    const sorted = [...group].sort((a, b) => {
      const anchorA = a.launchDate || a.endDate || a.startDate || '9999-12-31';
      const anchorB = b.launchDate || b.endDate || b.startDate || '9999-12-31';
      if (anchorA !== anchorB) return anchorA.localeCompare(anchorB);
      const startA = a.startDate || '0000-01-01';
      const startB = b.startDate || '0000-01-01';
      return startA.localeCompare(startB);
    });

    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const prev = sorted[i];
        const curr = sorted[j];
        if (!channelsOverlap(prev, curr)) continue;

        if (!curr.startDate && !prev.endDate) {
          errors.push(`"${curr.name}" and "${prev.name}" share sheet GID ${gid} with unbounded dates. Set a Start Date on "${curr.name}" to slice editions cleanly without double-counting.`);
          continue;
        }

        if (curr.startDate && isValidYmd(curr.startDate)) {
          if (isValidYmd(prev.launchDate) && curr.startDate <= prev.launchDate) {
            errors.push(`"${curr.name}" Start Date (${curr.startDate}) overlaps prior edition "${prev.name}" Event Launch Date (${prev.launchDate}) on GID ${gid}. Choose a Start Date after ${prev.launchDate}.`);
            continue;
          }

          const handoffEnd = dayBeforeYmd(curr.startDate);
          const isAdjacentSuccessor = j === i + 1;
          const needsClose = isAdjacentSuccessor && !prev.isClosed;
          const hasOverlap = !prev.endDate || prev.endDate >= curr.startDate;
          const hasPostEventGap = Boolean(isAdjacentSuccessor && prev.endDate && isValidYmd(prev.endDate) && prev.endDate < handoffEnd);

          if (autoResolveTransitions && isAdjacentSuccessor) {
            if (needsClose) {
              prev.isClosed = true;
              prev.datesLocked = true;
              prev.closedAt = prev.closedAt || nowIso;
              adjustments.push(`Automatically marked prior edition "${prev.name}" as Closed & locked historical dates.`);
            }
            if (hasOverlap || hasPostEventGap) {
              const oldEnd = prev.endDate || 'open-ended';
              prev.endDate = handoffEnd;
              boundaryAdjustedIds.add(prev.id);
              const yearLabel = prev.launchDate ? prev.launchDate.slice(0, 4) : '';
              if (hasOverlap) {
                adjustments.push(`Updated "${prev.name}" End Date (${oldEnd} → ${handoffEnd}) so "${curr.name}" owns data from ${curr.startDate} onward without double-counting.`);
              } else {
                adjustments.push(`Extended "${prev.name}" End Date (${oldEnd} → ${handoffEnd}) so post-event rows before ${curr.startDate} stay under Post Event ${yearLabel}.`);
              }
            }
            if (prev.nextLaunchDate || prev.nextEditionStartDate) {
              prev.nextLaunchDate = '';
              prev.nextEditionStartDate = '';
              adjustments.push(`Cleared inline Next Edition fields on "${prev.name}" because "${curr.name}" now manages the new edition directly.`);
            }
            if (!curr.forceEventName) {
              curr.forceEventName = true;
              adjustments.push(`Enabled Event Name override on "${curr.name}" so shared-sheet rows roll up cleanly under "${curr.name}".`);
            }
          } else if (isAdjacentSuccessor) {
            if (needsClose) {
              warnings.push(`Prior edition "${prev.name}" on sheet GID ${gid} will be marked Closed when saving "${curr.name}".`);
            }
            if (hasOverlap) {
              warnings.push(`Date overlap with "${prev.name}" (endDate: ${prev.endDate || 'open-ended'}) — saving will auto-set "${prev.name}" End Date to ${handoffEnd} so Post Event weeks update cleanly.`);
            } else if (hasPostEventGap) {
              warnings.push(`Post-event gap detected on GID ${gid} between "${prev.name}" End Date (${prev.endDate}) and "${curr.name}" Start Date (${curr.startDate}) — saving will extend "${prev.name}" End Date to ${handoffEnd} so those ads remain in Post Event.`);
            }
          }
        }

        // Final hard overlap verification
        if (rangesOverlap(prev.startDate, prev.endDate, curr.startDate, curr.endDate)) {
          errors.push(`Date range overlap on GID ${gid} between "${prev.name}" (${prev.startDate || 'start'} to ${prev.endDate || 'end'}) and "${curr.name}" (${curr.startDate || 'start'} to ${curr.endDate || 'end'}).`);
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    events: cloned,
    errors: Array.from(new Set(errors)),
    warnings: Array.from(new Set(warnings)),
    adjustments: Array.from(new Set(adjustments)),
    boundaryAdjustedIds
  };
}
