import { kvs } from '@forge/kvs';

/**
 * Per-user active project preference (isolated by Atlassian accountId so concurrent users
 * auditing different projects never overwrite each other's active project).
 * Read-only audits NEVER mutate this key; only explicit demo seeding or user actions update it.
 */
export async function getUserActiveProjectMeta(accountId) {
  if (!accountId || accountId === 'unknown') return null;
  return (await kvs.get(`clingate:user-active:${accountId}`)) || null;
}

export async function setUserActiveProjectMeta(accountId, meta) {
  if (!accountId || accountId === 'unknown') return;
  await kvs.set(`clingate:user-active:${accountId}`, {
    ...meta,
    updatedAt: new Date().toISOString()
  });
}

export async function getDemoState(projectKey) {
  if (!projectKey) return null;
  return (await kvs.get(`clingate:demo:${projectKey}`)) || null;
}

export async function setDemoState(projectKey, state) {
  await kvs.set(`clingate:demo:${projectKey}`, state);
}

export async function getVerificationLedger(projectKey) {
  if (!projectKey) return {};
  return (await kvs.get(`clingate:verifications:${projectKey}`)) || {};
}

export async function saveVerificationRecord(projectKey, issueKey, record) {
  const ledger = await getVerificationLedger(projectKey);
  const existing = Array.isArray(ledger[issueKey]) ? ledger[issueKey] : [];
  // Deduplicate exact retry (same protocolId + outcome + buildRef + recordedAt)
  const isDuplicate = existing.some(
    (e) =>
      e.protocolId === record.protocolId &&
      e.outcome === record.outcome &&
      e.buildRef === record.buildRef &&
      e.notes === record.notes &&
      Math.abs((Date.parse(e.recordedAt || 0) || 0) - (Date.parse(record.recordedAt || 0) || 0)) < 15000
  );
  if (isDuplicate) {
    return existing;
  }
  ledger[issueKey] = [record, ...existing].slice(0, 50);
  await kvs.set(`clingate:verifications:${projectKey}`, ledger);
  return ledger[issueKey];
}

export async function getHazardBaselines(projectKey) {
  if (!projectKey) return {};
  return (await kvs.get(`clingate:baselines:${projectKey}`)) || {};
}

export async function saveHazardBaseline(projectKey, baselineKey, record) {
  const baselines = await getHazardBaselines(projectKey);
  baselines[baselineKey] = record;
  await kvs.set(`clingate:baselines:${projectKey}`, baselines);
  return baselines;
}

export async function getCapaLedger(projectKey) {
  if (!projectKey) return {};
  return (await kvs.get(`clingate:capas:${projectKey}`)) || {};
}

export async function saveCapaMitigation(projectKey, issueKey, record) {
  const ledger = await getCapaLedger(projectKey);
  ledger[issueKey] = record;
  await kvs.set(`clingate:capas:${projectKey}`, ledger);
  return ledger;
}

/**
 * Individually stored immutable Release Snapshots / Certificates (never silently truncated at 15,
 * and NEVER wiped by demo seeding). Backward-compatible with legacy array key `clingate:certs:${projectKey}`.
 */
export async function getReleaseCertificates(projectKey) {
  if (!projectKey) return [];
  const [indexList, legacyList] = await Promise.all([
    kvs.get(`clingate:cert-index:${projectKey}`),
    kvs.get(`clingate:certs:${projectKey}`)
  ]);

  const hashes = Array.isArray(indexList) ? indexList : [];
  const loaded = await Promise.all(
    hashes.map((hash) => kvs.get(`clingate:cert:${projectKey}:${hash}`))
  );

  const byHash = new Map();
  for (const cert of loaded) {
    if (cert?.sha256) byHash.set(cert.sha256, cert);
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

export async function saveReleaseCertificate(projectKey, cert) {
  // Store full certificate record individually under its immutable SHA-256 key
  await kvs.set(`clingate:cert:${projectKey}:${cert.sha256}`, cert);

  const existingIndex = await kvs.get(`clingate:cert-index:${projectKey}`);
  const indexList = Array.isArray(existingIndex) ? existingIndex : [];
  if (!indexList.includes(cert.sha256)) {
    await kvs.set(`clingate:cert-index:${projectKey}`, [cert.sha256, ...indexList]);
  }
  return getReleaseCertificates(projectKey);
}
