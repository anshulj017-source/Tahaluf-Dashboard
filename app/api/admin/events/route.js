import { NextResponse } from 'next/server';
import { csvParse } from 'd3';
import { 
  getEventsConfig, 
  getEventsHistory, 
  saveEventsConfig, 
  revertToVersion, 
  resetToFactoryDefaults,
  DEFAULT_EVENTS 
} from '../../../../lib/eventsConfig';
import { 
  getSheetCacheHealth, 
  getSheetCacheKey, 
  storeSheetSnapshot, 
  summarizeSheetData 
} from '../../../../lib/sheetCache.mjs';
import { GET as refreshSheet } from '../../sheets/route';
import { withUsageScope } from '../../../../lib/apiUsage.mjs';
import { summarizeDimensions, getDimensionSettings, clearResumedEventStatuses } from '../../../../lib/dimensionMonitoring.mjs';
import { dimensionHealthForSource, applyHealthCheckSettings, eventHealthChecks } from '../../../../lib/dimensionStandards.mjs';
import {
  getHealthEventSources,
  getHealthEventIdsForConfigId,
  mergeClosedEventsIntoActivityStatuses
} from '../../../../lib/healthEventGroups.mjs';
import { reconcileAndValidateEvents } from '../../../../lib/eventEditionRules.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function getEventDataStats(source, health) {
  const eventMatches = Object.entries(health.eventBreakdown || {}).filter(([sheetEventName]) => {
    const normalizedSheetName = sheetEventName.toLowerCase().replace(/[^a-z0-9]/g, '');
    const candidates = [source.eventName, source.sourceName]
      .filter(Boolean)
      .flatMap(name => name.split(/[\/&]+/))
      .map(name => name.toLowerCase().replace(/[^a-z0-9]/g, ''))
      .filter(name => name.length > 2);
    return candidates.some(candidate =>
      normalizedSheetName.includes(candidate) || candidate.includes(normalizedSheetName)
    );
  });
  const eventRows = eventMatches.reduce((sum, [, stats]) => sum + stats.rows, 0);
  const dates = eventMatches.flatMap(([, stats]) => [stats.firstDate, stats.lastDate]).filter(Boolean).sort();

  const candidatesList = [source.eventName, source.sourceName]
    .filter(Boolean)
    .flatMap(name => name.split(/[\/&]+/))
    .map(name => name.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter(name => name.length > 2);

  const eventChannelMetrics = (health.channelMetrics24h || []).filter(item => {
    if (!item.eventName || item.eventName === 'Unknown') return true;
    const itemNorm = item.eventName.toLowerCase().replace(/[^a-z0-9]/g, '');
    return candidatesList.some(c => itemNorm.includes(c) || c.includes(itemNorm));
  });

  const eventDiscrepancies = (health.metricDiscrepancies || []).filter(item => {
    if (!item.eventName || item.eventName === 'Unknown') return true;
    const itemNorm = item.eventName.toLowerCase().replace(/[^a-z0-9]/g, '');
    return candidatesList.some(c => itemNorm.includes(c) || c.includes(itemNorm));
  });

  const eventActivityAnomalies = (health.activityAnomalies || []).filter(item => {
    if (!item.eventName || item.eventName === 'Unknown') return true;
    const itemNorm = item.eventName.toLowerCase().replace(/[^a-z0-9]/g, '');
    return candidatesList.some(c => itemNorm.includes(c) || c.includes(itemNorm));
  });

  const eventBaselines = {};
  if (health.metricBaselines) {
    for (const [key, val] of Object.entries(health.metricBaselines)) {
      const [evName] = key.split(':::');
      if (!evName || evName === 'Unknown') {
        eventBaselines[key] = val;
      } else {
        const itemNorm = evName.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (candidatesList.some(c => itemNorm.includes(c) || c.includes(itemNorm))) {
          eventBaselines[key] = val;
        }
      }
    }
  }

  const forceSheetFallback = Boolean(source.forceEventName && source.kind === 'Actuals' && eventMatches.length === 0 && (health.rowCount || 0) > 0);
  return {
    eventDataStatus: source.kind !== 'Actuals'
      ? ((health.rowCount > 0 || health.hasCachedData) ? 'present' : 'missing')
      : !health.eventColumn
        ? (health.rowCount > 0 ? (eventRows > 0 ? 'present' : 'unverified') : 'missing')
        : (eventRows > 0 || forceSheetFallback) ? 'present' : 'missing',
    eventRows: source.kind !== 'Actuals' ? (eventRows > 0 ? eventRows : (health.rowCount || 0)) : (forceSheetFallback ? (health.rowCount || 0) : eventRows),
    totalRows: health.rowCount || 0,
    firstDataDate: source.kind !== 'Actuals'
      ? health.firstDate || null
      : dates[0] || (forceSheetFallback || (eventMatches.length === 0 && !health.eventColumn) ? health.firstDate || null : null),
    lastDataDate: source.kind !== 'Actuals'
      ? health.lastDate || null
      : dates.at(-1) || (forceSheetFallback || (eventMatches.length === 0 && !health.eventColumn) ? health.lastDate || null : null),
    eventNames: eventMatches.map(([name]) => name),
    channelMetrics24h: eventChannelMetrics,
    metricBaselines: eventBaselines,
    metricDiscrepancies: eventDiscrepancies,
    activityAnomalies: eventActivityAnomalies,
    latest24hDate: health.latest24hDate || null
  };
}

