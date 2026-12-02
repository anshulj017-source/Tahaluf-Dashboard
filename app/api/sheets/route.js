import { NextResponse } from 'next/server';
import {
  getSheetCacheKey,
  getSheetSnapshot,
  recordSheetFailure,
  storeSheetSnapshot,
  summarizeSheetData
} from '../../../lib/sheetCache.mjs';
import { getEventsConfig } from '../../../lib/eventsConfig.js';
import { observeHealthSourceIssues } from '../../../lib/healthNotifications.mjs';
import { getHealthIssues } from '../../../lib/healthNotificationUtils.mjs';
import { observeApiRequest, observeApiUsage, withUsageScope, readMonitoringSettings } from '../../../lib/apiUsage.mjs';
import { summarizeDimensions, getDimensionSettings } from '../../../lib/dimensionMonitoring.mjs';
import { dimensionHealthForSource, applyHealthCheckSettings, eventHealthChecks } from '../../../lib/dimensionStandards.mjs';

// In-memory cache for sheets: Map<url, { data: string, timestamp: number }>
// TTL: 5 minutes fresh cache. If Google Sheets fails/times out, stale data is served as resilient fallback.
export const maxDuration = 60;
const sheetCache = new Map();
const pendingFetches = new Map(); // Map<string, Promise<{ text: string, status: number, headers: Record<string, string> }>>
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const sourceMapCache = { expiresAt: 0, byCacheKey: new Map() };
const getSpreadsheetFormulaError = (text) =>
  text.trimStart().match(/^#(?:REF!|VALUE!|ERROR!)/)?.[0] || null;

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
  return {
    eventDataStatus: source.kind !== 'Actuals'
      ? ((health.rowCount > 0 || health.hasCachedData) ? 'present' : 'missing')
      : !health.eventColumn
        ? 'unverified'
        : eventRows > 0 ? 'present' : 'missing',
    eventRows: source.kind !== 'Actuals' ? (eventRows > 0 ? eventRows : (health.rowCount || 0)) : eventRows
  };
}

async function getConfiguredSourcesByCacheKey() {
  if (sourceMapCache.expiresAt > Date.now()) return sourceMapCache.byCacheKey;
  const baseUrl = process.env.COMBINED_COUNTRY_CSV_URL;
  if (!baseUrl) return new Map();
  const config = await getEventsConfig();
  const byCacheKey = new Map();
  config.events.forEach(event => {
    const sources = [
      { eventId: event.id, eventName: event.name, sourceName: event.sourceName || event.name, kind: 'Actuals', gid: event.gid || '' },
      ...(event.plannedGid
        ? [{ eventId: event.id, eventName: event.name, sourceName: event.sourceName || event.name, kind: 'Planned', gid: event.plannedGid }]
        : [])
    ];
    sources.forEach(source => {
      const cacheKey = getSheetCacheKey(baseUrl + (source.gid ? `&gid=${source.gid}` : ''));
      byCacheKey.set(cacheKey, [...(byCacheKey.get(cacheKey) || []), source]);
    });
  });
  sourceMapCache.byCacheKey = byCacheKey;
  sourceMapCache.expiresAt = Date.now() + CACHE_TTL_MS;
  return byCacheKey;
}

async function reportHealthForSheet(cacheKey, health = {}) {
  try {
    const byCacheKey = await getConfiguredSourcesByCacheKey();
    const sources = byCacheKey.get(cacheKey) || [];
    const checkSettings = await getDimensionSettings();

    for (const source of sources) {
      const monitoredSource = applyHealthCheckSettings({ ...source, ...health, ...getEventDataStats(source, health), dimensionHealth: dimensionHealthForSource(source, health.dimensionValidation, checkSettings) }, checkSettings);
      const issues = getHealthIssues([monitoredSource], checkSettings);
      await observeHealthSourceIssues(`${source.eventId}:${source.kind}`, issues);
    }
  } catch (error) {
    console.error('[HEALTH ALERT] Could not process a sheet health update:', error);
  }
}

