import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditService } from '../src/services/auditOrchestrator.js';
import { createKvsStore } from '../src/services/kvsStore.js';
import { seedCardioPulseDemo, DEMO_TARGET_RELEASE, DEMO_TARGET_BUILD } from '../src/services/demoSeeder.js';
import { textToAdf } from '../src/services/jiraClient.js';

/**
 * Full in-memory Jira + Confluence + KVS + Teamwork Graph test harness exercising the
 * REAL auditOrchestrator, kvsStore, demoSeeder, and complianceEngine end-to-end!
 */
function createVirtualAtlassianEnv({
  projectKey = 'QA',
  spaceId = 'sp-eng',
  twgOwnersOnAllDocs = false,
  duplicateKvsCursor = false,
  depOverrides = {}
} = {}) {
  const issues = new Map();
  const remoteLinks = new Map();
  const comments = new Map();
  const pages = new Map();
  const kvsMap = new Map();
  let issueSeq = 0;
  let pageSeq = 0;

  const mockKvsRaw = {
    async get(key) {
      const v = kvsMap.get(key);
      return v === undefined ? undefined : structuredClone(v);
    },
    async set(key, value) {
      kvsMap.set(key, structuredClone(value));
    },
    query() {
      let prefix = '';
      let limit = 20;
      let cursor = null;
      const builder = {
        where(_prop, cond) {
          if (cond?.condition === 'BEGINS_WITH') prefix = String(cond.values?.[0] || '');
          return builder;
        },
        limit(n) {
          limit = n;
          return builder;
        },
        cursor(c) {
          cursor = c;
          return builder;
        },
        async getMany() {
          const matching = [...kvsMap.entries()]
            .filter(([k]) => k.startsWith(prefix))
            .sort((a, b) => a[0].localeCompare(b[0]));
          const start = cursor ? Number(cursor) : 0;
          const slice = matching.slice(start, start + limit);
          let nextCursor = start + limit < matching.length ? String(start + limit) : undefined;
          if (duplicateKvsCursor && matching.length > 0 && prefix.includes(':ver:')) {
            nextCursor = 'stuck-kvs-cursor';
          }
          return {
            results: slice.map(([key, value]) => ({ key, value: structuredClone(value) })),
            nextCursor
          };
        }
      };
      return builder;
    }
  };

  const kvsRepo = createKvsStore(mockKvsRaw);

  const deps = {
    getCurrentUser: async () => ({ accountId: 'acc-qa-1', displayName: 'QA Lead' }),
    listProjects: async () => [{ key: projectKey, name: 'Clinical Software' }],
    getProjectDetails: async (pk) => ({ key: pk, name: 'Clinical Software', issueTypes: [{ id: '1', name: 'Task' }, { id: '2', name: 'Bug' }] }),
    searchProjectIssues: async () => {
      const list = [...issues.values()].map((i) => structuredClone(i));
      return { issues: list, truncated: false, truncationReason: null, rounds: 1, totalFetched: list.length };
    },
    getIssueByKey: async (key) => {
      const found = issues.get(String(key).toUpperCase());
      if (!found) {
        const err = new Error(`Not found: ${key}`);
        err.code = 'NOT_FOUND';
        throw err;
      }
      return structuredClone(found);
    },
    getIssueRemoteLinks: async (key) => ({ links: structuredClone(remoteLinks.get(key) || []), ok: true, status: 200 }),
    addCommentToIssue: async (key, text) => {
      if (!comments.has(key)) comments.set(key, []);
      comments.get(key).push(text);
      return { id: String(comments.get(key).length) };
    },
    transitionIssueToDone: async (key) => {
      const iss = issues.get(key);
      if (!iss) return false;
      iss.fields.status = { name: 'Done', statusCategory: { key: 'done' } };
      return true;
    },
    listConfluenceSpaces: async () => [{ id: spaceId, key: 'ENG', name: 'MedTech Engineering', type: 'global', status: 'current' }],
    listConfluencePages: async (sid) => {
      const list = [...pages.values()].filter((p) => !sid || String(p.spaceId) === String(sid)).map((p) => structuredClone(p));
      return { pages: list, truncated: false, truncationReason: null, rounds: 1, totalFetched: list.length };
    },
    getConfluencePage: async (pid) => {
      const found = pages.get(String(pid));
      if (!found) throw new Error(`Page ${pid} not found`);
      return structuredClone(found);
    },
    createConfluencePage: async ({ spaceId: sid, title, storageHtml }) => {
      pageSeq += 1;
      const id = String(7000 + pageSeq);
      const page = {
        id,
        spaceId: String(sid),
        title,
        version: { number: 1, createdAt: new Date().toISOString() },
        body: { storage: { value: storageHtml } },
        _links: { webui: `/spaces/ENG/pages/${id}` }
      };
      pages.set(id, page);
      return structuredClone(page);
    },
    appendHazardReviewToPage: async ({ pageId, requirementKey, requirementRevision, rationale, reviewerName, determination }) => {
      const page = pages.get(String(pageId));
      if (!page) throw new Error(`Page ${pageId} not found`);
      const nextVer = Number(page.version.number || 1) + 1;
      page.version = { number: nextVer, createdAt: new Date().toISOString() };
      page.body.storage.value += `\n<h3>ClinGate ISO 14971 Design Change Impact Review (${requirementKey})</h3><table><tbody><tr><th>Triggering Requirement</th><td>${requirementKey}</td></tr><tr><th>Requirement Revision Hash</th><td>${requirementRevision || ''}</td></tr><tr><th>Baseline Page Version Reviewed</th><td>v${nextVer - 1}</td></tr><tr><th>Review Timestamp (UTC)</th><td>${page.version.createdAt}</td></tr><tr><th>Human Reviewer</th><td>${reviewerName}</td></tr><tr><th>Reviewer Residual Risk Determination</th><td><strong>${determination}</strong></td></tr><tr><th>Engineering Rationale</th><td>${rationale}</td></tr></tbody></table>`;
      return structuredClone(page);
    },
    fetchTeamworkGraphContext: async ({ confluencePages = [] }) => {
      const sampled = confluencePages.slice(0, 3);
      const pageOwnership = {};
      if (twgOwnersOnAllDocs) {
        for (const p of sampled) {
          pageOwnership[String(p.id)] = [{ id: 'u1', name: 'Dr. Lin' }];
        }
      }
      return {
        connected: true,
        heartbeatOk: true,
        pageOwnership,
        pageContributors: {},
        linkedPagesMap: {},
        linkedExternalPrs: {},
        summary: {
          heartbeatOk: true,
          queriesExecuted: 1 + sampled.length * 2,
          queriesSucceeded: 1 + sampled.length * 2,
          totalGraphSignals: twgOwnersOnAllDocs ? sampled.length : 0,
          sampledPagesCount: sampled.length,
          totalCandidatePages: confluencePages.length
        }
      };
    },
    ...kvsRepo,
    seedCardioPulseDemo: async (args) =>
      seedCardioPulseDemo({
        ...args,
        deps: {
          getProjectDetails: deps.getProjectDetails,
          listConfluenceSpaces: deps.listConfluenceSpaces,
          createConfluencePage: deps.createConfluencePage,
          createIssue: async ({ projectKey: pk, summary, descriptionText, issueTypeName = 'Task', labels = [] }) => {
            issueSeq += 1;
            const key = `${pk}-${issueSeq}`;
            const now = new Date().toISOString();
            issues.set(key, {
              id: String(1000 + issueSeq),
              key,
              fields: {
                project: { key: pk },
                summary,
                description: textToAdf(descriptionText),
                status: { name: 'To Do', statusCategory: { key: 'new' } },
                issuetype: { name: issueTypeName },
                labels,
                issuelinks: [],
                created: now,
                updated: now
              }
            });
            return { key };
          },
          linkIssues: async (inward, outward) => {
            const a = issues.get(inward);
            if (a) a.fields.issuelinks.push({ outwardIssue: { key: outward } });
            return true;
          },
          addRemoteLinkToIssue: async (key, { url, title }) => {
            if (!remoteLinks.has(key)) remoteLinks.set(key, []);
            remoteLinks.get(key).push({ object: { url, title } });
            return true;
          },
          transitionIssueToDone: deps.transitionIssueToDone,
          saveVerificationRecord: kvsRepo.saveVerificationRecord,
          saveHazardBaseline: kvsRepo.saveHazardBaseline,
          setDemoState: kvsRepo.setDemoState,
          setUserActiveProjectMeta: kvsRepo.setUserActiveProjectMeta,
          getProjectConfig: kvsRepo.getProjectConfig,
          setProjectConfig: kvsRepo.setProjectConfig
        }
      })
  };

  function addIssue(key, summary, description, { labels = [], statusCat = 'new', statusName = 'To Do', links = [], updated = '2026-12-10T10:00:00.000Z' } = {}) {
    issues.set(key, {
      id: key.replace(/\D/g, '') || '1',
      key,
      fields: {
        project: { key: projectKey },
        summary,
        description: textToAdf(description),
        status: { name: statusName, statusCategory: { key: statusCat } },
        issuetype: { name: 'Task' },
        labels,
        issuelinks: links,
        created: '2026-12-09T10:00:00.000Z',
        updated
      }
    });
  }

  function addDoc(id, title, html, createdAt = '2026-12-10T10:00:00.000Z') {
    pages.set(String(id), {
      id: String(id),
      spaceId,
      title,
      version: { number: 1, createdAt },
      body: { storage: { value: html } },
      _links: { webui: `/spaces/ENG/pages/${id}` }
    });
  }

  return {
    service: createAuditService({ ...deps, ...depOverrides }),
    deps,
    kvsRepo,
    kvsMap,
    issues,
    pages,
    remoteLinks,
    addIssue,
    addDoc,
    setTwgOwners: (enabled) => {
      twgOwnersOnAllDocs = enabled;
    }
  };
}

