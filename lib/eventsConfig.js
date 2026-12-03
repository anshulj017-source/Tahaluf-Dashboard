import fs from 'fs';
import path from 'path';
import { getFirebaseAdmin } from './firebaseAdmin.js';
import { getCollectionName } from './firestoreCollections.mjs';

export const KNOWN_TAHALUF_EVENT_IDS = new Set([
  'gsts-26',
  'saif-26',
  'kog-26',
  'black-hat',
  'smlc-26',
  'idws-26',
  'bio-cphi-main',
  'cphi-li',
  'leap-east-26'
]);

export function sanitizeEvents(events) {
  if (!Array.isArray(events) || events.length === 0) {
    return DEFAULT_EVENTS;
  }
  const validEvents = events.filter(e => {
    if (!e || typeof e !== 'object' || !e.id) return false;
    const isKnownId = KNOWN_TAHALUF_EVENT_IDS.has(e.id);
    const isTahalufPortfolio = ['P1', 'P2', 'P3'].includes(e.portfolio);
    const isForeign = String(e.id || '').toLowerCase().includes('stc') ||
                      String(e.name || '').toLowerCase().includes('stc') ||
                      String(e.sourceName || '').toLowerCase().includes('stc');
    return (isKnownId || isTahalufPortfolio) && !isForeign;
  });

  if (validEvents.length === 0) {
    console.warn('[EVENTS CONFIG] No valid Tahaluf events found in config, safely falling back to factory defaults');
    return DEFAULT_EVENTS;
  }
  return validEvents;
}

const CONFIG_DIR = path.join(process.cwd(), 'config');
const CONFIG_FILE = path.join(CONFIG_DIR, 'eventsConfig.json');
const HISTORY_FILE = path.join(CONFIG_DIR, 'eventsHistory.json');

