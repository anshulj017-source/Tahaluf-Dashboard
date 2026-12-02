const MS_PER_DAY = 1000 * 60 * 60 * 24;

export const POST_EVENT_WEEK_LABEL = 'Post-Event';
export const UNSCHEDULED_WEEK_LABEL = 'Unscheduled';

/**
 * Formats a post-event label scoped by closed edition year (e.g. "Post Event 2026").
 */
export function formatPostEventLabel(year) {
  return year ? `Post Event ${year}` : POST_EVENT_WEEK_LABEL;
}

/**
 * Returns true if a week label represents a Post-Event bucket ("Post Event 2026", "Post-Event", etc.).
 */
export function isPostEventWeekLabel(label) {
  const str = String(label || '').trim();
  return str === POST_EVENT_WEEK_LABEL || /^Post Event(?:\s+\d{4})?$/i.test(str);
}

/**
 * Parses a YYYY-MM-DD string or Date into a UTC midnight Date instance.
 */
export function parseUTCDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  const str = String(value).trim();
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
}

/**
 * Converts a local browser Date boundary to UTC midnight using its calendar Y/M/D.
 */
export function toUTCCalendarDay(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
}

/**
 * Returns the week index from campStart.
 * Week 0: campStart to first Sunday.
 * Week 1+: Following Monday to Sunday (7-day blocks).
 */
export function getWeekIndex(targetDate, campStart) {
  if (!targetDate || !campStart) return 0;
  const startUTC = new Date(Date.UTC(campStart.getUTCFullYear(), campStart.getUTCMonth(), campStart.getUTCDate()));
  const targetUTC = new Date(Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), targetDate.getUTCDate()));

  const daysToSunday = (7 - startUTC.getUTCDay()) % 7;
  const firstWeekEnd = new Date(startUTC.getTime() + daysToSunday * MS_PER_DAY);
  if (targetUTC <= firstWeekEnd) return 0;

  const diffFromNextMonday = Math.floor((targetUTC.getTime() - (firstWeekEnd.getTime() + MS_PER_DAY)) / MS_PER_DAY);
  return 1 + Math.floor(diffFromNextMonday / 7);
}

/**
 * Returns the date boundaries [startDate, endDate] for a given weekIndex.
 */
export function getWeekDates(weekIdx, campStart) {
  const startUTC = new Date(Date.UTC(campStart.getUTCFullYear(), campStart.getUTCMonth(), campStart.getUTCDate()));
  const daysToSunday = (7 - startUTC.getUTCDay()) % 7;
  const firstWeekEnd = new Date(startUTC.getTime() + daysToSunday * MS_PER_DAY);

  if (weekIdx === 0) {
    return [startUTC, firstWeekEnd];
  }

  const startMs = firstWeekEnd.getTime() + MS_PER_DAY + (weekIdx - 1) * 7 * MS_PER_DAY;
  const endMs = startMs + 6 * MS_PER_DAY;
  return [new Date(startMs), new Date(endMs)];
}

/**
 * Formats a date range cleanly: e.g. "Jun 2 - Jun 7, 2026" or "Jun 28 - Jul 4, 2026"
 */
