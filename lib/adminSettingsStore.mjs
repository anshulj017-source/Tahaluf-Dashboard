import fs from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { getCollectionName } from './firestoreCollections.mjs';

const queues = globalThis[Symbol.for('tahaluf.settingsQueues')] ||= new Map();
const allowedKeys = new Set(['dashboardFeatures', 'apiUsage', 'apiBudgets', 'quotaAlerts', 'dimensionStandards', 'userAccessConfig']);
const cachedKeys = new Set(['dashboardFeatures', 'apiBudgets', 'dimensionStandards', 'userAccessConfig']);
const readCache = globalThis[Symbol.for('tahaluf.settingsReadCache')] ||= new Map();
const READ_CACHE_TTL_MS = 60_000;

function configPath(key) {
  if (!allowedKeys.has(key)) throw new Error('Unknown settings key');
  return path.join(process.cwd(), 'config', `${key}.json`);
}

function hasFirebaseAdminCredentials() {
  return Boolean(
    (process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) &&
    process.env.FIREBASE_CLIENT_EMAIL &&
    process.env.FIREBASE_PRIVATE_KEY
  );
}

export function tripFirestoreQuotaBreaker(durationMs = 5 * 60 * 1000) {
  globalThis[Symbol.for('tahaluf.firestoreQuotaBreaker')] = Date.now() + durationMs;
}

export function isFirestoreQuotaBreakerTripped() {
  const until = globalThis[Symbol.for('tahaluf.firestoreQuotaBreaker')] || 0;
  return Date.now() < until;
}

function isFirestoreConfigured() {
  if (isFirestoreQuotaBreakerTripped()) return false;
  if (process.env.VERCEL === '1') return true;
  if (process.env.NODE_ENV === 'test') return false;
  return hasFirebaseAdminCredentials();
}

function isLocalSettingNewerThanRemote(localData, remoteData) {
  if (!localData || typeof localData !== 'object') return false;
  if (!remoteData || typeof remoteData !== 'object') return true;
  const localRev = Number(localData.revision) || 0;
  const remoteRev = Number(remoteData.revision) || 0;
  if (localRev !== remoteRev && (localRev > 0 || remoteRev > 0)) {
    return localRev > remoteRev;
  }
  const localTs = Date.parse(localData.updatedAt || '') || 0;
  const remoteTs = Date.parse(remoteData.updatedAt || '') || 0;
  return localTs > remoteTs && localTs > 0;
}