// Factory default events configuration matching the live Tahaluf Dashboard
export const DEFAULT_EVENTS = [
  {
    id: 'gsts-26',
    name: 'GSTS 26',
    sourceName: 'GSTS',
    portfolio: 'P1',
    business: 'B2B',
    enabled: true,
    status: 'active', // 'active' (public) | 'admin_only' (testing) | 'inactive'
    visibility: 'public', // 'public' | 'admin_only'
    sheetType: 'combined',
    gid: '120681662',
    plannedGid: '2019892532',
    plannedType: 'standard',
    launchDate: '2026-12-18',
    startDate: '',
    endDate: '',
    dateFilterMode: 'none',
    eventType: 'Exhibition',
    description: 'Global Smart Transport Summit 2026',
    channelFilters: { meta: true, google: true, linkedin: true, tiktok: true, x: true }
  },
  {
    id: 'saif-26',
    name: 'SAIF 26',
    sourceName: 'SAIF 26',
    portfolio: 'P1',
    business: 'B2B',
    enabled: true,
    status: 'active',
    visibility: 'public',
    sheetType: 'combined',
    gid: '1196409184',
    plannedGid: '570639072',
    plannedType: 'standard',
    launchDate: '2026-11-24',
    startDate: '',
    endDate: '',
    dateFilterMode: 'none',
    eventType: 'Conference',
    description: 'Saudi Artificial Intelligence Forum 2026',
    channelFilters: { meta: true, google: true, linkedin: true, tiktok: true, x: true }
  },
  {
    id: 'kog-26',
    name: 'KoG 26',
    sourceName: 'KoG 26',
    portfolio: 'P1',
    business: 'derive',
    enabled: true,
    status: 'active',
    visibility: 'public',
    sheetType: 'combined',
    gid: '1486784585',
    plannedGid: '1766297835',
    plannedType: 'standard',
    launchDate: '2026-12-01',
    startDate: '',
    endDate: '',
    dateFilterMode: 'none',
    eventType: 'Exhibition',
    description: 'Kingdom of Gaming 2026',
    channelFilters: { meta: true, google: true, linkedin: true, tiktok: true, x: true }
  },
  {
    id: 'black-hat',
    name: 'Black Hat',
    sourceName: 'BLACK HAT',
    portfolio: 'P1',
    business: 'B2B',
    enabled: true,
    status: 'active',
    visibility: 'public',
    sheetType: 'combined',
    gid: '659941332',
    plannedGid: '277310277',
    plannedType: 'blackhat-text',
    launchDate: '2026-12-01',
    startDate: '',
    endDate: '',
    dateFilterMode: 'none',
    eventType: 'Exhibition',
    description: 'Black Hat MEA 2026',
    channelFilters: { meta: true, google: true, linkedin: true, tiktok: true, x: true }
  },
  {
    id: 'smlc-26',
    name: 'SMLC 26',
    sourceName: 'SMLC 26',
    portfolio: 'P3',
    business: 'B2B',
    enabled: true,
    status: 'active',
    visibility: 'public',
    sheetType: 'combined',
    gid: '1526538255',
    plannedGid: '', // Pending from client
    plannedType: 'standard',
    launchDate: '2026-10-21',
    startDate: '',
    endDate: '',
    dateFilterMode: 'none',
    eventType: 'Exhibition',
    description: 'Saudi Maritime Logistics Congress 2026',
    channelFilters: { meta: true, google: true, linkedin: true, tiktok: true, x: true }
  },
  {
    id: 'idws-26',
    name: 'IDWS 26',
    sourceName: 'IDWS 26',
    portfolio: 'P3',
    business: 'B2B',
    enabled: true,
    status: 'active',
    visibility: 'public',
    sheetType: 'combined',
    gid: '1121987876',
    plannedGid: '',
    plannedType: 'standard',
    launchDate: '2026-12-14',
    startDate: '2026-06-01',
    endDate: '',
    dateFilterMode: 'min-date',
    eventType: 'Exhibition',
    description: 'International Digital Workplace Summit 2026 (Active from June 2026)',
    channelFilters: { meta: true, google: true, linkedin: true, tiktok: true, x: true }
  },
  {
    id: 'bio-cphi-main',
    name: 'BIO 26 & CPHI 26',
    sourceName: 'BIO / CPHI',
    portfolio: 'P3',
    business: 'B2B',
    enabled: true,
    status: 'active',
    visibility: 'public',
    sheetType: 'combined',
    gid: '1728688512',
    plannedGid: '',
    plannedType: 'standard',
    launchDate: '2026-12-14',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    dateFilterMode: 'year-2026',
    eventType: 'Both',
    description: 'BIO 26 & CPHI 26 Main Campaigns (Meta, Google Ads, LinkedIn)',
    channelFilters: { meta: true, google: true, linkedin: true, tiktok: true, x: true }
  },
  {
    id: 'cphi-li',
    name: 'CPHI 26 (LinkedIn)',
    sourceName: 'CPHI 26',
    portfolio: 'P3',
    business: 'B2B',
    enabled: true,
    status: 'active',
    visibility: 'public',
    sheetType: 'combined',
    gid: '208497314',
    plannedGid: '',
    plannedType: 'standard',
    launchDate: '2026-12-14',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    dateFilterMode: 'year-2026',
    eventType: 'Exhibition',
    description: 'CPHI 26 Dedicated LinkedIn Performance Sheet',
    channelFilters: { meta: false, google: false, linkedin: true, tiktok: false, x: false }
  },
  {
    id: 'leap-east-26',
    name: 'Leap East 26',
    sourceName: 'Leap East 26',
    portfolio: 'P1',
    business: 'B2B',
    enabled: true,
    status: 'admin_only',
    visibility: 'admin_only',
    sheetType: 'combined',
    gid: '1617019591',
    plannedGid: '',
    plannedType: 'standard',
    launchDate: '2026-07-01',
    startDate: '',
    endDate: '',
    dateFilterMode: 'none',
    isClosed: true,
    datesLocked: true,
    nextLaunchDate: '',
    nextEditionStartDate: '',
    eventType: 'Both',
    description: '',
    channelFilters: { meta: true, google: true, linkedin: true, tiktok: true, x: true }
  }
];