export function formatWeekDateRange(startDate, endDate) {
  if (!startDate || !endDate || Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return '';

  const monthMin = startDate.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const dayMin = startDate.getUTCDate();
  const yearMin = startDate.getUTCFullYear();

  const monthMax = endDate.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const dayMax = endDate.getUTCDate();
  const yearMax = endDate.getUTCFullYear();

  if (yearMin === yearMax) {
    if (monthMin === monthMax) {
      return `${monthMin} ${dayMin}-${dayMax}, ${yearMax}`;
    }
    return `${monthMin} ${dayMin} - ${monthMax} ${dayMax}, ${yearMax}`;
  }
  return `${monthMin} ${dayMin}, ${yearMin} - ${monthMax} ${dayMax}, ${yearMax}`;
}

/**
 * Compares formatted week labels ("W31 '26", "W12 '27", "Post Event 2026")
 * placing active/countdown weeks newest year first (W_max -> W0),
 * followed by Post Event labels (newest year first), and Unscheduled last.
 */
export function compareWeekLabelsDesc(a, b) {
  const aStr = String(a || '');
  const bStr = String(b || '');
  const getRank = (str) => {
    if (isPostEventWeekLabel(str)) {
      const yMatch = str.match(/(\d{4})/);
      return { bucket: 1, year: yMatch ? parseInt(yMatch[1], 10) : 0, num: 0 };
    }
    if (str === UNSCHEDULED_WEEK_LABEL) {
      return { bucket: 2, year: 0, num: 0 };
    }
    const m = str.match(/^W(-?\d+)(?:\s*'(\d+))?/i);
    if (!m) return { bucket: 2, year: -1, num: -9999 };
    return {
      bucket: 0,
      year: m[2] !== undefined ? parseInt(m[2], 10) : 0,
      num: parseInt(m[1], 10)
    };
  };
  const ra = getRank(aStr);
  const rb = getRank(bStr);
  if (ra.bucket !== rb.bucket) return ra.bucket - rb.bucket;
  if (rb.year !== ra.year) return rb.year - ra.year;
  return rb.num - ra.num;
}

/**
 * Generates the full contiguous client week timeline for an event.
 * Returns array of week descriptors sorted from W{max} down to W0 (up to untilDate).
 */
export function generateEventWeekTimeline(campStart, eventStart, untilDate = new Date()) {
  if (!campStart || !eventStart || Number.isNaN(campStart.getTime()) || Number.isNaN(eventStart.getTime())) {
    return [];
  }

  const startUTC = new Date(Date.UTC(campStart.getUTCFullYear(), campStart.getUTCMonth(), campStart.getUTCDate()));
  const eventUTC = new Date(Date.UTC(eventStart.getUTCFullYear(), eventStart.getUTCMonth(), eventStart.getUTCDate()));

  const totalWeeks = getWeekIndex(eventUTC, startUTC);
  const yearSuffix = eventUTC.getUTCFullYear() % 100;
  const timeline = [];

  const cutoffUTC = untilDate instanceof Date && !Number.isNaN(untilDate.getTime())
    ? new Date(Date.UTC(untilDate.getUTCFullYear(), untilDate.getUTCMonth(), untilDate.getUTCDate()))
    : null;

  for (let w = 0; w <= totalWeeks; w++) {
    const countdown = totalWeeks - w;
    const [startDate, endDate] = getWeekDates(w, startUTC);
    const effectiveEnd = (w === totalWeeks && eventUTC < endDate) ? eventUTC : endDate;

    if (cutoffUTC && startDate > cutoffUTC) {
      break;
    }

    timeline.push({
      week: `W${countdown} '${yearSuffix}`,
      countdown,
      weekIndex: w,
      startDate,
      endDate: effectiveEnd,
      editionYear: eventUTC.getUTCFullYear(),
      dateRange: formatWeekDateRange(startDate, effectiveEnd)
    });
  }

  return timeline;
}

/**
 * Resolves the effective Weekly View start date for the next event edition.
 * When nextLaunchUTC is absent, returns null (all post-event rows stay under Post-Event).
 * When nextLaunchUTC is set and no custom nextEditionStartDate is provided, defaults to
 * Jan 1 of nextLaunchUTC's year (if in a later year than closedLaunchUTC) so prior-year
 * post-event ads stay under Post-Event unless explicitly included by the admin.
 */
export function getEffectiveNextEditionStart(closedLaunchUTC, nextLaunchUTC, nextEditionStartDateStr = '') {
  if (!nextLaunchUTC) return null;
  const explicitStart = parseUTCDate(nextEditionStartDateStr);
  if (explicitStart) {
    if (closedLaunchUTC && explicitStart <= closedLaunchUTC) {
      return new Date(closedLaunchUTC.getTime() + MS_PER_DAY);
    }
    return explicitStart;
  }
  if (closedLaunchUTC && nextLaunchUTC.getUTCFullYear() > closedLaunchUTC.getUTCFullYear()) {
    return new Date(Date.UTC(nextLaunchUTC.getUTCFullYear(), 0, 1));
  }
  if (closedLaunchUTC) {
    return new Date(closedLaunchUTC.getTime() + MS_PER_DAY);
  }
  return null;
}

/**
 * Classifies a row date UTC midnight against a single event edition rule.
 * Guarantees rows on/before closedLaunchUTC remain frozen in 'current',
 * rows after closedLaunchUTC remain 'post_event' until nextLaunchUTC & nextStartUTC apply,
 * and rows after nextLaunchUTC also become 'post_event'.
 */
export function resolveEventCycleForDate(dUTC, closedLaunchUTC, nextLaunchUTC, nextStartUTC) {
  if (!dUTC) return { cycle: 'unscheduled', launchUTC: null };

  if (closedLaunchUTC && dUTC <= closedLaunchUTC) {
    return { cycle: 'current', launchUTC: closedLaunchUTC };
  }

  if (nextLaunchUTC && (!closedLaunchUTC || dUTC > closedLaunchUTC)) {
    if (!nextStartUTC || dUTC >= nextStartUTC) {
      if (dUTC <= nextLaunchUTC) {
        return { cycle: 'next', launchUTC: nextLaunchUTC };
      }
      return { cycle: 'post_event', launchUTC: null };
    }
    return { cycle: 'post_event', launchUTC: null };
  }

  if (closedLaunchUTC && dUTC > closedLaunchUTC) {
    return { cycle: 'post_event', launchUTC: null };
  }

  return { cycle: 'unscheduled', launchUTC: null };
}

/**
 * Checks if a week entry or its underlying rows fall inside an optional [startBound, endBound] range.
 */
export function doesWeekOverlapDateRange(timelineEntry, weekRows = [], startBound = null, endBound = null) {
  if (!startBound && !endBound) return true;
  const rangeStart = toUTCCalendarDay(startBound);
  const rangeEnd = toUTCCalendarDay(endBound);

  if (timelineEntry?.startDate && timelineEntry?.endDate) {
    if (rangeStart && timelineEntry.endDate < rangeStart) return false;
    if (rangeEnd && timelineEntry.startDate > rangeEnd) return false;
    return true;
  }

  return weekRows.some(r => {
    const dUTC = toUTCCalendarDay(r.dateObj);
    if (!dUTC) return false;
    if (rangeStart && dUTC < rangeStart) return false;
    if (rangeEnd && dUTC > rangeEnd) return false;
    return true;
  });
}

/**
 * Assigns countdown weekDB labels and constructs cycle-aware timelines across all loaded ads.
 * Rows strictly past an event's launchDate stay tagged as 'Post-Event' (excluded from countdowns)
 * unless a next-year launchDate covers them on/after the configured nextEditionStartDate.
 */
export function assignCountdownWeeksAndTimelines(
  combinedAds = [],
  activeEvents = [],
  fallbackEventStartDates = {},
  currentAnchor = new Date()
) {
  const rulesByKey = new Map();

  Object.entries(fallbackEventStartDates || {}).forEach(([key, val]) => {
    const launchUTC = parseUTCDate(val);
    if (!launchUTC) return;
    rulesByKey.set(key.toUpperCase(), {
      key,
      aliases: [key.toUpperCase()],
      closedLaunchUTC: launchUTC,
      nextLaunchUTC: null,
      nextStartUTC: null
    });
  });

  const primaryEventNames = new Set(
    (activeEvents || [])
      .map(ev => String(ev?.name || '').trim().toUpperCase())
      .filter(Boolean)
  );

  (activeEvents || []).forEach(ev => {
    const primaryName = String(ev.name || '').trim().toUpperCase();
    const sourceAlias = String(ev.sourceName || '').trim().toUpperCase();
    // When forceEventName is enabled (or when sourceName belongs to another edition's primary name),
    // bind this edition strictly to its own name so it never overwrites a sibling edition's rule.
    const includeSourceAlias = Boolean(
      sourceAlias &&
      !ev.forceEventName &&
      (!primaryEventNames.has(sourceAlias) || sourceAlias === primaryName)
    );
    const aliases = Array.from(new Set([primaryName, includeSourceAlias ? sourceAlias : ''].filter(Boolean)));
    if (aliases.length === 0) return;

    const fallbackMatch = aliases
      .map(a => rulesByKey.get(a))
      .find(Boolean);

    // Note: if ev.launchDate is explicitly '', respect that unless fallbackMatch exists only when ev has undefined launchDate
    const hasExplicitLaunch = Object.prototype.hasOwnProperty.call(ev, 'launchDate');
    const closedLaunchUTC = hasExplicitLaunch
      ? parseUTCDate(ev.launchDate)
      : (fallbackMatch?.closedLaunchUTC || null);
    const nextLaunchUTC = parseUTCDate(ev.nextLaunchDate);
    const nextStartUTC = getEffectiveNextEditionStart(closedLaunchUTC, nextLaunchUTC, ev.nextEditionStartDate);

    const rule = {
      key: ev.name || ev.sourceName,
      aliases,
      isClosed: Boolean(ev.isClosed),
      closedLaunchUTC,
      nextLaunchUTC,
      nextStartUTC
    };

    aliases.forEach(alias => rulesByKey.set(alias, rule));
  });

  const sortedRuleAliases = Array.from(rulesByKey.keys()).sort((a, b) => b.length - a.length);

  const findRuleForEventName = (eventName) => {
    const evUpper = String(eventName || '').trim().toUpperCase();
    if (!evUpper) return null;
    if (rulesByKey.has(evUpper)) return rulesByKey.get(evUpper);
    const matchedAlias = sortedRuleAliases.find(alias => evUpper.includes(alias));
    return matchedAlias ? rulesByKey.get(matchedAlias) : null;
  };

  // Pass 1: Determine first impression UTC date & last active UTC date independently per (rule, cycle)
  const firstImps = new Map();
  const lastActivity = new Map();
  combinedAds.forEach(d => {
    if (!d.dateObj || Number.isNaN(d.dateObj.getTime())) return;
    const hasActivity = (Number(d.impressions) || 0) > 0 ||
      (Number(d.cost) || 0) > 0 ||
      (Number(d.clicks) || 0) > 0 ||
      (Number(d.purchases) || 0) > 0;
    if (!hasActivity) return;
    const dUTC = toUTCCalendarDay(d.dateObj);
    const rule = findRuleForEventName(d.eventNameDB);
    if (!rule) return;

    const { cycle } = resolveEventCycleForDate(dUTC, rule.closedLaunchUTC, rule.nextLaunchUTC, rule.nextStartUTC);
    if (cycle !== 'current' && cycle !== 'next') return;

    const bucketKey = `${rule.key.toUpperCase()}::${cycle}`;
    if ((Number(d.impressions) || 0) > 0) {
      const prevFirst = firstImps.get(bucketKey);
      if (!prevFirst || dUTC < prevFirst) {
        firstImps.set(bucketKey, dUTC);
      }
    }
    const prevLast = lastActivity.get(bucketKey);
    if (!prevLast || dUTC > prevLast) {
      lastActivity.set(bucketKey, dUTC);
    }
  });

  // Pass 2: Tag every ad row cleanly
  combinedAds.forEach(d => {
    if (!d.dateObj || Number.isNaN(d.dateObj.getTime())) return;
    const dUTC = toUTCCalendarDay(d.dateObj);
    const rule = findRuleForEventName(d.eventNameDB);

    if (!rule) {
      if (d.weekDB && /^W\d+$/i.test(d.weekDB)) {
        const yr = dUTC.getUTCFullYear() % 100;
        d.weekDB = `${d.weekDB} '${yr}`;
      }
      d.isPostEvent = false;
      d.hasCountdownWeek = Boolean(d.weekDB && /^W-?\d+/i.test(d.weekDB));
      return;
    }

    const { cycle, launchUTC } = resolveEventCycleForDate(
      dUTC,
      rule.closedLaunchUTC,
      rule.nextLaunchUTC,
      rule.nextStartUTC
    );

    if (cycle === 'post_event') {
      const editionYear = (rule.nextLaunchUTC && dUTC > rule.nextLaunchUTC)
        ? rule.nextLaunchUTC.getUTCFullYear()
        : (rule.closedLaunchUTC ? rule.closedLaunchUTC.getUTCFullYear() : dUTC.getUTCFullYear());
      d.weekDB = formatPostEventLabel(editionYear);
      d.isPostEvent = true;
      d.hasCountdownWeek = false;
      d.editionCycle = 'post_event';
      return;
    }

    if (cycle === 'unscheduled' || !launchUTC) {
      d.weekDB = UNSCHEDULED_WEEK_LABEL;
      d.isPostEvent = false;
      d.hasCountdownWeek = false;
      d.editionCycle = 'unscheduled';
      return;
    }

    const bucketKey = `${rule.key.toUpperCase()}::${cycle}`;
    const campStart = firstImps.get(bucketKey);
    if (campStart) {
      const rowWeekIdx = getWeekIndex(dUTC, campStart);
      const totalWeeks = getWeekIndex(launchUTC, campStart);
      const countdown = Math.max(0, totalWeeks - rowWeekIdx);
      const yearSuffix = launchUTC.getUTCFullYear() % 100;
      d.weekDB = `W${countdown} '${yearSuffix}`;
      d.isPostEvent = false;
      d.hasCountdownWeek = true;
      d.editionCycle = cycle;
    } else {
      d.weekDB = UNSCHEDULED_WEEK_LABEL;
      d.isPostEvent = false;
      d.hasCountdownWeek = false;
      d.editionCycle = cycle;
    }
  });

  // Pass 3: Construct complete cycle timelines keyed by all event aliases & observed eventNameDB values
  const timelines = {};
  const uniqueRules = Array.from(new Set(rulesByKey.values()));
  const allEventNames = Array.from(new Set([
    ...uniqueRules.flatMap(r => [r.key, ...r.aliases]),
    ...(activeEvents || []).map(e => e.name).filter(Boolean),
    ...combinedAds.map(d => d.eventNameDB).filter(Boolean)
  ]));

  allEventNames.forEach(evName => {
    const rule = findRuleForEventName(evName);
    if (!rule) return;

    const anchorUTC = parseUTCDate(currentAnchor);
    const cycles = [];
    if (rule.nextLaunchUTC) {
      const bucketKey = `${rule.key.toUpperCase()}::next`;
      const nextCampStart = firstImps.get(bucketKey);
      const nextLast = lastActivity.get(bucketKey);
      const effectiveUntil = (anchorUTC && nextLast && nextLast < anchorUTC) ? nextLast : (nextLast || anchorUTC);
      if (nextCampStart) {
        cycles.push(...generateEventWeekTimeline(nextCampStart, rule.nextLaunchUTC, effectiveUntil).map(t => ({ ...t, cycle: 'next' })));
      }
    }
    if (rule.closedLaunchUTC) {
      const bucketKey = `${rule.key.toUpperCase()}::current`;
      const curCampStart = firstImps.get(bucketKey);
      const curLast = lastActivity.get(bucketKey);
      const effectiveUntil = (anchorUTC && curLast && curLast < anchorUTC) ? curLast : (curLast || anchorUTC);
      if (curCampStart) {
        cycles.push(...generateEventWeekTimeline(curCampStart, rule.closedLaunchUTC, effectiveUntil).map(t => ({ ...t, cycle: 'current' })));
      }
    }

    if (cycles.length > 0) {
      const deduped = Array.from(new Map(cycles.map(c => [c.week, c])).values())
        .sort((a, b) => compareWeekLabelsDesc(a.week, b.week));
      timelines[evName] = deduped;
      timelines[evName.toUpperCase()] = deduped;
    }
  });

  return timelines;
}