export async function readAdminSetting(key, defaults) {
  const file = configPath(key);
  if (isFirestoreConfigured()) {
    const load = async () => {
      let localBundled = null;
      if (cachedKeys.has(key)) {
        try {
          localBundled = JSON.parse(await fs.readFile(file, 'utf8'));
        } catch {}
      }
      try {
        const { getFirebaseAdmin } = await import('./firebaseAdmin.js');
        const db = getFirebaseAdmin().adminDb;
        const docRef = db.collection(getCollectionName('appConfig')).doc(key);
        const snapshot = await Promise.race([
          docRef.get(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore timeout')), 3500))
        ]);
        if (snapshot.exists) {
          const remoteData = snapshot.data();
          const useBundled = cachedKeys.has(key) && isLocalSettingNewerThanRemote(localBundled, remoteData);
          const data = useBundled ? localBundled : remoteData;
          const merged = {
            ...defaults,
            ...data,
            ...(defaults.modes || data.modes ? {
              modes: {
                ...(defaults.modes || {}),
                ...(data.modes || {})
              }
            } : {})
          };
          if (useBundled && typeof docRef.set === 'function') {
            docRef.set(merged).catch(() => {});
          }
          try {
            await fs.mkdir(path.dirname(file), { recursive: true });
            await fs.writeFile(file, JSON.stringify(merged, null, 2));
          } catch {}
          return merged;
        }
        if (localBundled) {
          const merged = {
            ...defaults,
            ...localBundled,
            ...(defaults.modes || localBundled.modes ? {
              modes: {
                ...(defaults.modes || {}),
                ...(localBundled.modes || {})
              }
            } : {})
          };
          if (typeof docRef.set === 'function') {
            docRef.set(merged).catch(() => {});
          }
          return merged;
        }
        return structuredClone(defaults);
      } catch (err) {
        const isQuota = err?.code === 8 || (err?.message && (err.message.includes('Quota exceeded') || err.message.includes('RESOURCE_EXHAUSTED')));
        const isTimeout = err?.message === 'Firestore timeout';
        if (isQuota) {
          tripFirestoreQuotaBreaker();
        }
        if (isQuota || isTimeout) {
          try {
            const content = await fs.readFile(file, 'utf8');
            const parsed = JSON.parse(content);
            return {
              ...defaults,
              ...parsed,
              ...(defaults.modes || parsed.modes ? {
                modes: {
                  ...(defaults.modes || {}),
                  ...(parsed.modes || {})
                }
              } : {})
            };
          } catch {
            return structuredClone(defaults);
          }
        }
        throw err;
      }
    };
    if (!cachedKeys.has(key)) return load();
    const cached = readCache.get(key);
    if (cached && (cached.expiresAt > Date.now() || cached.loading)) {
      return structuredClone(await cached.promise);
    }
    const entry = { loading: true, expiresAt: 0, promise: null };
    entry.promise = load().then(value => {
      entry.loading = false;
      entry.expiresAt = Date.now() + READ_CACHE_TTL_MS;
      return value;
    }).catch(error => {
      if (readCache.get(key) === entry) readCache.delete(key);
      throw error;
    });
    readCache.set(key, entry);
    return structuredClone(await entry.promise);
  }
  try {
    const content = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(content);
    return {
      ...defaults,
      ...parsed,
      ...(defaults.modes || parsed.modes ? {
        modes: {
          ...(defaults.modes || {}),
          ...(parsed.modes || {})
        }
      } : {})
    };
  } catch (error) {
    if (error.code === 'ENOENT') return structuredClone(defaults);
    throw error;
  }
}

export async function updateAdminSetting(key, defaults, update, { skipUnchanged = false } = {}) {
  const file = configPath(key);
  if (isFirestoreConfigured()) {
    const { getFirebaseAdmin } = await import('./firebaseAdmin.js');
    const { adminDb } = getFirebaseAdmin();
    const ref = adminDb.collection(getCollectionName('appConfig')).doc(key);
    readCache.delete(key);
    try {
      let localBundled = null;
      if (cachedKeys.has(key)) {
        try {
          localBundled = JSON.parse(await fs.readFile(file, 'utf8'));
        } catch {}
      }
      const txPromise = adminDb.runTransaction(async transaction => {
        const snapshot = await transaction.get(ref);
        const remote = snapshot.exists ? snapshot.data() : null;
        const current = !remote
          ? (localBundled || structuredClone(defaults))
          : (cachedKeys.has(key) && isLocalSettingNewerThanRemote(localBundled, remote) ? localBundled : remote);
        const updated = update(current);
        if (!skipUnchanged || !isDeepStrictEqual(current, updated)) transaction.set(ref, updated);
        return updated;
      });
      const timerFn = typeof setTimeout === 'function' ? setTimeout : globalThis?.setTimeout;
      let timerId = null;
      const next = typeof timerFn === 'function'
        ? await Promise.race([
            txPromise.finally(() => {
              if (timerId && typeof clearTimeout === 'function') clearTimeout(timerId);
            }),
            new Promise((_, reject) => {
              timerId = timerFn(() => reject(new Error('Firestore timeout')), 4500);
            })
          ])
        : await txPromise;
      try {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, JSON.stringify(next, null, 2));
      } catch {}
      return next;
    } catch (error) {
      const msg = String(error?.message || error?.details || '');
      const isFallbackErr =
        error?.code === 8 ||
        error?.code === 4 ||
        error?.code === 14 ||
        msg.includes('Quota exceeded') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('Firestore timeout') ||
        msg.includes('DEADLINE_EXCEEDED');
      if (isFallbackErr) {
        tripFirestoreQuotaBreaker();
        console.warn(`[ADMIN SETTINGS] Firestore unavailable/timeout during update for ${key}, falling back to local file`);
        const current = await readAdminSetting(key, defaults);
        const next = update(current);
        try {
          await fs.mkdir(path.dirname(file), { recursive: true });
          await fs.writeFile(file, JSON.stringify(next, null, 2));
        } catch {}
        return next;
      }
      throw error;
    } finally {
      readCache.delete(key);
    }
  }
  const previous = queues.get(key) || Promise.resolve();
  const pending = previous.then(async () => {
    const current = await readAdminSetting(key, defaults);
    const next = update(current);
    if (skipUnchanged && isDeepStrictEqual(current, next)) return next;
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(next, null, 2));
    await fs.rename(temporary, file);
    return next;
  });
  // Keep the queue usable after a failed write; the caller still receives the rejection.
  queues.set(key, pending.catch(error => console.error(`[SETTINGS] ${key} write failed:`, error)));
  return pending;
}