function ensureConfigDir() {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

let memoryCache = {
  config: null,
  history: null,
  lastRead: 0
};
const CACHE_TTL_MS = 60 * 1000; // 60s memory cache

export function invalidateEventsCache() {
  memoryCache = { config: null, history: null, lastRead: 0 };
}

export function hasFirebaseAdminCredentials() {
  return Boolean(
    (process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) &&
    process.env.FIREBASE_CLIENT_EMAIL &&
    process.env.FIREBASE_PRIVATE_KEY
  );
}

function isFirestoreQuotaBreakerTripped() {
  const until = globalThis[Symbol.for('tahaluf.firestoreQuotaBreaker')] || 0;
  return Date.now() < until;
}

function tripFirestoreQuotaBreaker(durationMs = 5 * 60 * 1000) {
  globalThis[Symbol.for('tahaluf.firestoreQuotaBreaker')] = Date.now() + durationMs;
}

function isFirestoreConfigured() {
  if (isFirestoreQuotaBreakerTripped()) return false;
  if (process.env.VERCEL === '1') return true;
  if (process.env.NODE_ENV === 'test') return false;
  return hasFirebaseAdminCredentials();
}

function isVercelRuntime() {
  return isFirestoreConfigured();
}

function createInitialConfig() {
  return {
    version: 'v1.0.0',
    lastUpdated: new Date().toISOString(),
    updatedBy: 'System Default',
    events: DEFAULT_EVENTS
  };
}

function createInitialHistory(initialConfig) {
  return [{
    versionId: initialConfig.version,
    timestamp: initialConfig.lastUpdated,
    author: 'System Default',
    action: 'INIT',
    description: 'Initial factory configuration with all 8 Tahaluf events',
    eventsCount: DEFAULT_EVENTS.length,
    snapshot: initialConfig
  }];
}

function readBundledState() {
  let config;
  let history;
  try {
    config = fs.existsSync(CONFIG_FILE)
      ? JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'))
      : createInitialConfig();
  } catch (error) {
    console.error('Error reading bundled eventsConfig.json:', error);
    config = createInitialConfig();
  }
  try {
    history = fs.existsSync(HISTORY_FILE)
      ? JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf-8'))
      : createInitialHistory(config);
  } catch (error) {
    console.error('Error reading bundled eventsHistory.json:', error);
    history = createInitialHistory(config);
  }
  return { config, history };
}

function readFileState() {
  ensureConfigDir();
  if (!fs.existsSync(CONFIG_FILE)) {
    const state = readBundledState();
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(state.config, null, 2), 'utf-8');
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(state.history, null, 2), 'utf-8');
    return state;
  }
  return readBundledState();
}

function cacheState(state) {
  memoryCache = {
    config: state.config,
    history: state.history,
    lastRead: Date.now()
  };
  return state;
}

function parseEventVersionTuple(versionStr) {
  const cleaned = String(versionStr || '').trim().replace(/^v/i, '');
  if (!cleaned) return [0, 0, 0];
  return cleaned.split('.').map(part => parseInt(part, 10) || 0);
}