test('E2E-1. [R3 P0-1a] editing requirement text 1 minute after PASSED verification immediately invalidates verification AND blocks archiving', async () => {
  const env = createVirtualAtlassianEnv({ projectKey: 'QA', twgOwnersOnAllDocs: true });
  await env.kvsRepo.setProjectConfig('QA', { allowedSpaceIds: ['sp-eng'] });
  env.addDoc('701', 'ISO 14971 Hazard Analysis (HAZ-01)', '<p>HAZ-01 clamp 10.0 mL/hr</p>', '2026-12-10T10:00:00.000Z');
  env.addDoc('702', 'Clinical Release SOP (SOP-01)', '<p>SOP-01</p>', '2026-12-10T10:00:00.000Z');
  env.addIssue('QA-1', '[REQ-101] Bolus Clamp 10.0 mL/hr HAZ-01', 'Upper bound is 10.0 mL/hr.', {
    labels: ['iec-62304', 'class-c'],
    updated: '2026-12-10T09:50:00.000Z'
  });
  env.addIssue('QA-2', '[VER-201] HIL Bolus Clamp Test (QA-1)', 'Tests QA-1', {
    labels: ['verification', 'class-c'],
    statusCat: 'done',
    statusName: 'Done',
    links: [{ outwardIssue: { key: 'QA-1' } }]
  });

  // Step 1: Log PASSED on QA-2 for RC2 -> captures QA-1's 10.0 mL/hr revision hash
  const recRes = await env.service.recordVerificationEvidence({
    projectKey: 'QA',
    issueKey: 'QA-2',
    protocolId: 'SVP-01',
    outcome: 'PASSED',
    releaseVersion: 'CardioPulse-v2.4.0-RC2',
    buildRef: 'rc2@sha1',
    evidenceRef: 'HIL-run-100',
    notes: 'All 10.0 mL/hr HIL clamp cycles passed.'
  });
  assert.equal(recRes.success, true);
  assert.deepEqual(recRes.record.verifiedRequirementKeys, ['QA-1']);

  // Confirm clean audit passes before edit
  const preEditAudit = await env.service.runProjectAudit({ projectKey: 'QA', releaseVersion: 'CardioPulse-v2.4.0-RC2' });
  assert.equal(preEditAudit.canCertify, true);

  // Step 2: 1 minute later, edit QA-1 spec from 10.0 to 12.5 mL/hr!
  const qa1 = env.issues.get('QA-1');
  qa1.fields.summary = '[REQ-101] Bolus Clamp 12.5 mL/hr HAZ-01';
  qa1.fields.description = textToAdf('Upper bound raised to 12.5 mL/hr.');
  qa1.fields.updated = '2026-12-10T10:01:00.000Z'; // Only 1 minute after Hazard doc!

  const postEditArchive = await env.service.issueReleaseCertificate({
    projectKey: 'QA',
    releaseVersion: 'CardioPulse-v2.4.0-RC2'
  });
  assert.equal(postEditArchive.success, false);
  assert.equal(postEditArchive.blocked, true);
  assert.ok(postEditArchive.criticalBlockers.some((b) => b.code === 'HAZARD_DRIFT'));
  assert.ok(postEditArchive.criticalBlockers.some((b) => b.code === 'UNVERIFIED_REQUIREMENT'));
});

