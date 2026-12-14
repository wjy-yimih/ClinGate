import test from 'node:test';
import assert from 'node:assert/strict';
import { searchProjectIssues, buildProjectIssuesJql } from '../src/services/jiraClient.js';
import { listConfluencePages } from '../src/services/confluenceClient.js';
import { createKvsStore } from '../src/services/kvsStore.js';
import { seedCardioPulseDemo } from '../src/services/demoSeeder.js';

function makeJsonResponse(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return JSON.stringify(obj);
    }
  };
}

/**
 * In-memory KVS mock with artificial async delay to surface real read-modify-write race conditions.
 */
function createDelayedMockKvs({ withQuery = true, delayMs = 8 } = {}) {
  const map = new Map();
  const sleep = () => new Promise((r) => setTimeout(r, delayMs));

  const store = {
    async get(key) {
      await sleep();
      const v = map.get(key);
      return v === undefined ? undefined : structuredClone(v);
    },
    async set(key, value) {
      await sleep();
      map.set(key, structuredClone(value));
    },
    _dump: () => map
  };

  if (withQuery) {
    store.query = () => {
      let prefix = '';
      let limit = 20;
      let cursor = null;
      const builder = {
        where(_prop, cond) {
          if (cond?.condition === 'BEGINS_WITH') {
            prefix = String(cond.values?.[0] || '');
          }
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
          await sleep();
          const matching = [...map.entries()]
            .filter(([k]) => k.startsWith(prefix))
            .sort((a, b) => a[0].localeCompare(b[0]));
          const start = cursor ? Number(cursor) : 0;
          const slice = matching.slice(start, start + limit);
          const nextCursor = start + limit < matching.length ? String(start + limit) : undefined;
          return {
            results: slice.map(([key, value]) => ({ key, value: structuredClone(value) })),
            nextCursor
          };
        }
      };
      return builder;
    };
  }

  return store;
}

test('S1. [R2 P0-3] Jira short pages (10/page across 101 issues) fetch ALL 101 issues including #101 CAPA', async () => {
  const total = 101;
  const allIssues = Array.from({ length: total }, (_, i) => ({
    id: String(i + 1),
    key: `QA-${i + 1}`,
    fields: { summary: i === 100 ? '[CAPA-101] Critical Field Alert' : `[REQ-${i + 1}] Req` }
  }));

  const res = await searchProjectIssues('QA', 500, {
    pageSize: 100,
    maxRounds: 25,
    requestJiraFn: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      const offset = body.nextPageToken ? Number(body.nextPageToken.replace('tok-', '')) : 0;
      const batch = allIssues.slice(offset, offset + 10); // Server forces short pages of 10!
      const nextOffset = offset + batch.length;
      const hasMore = nextOffset < total;
      return makeJsonResponse({
        issues: batch,
        isLast: !hasMore,
        nextPageToken: hasMore ? `tok-${nextOffset}` : undefined
      });
    }
  });

  assert.equal(res.truncated, false);
  assert.equal(res.totalFetched, 101);
  assert.equal(res.issues.some((i) => i.key === 'QA-101'), true);
});

test('S2. [R2 P0-3] Jira pagination fails closed on round-budget exhaustion, empty-page stall, and duplicate cursor', async () => {
  // 1. Round budget exhausted while nextPageToken still active -> MUST mark truncated=true
  const budgetRes = await searchProjectIssues('QA', 500, {
    maxRounds: 4,
    requestJiraFn: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      const page = body.nextPageToken ? Number(body.nextPageToken) : 1;
      return makeJsonResponse({
        issues: [{ id: String(page), key: `QA-${page}` }],
        isLast: false,
        nextPageToken: String(page + 1)
      });
    }
  });
  assert.equal(budgetRes.truncated, true);
  assert.match(budgetRes.truncationReason, /round budget/i);

  // 2. Empty pages with active cursor -> MUST mark truncated=true
  const emptyRes = await searchProjectIssues('QA', 500, {
    maxConsecutiveEmptyPages: 2,
    requestJiraFn: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      const page = body.nextPageToken ? Number(body.nextPageToken) : 1;
      return makeJsonResponse({
        issues: [],
        isLast: false,
        nextPageToken: String(page + 1)
      });
    }
  });
  assert.equal(emptyRes.truncated, true);
  assert.match(emptyRes.truncationReason, /empty page/i);

  // 3. Duplicate cursor -> MUST abort immediately with truncated=true
  const dupRes = await searchProjectIssues('QA', 500, {
    requestJiraFn: async () =>
      makeJsonResponse({
        issues: [{ id: '1', key: 'QA-1' }],
        isLast: false,
        nextPageToken: 'stuck-cursor'
      })
  });
  assert.equal(dupRes.truncated, true);
  assert.match(dupRes.truncationReason, /duplicate/i);
});

