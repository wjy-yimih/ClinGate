import { createHash } from 'crypto';
import { kvs } from '@forge/kvs';

const localLocks = new Map();

/**
 * In-process async mutex queue used ONLY as a safety fallback when a test stub
 * omits `kvs.query()` and relies on an index key.
 */
function withLocalLock(lockKey, fn) {
  const prev = localLocks.get(lockKey) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  localLocks.set(lockKey, next);
  next.finally(() => {
    if (localLocks.get(lockKey) === next) {
      localLocks.delete(lockKey);
    }
  });
  return next;
}

/**
 * Compute deterministic idempotent event ID for a verification record so exact retries
 * overwrite the identical KVS key (zero duplication) while distinct runs/issues get
 * independent keys (zero read-modify-write races).
 */
export function computeVerificationEventId(issueKey, record = {}) {
  if (record?.eventId && /^[a-zA-Z0-9_-]{8,64}$/.test(String(record.eventId))) {
    return String(record.eventId);
  }
  const ts = Date.parse(record?.recordedAt || 0) || 0;
  const bucket = Math.floor(ts / 15000);
  const material = JSON.stringify([
    String(issueKey || '').trim().toUpperCase(),
    String(record?.protocolId || '').trim().toUpperCase(),
    String(record?.outcome || '').trim().toUpperCase(),
    String(record?.releaseVersion || '').trim().toLowerCase(),
    String(record?.buildRef || '').trim(),
    String(record?.evidenceRef || '').trim(),
    String(record?.notes || '').trim(),
    bucket
  ]);
  return createHash('sha256').update(material).digest('hex').slice(0, 16);
}

function sanitizeKeySegment(val) {
  return String(val || '')
    .trim()
    .replace(/[^a-zA-Z0-9:._-]/g, '_');
}

function sortRecordsNewestFirst(records = []) {
  return [...records].sort(
    (a, b) => (Date.parse(b?.recordedAt || 0) || 0) - (Date.parse(a?.recordedAt || 0) || 0)
  );
}

/**
 * Build a KVS repository bound to either real `@forge/kvs` or an injected store for tests.
 * Uses per-record independent keys + prefix `query()` (BEGINS_WITH) so concurrent writers
 * across parallel requests or multiple Forge workers NEVER overwrite each other.
 */
