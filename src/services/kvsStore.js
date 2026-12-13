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
  const revEntries =
    record?.requirementRevisions && typeof record.requirementRevisions === 'object'
      ? Object.entries(record.requirementRevisions).sort(([a], [b]) => a.localeCompare(b))
      : record?.requirementRevision
        ? [['_', String(record.requirementRevision)]]
        : [];
  const material = JSON.stringify([
    String(issueKey || '').trim().toUpperCase(),
    String(record?.protocolId || '').trim().toUpperCase(),
    String(record?.outcome || '').trim().toUpperCase(),
    String(record?.releaseVersion || '').trim().toLowerCase(),
    String(record?.buildRef || '').trim(),
    String(record?.evidenceRef || '').trim(),
    String(record?.notes || '').trim(),
    revEntries,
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

function attachCoverageMeta(target, coverage) {
  if (target && typeof target === 'object') {
    Object.defineProperty(target, '_kvsCoverage', {
      value: coverage,
      enumerable: false,
      configurable: true
    });
  }
  return target;
}

/**
 * Build a concurrency-safe, fail-closed KVS repository bound to `@forge/kvs` (or an injected store).
 * - Uses per-record independent keys + native `BEGINS_WITH` prefix queries.
 * - Explicitly reports pagination coverage (`complete`, `truncated`, `truncationReason`, `rounds`, `fetched`)
 *   so hitting round/item caps (e.g. > 2,000 events), duplicate cursors, or KVS read errors ALWAYS
 *   propagates into `INCOMPLETE_SCAN` and blocks release archiving.
 */
export function createKvsStore(store = kvs) {
  async function listByPrefix(prefix, { maxRounds = 100, pageSize = 20, maxConsecutiveEmpty = 2 } = {}) {
    if (typeof store?.query !== 'function') {
      return {
        supported: false,
        items: [],
        complete: true,
        truncated: false,
        truncationReason: null,
        rounds: 0,
        fetched: 0
      };
    }

    const items = [];
    const seenKeys = new Set();
    const seenCursors = new Set();
    let cursor = null;
    let complete = true;
    let truncated = false;
    let truncationReason = null;
    let rounds = 0;
    let consecutiveEmpty = 0;

    try {
      while (true) {
        if (rounds >= maxRounds) {
          complete = false;
          truncated = true;
          truncationReason = `KVS pagination budget (${maxRounds} rounds / ~${maxRounds * pageSize} records) exhausted while additional records remained for prefix "${prefix}".`;
          break;
        }

        rounds += 1;
        let q = store
          .query()
          .where('key', { condition: 'BEGINS_WITH', values: [prefix] })
          .limit(pageSize);
        if (cursor) {
          q = q.cursor(cursor);
        }

        const res = await q.getMany();
        const batch = Array.isArray(res?.results) ? res.results : [];
        for (const entry of batch) {
          if (entry?.key && !seenKeys.has(entry.key)) {
            seenKeys.add(entry.key);
            items.push(entry);
          } else if (!entry?.key) {
            items.push(entry);
          }
        }

        const next = typeof res?.nextCursor === 'string' && res.nextCursor.trim() ? res.nextCursor.trim() : null;
        if (!next) {
          break;
        }

        // Continuation cursor still present -> enforce fail-closed guards!
        if (seenCursors.has(next) || next === cursor) {
          complete = false;
          truncated = true;
          truncationReason = `Duplicate KVS pagination cursor detected ("${next.slice(0, 24)}") for prefix "${prefix}".`;
          break;
        }
        seenCursors.add(next);

        if (batch.length === 0) {
          consecutiveEmpty += 1;
          if (consecutiveEmpty >= maxConsecutiveEmpty) {
            complete = false;
            truncated = true;
            truncationReason = `KVS returned ${consecutiveEmpty} empty page(s) while nextCursor remained active for prefix "${prefix}".`;
            break;
          }
        } else {
          consecutiveEmpty = 0;
        }

        cursor = next;
      }
    } catch (err) {
      complete = false;
      truncated = true;
      truncationReason = `KVS prefix read error for "${prefix}": ${err?.message || String(err)}`;
    }

    return {
      supported: true,
      items,
      complete,
      truncated,
      truncationReason,
      rounds,
      fetched: items.length
    };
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

  async function getVerificationLedgerWithCoverage(projectKey, queryOpts = {}) {
    if (!projectKey) {
      return {
        data: {},
        coverage: { ledgerName: 'verifications', complete: true, truncated: false, truncationReason: null, fetched: 0, rounds: 0 }
      };
    }

    const prefix = `clingate:ver:${projectKey}:`;
    let legacyBlob = null;
    let legacyError = null;
    const [prefixResult] = await Promise.all([
      listByPrefix(prefix, queryOpts),
      store.get(`clingate:verifications:${projectKey}`).then(
        (v) => {
          legacyBlob = v;
        },
        (err) => {
          legacyError = `Failed to read legacy verification ledger: ${err?.message || String(err)}`;
        }
      )
    ]);

    const byIssue = {};
    const seenEventIdsByIssue = new Map();
    let fallbackError = null;
    let fetchedCount = prefixResult.fetched;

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
      try {
        const idx = await store.get(`clingate:ver-index:${projectKey}`);
        const keys = Array.isArray(idx) ? idx : [];
        const loaded = await Promise.all(keys.map((k) => store.get(k)));
        fetchedCount = keys.length;
        for (let i = 0; i < keys.length; i++) {
          const val = loaded[i];
          if (!val) continue;
          const issueKey = val.issueKey || keys[i].split(':')[3];
          addRecord(issueKey, val);
        }
      } catch (err) {
        fallbackError = `Failed to read verification index: ${err?.message || String(err)}`;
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

    const reasons = [prefixResult.truncationReason, legacyError, fallbackError].filter(Boolean);
    const complete = prefixResult.complete && !legacyError && !fallbackError;
    const coverage = {
      ledgerName: 'verifications',
      complete,
      truncated: !complete,
      truncationReason: reasons.length > 0 ? reasons.join('; ') : null,
      fetched: fetchedCount,
      rounds: prefixResult.rounds
    };

    return { data: attachCoverageMeta(byIssue, coverage), coverage };
  }

  async function getVerificationLedger(projectKey, queryOpts = {}) {
    const { data } = await getVerificationLedgerWithCoverage(projectKey, queryOpts);
    return data;
  }

  async function saveVerificationRecord(projectKey, issueKey, record) {
    const cleanIssue = sanitizeKeySegment(issueKey);
    const eventId = computeVerificationEventId(cleanIssue, record);
    const itemKey = `clingate:ver:${projectKey}:${cleanIssue}:${eventId}`;
    const enriched = {
      ...record,
      issueKey: cleanIssue,
      eventId
    };

    await store.set(itemKey, enriched);

    if (typeof store?.query !== 'function') {
      await appendFallbackIndexKey(`clingate:ver-index:${projectKey}`, itemKey);
    }

    const ledger = await getVerificationLedger(projectKey);
    return ledger[cleanIssue] || [enriched];
  }

  async function getHazardBaselinesWithCoverage(projectKey, queryOpts = {}) {
    if (!projectKey) {
      return {
        data: {},
        coverage: { ledgerName: 'hazards', complete: true, truncated: false, truncationReason: null, fetched: 0, rounds: 0 }
      };
    }

    const prefix = `clingate:haz:${projectKey}:`;
    let legacyBlob = null;
    let legacyError = null;
    const [prefixResult] = await Promise.all([
      listByPrefix(prefix, queryOpts),
      store.get(`clingate:baselines:${projectKey}`).then(
        (v) => {
          legacyBlob = v;
        },
        (err) => {
          legacyError = `Failed to read legacy hazard baselines: ${err?.message || String(err)}`;
        }
      )
    ]);

    const merged = {};
    let fallbackError = null;
    let fetchedCount = prefixResult.fetched;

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
      try {
        const idx = await store.get(`clingate:haz-index:${projectKey}`);
        const keys = Array.isArray(idx) ? idx : [];
        const loaded = await Promise.all(keys.map((k) => store.get(k)));
        fetchedCount = keys.length;
        for (const val of loaded) {
          if (!val) continue;
          const bKey = val.baselineKey || `${val.requirementKey}::${val.pageId}`;
          merged[bKey] = val;
        }
      } catch (err) {
        fallbackError = `Failed to read hazard baseline index: ${err?.message || String(err)}`;
      }
    }

    const reasons = [prefixResult.truncationReason, legacyError, fallbackError].filter(Boolean);
    const complete = prefixResult.complete && !legacyError && !fallbackError;
    const coverage = {
      ledgerName: 'hazards',
      complete,
      truncated: !complete,
      truncationReason: reasons.length > 0 ? reasons.join('; ') : null,
      fetched: fetchedCount,
      rounds: prefixResult.rounds
    };

    return { data: attachCoverageMeta(merged, coverage), coverage };
  }

  async function getHazardBaselines(projectKey, queryOpts = {}) {
    const { data } = await getHazardBaselinesWithCoverage(projectKey, queryOpts);
    return data;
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

  async function getCapaLedgerWithCoverage(projectKey, queryOpts = {}) {
    if (!projectKey) {
      return {
        data: {},
        coverage: { ledgerName: 'capas', complete: true, truncated: false, truncationReason: null, fetched: 0, rounds: 0 }
      };
    }

    const prefix = `clingate:capa:${projectKey}:`;
    let legacyBlob = null;
    let legacyError = null;
    const [prefixResult] = await Promise.all([
      listByPrefix(prefix, queryOpts),
      store.get(`clingate:capas:${projectKey}`).then(
        (v) => {
          legacyBlob = v;
        },
        (err) => {
          legacyError = `Failed to read legacy CAPA ledger: ${err?.message || String(err)}`;
        }
      )
    ]);

    const merged = {};
    let fallbackError = null;
    let fetchedCount = prefixResult.fetched;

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
      try {
        const idx = await store.get(`clingate:capa-index:${projectKey}`);
        const keys = Array.isArray(idx) ? idx : [];
        const loaded = await Promise.all(keys.map((k) => store.get(k)));
        fetchedCount = keys.length;
        for (let i = 0; i < keys.length; i++) {
          const val = loaded[i];
          if (!val) continue;
          const issueKey = val.issueKey || keys[i].split(':')[3];
          if (issueKey) merged[issueKey] = val;
        }
      } catch (err) {
        fallbackError = `Failed to read CAPA index: ${err?.message || String(err)}`;
      }
    }

    const reasons = [prefixResult.truncationReason, legacyError, fallbackError].filter(Boolean);
    const complete = prefixResult.complete && !legacyError && !fallbackError;
    const coverage = {
      ledgerName: 'capas',
      complete,
      truncated: !complete,
      truncationReason: reasons.length > 0 ? reasons.join('; ') : null,
      fetched: fetchedCount,
      rounds: prefixResult.rounds
    };

    return { data: attachCoverageMeta(merged, coverage), coverage };
  }

  async function getCapaLedger(projectKey, queryOpts = {}) {
    const { data } = await getCapaLedgerWithCoverage(projectKey, queryOpts);
    return data;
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

  async function getReleaseCertificatesWithCoverage(projectKey, queryOpts = {}) {
    if (!projectKey) {
      return {
        data: [],
        coverage: { ledgerName: 'certificates', complete: true, truncated: false, truncationReason: null, fetched: 0, rounds: 0 }
      };
    }

    const prefix = `clingate:cert:${projectKey}:`;
    let indexList = null;
    let legacyList = null;
    let legacyError = null;

    const [prefixResult] = await Promise.all([
      listByPrefix(prefix, queryOpts),
      store.get(`clingate:cert-index:${projectKey}`).then(
        (v) => {
          indexList = v;
        },
        (err) => {
          legacyError = `Failed to read certificate index: ${err?.message || String(err)}`;
        }
      ),
      store.get(`clingate:certs:${projectKey}`).then(
        (v) => {
          legacyList = v;
        },
        (err) => {
          legacyError = legacyError || `Failed to read legacy certificates: ${err?.message || String(err)}`;
        }
      )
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
      try {
        const loaded = await Promise.all(
          missingHashes.map((hash) => store.get(`clingate:cert:${projectKey}:${hash}`))
        );
        for (const cert of loaded) {
          if (cert?.sha256) byHash.set(cert.sha256, cert);
        }
      } catch (err) {
        legacyError = legacyError || `Failed to load indexed certificate(s): ${err?.message || String(err)}`;
      }
    }

    if (Array.isArray(legacyList)) {
      for (const cert of legacyList) {
        if (cert?.sha256 && !byHash.has(cert.sha256)) {
          byHash.set(cert.sha256, cert);
        }
      }
    }

    const sorted = [...byHash.values()].sort(
      (a, b) => (Date.parse(b.issuedAt || 0) || 0) - (Date.parse(a.issuedAt || 0) || 0)
    );

    const reasons = [prefixResult.truncationReason, legacyError].filter(Boolean);
    const complete = prefixResult.complete && !legacyError;
    const coverage = {
      ledgerName: 'certificates',
      complete,
      truncated: !complete,
      truncationReason: reasons.length > 0 ? reasons.join('; ') : null,
      fetched: sorted.length,
      rounds: prefixResult.rounds
    };

    return { data: attachCoverageMeta(sorted, coverage), coverage };
  }

  async function getReleaseCertificates(projectKey, queryOpts = {}) {
    const { data } = await getReleaseCertificatesWithCoverage(projectKey, queryOpts);
    return data;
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
    getVerificationLedgerWithCoverage,
    saveVerificationRecord,
    getHazardBaselines,
    getHazardBaselinesWithCoverage,
    saveHazardBaseline,
    getCapaLedger,
    getCapaLedgerWithCoverage,
    saveCapaMitigation,
    getReleaseCertificates,
    getReleaseCertificatesWithCoverage,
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
export const getVerificationLedgerWithCoverage = defaultStore.getVerificationLedgerWithCoverage;
export const saveVerificationRecord = defaultStore.saveVerificationRecord;
export const getHazardBaselines = defaultStore.getHazardBaselines;
export const getHazardBaselinesWithCoverage = defaultStore.getHazardBaselinesWithCoverage;
export const saveHazardBaseline = defaultStore.saveHazardBaseline;
export const getCapaLedger = defaultStore.getCapaLedger;
export const getCapaLedgerWithCoverage = defaultStore.getCapaLedgerWithCoverage;
export const saveCapaMitigation = defaultStore.saveCapaMitigation;
export const getReleaseCertificates = defaultStore.getReleaseCertificates;
export const getReleaseCertificatesWithCoverage = defaultStore.getReleaseCertificatesWithCoverage;
export const saveReleaseCertificate = defaultStore.saveReleaseCertificate;