function compareEventVersions(a, b) {
  const va = parseEventVersionTuple(a);
  const vb = parseEventVersionTuple(b);
  const len = Math.max(va.length, vb.length);
  for (let i = 0; i < len; i++) {
    const diff = (va[i] || 0) - (vb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function isBundledEventsStateNewer(bundledState, remoteState) {
  const bundledCfg = bundledState?.config;
  const remoteCfg = remoteState?.config;
  if (!bundledCfg || !Array.isArray(bundledCfg.events) || bundledCfg.events.length === 0) return false;
  if (!remoteCfg || !Array.isArray(remoteCfg.events)) return true;

  const verDiff = compareEventVersions(bundledCfg.version, remoteCfg.version);
  if (verDiff !== 0) return verDiff > 0;

  const bundledTs = Date.parse(bundledCfg.lastUpdated || '') || 0;
  const remoteTs = Date.parse(remoteCfg.lastUpdated || '') || 0;
  return bundledTs > remoteTs;
}

function normalizeEventsState(state) {
  if (!state) return state;
  const copy = structuredClone(state);
  if (copy?.config?.events) {
    copy.config.events = sanitizeEvents(copy.config.events);
  }
  return copy;
}

async function getFirestoreState() {
  const { adminDb } = getFirebaseAdmin();
  const docRef = adminDb.collection(getCollectionName('appConfig')).doc('events');
  const bundledState = readBundledState();
  const snapshot = await Promise.race([
    docRef.get(),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore timeout')), 3500))
  ]);
  if (snapshot.exists) {
    const remoteData = normalizeEventsState(snapshot.data());
    if (isBundledEventsStateNewer(bundledState, remoteData)) {
      const normalizedBundled = normalizeEventsState(bundledState);
      docRef.set(normalizedBundled).catch(() => {});
      return cacheState(normalizedBundled);
    }
    return cacheState(remoteData);
  }

  const initialState = normalizeEventsState(bundledState);
  try {
    await docRef.create(initialState);
    return cacheState(initialState);
  } catch (error) {
    if (error.code !== 6 && error.code !== 'already-exists') throw error;
    const existingSnapshot = await Promise.race([
      docRef.get(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore timeout')), 3500))
    ]);
    if (!existingSnapshot.exists) throw error;
    const remoteData = normalizeEventsState(existingSnapshot.data());
    if (isBundledEventsStateNewer(bundledState, remoteData)) {
      const normalizedBundled = normalizeEventsState(bundledState);
      docRef.set(normalizedBundled).catch(() => {});
      return cacheState(normalizedBundled);
    }
    return cacheState(remoteData);
  }
}

async function getEventsState() {
  if (memoryCache.config && Date.now() - memoryCache.lastRead < CACHE_TTL_MS) {
    return { config: memoryCache.config, history: memoryCache.history || [] };
  }
  if (isFirestoreConfigured()) {
    try {
      const state = await getFirestoreState();
      try {
        if (state?.config) {
          ensureConfigDir();
          fs.writeFileSync(CONFIG_FILE, JSON.stringify(state.config, null, 2), 'utf-8');
        }
      } catch {}
      return state;
    } catch (error) {
      if (error?.code === 8 || (error?.message && (error.message.includes('Quota exceeded') || error.message.includes('RESOURCE_EXHAUSTED')))) {
        tripFirestoreQuotaBreaker();
      }
      console.warn('[EVENTS CONFIG] Firestore unavailable (quota/network), using bundled state:', error?.message || error);
      return cacheState(readBundledState());
    }
  }
  return cacheState(readFileState());
}

export async function getEventsConfig() {
  return (await getEventsState()).config;
}

export async function getEventsHistory() {
  return (await getEventsState()).history;
}

function createUpdatedState(currentState, newEvents, description, author, actionType) {
  const { config: currentConfig, history } = currentState;
  // Generate next version (e.g. v1.0.1)
  const currentVer = currentConfig.version || 'v1.0.0';
  const parts = currentVer.replace('v', '').split('.').map(n => parseInt(n, 10) || 0);
  const nextVer = `v${parts[0]}.${parts[1]}.${(parts[2] || 0) + 1}`;

  const updatedConfig = {
    version: nextVer,
    lastUpdated: new Date().toISOString(),
    updatedBy: author,
    events: newEvents
  };

  // Append to history (keep up to 50 snapshots)
  const newHistoryEntry = {
    versionId: nextVer,
    timestamp: new Date().toISOString(),
    author,
    action: actionType,
    description,
    eventsCount: newEvents.length,
    snapshot: updatedConfig
  };

  const updatedHistory = [newHistoryEntry, ...history].slice(0, 20);
  return { config: updatedConfig, history: updatedHistory };
}

function isFirestoreRetryableFallbackError(err) {
  const code = err?.code;
  const msg = String(err?.message || err?.details || '');
  return (
    code === 8 ||
    code === 4 ||
    code === 14 ||
    msg.includes('Quota exceeded') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Firestore timeout') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('UNAVAILABLE')
  );
}

async function updateEventsState(update) {
  let updatedState;
  if (isFirestoreConfigured()) {
    const { adminDb } = getFirebaseAdmin();
    const docRef = adminDb.collection(getCollectionName('appConfig')).doc('events');
    try {
      const bundledState = readBundledState();
      const txPromise = adminDb.runTransaction(async transaction => {
        const snapshot = await transaction.get(docRef);
        const remoteState = snapshot.exists ? normalizeEventsState(snapshot.data()) : null;
        const currentState = !remoteState || isBundledEventsStateNewer(bundledState, remoteState)
          ? normalizeEventsState(bundledState)
          : remoteState;
        const nextState = update(currentState);
        transaction.set(docRef, nextState);
        return nextState;
      });
      let timerId = null;
      const timerFn = typeof setTimeout === 'function' ? setTimeout : globalThis?.setTimeout;
      updatedState = typeof timerFn === 'function'
        ? await Promise.race([
            txPromise.finally(() => {
              if (timerId && typeof clearTimeout === 'function') clearTimeout(timerId);
            }),
            new Promise((_, reject) => {
              timerId = timerFn(() => reject(new Error('Firestore timeout')), 4500);
            })
          ])
        : await txPromise;
    } catch (err) {
      if (isFirestoreRetryableFallbackError(err)) {
        tripFirestoreQuotaBreaker();
        console.warn('[EVENTS CONFIG] Firestore unavailable/timeout during updateEventsState, using fallback state:', err?.message || err);
        const currentState = memoryCache.config
          ? { config: memoryCache.config, history: memoryCache.history || [] }
          : readFileState();
        updatedState = update(currentState);
      } else {
        throw err;
      }
    }
    try {
      ensureConfigDir();
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(updatedState.config, null, 2), 'utf-8');
      fs.writeFileSync(HISTORY_FILE, JSON.stringify(updatedState.history, null, 2), 'utf-8');
    } catch {}
  } else {
    const currentState = readFileState();
    updatedState = update(currentState);
    ensureConfigDir();
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(updatedState.config, null, 2), 'utf-8');
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(updatedState.history, null, 2), 'utf-8');
  }

  cacheState(updatedState);
  return updatedState;
}

export async function saveEventsConfig(newEvents, description = 'Updated events configuration', author = 'Admin', actionType = 'UPDATE') {
  const sanitized = sanitizeEvents(newEvents);
  return updateEventsState(currentState =>
    createUpdatedState(currentState, sanitized, description, author, actionType)
  );
}

export async function revertToVersion(versionId, author = 'Admin') {
  return updateEventsState(currentState => {
    const { history, config: currentConfig } = currentState;
    const targetEntry = history.find(h => h.versionId === versionId);

    if (!targetEntry || !targetEntry.snapshot) {
      throw new Error(`Version ${versionId} not found in history`);
    }

    // Create new rollback version
    const parts = (currentConfig.version || 'v1.0.0').replace('v', '').split('.').map(n => parseInt(n, 10) || 0);
    const nextVer = `v${parts[0]}.${parts[1]}.${(parts[2] || 0) + 1}`;

    const restoredConfig = {
      ...targetEntry.snapshot,
      version: nextVer,
      lastUpdated: new Date().toISOString(),
      updatedBy: author,
      revertedFrom: versionId
    };

    const rollbackEntry = {
      versionId: nextVer,
      timestamp: new Date().toISOString(),
      author,
      action: 'REVERT',
      description: `Reverted to version ${versionId} ("${targetEntry.description}")`,
      eventsCount: restoredConfig.events.length,
      snapshot: restoredConfig
    };

    const updatedHistory = [rollbackEntry, ...history].slice(0, 50);
    return { config: restoredConfig, history: updatedHistory };
  });
}

export async function resetToFactoryDefaults(author = 'Admin') {
  return saveEventsConfig(DEFAULT_EVENTS, 'Reset all events configuration to factory defaults', author, 'RESET');
}