async function getEvents(request) {
  try {
    const searchParams = request ? new URL(request.url).searchParams : null;
    const inspectOnly = searchParams?.get('inspectOnly') === 'true';
    const eventsOnly = searchParams?.get('eventsOnly') === 'true';
    if (searchParams?.get('configOnly') === 'true') {
      const config = await getEventsConfig();
      return NextResponse.json({ success: true, config }, {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
          'Pragma': 'no-cache',
          'Expires': '0',
          'Surrogate-Control': 'no-store'
        }
      });
    }
    if (eventsOnly) {
      const [config, history, checkSettings] = await Promise.all([
        getEventsConfig(),
        getEventsHistory(),
        getDimensionSettings().catch(() => ({}))
      ]);
      const effectiveEventStatuses = mergeClosedEventsIntoActivityStatuses(config?.events || [], checkSettings?.eventStatuses || {});
      return NextResponse.json({
        success: true,
        config,
        history,
        eventStatuses: effectiveEventStatuses,
        defaults: DEFAULT_EVENTS
      }, {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
          'Pragma': 'no-cache',
          'Expires': '0',
          'Surrogate-Control': 'no-store'
        }
      });
    }
    const [config, history] = await Promise.all([
      getEventsConfig(),
      inspectOnly ? Promise.resolve([]) : getEventsHistory()
    ]);
    const sheetBaseUrl = process.env.COMBINED_COUNTRY_CSV_URL;
    let checkSettings = null;
    try {
      checkSettings = await getDimensionSettings();
    } catch (err) {
      console.warn('[ADMIN EVENTS] Failed to get dimension settings, using defaults:', err?.message || err);
    }
    const dataSources = getHealthEventSources(config.events).map(source => ({
      ...source,
      cacheKey: sheetBaseUrl
        ? getSheetCacheKey(sheetBaseUrl + (source.gid ? `&gid=${source.gid}` : ''))
        : null
    }));
    const cacheKeys = dataSources.map(source => source.cacheKey).filter(Boolean);
    let healthByKey = {};
    try {
      healthByKey = await getSheetCacheHealth(cacheKeys, { maxAgeMs: inspectOnly ? 60_000 : 0 });
    } catch (err) {
      console.warn('Could not read sheet cache health (using memory/fallback):', err?.message || err);
    }

    // Auto-resolve: if any sources have 0 rows or un-cached data, hydrate them so health monitor resolves them immediately
    const uncachedSources = dataSources.filter(source => 
      source.cacheKey && (!healthByKey[source.cacheKey]?.hasCachedData || (healthByKey[source.cacheKey]?.rowCount || 0) === 0)
    );
    if (!inspectOnly && uncachedSources.length > 0 && sheetBaseUrl) {
      const uniqueUncached = Array.from(new Map(uncachedSources.map(s => [s.cacheKey, s])).values());
      await Promise.allSettled(
        uniqueUncached.map(async source => {
          try {
            const url = sheetBaseUrl + (source.gid ? `&gid=${source.gid}` : '');
            const res = await fetch(url, {
              headers: { 'Accept': 'text/csv' },
              signal: AbortSignal.timeout(8000),
              redirect: 'follow'
            });
            if (res.ok) {
              const text = await res.text();
              if (text && text.length > 50 && !text.includes('<!DOCTYPE html')) {
                const sharedSources = dataSources.filter(item => item.cacheKey === source.cacheKey);
                const defaultEventName = sharedSources[0]?.eventName || sharedSources[0]?.name || source.eventName || '';
                const summary = summarizeSheetData(text, {
                  metricChecksEnabled: sharedSources.some(item => eventHealthChecks(item.eventId, checkSettings).metricChecksEnabled),
                  activityChecksEnabled: sharedSources.some(item => eventHealthChecks(item.eventId, checkSettings).activityChecksEnabled),
                  defaultEventName
                });
                if (sharedSources.some(item => item.kind === 'Actuals' && eventHealthChecks(item.eventId, checkSettings).dimensionChecksEnabled)) {
                  summary.dimensionValidation = await summarizeDimensions(text);
                }
                const health = await storeSheetSnapshot(source.cacheKey, text, summary);
                healthByKey[source.cacheKey] = health;
              }
            }
          } catch (e) {
            console.warn(`[ADMIN EVENTS] Auto-resolve failed for ${source.eventName} (${source.gid || 'root'}):`, e?.message || e);
          }
        })
      );
    }
    const rawSheetHealth = dataSources.map(source => ({
      ...source,
      ...(source.cacheKey
        ? healthByKey[source.cacheKey]
        : {
            state: 'unavailable',
            hasCachedData: false,
            bytes: 0,
            lastSuccessAt: null,
            lastFailureAt: null,
            lastError: 'COMBINED_COUNTRY_CSV_URL is not configured'
          }),
      ...(source.cacheKey ? getEventDataStats(source, healthByKey[source.cacheKey] || {}) : {}),
      dimensionHealth: dimensionHealthForSource(source, healthByKey[source.cacheKey]?.dimensionValidation, checkSettings),
      sourceDocumentName: source.sourceDocumentName,
      sourceDocumentId: source.sourceDocumentId
    }));
    const closedConfigIds = new Set(
      (config?.events || [])
        .filter(ev => ev.isClosed && !ev.nextLaunchDate)
        .flatMap(ev => getHealthEventIdsForConfigId(ev.id))
    );
    const resumedSettings = await clearResumedEventStatuses(rawSheetHealth
      .filter(source =>
        source.kind === 'Actuals' &&
        !closedConfigIds.has(source.eventId) &&
        ['paused', 'ended'].includes(checkSettings.eventStatuses?.[source.eventId]?.status)
      )
      .map(source => ({
        eventId: source.eventId,
        sourceKey: source.sourceDocumentId || `${source.eventId}:${source.kind}`,
        lastDataDate: source.lastDataDate,
        eventRows: source.eventRows
      })));
    if (resumedSettings) checkSettings = resumedSettings;
    const effectiveEventStatuses = mergeClosedEventsIntoActivityStatuses(config?.events || [], checkSettings?.eventStatuses || {});
    const effectiveCheckSettings = { ...(checkSettings || {}), eventStatuses: effectiveEventStatuses };
    const sheetHealth = rawSheetHealth.map(source => applyHealthCheckSettings(source, effectiveCheckSettings));
    return NextResponse.json({
      success: true,
      config,
      history,
      sheetHealth,
      eventStatuses: effectiveEventStatuses,
      defaults: DEFAULT_EVENTS
    }, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
        'Surrogate-Control': 'no-store'
      }
    });
  } catch (error) {
    console.error('Error loading events configuration:', error);
    return NextResponse.json({ 
      success: false, 
      error: error.message,
      config: { events: DEFAULT_EVENTS, version: 'v1.0.0' }
    }, { status: 500 });
  }
}