test('S3. [R2 P0-3] Confluence pagination handles short pages cleanly and fails closed on budget/duplicate/empty stalls', async () => {
  const total = 65;
  const pages = Array.from({ length: total }, (_, i) => ({
    id: String(1000 + i),
    title: `Doc ${i + 1}`,
    version: { number: 1 }
  }));

  const okRes = await listConfluencePages('space-1', 250, {
    maxRounds: 20,
    requestConfluenceFn: async (routeObj) => {
      const urlStr = String(routeObj?.value || routeObj || '');
      const m = urlStr.match(/cursor=([^&]+)/);
      const offset = m ? Number(decodeURIComponent(m[1])) : 0;
      const batch = pages.slice(offset, offset + 10); // Short page of 10!
      const next = offset + batch.length;
      return makeJsonResponse({
        results: batch,
        _links: next < total ? { next: `/wiki/api/v2/spaces/space-1/pages?cursor=${next}` } : {}
      });
    }
  });
  assert.equal(okRes.truncated, false);
  assert.equal(okRes.totalFetched, 65);

  const dupRes = await listConfluencePages('space-1', 250, {
    requestConfluenceFn: async () =>
      makeJsonResponse({
        results: [{ id: '1', title: 'Loop' }],
        _links: { next: '/wiki/api/v2/spaces/space-1/pages?cursor=same-token' }
      })
  });
  assert.equal(dupRes.truncated, true);
  assert.match(dupRes.truncationReason, /duplicate/i);

  const emptyStallRes = await listConfluencePages('space-1', 250, {
    maxConsecutiveEmptyPages: 2,
    requestConfluenceFn: async (routeObj) => {
      const urlStr = String(routeObj?.value || routeObj || '');
      const m = urlStr.match(/cursor=([^&]+)/);
      const n = m ? Number(decodeURIComponent(m[1])) + 1 : 1;
      return makeJsonResponse({
        results: [],
        _links: { next: `/wiki/api/v2/spaces/space-1/pages?cursor=${n}` }
      });
    }
  });
  assert.equal(emptyStallRes.truncated, true);
  assert.match(emptyStallRes.truncationReason, /empty page/i);
});

