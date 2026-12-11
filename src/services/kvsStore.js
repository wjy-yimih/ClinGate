import { kvs } from '@forge/kvs';

const KEY_ACTIVE_PROJECT = 'clingate:active-project';

export async function getActiveProjectMeta() {
  return (await kvs.get(KEY_ACTIVE_PROJECT)) || null;
}

export async function setActiveProjectMeta(meta) {
  await kvs.set(KEY_ACTIVE_PROJECT, {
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
  ledger[issueKey] = [record, ...existing].slice(0, 20);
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

export async function getReleaseCertificates(projectKey) {
  if (!projectKey) return [];
  const list = await kvs.get(`clingate:certs:${projectKey}`);
  return Array.isArray(list) ? list : [];
}

export async function saveReleaseCertificate(projectKey, cert) {
  const list = await getReleaseCertificates(projectKey);
  const updated = [cert, ...list].slice(0, 15);
  await kvs.set(`clingate:certs:${projectKey}`, updated);
  return updated;
}

export async function resetProjectLedgers(projectKey) {
  await Promise.all([
    kvs.delete(`clingate:demo:${projectKey}`),
    kvs.delete(`clingate:verifications:${projectKey}`),
    kvs.delete(`clingate:baselines:${projectKey}`),
    kvs.delete(`clingate:capas:${projectKey}`),
    kvs.delete(`clingate:certs:${projectKey}`)
  ]);
}