async function validateSaveAndSyncEvents(candidateEvents, description, author, actionType, existingEvents = []) {
  const existingById = new Map((existingEvents || []).map(item => [item.id, item]));
  const validation = reconcileAndValidateEvents(candidateEvents, {
    autoResolveTransitions: true,
    nowIso: new Date().toISOString()
  });
  if (!validation.valid) {
    return {
      ok: false,
      response: NextResponse.json({
        success: false,
        error: validation.errors[0],
        errors: validation.errors,
        warnings: validation.warnings
      }, { status: 400 })
    };
  }

  const reconciledEvents = validation.events;
  const fullDescription = validation.adjustments.length > 0
    ? `${description} (${validation.adjustments.join(' ')})`
    : description;

  const result = await saveEventsConfig(reconciledEvents, fullDescription, author, actionType);

  // Sync Closed / Reopened edition state bidirectionally with Health Audit eventStatuses
  // Only query/mutate Health Audit settings when an edition's ended state actually changed
  try {
    const endedTransitions = reconciledEvents.filter(ev => {
      const prev = existingById.get(ev.id);
      const shouldBeEnded = Boolean(ev.isClosed && !ev.nextLaunchDate);
      const wasEnded = Boolean(prev?.isClosed && !prev?.nextLaunchDate);
      return shouldBeEnded !== wasEnded;
    });
    if (endedTransitions.length > 0) {
      const dimModule = await import('../../../../lib/dimensionMonitoring.mjs');
      if (typeof dimModule?.saveEventActivityStatus === 'function') {
        const currentDim = typeof dimModule.getDimensionSettings === 'function'
          ? await dimModule.getDimensionSettings().catch(() => ({}))
          : {};
        for (const ev of endedTransitions) {
          const shouldBeEnded = Boolean(ev.isClosed && !ev.nextLaunchDate);
          for (const healthId of getHealthEventIdsForConfigId(ev.id)) {
            const existingAuditStatus = currentDim?.eventStatuses?.[healthId]?.status;
            if (shouldBeEnded && existingAuditStatus !== 'ended') {
              await dimModule.saveEventActivityStatus({
                eventId: healthId,
                status: 'ended',
                lastDataDate: ev.launchDate || null,
                eventRows: 0,
                sourceObservations: [],
                author
              });
            } else if (!shouldBeEnded && existingAuditStatus === 'ended') {
              await dimModule.saveEventActivityStatus({
                eventId: healthId,
                status: 'active',
                author
              });
            }
          }
        }
      }
    }
  } catch (syncError) {
    console.warn('[EVENTS] Could not sync closed state to Health Audit:', syncError?.message || syncError);
  }

  return {
    ok: true,
    response: NextResponse.json({
      success: true,
      ...result,
      adjustments: validation.adjustments,
      warnings: validation.warnings
    })
  };
}