export function createKvsStore(store = kvs) {
  async function listByPrefix(prefix) {
    if (typeof store?.query !== 'function') {
      return { supported: false, items: [] };
    }
    const items = [];
    const seenCursors = new Set();
    let cursor = null;

    for (let round = 0; round < 100; round++) {
      let q = store
        .query()
        .where('key', { condition: 'BEGINS_WITH', values: [prefix] })
        .limit(20);
      if (cursor) {
        q = q.cursor(cursor);
      }
      const res = await q.getMany();
      const batch = Array.isArray(res?.results) ? res.results : [];
      items.push(...batch);

      const next = res?.nextCursor || null;
      if (!next || seenCursors.has(next)) {
        break;
      }
      seenCursors.add(next);
      cursor = next;
    }

    return { supported: true, items };
  }

  async function appendFallbackIndexKey(indexKey, itemKey) {
    return withLocalLock(`idx:${indexKey}`, async () => {
      const existing = await store.get(indexKey);
      const list = Array.isArray(existing) ? existing : [];
      if (!list.includes(itemKey)) {
        await store.set(indexKey, [itemKey, ...list]);
      }
    });
  }

  async function getUserActiveProjectMeta(accountId) {
    if (!accountId || accountId === 'unknown') return null;
    return (await store.get(`clingate:user-active:${accountId}`)) || null;
  }

  async function setUserActiveProjectMeta(accountId, meta) {
    if (!accountId || accountId === 'unknown') return;
    await store.set(`clingate:user-active:${accountId}`, {
      ...meta,
      updatedAt: new Date().toISOString()
    });
  }

  async function getProjectConfig(projectKey) {
    if (!projectKey) return null;
    return (await store.get(`clingate:project-config:${projectKey}`)) || null;
  }

  async function setProjectConfig(projectKey, config) {
    if (!projectKey) return null;
    const next = {
      ...(config || {}),
      allowedSpaceIds: [...new Set((config?.allowedSpaceIds || []).map(String).filter(Boolean))].sort(),
      updatedAt: new Date().toISOString()
    };
    await store.set(`clingate:project-config:${projectKey}`, next);
    return next;
  }

  async function getDemoState(projectKey) {
    if (!projectKey) return null;
    return (await store.get(`clingate:demo:${projectKey}`)) || null;
  }

  async function setDemoState(projectKey, state) {
    await store.set(`clingate:demo:${projectKey}`, state);
  }

  /**
   * Read all verification records for a project from independent event keys (plus legacy blob if present).
   */
  async function getVerificationLedger(projectKey) {
    if (!projectKey) return {};
    const prefix = `clingate:ver:${projectKey}:`;
    const [prefixResult, legacyBlob] = await Promise.all([
      listByPrefix(prefix),
      store.get(`clingate:verifications:${projectKey}`)
    ]);

    const byIssue = {};
    const seenEventIdsByIssue = new Map();

    const addRecord = (issueKey, rec) => {
      if (!issueKey || !rec) return;
      const eid = rec.eventId || computeVerificationEventId(issueKey, rec);
      if (!seenEventIdsByIssue.has(issueKey)) {
        seenEventIdsByIssue.set(issueKey, new Set());
      }
      const seen = seenEventIdsByIssue.get(issueKey);
      if (seen.has(eid)) return;
      seen.add(eid);
      if (!byIssue[issueKey]) byIssue[issueKey] = [];
      byIssue[issueKey].push({ ...rec, eventId: eid });
    };

    if (prefixResult.supported) {
      for (const entry of prefixResult.items) {
        const val = entry?.value;
        if (!val) continue;
        const issueKey = val.issueKey || entry.key.split(':')[3];
        addRecord(issueKey, val);
      }
    } else {
      const idx = await store.get(`clingate:ver-index:${projectKey}`);
      const keys = Array.isArray(idx) ? idx : [];
      const loaded = await Promise.all(keys.map((k) => store.get(k)));
      for (let i = 0; i < keys.length; i++) {
        const val = loaded[i];
        if (!val) continue;
        const issueKey = val.issueKey || keys[i].split(':')[3];
        addRecord(issueKey, val);
      }
    }

    if (legacyBlob && typeof legacyBlob === 'object') {
      for (const [issueKey, records] of Object.entries(legacyBlob)) {
        if (!Array.isArray(records)) continue;
        for (const rec of records) {
          addRecord(issueKey, rec);
        }
      }
    }

    for (const issueKey of Object.keys(byIssue)) {
      byIssue[issueKey] = sortRecordsNewestFirst(byIssue[issueKey]);
    }
    return byIssue;
  }

  /**
   * Concurrency-safe, idempotent verification write.
   * Each event writes to its own independent key `clingate:ver:<project>:<issue>:<eventId>`.
   */
  async function saveVerificationRecord(projectKey, issueKey, record) {
    const cleanIssue = sanitizeKeySegment(issueKey);
    const eventId = computeVerificationEventId(cleanIssue, record);
    const itemKey = `clingate:ver:${projectKey}:${cleanIssue}:${eventId}`;
    const enriched = {
      ...record,
      issueKey: cleanIssue,
      eventId
    };

    // Independent per-event write — zero read-modify-write race across concurrent callers!
    await store.set(itemKey, enriched);

    // Fallback index update ONLY when store.query() is unavailable (e.g. minimal mock store)
    if (typeof store?.query !== 'function') {
      await appendFallbackIndexKey(`clingate:ver-index:${projectKey}`, itemKey);
    }

    const ledger = await getVerificationLedger(projectKey);
    return ledger[cleanIssue] || [enriched];
  }

  async function getHazardBaselines(projectKey) {
    if (!projectKey) return {};
    const prefix = `clingate:haz:${projectKey}:`;
    const [prefixResult, legacyBlob] = await Promise.all([
      listByPrefix(prefix),
      store.get(`clingate:baselines:${projectKey}`)
    ]);

    const merged = {};
    if (legacyBlob && typeof legacyBlob === 'object') {
      Object.assign(merged, legacyBlob);
    }

    if (prefixResult.supported) {
      for (const entry of prefixResult.items) {
        const val = entry?.value;
        if (!val) continue;
        const bKey = val.baselineKey || `${val.requirementKey}::${val.pageId}`;
        merged[bKey] = val;
      }
    } else {
      const idx = await store.get(`clingate:haz-index:${projectKey}`);
      const keys = Array.isArray(idx) ? idx : [];
      const loaded = await Promise.all(keys.map((k) => store.get(k)));
      for (const val of loaded) {
        if (!val) continue;
        const bKey = val.baselineKey || `${val.requirementKey}::${val.pageId}`;
        merged[bKey] = val;
      }
    }

    return merged;
  }

  async function saveHazardBaseline(projectKey, baselineKey, record) {
    const safeBaselineSegment = sanitizeKeySegment(baselineKey.replace(/::/g, '--'));
    const itemKey = `clingate:haz:${projectKey}:${safeBaselineSegment}`;
    const enriched = {
      ...record,
      baselineKey
    };

    await store.set(itemKey, enriched);

    if (typeof store?.query !== 'function') {
      await appendFallbackIndexKey(`clingate:haz-index:${projectKey}`, itemKey);
    }

    return getHazardBaselines(projectKey);
  }

  async function getCapaLedger(projectKey) {
    if (!projectKey) return {};
    const prefix = `clingate:capa:${projectKey}:`;
    const [prefixResult, legacyBlob] = await Promise.all([
      listByPrefix(prefix),
      store.get(`clingate:capas:${projectKey}`)
    ]);

    const merged = {};
    if (legacyBlob && typeof legacyBlob === 'object') {
      Object.assign(merged, legacyBlob);
    }

    if (prefixResult.supported) {
      for (const entry of prefixResult.items) {
        const val = entry?.value;
        if (!val) continue;
        const issueKey = val.issueKey || entry.key.split(':')[3];
        if (issueKey) merged[issueKey] = val;
      }
    } else {
      const idx = await store.get(`clingate:capa-index:${projectKey}`);
      const keys = Array.isArray(idx) ? idx : [];
      const loaded = await Promise.all(keys.map((k) => store.get(k)));
      for (let i = 0; i < keys.length; i++) {
        const val = loaded[i];
        if (!val) continue;
        const issueKey = val.issueKey || keys[i].split(':')[3];
        if (issueKey) merged[issueKey] = val;
      }
    }

    return merged;
  }

  async function saveCapaMitigation(projectKey, issueKey, record) {
    const cleanIssue = sanitizeKeySegment(issueKey);
    const itemKey = `clingate:capa:${projectKey}:${cleanIssue}`;
    const enriched = {
      ...record,
      issueKey: cleanIssue
    };

    await store.set(itemKey, enriched);

    if (typeof store?.query !== 'function') {
      await appendFallbackIndexKey(`clingate:capa-index:${projectKey}`, itemKey);
    }

    return getCapaLedger(projectKey);
  }

  /**
   * Individually stored immutable Release Snapshots / Certificates.
   * Discovered directly via prefix query `clingate:cert:<project>:` (zero mutable index race!)
   * plus backward-compatible merge of legacy `clingate:cert-index:<project>` and `clingate:certs:<project>`.
   */
  async function getReleaseCertificates(projectKey) {
    if (!projectKey) return [];
    const prefix = `clingate:cert:${projectKey}:`;
    const [prefixResult, indexList, legacyList] = await Promise.all([
      listByPrefix(prefix),
      store.get(`clingate:cert-index:${projectKey}`),
      store.get(`clingate:certs:${projectKey}`)
    ]);

    const byHash = new Map();

    if (prefixResult.supported) {
      for (const entry of prefixResult.items) {
        const cert = entry?.value;
        if (cert?.sha256) byHash.set(cert.sha256, cert);
      }
    }

    const hashes = Array.isArray(indexList) ? indexList : [];
    const missingHashes = hashes.filter((h) => !byHash.has(h));
    if (missingHashes.length > 0) {
      const loaded = await Promise.all(
        missingHashes.map((hash) => store.get(`clingate:cert:${projectKey}:${hash}`))
      );
      for (const cert of loaded) {
        if (cert?.sha256) byHash.set(cert.sha256, cert);
      }
    }

    if (Array.isArray(legacyList)) {
      for (const cert of legacyList) {
        if (cert?.sha256 && !byHash.has(cert.sha256)) {
          byHash.set(cert.sha256, cert);
        }
      }
    }

    return [...byHash.values()].sort(
      (a, b) => (Date.parse(b.issuedAt || 0) || 0) - (Date.parse(a.issuedAt || 0) || 0)
    );
  }

  async function saveReleaseCertificate(projectKey, cert) {
    const itemKey = `clingate:cert:${projectKey}:${cert.sha256}`;
    await store.set(itemKey, cert);

    if (typeof store?.query !== 'function') {
      await appendFallbackIndexKey(`clingate:cert-index:${projectKey}`, cert.sha256);
    }

    return getReleaseCertificates(projectKey);
  }

  return {
    getUserActiveProjectMeta,
    setUserActiveProjectMeta,
    getProjectConfig,
    setProjectConfig,
    getDemoState,
    setDemoState,
    getVerificationLedger,
    saveVerificationRecord,
    getHazardBaselines,
    saveHazardBaseline,
    getCapaLedger,
    saveCapaMitigation,
    getReleaseCertificates,
    saveReleaseCertificate
  };
}

const defaultStore = createKvsStore(kvs);

export const getUserActiveProjectMeta = defaultStore.getUserActiveProjectMeta;
export const setUserActiveProjectMeta = defaultStore.setUserActiveProjectMeta;
export const getProjectConfig = defaultStore.getProjectConfig;
export const setProjectConfig = defaultStore.setProjectConfig;
export const getDemoState = defaultStore.getDemoState;
export const setDemoState = defaultStore.setDemoState;
export const getVerificationLedger = defaultStore.getVerificationLedger;
export const saveVerificationRecord = defaultStore.saveVerificationRecord;
export const getHazardBaselines = defaultStore.getHazardBaselines;
export const saveHazardBaseline = defaultStore.saveHazardBaseline;
export const getCapaLedger = defaultStore.getCapaLedger;
export const saveCapaMitigation = defaultStore.saveCapaMitigation;
export const getReleaseCertificates = defaultStore.getReleaseCertificates;
export const saveReleaseCertificate = defaultStore.saveReleaseCertificate;