test('S4. [R2 P0-7] concurrent saveVerificationRecord & saveReleaseCertificate NEVER lose writes and deduplicate retries (both query & get/set-only stores)', async () => {
  for (const withQuery of [true, false]) {
    const mockStore = createDelayedMockKvs({ withQuery, delayMs: 10 });
    const repo = createKvsStore(mockStore);

    const rec1 = {
      protocolId: 'SVP-1',
      outcome: 'PASSED',
      releaseVersion: 'RC2',
      buildRef: 'b1',
      evidenceRef: 'CI-1',
      notes: 'Passed QA-201 test run cleanly',
      recordedAt: '2026-12-11T10:00:00.000Z'
    };
    const rec2 = {
      protocolId: 'SVP-2',
      outcome: 'PASSED',
      releaseVersion: 'RC2',
      buildRef: 'b2',
      evidenceRef: 'CI-2',
      notes: 'Passed QA-202 test run cleanly',
      recordedAt: '2026-12-11T10:00:01.000Z'
    };

    // Concurrent writes to QA-201, QA-202, plus an exact duplicate retry of QA-201!
    await Promise.all([
      repo.saveVerificationRecord('QA', 'QA-201', rec1),
      repo.saveVerificationRecord('QA', 'QA-202', rec2),
      repo.saveVerificationRecord('QA', 'QA-201', rec1)
    ]);

    const ledger = await repo.getVerificationLedger('QA');
    assert.equal(ledger['QA-201']?.length, 1, `withQuery=${withQuery}: duplicate write must not double`);
    assert.equal(ledger['QA-202']?.length, 1, `withQuery=${withQuery}: concurrent write must not be lost`);

    // Concurrent certificate writes must both be retrievable
    await Promise.all([
      repo.saveReleaseCertificate('QA', { sha256: 'hash-aaa', releaseVersion: 'RC1', issuedAt: '2026-12-10T00:00:00.000Z' }),
      repo.saveReleaseCertificate('QA', { sha256: 'hash-bbb', releaseVersion: 'RC2', issuedAt: '2026-12-11T00:00:00.000Z' })
    ]);

    const certs = await repo.getReleaseCertificates('QA');
    assert.deepEqual(
      certs.map((c) => c.sha256).sort(),
      ['hash-aaa', 'hash-bbb'],
      `withQuery=${withQuery}: concurrent certificate writes must all be preserved`
    );
  }
});

test('S5. [R2 P1-1] demoSeeder handles read-only space fallback, mid-seed failure without clobbering existing KVS, and repeated seeding cleanly', async () => {
  const mockStore = createDelayedMockKvs({ withQuery: true, delayMs: 2 });
  const repo = createKvsStore(mockStore);

  // Pre-existing real certificate & demoState MUST survive failures and repeated seeding!
  await repo.saveReleaseCertificate('MED', {
    sha256: 'existing-real-cert',
    releaseVersion: 'CardioPulse-v2.3.0',
    issuedAt: '2026-11-15T00:00:00.000Z'
  });
  await repo.setDemoState('MED', { batchId: 'PRIOR-BATCH', seededAt: '2026-11-15T00:00:00.000Z' });

  // 1. Mid-seed failure at 3rd Jira issue MUST NOT overwrite prior demoState or certificates
  let issueSeq = 0;
  let pageSeq = 0;
  await assert.rejects(
    () =>
      seedCardioPulseDemo({
        projectKey: 'MED',
        siteUrl: 'https://example.atlassian.net',
        accountId: 'acc-1',
        deps: {
          getProjectDetails: async () => ({ key: 'MED', name: 'Med' }),
          listConfluenceSpaces: async () => [
            { id: 'sp-ro', name: 'ReadOnly', type: 'global', status: 'current' },
            { id: 'sp-rw', name: 'Engineering', type: 'global', status: 'current' }
          ],
          createConfluencePage: async ({ spaceId, title }) => {
            if (spaceId === 'sp-ro') throw new Error('403 Forbidden');
            pageSeq += 1;
            return { id: String(500 + pageSeq), title, _links: { webui: `/pages/${500 + pageSeq}` } };
          },
          createIssue: async () => {
            issueSeq += 1;
            if (issueSeq === 3) throw new Error('503 Jira transient failure');
            return { key: `MED-${issueSeq}` };
          },
          linkIssues: async () => true,
          addRemoteLinkToIssue: async () => true,
          transitionIssueToDone: async () => true,
          saveVerificationRecord: repo.saveVerificationRecord,
          saveHazardBaseline: repo.saveHazardBaseline,
          setDemoState: repo.setDemoState,
          setUserActiveProjectMeta: repo.setUserActiveProjectMeta,
          getProjectConfig: repo.getProjectConfig,
          setProjectConfig: repo.setProjectConfig
        }
      }),
    /503 Jira transient failure/
  );

  // Prior demoState and existing certificate are completely untouched!
  assert.equal((await repo.getDemoState('MED')).batchId, 'PRIOR-BATCH');
  assert.equal((await repo.getReleaseCertificates('MED')).length, 1);

  // 2. Successful seed skipping read-only space -> binds Engineering space & preserves existing certificate
  issueSeq = 10;
  pageSeq = 10;
  const seeded = await seedCardioPulseDemo({
    projectKey: 'MED',
    siteUrl: 'https://example.atlassian.net',
    accountId: 'acc-1',
    deps: {
      getProjectDetails: async () => ({ key: 'MED', name: 'Med' }),
      listConfluenceSpaces: async () => [
        { id: 'sp-ro', name: 'ReadOnly', type: 'global', status: 'current' },
        { id: 'sp-rw', name: 'Engineering', type: 'global', status: 'current' }
      ],
      createConfluencePage: async ({ spaceId, title }) => {
        if (spaceId === 'sp-ro') throw new Error('403 Forbidden');
        pageSeq += 1;
        return { id: String(600 + pageSeq), title, _links: { webui: `/pages/${600 + pageSeq}` } };
      },
      createIssue: async () => {
        issueSeq += 1;
        return { key: `MED-${issueSeq}` };
      },
      linkIssues: async () => true,
      addRemoteLinkToIssue: async () => true,
      transitionIssueToDone: async () => true,
      saveVerificationRecord: repo.saveVerificationRecord,
      saveHazardBaseline: repo.saveHazardBaseline,
      setDemoState: repo.setDemoState,
      setUserActiveProjectMeta: repo.setUserActiveProjectMeta,
      getProjectConfig: repo.getProjectConfig,
      setProjectConfig: repo.setProjectConfig
    }
  });

  assert.equal(seeded.spaceId, 'sp-rw');
  assert.equal(seeded.releaseVersion, 'CardioPulse-v2.4.0-RC2');
  const cfg = await repo.getProjectConfig('MED');
  assert.deepEqual(cfg.allowedSpaceIds, ['sp-rw']);
  const ledger = await repo.getVerificationLedger('MED');
  assert.equal(ledger[seeded.issues.ver201][0].releaseVersion, 'CardioPulse-v2.4.0-RC2');
  assert.equal(ledger[seeded.issues.ver202][0].releaseVersion, 'CardioPulse-v2.4.0-RC2');
  assert.equal(ledger[seeded.issues.ver203][0].releaseVersion, 'CardioPulse-v2.4.0-RC1');
  // Pre-existing certificate still intact!
  assert.equal((await repo.getReleaseCertificates('MED'))[0].sha256, 'existing-real-cert');
});