async function updateEvents(req) {
  try {
    const body = await req.json();
    const { action = 'save', author = 'Admin' } = body;

    if (action === 'refresh-sheet') {
      const { eventId, kind = 'Actuals' } = body;
      const config = await getEventsConfig();
      const event = config.events.find(candidate => candidate.id === eventId);
      if (!event) {
        return NextResponse.json({ success: false, error: `Event ${eventId} not found` }, { status: 404 });
      }
      if (kind !== 'Actuals' && kind !== 'Planned') {
        return NextResponse.json({ success: false, error: 'Sheet kind must be Actuals or Planned' }, { status: 400 });
      }
      const gid = kind === 'Planned' ? event.plannedGid : (event.gid || '');
      if (kind === 'Planned' && !gid) {
        return NextResponse.json({ success: false, error: `${event.name} has no planned sheet configured` }, { status: 400 });
      }
      const sheetUrl = process.env.COMBINED_COUNTRY_CSV_URL;
      if (!sheetUrl) {
        return NextResponse.json({ success: false, error: 'COMBINED_COUNTRY_CSV_URL is not configured' }, { status: 500 });
      }

      const sheetRequestUrl = new URL(
        `/api/sheets?type=combined${gid ? `&gid=${encodeURIComponent(gid)}` : ''}&refresh=true`,
        req.url
      );
      const response = await refreshSheet(new Request(sheetRequestUrl, { headers: req.headers }));
      const cacheKey = getSheetCacheKey(sheetUrl + (gid ? `&gid=${gid}` : ''));
      const health = await getSheetCacheHealth([cacheKey]);
      const cacheStatus = response.headers.get('X-Cache') || 'UNKNOWN';
      const refreshed = response.ok
        && cacheStatus !== 'MISS-EMPTY'
        && cacheStatus !== 'STALE-FALLBACK';

      return NextResponse.json({
        success: refreshed,
        refreshed,
        cacheStatus,
        error: refreshed ? null : health[cacheKey]?.lastError || 'Sheet refresh failed',
        sheetHealth: {
          eventId,
          eventName: event.name,
          sourceName: event.sourceName || event.name,
          kind,
          gid,
          cacheKey,
          ...(health[cacheKey] || {}),
          ...getEventDataStats(
            { eventName: event.name, sourceName: event.sourceName || event.name, kind },
            health[cacheKey] || {}
          )
        }
      }, { status: refreshed ? 200 : 502 });
    }

    if (action === 'save') {
      const { events, description = 'Updated events configuration' } = body;
      if (!Array.isArray(events)) {
        return NextResponse.json({ success: false, error: 'Events array is required' }, { status: 400 });
      }
      const existingConfig = await getEventsConfig();
      const existingById = new Map((existingConfig?.events || []).map(item => [item.id, item]));
      const nowIso = new Date().toISOString();

      const sanitizedEvents = events.map(ev => {
        const name = (ev.name || '').trim();
        const id = (ev.id || '').trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const sourceName = (ev.sourceName || '').trim() || name;
        const previous = existingById.get(id);
        const isClosed = Boolean(ev.isClosed);
        const datesLocked = isClosed ? (ev.datesLocked !== false) : false;

        // Enforce date immutability while an event edition is closed and locked
        const enforceLock = Boolean(previous?.isClosed && previous?.datesLocked !== false && isClosed && datesLocked);

        return {
          ...ev,
          name,
          id,
          sourceName,
          isClosed,
          datesLocked,
          closedAt: isClosed ? (ev.closedAt || previous?.closedAt || nowIso) : '',
          launchDate: enforceLock ? (previous.launchDate || '') : (ev.launchDate || ''),
          startDate: enforceLock ? (previous.startDate || '') : (ev.startDate || ''),
          endDate: enforceLock ? (previous.endDate || '') : (ev.endDate || ''),
          nextLaunchDate: (ev.nextLaunchDate || '').trim(),
          nextEditionStartDate: (ev.nextEditionStartDate || '').trim()
        };
      });

      const actionType = description.toLowerCase().includes('added') 
        ? 'ADD_EVENT' 
        : description.toLowerCase().includes('removed') 
        ? 'DELETE_EVENT' 
        : 'EDIT_EVENT';
      const outcome = await validateSaveAndSyncEvents(
        sanitizedEvents,
        description,
        author,
        actionType,
        existingConfig?.events || []
      );
      return outcome.response;
    }

    if (action === 'revert') {
      const { versionId } = body;
      if (!versionId) {
        return NextResponse.json({ success: false, error: 'Version ID is required for revert' }, { status: 400 });
      }
      const result = await revertToVersion(versionId, author);
      return NextResponse.json({ success: true, ...result });
    }

    if (action === 'reset') {
      const result = await resetToFactoryDefaults(author);
      return NextResponse.json({ success: true, ...result });
    }

    if (action === 'set-status') {
      const { eventId, status } = body; // 'active' | 'admin_only' | 'inactive'
      const current = await getEventsConfig();
      const updatedEvents = current.events.map(ev => {
        if (ev.id !== eventId) return ev;
        const enabled = status !== 'inactive';
        const visibility = status === 'admin_only' ? 'admin_only' : 'public';
        return { ...ev, status, visibility, enabled };
      });
      const label = status === 'admin_only' ? 'Admin Only (Testing)' : status === 'active' ? 'Active (Public)' : 'Inactive';
      const desc = `Changed status of event "${eventId}" to ${label}`;
      const outcome = await validateSaveAndSyncEvents(updatedEvents, desc, author, 'STATUS_CHANGE', current.events);
      return outcome.response;
    }

    if (action === 'toggle') {
      const { eventId, enabled } = body;
      const current = await getEventsConfig();
      const updatedEvents = current.events.map(ev => 
        ev.id === eventId ? { ...ev, enabled: Boolean(enabled) } : ev
      );
      const desc = `${enabled ? 'Enabled' : 'Disabled'} event "${eventId}"`;
      const outcome = await validateSaveAndSyncEvents(updatedEvents, desc, author, 'TOGGLE', current.events);
      return outcome.response;
    }

    if (action === 'update-dates') {
      const { eventId, startDate, endDate } = body;
      const current = await getEventsConfig();
      const targetEvent = current.events.find(ev => ev.id === eventId);
      if (targetEvent?.isClosed && targetEvent?.datesLocked !== false) {
        return NextResponse.json({
          success: false,
          error: `Dates for "${targetEvent.name}" are locked because the event edition is marked Closed. Open the full Event Editor to unlock or manage Next Edition dates.`
        }, { status: 400 });
      }
      const updatedEvents = current.events.map(ev => 
        ev.id === eventId ? { ...ev, startDate: startDate ?? ev.startDate, endDate: endDate ?? ev.endDate } : ev
      );
      const desc = `Updated date range for event "${eventId}": [${startDate || 'Start'} to ${endDate || 'End'}]`;
      const outcome = await validateSaveAndSyncEvents(updatedEvents, desc, author, 'DATE_RANGE', current.events);
      return outcome.response;
    }

    if (action === 'promote') {
      const { eventId } = body;
      const current = await getEventsConfig();
      const eventToPromote = current.events.find(ev => ev.id === eventId);
      if (!eventToPromote) {
        return NextResponse.json({ success: false, error: `Event ${eventId} not found` }, { status: 404 });
      }
      const updatedEvents = current.events.map(ev => 
        ev.id === eventId ? { ...ev, status: 'active', visibility: 'public', enabled: true } : ev
      );
      const desc = `Promoted event "${eventToPromote.name}" (${eventToPromote.portfolio}) from Admin Staging to Public Active`;
      const outcome = await validateSaveAndSyncEvents(updatedEvents, desc, author, 'PROMOTE_LIVE', current.events);
      return outcome.response;
    }

    if (action === 'validate-sheet') {
      const { gid } = body;
      const baseUrl = process.env.COMBINED_COUNTRY_CSV_URL;
      if (!baseUrl) {
        return NextResponse.json({ success: false, error: 'COMBINED_COUNTRY_CSV_URL not set in environment' }, { status: 500 });
      }
      try {
        const sheetUrl = new URL(
          `/api/sheets?type=combined${gid ? `&gid=${encodeURIComponent(gid)}` : ''}`,
          req.url
        );
        const sheetResponse = await refreshSheet(new Request(sheetUrl, { headers: req.headers }));
        if (!sheetResponse.ok) {
          return NextResponse.json({ 
            success: false, 
            valid: false, 
            error: `Sheet proxy responded with HTTP ${sheetResponse.status} (${sheetResponse.statusText})`
          });
        }
        const text = await sheetResponse.text();
        if (text.startsWith('<!DOCTYPE') || text.startsWith('<html') || text.startsWith('Loading...')) {
          return NextResponse.json({ 
            success: false, 
            valid: false, 
            error: 'Google Sheets returned an HTML login or loading page. Ensure sheet is published to web as CSV.' 
          });
        }
        const formulaError = text.trimStart().match(/^#(?:REF!|VALUE!|ERROR!)/);
        if (formulaError) {
          return NextResponse.json({
            success: false,
            valid: false,
            error: `Google Sheets returned a spreadsheet formula error (${formulaError[0]}).`
          });
        }

        if (!text.trim()) {
          return NextResponse.json({ success: false, valid: false, error: 'Sheet is empty (0 lines)' });
        }

        const rows = csvParse(text);
        const headers = rows.columns;
        const rowCount = rows.length;
        const lowerHeaders = headers.map(h => h.toLowerCase());

        const hasSpend = lowerHeaders.some(h => h.includes('spend') || h.includes('cost'));
        const hasDate = lowerHeaders.some(h => h.includes('date') || h.includes('day'));
        const hasImpressions = lowerHeaders.some(h => h.includes('impression'));
        const hasClicks = lowerHeaders.some(h => h.includes('click'));
        const hasEventName = lowerHeaders.some(h => h.includes('event name') || h === 'event' || h.includes('campaign'));

        // Sample some events from data lines if present
        const eventColIdx = headers.findIndex(h => /event name db|event name|event/i.test(h));
        const sampleEvents = new Set();
        if (eventColIdx !== -1) {
          for (const row of rows.slice(0, 99)) {
            const evVal = row[headers[eventColIdx]]?.trim();
            if (evVal) sampleEvents.add(evVal);
          }
        }

        return NextResponse.json({
          success: true,
          valid: true,
          rowCount,
          headers,
          hasSpend,
          hasDate,
          hasImpressions,
          hasClicks,
          hasEventName,
          sampleEvents: Array.from(sampleEvents).slice(0, 5)
        });
      } catch (err) {
        return NextResponse.json({ 
          success: false, 
          valid: false, 
          error: `Failed to connect to sheet: ${err.message}` 
        });
      }
    }

    if (action === 'import') {
      const { importedConfig } = body;
      if (!importedConfig || !Array.isArray(importedConfig.events)) {
        return NextResponse.json({ success: false, error: 'Invalid imported config structure' }, { status: 400 });
      }
      const current = await getEventsConfig();
      const outcome = await validateSaveAndSyncEvents(
        importedConfig.events,
        'Imported configuration from JSON file',
        author,
        'IMPORT',
        current.events
      );
      return outcome.response;
    }

    return NextResponse.json({ success: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    console.error('Error handling events configuration POST:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export const GET = withUsageScope(getEvents);
export const POST = withUsageScope(updateEvents);