test('E2E-2. [R3 P0-1b] editing requirement 1 day later and ONLY re-reviewing hazard (no re-test) MUST still block archiving', async () => {
  const env = createVirtualAtlassianEnv({ projectKey: 'QA', twgOwnersOnAllDocs: true });
  await env.kvsRepo.setProjectConfig('QA', { allowedSpaceIds: ['sp-eng'] });
  env.addDoc('701', 'ISO 14971 Hazard Analysis (HAZ-01)', '<p>HAZ-01</p>', '2026-12-10T10:00:00.000Z');
  env.addDoc('702', 'Clinical Release SOP (SOP-01)', '<p>SOP-01</p>', '2026-12-10T10:00:00.000Z');
  env.addIssue('QA-1', '[REQ-101] Bolus Clamp 10.0 mL/hr HAZ-01', 'Upper bound is 10.0 mL/hr.', {
    labels: ['iec-62304', 'class-c'],
    updated: '2026-12-10T09:50:00.000Z'
  });
  env.addIssue('QA-2', '[VER-201] HIL Bolus Test (QA-1)', 'Tests QA-1', {
    labels: ['verification', 'class-c'],
    statusCat: 'done',
    statusName: 'Done'
  });

  await env.service.recordVerificationEvidence({
    projectKey: 'QA',
    issueKey: 'QA-2',
    protocolId: 'SVP-01',
    outcome: 'PASSED',
    releaseVersion: 'CardioPulse-v2.4.0-RC2',
    buildRef: 'rc2@sha1',
    evidenceRef: 'HIL-run-100',
    notes: '10.0 mL/hr test passed.'
  });

  // 1 day later, edit QA-1 to 12.5 mL/hr
  const qa1 = env.issues.get('QA-1');
  qa1.fields.summary = '[REQ-101] Bolus Clamp 12.5 mL/hr HAZ-01';
  qa1.fields.updated = '2026-12-11T10:00:00.000Z';

  // Remediate ONLY Hazard Drift (WITHOUT re-testing QA-2!)
  const hazRes = await env.service.remediateHazardDrift({
    projectKey: 'QA',
    pageId: '701',
    requirementKey: 'QA-1',
    determination: 'ACCEPTABLE',
    rationale: 'Human QA confirmed 12.5 mL/hr risk control acceptable pending fresh HIL test.'
  });
  assert.equal(hazRes.success, true);

  // Archiving MUST STILL BE BLOCKED because QA-2 only verified old 10.0 mL/hr revision!
  const blockedRes = await env.service.issueReleaseCertificate({
    projectKey: 'QA',
    releaseVersion: 'CardioPulse-v2.4.0-RC2'
  });
  assert.equal(blockedRes.success, false);
  assert.equal(blockedRes.criticalBlockers.some((b) => b.code === 'HAZARD_DRIFT'), false);
  assert.equal(blockedRes.criticalBlockers.some((b) => b.code === 'UNVERIFIED_REQUIREMENT'), true);

  // Now re-run verification on updated QA-1 -> archiving SUCCEEDS!
  await env.service.recordVerificationEvidence({
    projectKey: 'QA',
    issueKey: 'QA-2',
    protocolId: 'SVP-01',
    outcome: 'PASSED',
    releaseVersion: 'CardioPulse-v2.4.0-RC2',
    buildRef: 'rc2@sha2',
    evidenceRef: 'HIL-run-101',
    notes: 'Fresh 12.5 mL/hr HIL clamp cycles passed.'
  });

  const okRes = await env.service.issueReleaseCertificate({
    projectKey: 'QA',
    releaseVersion: 'CardioPulse-v2.4.0-RC2'
  });
  assert.equal(okRes.success, true);
  assert.equal(okRes.integrityCheck.valid, true);
});