test('S6. buildProjectIssuesJql scopes clinical queries server-side with escaped hyphen phrases and preserves full scan in all mode', async () => {
  const allJql = buildProjectIssuesJql('PLAT', { scopeMode: 'all' });
  assert.equal(allJql, 'project = "PLAT" ORDER BY created DESC');

  const clinJql = buildProjectIssuesJql('PLAT', {
    scopeMode: 'clinical',
    includeIssueKeys: ['PLAT-33517', 'PLAT-33518', 'bad key; DROP']
  });
  assert.match(clinJql, /^project = "PLAT" AND \(/);
  assert.ok(clinJql.includes('labels in ("iec-62304"'));
  assert.ok(clinJql.includes('summary ~ "\\"REQ-\\""'));
  assert.ok(clinJql.includes('text ~ "\\"IEC 62304\\""'));
  assert.ok(clinJql.includes('key in (PLAT-33517, PLAT-33518)'));
  assert.ok(!clinJql.includes('DROP'), 'malformed keys must be stripped');

  let sentJql = '';
  const res = await searchProjectIssues('PLAT', 500, {
    scopeMode: 'clinical',
    includeIssueKeys: ['PLAT-33517'],
    requestJiraFn: async (_url, opts) => {
      sentJql = JSON.parse(opts.body).jql;
      return makeJsonResponse({ issues: [{ key: 'PLAT-33517', fields: { summary: '[REQ-101]' } }] });
    }
  });
  assert.equal(res.truncated, false);
  assert.equal(res.issues.length, 1);
  assert.equal(sentJql, buildProjectIssuesJql('PLAT', { scopeMode: 'clinical', includeIssueKeys: ['PLAT-33517'] }));
});