async function getSheet(request) {
  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type');
  const forceRefresh = searchParams.get('refresh') === 'true' || searchParams.get('force') === 'true';

  let url;
  if (type === 'combined') {
    const gid = searchParams.get('gid');
    url = process.env.COMBINED_COUNTRY_CSV_URL + (gid ? `&gid=${gid}` : '');
  } else if (type === 'adjust') {
    url = process.env.RAW_ADJUST_CSV_URL;
  } else if (type === 'creative') {
    url = process.env.CREATIVE_CSV_URL;
  } else if (type === 'planned') {
    url = process.env.PLANNED_DATA_CSV_URL;
  } else if (type === 'afc') {
    const gid = searchParams.get('gid');
    if (!gid) {
      return new NextResponse('Missing gid for afc sheet', { status: 400 });
    }
    url = `${process.env.AFC_SHEET_BASE_URL}&gid=${gid}`;
  } else {
    return new NextResponse('Invalid sheet type', { status: 400 });
  }

  if (!url) {
    return new NextResponse('Missing sheet URL configuration', { status: 500 });
  }

  const now = Date.now();
  const cacheKey = getSheetCacheKey(url);

  let effectiveTtl = CACHE_TTL_MS;
  try {
    if (typeof readMonitoringSettings === 'function') {
      const ms = await readMonitoringSettings();
      if (ms?.policy?.lowQuotaMode) {
        effectiveTtl = 15 * 60 * 1000; // 15-minute TTL during CPU Saver / Low-Quota mode
      }
    }
  } catch {}

  let cached = sheetCache.get(url);
  if (!cached) {
    try {
      const snapshot = await getSheetSnapshot(cacheKey);
      if (snapshot?.data) {
        cached = {
          data: snapshot.data,
          timestamp: Date.parse(snapshot.fetchedAt) || 0
        };
        sheetCache.set(url, cached);
      }
    } catch (error) {
      console.error(`[SHEET CACHE] Could not load persisted snapshot for ${type}/${searchParams.get('gid') || 'default'}:`, error);
    }
  }

  const hasUsableCachedData = Boolean(
    cached &&
    cached.data &&
    cached.data.trim().length > 50 &&
    !cached.data.startsWith('Loading...') &&
    !cached.data.startsWith('<!DOCTYPE') &&
    !cached.data.startsWith('<html') &&
    !getSpreadsheetFormulaError(cached.data)
  );

  // Return fresh cached data immediately if not forcing refresh
  if (!forceRefresh && hasUsableCachedData && (now - cached.timestamp < effectiveTtl)) {
    return new NextResponse(cached.data, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv',
        'Cache-Control': effectiveTtl > CACHE_TTL_MS ? 'public, max-age=900, stale-while-revalidate=1800' : 'public, max-age=300, stale-while-revalidate=600',
        'CDN-Cache-Control': effectiveTtl > CACHE_TTL_MS ? 'public, s-maxage=900, stale-while-revalidate=1800' : 'public, s-maxage=600, stale-while-revalidate=1200',
        'Vercel-CDN-Cache-Control': effectiveTtl > CACHE_TTL_MS ? 'public, s-maxage=900, stale-while-revalidate=1800' : 'public, s-maxage=600, stale-while-revalidate=1200',
        'X-Cache': 'HIT'
      },
    });
  }

  // Coalesce onto an in-flight request for the exact same URL to dedupe concurrent upstream fetches
  if (!forceRefresh && !hasUsableCachedData && pendingFetches.has(url)) {
    try {
      const coalesced = await pendingFetches.get(url);
      if (coalesced && typeof coalesced.status === 'number') {
        return new NextResponse(coalesced.text, {
          status: coalesced.status,
          headers: {
            ...coalesced.headers,
            'X-Cache': 'HIT-COALESCED'
          }
        });
      }
    } catch (e) {
      // If the coalesced in-flight fetch failed, proceed with our own attempt
    }
  }

  const serveFallbackOrEmpty = async (reason) => {
    try {
      const health = await recordSheetFailure(cacheKey, reason);
      await reportHealthForSheet(cacheKey, health);
    } catch (error) {
      console.error('[SHEET CACHE] Could not record sheet failure:', error);
    }
    if (cached && cached.data && !cached.data.startsWith('Loading...') && !cached.data.startsWith('<!DOCTYPE') && !cached.data.startsWith('<html') && !getSpreadsheetFormulaError(cached.data)) {
      console.warn(`[CACHE RESILIENCE] ${reason} for ${url}. Serving stale cached data as fallback.`);
      return {
        text: cached.data,
        status: 200,
        headers: {
          'Content-Type': 'text/csv',
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
          'CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
          'Vercel-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
          'X-Cache': 'STALE-FALLBACK'
        }
      };
    }
    console.warn(`[CACHE RESILIENCE] ${reason} for ${url}. No cache available, returning empty response.`);
    return {
      text: '',
      status: 200,
      headers: { 
        'Content-Type': 'text/csv',
        'X-Cache': 'MISS-EMPTY'
      }
    };
  };

  const executeFetch = async () => {
    try {
      await observeApiRequest();
      await observeApiUsage('sheets');
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000); // 20s timeout covering headers + body stream
      let response;
      let text = '';
      try {
        response = await fetch(url, { 
          cache: 'no-store', 
          redirect: 'follow',
          signal: controller.signal 
        });

        if (!response.ok) {
          return await serveFallbackOrEmpty(`Google Sheets returned HTTP status ${response.status}`);
        }
        
        text = await response.text();
      } finally {
        clearTimeout(timeoutId);
      }

      if (text.startsWith('<!DOCTYPE') || text.startsWith('<html')) {
        return await serveFallbackOrEmpty('Google Sheets returned HTML instead of CSV');
      }

      const formulaError = getSpreadsheetFormulaError(text);
      if (text.startsWith('Loading...') || formulaError) {
        const retryReason = formulaError
          ? `Google Sheets returned ${formulaError}`
          : 'Google Sheets returned Loading...';
        console.log(`${retryReason}. Retrying for ${url}`);
        await new Promise(r => setTimeout(r, 1000));
        await observeApiUsage('sheets');
        const retryController = new AbortController();
        const retryTimeout = setTimeout(() => retryController.abort(), 10000);
        try {
          response = await fetch(url, { 
            cache: 'no-store', 
            redirect: 'follow',
            signal: retryController.signal 
          });

          if (response.ok) {
            text = await response.text();
          }
        } finally {
          clearTimeout(retryTimeout);
        }
        const retryFormulaError = getSpreadsheetFormulaError(text);
        if (!response.ok || text.startsWith('<!DOCTYPE') || text.startsWith('<html') || text.startsWith('Loading...') || retryFormulaError) {
          const retryFailure = retryFormulaError
            ? `Google Sheets retry returned spreadsheet formula error (${retryFormulaError})`
            : 'Google Sheets retry failed or returned invalid response';
          return await serveFallbackOrEmpty(retryFailure);
        }
      }

      let dataSummary;
      try {
        const checkSettings = await getDimensionSettings();
        const sources = (await getConfiguredSourcesByCacheKey()).get(cacheKey) || [];
        const defaultEventName = sources[0]?.eventName || sources[0]?.name || '';
        let skipDimensionCheck = false;
        try {
          if (typeof readMonitoringSettings === 'function') {
            const monitoringSettings = await readMonitoringSettings();
            skipDimensionCheck = monitoringSettings.policy?.pauseDimensionValidation === true ||
              (monitoringSettings.policy?.lowQuotaMode === true && monitoringSettings.policy?.pauseDimensionValidation !== false);
          }
        } catch {}

        dataSummary = summarizeSheetData(text, {
          metricChecksEnabled: checkSettings.metricChecksEnabled !== false && sources.some(source => eventHealthChecks(source.eventId, checkSettings).metricChecksEnabled),
          activityChecksEnabled: checkSettings.activityChecksEnabled !== false && sources.some(source => eventHealthChecks(source.eventId, checkSettings).activityChecksEnabled),
          defaultEventName
        });
        if (!skipDimensionCheck && sources.some(source => source.kind === 'Actuals' && eventHealthChecks(source.eventId, checkSettings).dimensionChecksEnabled)) {
          dataSummary.dimensionValidation = await summarizeDimensions(text);
        }
      } catch (error) {
        return await serveFallbackOrEmpty(`Google Sheets returned invalid CSV: ${error.message}`);
      }
      if (text.trim().length <= 50 || dataSummary.rowCount === 0) {
        return await serveFallbackOrEmpty('Google Sheets returned an empty or incomplete CSV response');
      }

      let health;
      try {
        health = await storeSheetSnapshot(cacheKey, text, dataSummary);
        sheetCache.set(url, { data: text, timestamp: Date.now() });
      } catch (error) {
        console.warn('[SHEET CACHE] Could not persist sheet to Firestore (using in-memory cache):', error?.message || error);
        sheetCache.set(url, { data: text, timestamp: Date.now() });
        try {
          health = await recordSheetFailure(cacheKey, `Cache storage failed: ${error.message || error}`, 'storage-error');
          await reportHealthForSheet(cacheKey, health);
        } catch (statusError) {
          console.error('[SHEET CACHE] Could not record cache storage failure:', statusError);
        }
        return {
          text,
          status: 200,
          headers: {
            'Content-Type': 'text/csv',
            'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
            'CDN-Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1200',
            'Vercel-CDN-Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1200',
            'X-Cache': 'MISS-PERSISTENCE-ERROR'
          }
        };
      }

      await reportHealthForSheet(cacheKey, health);
      return {
        text,
        status: 200,
        headers: {
          'Content-Type': 'text/csv',
          'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
          'CDN-Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1200',
          'Vercel-CDN-Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1200',
          'X-Cache': health?.state === 'storage-error' ? 'MISS-PERSISTENCE-ERROR' : 'MISS'
        }
      };
    } catch (error) {
      return await serveFallbackOrEmpty(`Error fetching sheet: ${error.message || error}`);
    }
  };

  // Stale-While-Revalidate: when stale cached CSV exists and user did not explicitly force refresh,
  // serve cached CSV immediately (<50ms/warm Firestore) and refresh in the background so large sheets never hang startup.
  if (!forceRefresh && hasUsableCachedData) {
    if (!pendingFetches.has(url)) {
      const bgPromise = executeFetch().catch(() => null).finally(() => pendingFetches.delete(url));
      pendingFetches.set(url, bgPromise);
    }
    return new NextResponse(cached.data, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv',
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=600',
        'CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=1200',
        'Vercel-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=1200',
        'X-Cache': 'STALE-REVALIDATING'
      }
    });
  }

  const inFlightPromise = executeFetch();
  pendingFetches.set(url, inFlightPromise);
  try {
    const res = await inFlightPromise;
    return new NextResponse(res.text, {
      status: res.status,
      headers: res.headers
    });
  } finally {
    pendingFetches.delete(url);
  }
}

export const GET = withUsageScope(getSheet);