test('E2E-3. [R3 P0-1c] 1-to-many verification tracks EVERY linked requirement revision independently', async () => {
  const env = createVirtualAtlassianEnv({ projectKey: 'QA', twgOwnersOnAllDocs: true });
  await env.kvsRepo.setProjectConfig('QA', { allowedSpaceIds: ['sp-eng'] });
  env.addDoc('701', 'ISO 14971 Hazard Analysis (HAZ-01 HAZ-02)', '<p>HAZ-01 HAZ-02</p>', '2026-12-10T10:00:00.000Z');
  env.addDoc('702', 'Clinical Release SOP (SOP-01)', '<p>SOP-01</p>', '2026-12-10T10:00:00.000Z');
  env.addIssue('QA-1', '[REQ-101] Sensor A HAZ-01', 'Spec A v1', { labels: ['iec-62304', 'class-c'], updated: '2026-12-10T09:50:00.000Z' });
  env.addIssue('QA-2', '[REQ-102] Sensor B HAZ-02', 'Spec B v1', { labels: ['iec-62304', 'class-c'], updated: '2026-12-10T09:50:00.000Z' });
  env.addIssue('QA-20', '[VER-201] Combined HIL Suite (QA-1, QA-2)', 'Covers QA-1 and QA-2', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

  const rec = await env.service.recordVerificationEvidence({
    projectKey: 'QA',
    issueKey: 'QA-20',
    protocolId: 'SVP-SHARED',
    outcome: 'PASSED',
    releaseVersion: 'RC2',
    buildRef: 'rc2@1',
    evidenceRef: 'HIL-200',
    notes: 'Combined suite passed for QA-1 and QA-2.'
  });
  assert.deepEqual(rec.record.verifiedRequirementKeys, ['QA-1', 'QA-2']);

  // Edit ONLY QA-2
  const qa2 = env.issues.get('QA-2');
  qa2.fields.description = textToAdf('Spec B v2 updated threshold');

  const audit = await env.service.runProjectAudit({ projectKey: 'QA', releaseVersion: 'RC2' });
  assert.equal(audit.requirements.find((r) => r.key === 'QA-1').isVerified, true);
  assert.equal(audit.requirements.find((r) => r.key === 'QA-2').isVerified, false);
  assert.equal(audit.canCertify, false);
});

test('E2E-4. [R3 P0-2] KVS ledger coverage: 2,000 events passes, 2,001 events (with #2001 FAILED) & duplicate cursor MUST force INCOMPLETE_SCAN and block archiving', async () => {
  // Case A: Exactly 2,000 verification records (100 rounds x 20) -> COMPLETE & certifies!
  {
    const env = createVirtualAtlassianEnv({ projectKey: 'QA', twgOwnersOnAllDocs: true });
    await env.kvsRepo.setProjectConfig('QA', { allowedSpaceIds: ['sp-eng'] });
    env.addDoc('701', 'ISO 14971 Hazard Analysis (HAZ-01)', '<p>HAZ-01</p>', '2026-12-10T10:00:00.000Z');
    env.addDoc('702', 'Clinical Release SOP (SOP-01)', '<p>SOP-01</p>', '2026-12-10T10:00:00.000Z');
    env.addIssue('QA-1', '[REQ-101] Alarm HAZ-01', 'Spec 1', { labels: ['iec-62304', 'class-c'], updated: '2026-12-10T09:50:00.000Z' });
    env.addIssue('QA-2', '[VER-201] HIL Test QA-1', 'Verifies QA-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

    const rec = await env.service.recordVerificationEvidence({
      projectKey: 'QA',
      issueKey: 'QA-2',
      protocolId: 'SVP-01',
      outcome: 'PASSED',
      releaseVersion: 'RC2',
      buildRef: 'rc2@1',
      evidenceRef: 'HIL-1',
      notes: 'Valid RC2 pass.'
    });
    const reqRevs = rec.record.requirementRevisions;

    // Populate 1,999 additional historical RC2 records on an unrelated historical issue key so total KVS keys = 2,000
    for (let i = 1; i <= 1999; i++) {
      const k = `clingate:ver:QA:QA-999:evt-${String(i).padStart(4, '0')}`;
      env.kvsMap.set(k, {
        issueKey: 'QA-999',
        eventId: `evt-${String(i).padStart(4, '0')}`,
        protocolId: 'SVP-HIST',
        outcome: 'PASSED',
        releaseVersion: 'RC2',
        buildRef: 'rc2@1',
        evidenceRef: `HIST-${i}`,
        requirementRevisions: reqRevs,
        recordedAt: '2026-12-10T08:00:00.000Z'
      });
    }

    const res2000 = await env.service.issueReleaseCertificate({ projectKey: 'QA', releaseVersion: 'RC2' });
    assert.equal(res2000.success, true);

    // Case B: Add record #2,001 (a latest FAILED on QA-2 sorted past index 2,000!) -> MUST trigger INCOMPLETE_SCAN and BLOCK!
    env.kvsMap.set('clingate:ver:QA:ZZ-FAIL-QA-2:zzz-2001', {
      issueKey: 'QA-2',
      eventId: 'zzz-2001',
      protocolId: 'SVP-01',
      outcome: 'FAILED',
      releaseVersion: 'RC2',
      buildRef: 'rc2@1',
      evidenceRef: 'HIL-FAIL-2001',
      requirementRevisions: reqRevs,
      recordedAt: '2026-12-10T15:00:00.000Z'
    });

    const res2001 = await env.service.issueReleaseCertificate({ projectKey: 'QA', releaseVersion: 'RC2' });
    assert.equal(res2001.success, false);
    assert.equal(res2001.verdict, 'INCOMPLETE_SCAN');
    assert.equal(res2001.scanCoverage.complete, false);
    assert.equal(res2001.scanCoverage.kvsTruncated, true);
    assert.equal(res2001.scanCoverage.kvsLedgers.verifications.complete, false);
  }

  // Case C: Duplicate KVS pagination cursor -> MUST force INCOMPLETE_SCAN and BLOCK!
  {
    const env = createVirtualAtlassianEnv({ projectKey: 'QA', twgOwnersOnAllDocs: true, duplicateKvsCursor: true });
    await env.kvsRepo.setProjectConfig('QA', { allowedSpaceIds: ['sp-eng'] });
    env.addDoc('701', 'ISO 14971 Hazard Analysis (HAZ-01)', '<p>HAZ-01</p>', '2026-12-10T10:00:00.000Z');
    env.addIssue('QA-1', '[REQ-101] Alarm HAZ-01', 'Spec 1', { labels: ['iec-62304', 'class-c'], updated: '2026-12-10T09:50:00.000Z' });
    env.addIssue('QA-2', '[VER-201] HIL Test QA-1', 'Verifies QA-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
    await env.service.recordVerificationEvidence({
      projectKey: 'QA',
      issueKey: 'QA-2',
      protocolId: 'SVP-01',
      outcome: 'PASSED',
      releaseVersion: 'RC2',
      buildRef: 'rc2@1',
      evidenceRef: 'HIL-1',
      notes: 'Valid pass before cursor loop.'
    });

    const dupRes = await env.service.issueReleaseCertificate({ projectKey: 'QA', releaseVersion: 'RC2' });
    assert.equal(dupRes.success, false);
    assert.equal(dupRes.verdict, 'INCOMPLETE_SCAN');
    assert.equal(dupRes.scanCoverage.kvsTruncated, true);
    assert.match(dupRes.scanCoverage.kvsLedgers.verifications.truncationReason, /duplicate/i);
  }
});

test('E2E-5. [R3 P1-1] targetBuildRef blocks rebuild mismatch under same RC2 tag & missing releaseVersion rejects archive', async () => {
  const env = createVirtualAtlassianEnv({ projectKey: 'QA', twgOwnersOnAllDocs: true });
  await env.kvsRepo.setProjectConfig('QA', { allowedSpaceIds: ['sp-eng'] });
  env.addDoc('701', 'ISO 14971 Hazard Analysis (HAZ-01)', '<p>HAZ-01</p>', '2026-12-10T10:00:00.000Z');
  env.addDoc('702', 'Clinical Release SOP (SOP-01)', '<p>SOP-01</p>', '2026-12-10T10:00:00.000Z');
  env.addIssue('QA-1', '[REQ-101] Alarm HAZ-01', 'Spec 1', { labels: ['iec-62304', 'class-c'], updated: '2026-12-10T09:50:00.000Z' });
  env.addIssue('QA-2', '[VER-201] HIL Test QA-1', 'Verifies QA-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

  await env.service.recordVerificationEvidence({
    projectKey: 'QA',
    issueKey: 'QA-2',
    protocolId: 'SVP-01',
    outcome: 'PASSED',
    releaseVersion: 'RC2',
    buildRef: 'rc2@build-A',
    evidenceRef: 'HIL-A',
    notes: 'Verified build-A cleanly.'
  });

  // Omitting releaseVersion MUST fail validation!
  const noReleaseRes = await env.service.issueReleaseCertificate({ projectKey: 'QA' });
  assert.equal(noReleaseRes.success, false);
  assert.equal(noReleaseRes.status, 'VALIDATION_ERROR');

  // Locking targetBuildRef to rc2@build-B when only rc2@build-A passed MUST BLOCK!
  const wrongBuildRes = await env.service.issueReleaseCertificate({
    projectKey: 'QA',
    releaseVersion: 'RC2',
    targetBuildRef: 'rc2@build-B'
  });
  assert.equal(wrongBuildRes.success, false);
  assert.equal(wrongBuildRes.blocked, true);

  // Re-verifying rc2@build-B unlocks archiving and embeds targetBuildRef in certificate!
  await env.service.recordVerificationEvidence({
    projectKey: 'QA',
    issueKey: 'QA-2',
    protocolId: 'SVP-01',
    outcome: 'PASSED',
    releaseVersion: 'RC2',
    buildRef: 'rc2@build-B',
    evidenceRef: 'HIL-B',
    notes: 'Verified build-B cleanly.'
  });

  const okBuildRes = await env.service.issueReleaseCertificate({
    projectKey: 'QA',
    releaseVersion: 'RC2',
    targetBuildRef: 'rc2@build-B'
  });
  assert.equal(okBuildRes.success, true);
  assert.equal(okBuildRes.certificate.targetBuildRef, 'rc2@build-B');
  assert.equal(okBuildRes.certificate.evidenceSnapshot.targetBuildRef, 'rc2@build-B');
  assert.equal(okBuildRes.integrityCheck.valid, true);
});

test('E2E-6. [R3 P1-2] real demoSeeder -> audit -> remediate -> archive produces exact calibrated scores (68->94 without Graph, 74->100 with Graph)', async () => {
  const env = createVirtualAtlassianEnv({ projectKey: 'PLAT', twgOwnersOnAllDocs: false });

  const demo = await env.service.runDemoSeed({ projectKey: 'PLAT', siteUrl: 'https://demo.atlassian.net' });

  // 1. Freshly seeded without Graph owners: exact 3 Class-C blockers, score 68/100!
  const auditNoOwners = await env.service.runProjectAudit({ projectKey: 'PLAT', releaseVersion: DEMO_TARGET_RELEASE });
  assert.equal(auditNoOwners.verdict, 'BLOCKED');
  assert.equal(auditNoOwners.blockers.length, 3);
  assert.equal(auditNoOwners.warnings.length, 0);
  assert.equal(auditNoOwners.score, 68);
  assert.equal(auditNoOwners.teamworkGraphMetrics.graphOwnershipPoints, 0);

  // 2. With live Graph owners on all 3 docs: exact score 74/100!
  env.setTwgOwners(true);
  const auditWithOwners = await env.service.runProjectAudit({ projectKey: 'PLAT', releaseVersion: DEMO_TARGET_RELEASE });
  assert.equal(auditWithOwners.score, 74);
  assert.equal(auditWithOwners.teamworkGraphMetrics.graphOwnershipPoints, 6);

  // 3. Remediate all 3 blockers using the real service write functions
  const hazRes = await env.service.remediateHazardDrift({
    projectKey: 'PLAT',
    pageId: demo.confluencePages.hazardPageId,
    requirementKey: demo.issues.req102,
    determination: 'ACCEPTABLE',
    rationale: '[Synthetic Demo Review] Verified 12.5 mL/hr bolus dual-channel hardware clamp acceptable.'
  });
  assert.equal(hazRes.success, true);

  const verRes = await env.service.recordVerificationEvidence({
    projectKey: 'PLAT',
    issueKey: demo.issues.ver203,
    protocolId: 'SVP-2.4-TC09',
    outcome: 'PASSED',
    releaseVersion: DEMO_TARGET_RELEASE,
    buildRef: DEMO_TARGET_BUILD,
    evidenceRef: 'DEMO-SYNTHETIC://hil/SVP-2.4-TC09-rc2',
    notes: '[Synthetic Demo Evidence] Passed RC2 12.5 mL/hr HIL safety boundary test.',
    closeJiraIssue: true
  });
  assert.equal(verRes.success, true);

  const capaRes = await env.service.mitigateCapa({
    projectKey: 'PLAT',
    issueKey: demo.issues.capa09,
    mitigationSummary: '[Synthetic Demo Mitigation] 60Hz digital notch filter validated at 38 BPM.',
    closeJiraIssue: true
  });
  assert.equal(capaRes.success, true);

  // 4. Verify cleared score: 94 without Graph owners, 100 with Graph owners, and build-locked archive passes!
  env.setTwgOwners(false);
  const clearedNoOwners = await env.service.runProjectAudit({
    projectKey: 'PLAT',
    releaseVersion: DEMO_TARGET_RELEASE,
    targetBuildRef: DEMO_TARGET_BUILD
  });
  assert.equal(clearedNoOwners.canCertify, true);
  assert.equal(clearedNoOwners.score, 94);

  env.setTwgOwners(true);
  const archived = await env.service.issueReleaseCertificate({
    projectKey: 'PLAT',
    releaseVersion: DEMO_TARGET_RELEASE,
    targetBuildRef: DEMO_TARGET_BUILD,
    publishToConfluence: true
  });
  assert.equal(archived.success, true);
  assert.equal(archived.certificate.score, 100);
  assert.equal(archived.integrityCheck.valid, true);
  assert.equal(archived.steps.confluencePublished, true);

  const verifyAgain = await env.service.verifyStoredCertificate({
    projectKey: 'PLAT',
    sha256: archived.certificate.sha256
  });
  assert.equal(verifyAgain.valid, true);
  assert.equal(verifyAgain.verificationStatus, 'VERIFIED');
});

test('E2E-7. [R4 Codex] multi-protocol VER with Protocol A FAILED then Protocol B PASSED keeps verified=false AND latestOutcome=FAILED (never contradictory PASSED)', async () => {
  const env = createVirtualAtlassianEnv({ projectKey: 'QA', twgOwnersOnAllDocs: true });
  await env.kvsRepo.setProjectConfig('QA', { allowedSpaceIds: ['sp-eng'] });
  env.addDoc('701', 'ISO 14971 Hazard Analysis (HAZ-01)', '<p>HAZ-01 clamp</p>', '2026-12-10T10:00:00.000Z');
  env.addDoc('702', 'Clinical Release SOP (SOP-01)', '<p>SOP-01</p>', '2026-12-10T10:00:00.000Z');
  env.addIssue('QA-1', '[REQ-101] Bolus Clamp HAZ-01', 'Upper bound 10.0 mL/hr.', {
    labels: ['iec-62304', 'class-c'],
    updated: '2026-12-10T09:50:00.000Z'
  });
  env.addIssue('QA-2', '[VER-201] Multi-protocol HIL suite for QA-1', 'Tests QA-1 across TC01 & TC02.', {
    labels: ['verification', 'class-c'],
    links: [{ outwardIssue: { key: 'QA-1' } }]
  });

  // Protocol A fails first, then Protocol B passes later
  await env.service.recordVerificationEvidence({
    projectKey: 'QA',
    issueKey: 'QA-2',
    protocolId: 'SVP-2.4-TC01',
    outcome: 'FAILED',
    releaseVersion: 'CardioPulse-v2.4.0-RC2',
    buildRef: 'fw@sha-rc2',
    evidenceRef: 'CI-RUN-1001',
    notes: 'TC01 overshot latency threshold at 168ms.'
  });
  await env.service.recordVerificationEvidence({
    projectKey: 'QA',
    issueKey: 'QA-2',
    protocolId: 'SVP-2.4-TC02',
    outcome: 'PASSED',
    releaseVersion: 'CardioPulse-v2.4.0-RC2',
    buildRef: 'fw@sha-rc2',
    evidenceRef: 'CI-RUN-1002',
    notes: 'TC02 passed nominal load checks.'
  });

  const audit = await env.service.runProjectAudit({ projectKey: 'QA', releaseVersion: 'CardioPulse-v2.4.0-RC2' });
  const ver = audit.verifications.find((v) => v.key === 'QA-2');
  assert.equal(ver.verified, false);
  assert.equal(ver.latestOutcome, 'FAILED');
  assert.equal(audit.canCertify, false);
});

test('E2E-8. [R4 Codex] configureProjectConfluenceScope authorizes caller via Jira project access before writing KVS', async () => {
  const env = createVirtualAtlassianEnv({
    projectKey: 'QA',
    depOverrides: {
      getProjectDetails: async (pk) => (pk === 'QA' ? { key: 'QA', name: 'Clinical Software' } : null)
    }
  });

  const denied = await env.service.configureProjectConfluenceScope({ projectKey: 'SECRET', spaceIds: ['sp-eng'] });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 'PROJECT_ACCESS_DENIED');
  assert.equal(await env.kvsRepo.getProjectConfig('SECRET'), null);

  const allowed = await env.service.configureProjectConfluenceScope({ projectKey: 'QA', spaceIds: ['sp-eng'] });
  assert.equal(allowed.ok, true);
  assert.deepEqual((await env.kvsRepo.getProjectConfig('QA')).allowedSpaceIds, ['sp-eng']);
});

test('E2E-9. [R4 Codex] recordVerificationEvidence fails closed when Jira requirement lookup fails (never writes orphaned zero-revision evidence)', async () => {
  const env = createVirtualAtlassianEnv({
    projectKey: 'QA',
    depOverrides: {
      searchProjectIssues: async () => {
        throw new Error('Jira 503 transient outage');
      }
    }
  });
  env.addIssue('QA-1', '[REQ-101] Alarm latency', 'Latency < 150ms.', { labels: ['iec-62304', 'class-c'] });
  env.addIssue('QA-2', '[VER-201] HIL check for QA-1', 'Tests QA-1.', {
    labels: ['verification', 'class-c'],
    links: [{ outwardIssue: { key: 'QA-1' } }]
  });

  const res = await env.service.recordVerificationEvidence({
    projectKey: 'QA',
    issueKey: 'QA-2',
    protocolId: 'SVP-2.4-TC01',
    outcome: 'PASSED',
    releaseVersion: 'CardioPulse-v2.4.0-RC2',
    buildRef: 'fw@sha-rc2',
    evidenceRef: 'CI-RUN-2001',
    notes: 'HIL run passed all cycles.'
  });
  assert.equal(res.success, false);
  assert.equal(res.status, 'JIRA_SEARCH_ERROR');
  const ledger = await env.kvsRepo.getVerificationLedgerWithCoverage('QA');
  assert.deepEqual(ledger.data, {});
});

test('E2E-10. [R4 Codex] verifyStoredCertificate returns INCOMPLETE_SCAN (never false NOT_FOUND) when KVS certificate scan fails or truncates', async () => {
  const env = createVirtualAtlassianEnv({
    projectKey: 'QA',
    depOverrides: {
      getReleaseCertificatesWithCoverage: async () => ({
        data: [],
        coverage: { kvsTruncated: true, errors: ['KVS read timeout'] }
      })
    }
  });

  const res = await env.service.verifyStoredCertificate({ projectKey: 'QA', sha256: 'deadbeef' });
  assert.equal(res.valid, false);
  assert.equal(res.verificationStatus, 'INCOMPLETE_SCAN');
});

test('E2E-11. [R4 Codex] inspectConfluencePageContext fails closed with jiraAuditComplete=false when Jira reverse-trace lookup throws', async () => {
  const env = createVirtualAtlassianEnv({
    projectKey: 'QA',
    depOverrides: {
      searchProjectIssues: async () => {
        throw new Error('Jira permission revoked');
      }
    }
  });
  env.addDoc('701', 'ISO 14971 Hazard Analysis (HAZ-01)', '<p>HAZ-01</p>');

  const radar = await env.service.inspectConfluencePageContext({ pageId: '701', projectKey: 'QA' });
  assert.equal(radar.jiraAuditComplete, false);
  assert.ok(radar.jiraAuditError);
  assert.equal(radar.hasDrift, false);
});
