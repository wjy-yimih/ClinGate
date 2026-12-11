import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateClinicalCompliance,
  detectSafetyClass,
  detectClinicalRole,
  computeAuditHash,
  verifyCertificateIntegrity
} from '../src/engine/complianceEngine.js';
import { stripHtml } from '../src/utils/textUtils.js';

function makeIssue(
  key,
  summary,
  {
    labels = [],
    statusCat = 'new',
    statusName = 'To Do',
    type = 'Task',
    links = [],
    updated = '2026-12-10T10:00:00.000Z'
  } = {}
) {
  return {
    id: key.replace(/\D/g, '') || '100',
    key,
    fields: {
      summary,
      description: summary,
      labels,
      status: { name: statusName, statusCategory: { key: statusCat } },
      issuetype: { name: type },
      updated,
      created: '2026-12-09T10:00:00.000Z',
      issuelinks: links
    }
  };
}

function makeBaseDocs() {
  return [
    {
      id: '9001',
      title: '[ClinGate] ISO 14971 Hazard Analysis — CardioPulse v2.4 (HAZ-01..03)',
      version: { number: 1, createdAt: '2026-12-08T10:00:00.000Z' },
      body: { storage: { value: '<p>HAZ-01 HAZ-02 HAZ-03</p>' } },
      _links: { webui: '/spaces/MED/pages/9001' }
    },
    {
      id: '9002',
      title: '[ClinGate] Clinical Release SOP (SOP-014)',
      version: { number: 1, createdAt: '2026-12-08T10:00:00.000Z' },
      body: { storage: { value: '<p>SOP-014</p>' } },
      _links: { webui: '/spaces/MED/pages/9002' }
    }
  ];
}

const LIVE_TWG = {
  connected: true,
  heartbeatOk: true,
  pageOwnership: { '9001': [{ id: 'u1', name: 'Dr. Lin' }], '9002': [{ id: 'u1', name: 'Dr. Lin' }] },
  pageContributors: { '9001': [{ id: 'u2', name: 'QA Eng' }] },
  linkedPagesMap: {},
  linkedExternalPrs: {},
  summary: { queriesExecuted: 3, queriesSucceeded: 3, totalGraphSignals: 3 }
};

test('1. detects IEC 62304 safety classes and never silently defaults unknown issues to Class-A', () => {
  const reqC = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm Latency < 150ms', { labels: ['class-c', 'iec-62304'] });
  const reqUnknown = makeIssue('MED-9', '[REQ-109] Generic Logging Config', { labels: ['iec-62304'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Bench Verification', { labels: ['verification', 'class-c'] });
  const capa = makeIssue('MED-3', '[CAPA-09] Field Safety Notice', { labels: ['capa', 'class-c'], type: 'Bug' });

  assert.equal(detectSafetyClass(reqC), 'Class-C');
  assert.equal(detectSafetyClass(reqUnknown), 'Unclassified');
  assert.equal(detectClinicalRole(reqC), 'REQUIREMENT');
  assert.equal(detectClinicalRole(ver), 'VERIFICATION');
  assert.equal(detectClinicalRole(capa), 'CAPA');
});

test('2. blocks on Class-C drift, unverified req, and open CAPA, then clears once remediated with ACCEPTABLE decision', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req101 = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm < 150ms HAZ-01', { labels: ['class-c'] });
  const req102 = makeIssue('MED-2', '[REQ-102] Bolus Rate Limiter 12.5 mL/hr HAZ-02', { labels: ['class-c'] });
  const ver201 = makeIssue('MED-3', '[VER-201] HIL Alarm Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
  const ver203 = makeIssue('MED-4', '[VER-203] Bolus Boundary Test MED-2', { labels: ['verification', 'class-c'], statusCat: 'new', statusName: 'To Do' });
  const capa09 = makeIssue('MED-5', '[CAPA-09] Bradycardia Filter Edge Case', { labels: ['capa', 'class-c'], type: 'Bug', statusCat: 'new' });

  const demoState = {
    seededAt: '2026-12-10T10:00:00.000Z',
    issueToPageMap: { 'MED-1': ['9001'], 'MED-2': ['9001'] },
    reqToVerMap: { 'MED-1': ['MED-3'], 'MED-2': ['MED-4'] },
    seededDrifts: { 'MED-2::9001': { driftHours: 38, reason: 'Bolus upper bound increased after HAZ-02 baseline.' } }
  };

  const blockedAudit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [req101, req102, ver201, ver203, capa09],
    confluencePages: [hazardPage, sopPage],
    teamworkGraph: LIVE_TWG,
    verificationLedger: {
      'MED-3': [{ protocolId: 'SVP-TC01', outcome: 'PASSED', buildRef: 'rc2', recordedAt: '2026-12-10T09:00:00.000Z' }]
    },
    demoState
  });

  assert.equal(blockedAudit.verdict, 'BLOCKED');
  assert.equal(blockedAudit.canCertify, false);
  assert.ok(blockedAudit.blockers.length >= 3);

  const clearedAudit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [req101, req102, ver201, ver203, capa09],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    demoState,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedAt: '2026-12-10T11:00:00.000Z' },
      'MED-2::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-3': [{ protocolId: 'SVP-TC01', outcome: 'PASSED', buildRef: 'rc2', recordedAt: '2026-12-10T09:00:00.000Z' }],
      'MED-4': [{ protocolId: 'SVP-TC09', outcome: 'PASSED', buildRef: 'rc2', recordedAt: '2026-12-10T11:05:00.000Z' }]
    },
    capaLedger: {
      'MED-5': { mitigated: true, approvedAt: '2026-12-10T11:06:00.000Z' }
    }
  });

  assert.equal(clearedAudit.verdict, 'CLEARED_TO_SHIP');
  assert.equal(clearedAudit.canCertify, true);
  assert.equal(clearedAudit.blockers.length, 0);
  assert.equal(clearedAudit.score, 100);
});

test('3. [P0 COUNTEREXAMPLE] newer RC2 FAILED supersedes older RC1 PASSED and overrides Jira Done status', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  // Jira VER ticket is still marked Done from RC1!
  const ver = makeIssue('MED-2', '[VER-201] HIL Alarm Test MED-1', {
    labels: ['verification', 'class-c'],
    statusCat: 'done',
    statusName: 'Done'
  });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [
        // Older RC1 PASSED
        { protocolId: 'SVP-2.4-TC01', outcome: 'PASSED', buildRef: 'v2.4.0-rc1', recordedAt: '2026-12-09T10:00:00.000Z' },
        // Newer RC2 FAILED!
        { protocolId: 'SVP-2.4-TC01', outcome: 'FAILED', buildRef: 'v2.4.0-rc2', recordedAt: '2026-12-10T12:00:00.000Z' }
      ]
    }
  });

  assert.equal(audit.requirements[0].isVerified, false);
  assert.equal(audit.verdict, 'BLOCKED');
  assert.equal(audit.canCertify, false);
  assert.ok(audit.blockers.some((b) => b.code === 'UNVERIFIED_REQUIREMENT' && /FAILED/i.test(b.detail)));
});

test('4. [P0 COUNTEREXAMPLE] requirement with 2 linked VER protocols where only 1 passed MUST stay BLOCKED', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const verA = makeIssue('MED-2', '[VER-201] HIL Latency MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
  const verB = makeIssue('MED-3', '[VER-202] Watchdog Failover MED-1', { labels: ['verification', 'class-c'], statusCat: 'new', statusName: 'To Do' });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [req, verA, verB],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-A', outcome: 'PASSED', buildRef: 'rc2', recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  });

  assert.equal(audit.requirements[0].isVerified, false);
  assert.equal(audit.verdict, 'BLOCKED');
  assert.equal(audit.canCertify, false);
});

test('5. [P0 COUNTEREXAMPLE] bare Jira Done ticket with ZERO objective verification records MUST NOT pass', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', {
    labels: ['verification', 'class-c'],
    statusCat: 'done',
    statusName: 'Done'
  });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {}
  });

  assert.equal(audit.requirements[0].isVerified, false);
  assert.equal(audit.verdict, 'BLOCKED');
  assert.equal(audit.canCertify, false);
});

test('6. [P0 COUNTEREXAMPLE] reopened CAPA in Jira overrides stale KVS closure and blocks release', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
  // CAPA was approved at 11:00, then reopened in Jira at 14:00 (statusCategory != done)
  const capa = makeIssue('MED-5', '[CAPA-09] Reopened Safety Alert', {
    labels: ['capa', 'class-c'],
    type: 'Bug',
    statusCat: 'indeterminate',
    statusName: 'In Progress',
    updated: '2026-12-10T14:00:00.000Z'
  });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [req, ver, capa],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', buildRef: 'rc2', recordedAt: '2026-12-10T11:30:00.000Z' }]
    },
    capaLedger: {
      'MED-5': { mitigated: true, approvedAt: '2026-12-10T11:00:00.000Z' }
    }
  });

  assert.equal(audit.capas[0].mitigated, false);
  assert.equal(audit.capas[0].reopenedAfterApproval, true);
  assert.equal(audit.verdict, 'BLOCKED');
  assert.equal(audit.canCertify, false);
});

test('7. [P0 COUNTEREXAMPLE] ISO 14971 review with MITIGATION_REQUIRED or NEEDS_REVIEW does NOT clear drift', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Bolus Limiter HAZ-02', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'OPEN_REVIEW', determination: 'MITIGATION_REQUIRED', reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', buildRef: 'rc2', recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  });

  assert.equal(audit.requirements[0].driftedDocs.length, 1);
  assert.equal(audit.verdict, 'BLOCKED');
  assert.equal(audit.canCertify, false);
});

test('8. [P0 COUNTEREXAMPLE] changing Confluence doc v1->v2 or buildRef ALWAYS alters snapshotFingerprint & verifyCertificateIntegrity catches tampering', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

  const baseArgs = {
    projectKey: 'MED',
    releaseVersion: 'CardioPulse-v2.4.0-RC2',
    jiraIssues: [req, ver],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', buildRef: 'build-A', recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  };

  const auditV1 = evaluateClinicalCompliance({
    ...baseArgs,
    confluencePages: [{ ...hazardPage, version: { number: 1, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage]
  });
  const auditV2 = evaluateClinicalCompliance({
    ...baseArgs,
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage]
  });
  const auditBuildB = evaluateClinicalCompliance({
    ...baseArgs,
    confluencePages: [{ ...hazardPage, version: { number: 1, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', buildRef: 'build-B', recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  });
  // Input array order reversed must produce the EXACT same hash
  const auditReordered = evaluateClinicalCompliance({
    ...baseArgs,
    jiraIssues: [ver, req],
    confluencePages: [sopPage, { ...hazardPage, version: { number: 1, createdAt: '2026-12-10T11:00:00.000Z' } }]
  });

  assert.notEqual(auditV1.snapshotFingerprint, auditV2.snapshotFingerprint);
  assert.notEqual(auditV1.snapshotFingerprint, auditBuildB.snapshotFingerprint);
  assert.equal(auditV1.snapshotFingerprint, auditReordered.snapshotFingerprint);

  // Build signed certificate and verify independent recomputation + tamper detection
  const signedPayload = {
    schemaVersion: '2.0',
    projectKey: 'MED',
    releaseVersion: 'CardioPulse-v2.4.0-RC2',
    snapshotFingerprint: auditV2.snapshotFingerprint,
    issuedAt: '2026-12-10T12:00:00.000Z'
  };
  const cert = {
    ...signedPayload,
    sha256: computeAuditHash(signedPayload),
    signedPayload,
    evidenceSnapshot: auditV2.evidenceSnapshot
  };

  assert.equal(verifyCertificateIntegrity(cert).valid, true);

  // Tamper nested doc version inside stored evidenceSnapshot -> MUST fail verification!
  const tampered = structuredClone(cert);
  tampered.evidenceSnapshot.docs[0].versionNumber = 99;
  assert.equal(verifyCertificateIntegrity(tampered).valid, false);
});

test('9. [P0 COUNTEREXAMPLE] truncated or errored scan forces INCOMPLETE_SCAN and hard-blocks canCertify', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', buildRef: 'rc2', recordedAt: '2026-12-10T11:30:00.000Z' }]
    },
    scanCoverage: {
      complete: false,
      jiraFetched: 500,
      jiraTruncated: true,
      confluenceFetched: 2,
      confluenceTruncated: false,
      errors: []
    }
  });

  assert.equal(audit.verdict, 'INCOMPLETE_SCAN');
  assert.equal(audit.canCertify, false);
  assert.ok(audit.blockers.some((b) => b.code === 'INCOMPLETE_SCAN'));
});

test('10. [P1 COUNTEREXAMPLE] Class-B warnings set CONDITIONAL_REVIEW and canCertify MUST be false', () => {
  const hazardPage = {
    id: '8801',
    title: 'ISO 14971 Hazard Analysis (HAZ-10)',
    version: { number: 1, createdAt: '2026-12-10T11:00:00.000Z' },
    body: { storage: { value: '<p>HAZ-10 telemetry integrity</p>' } }
  };
  const sopPage = {
    id: '8802',
    title: 'Clinical Release SOP (SOP-01)',
    version: { number: 1, createdAt: '2026-12-10T11:00:00.000Z' },
    body: { storage: { value: '<p>SOP-01</p>' } }
  };
  const reqB = makeIssue('MED-10', '[REQ-103] BLE Telemetry Frame CRC-32 HAZ-10', {
    labels: ['class-b', 'iec-62304']
  });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [reqB],
    confluencePages: [hazardPage, sopPage],
    teamworkGraph: {
      connected: true,
      pageOwnership: { '8801': [{ id: 'u1', name: 'Owner' }], '8802': [{ id: 'u1', name: 'Owner' }] },
      pageContributors: {},
      linkedPagesMap: {},
      linkedExternalPrs: {},
      summary: { queriesExecuted: 2, queriesSucceeded: 2, totalGraphSignals: 2 }
    }
  });

  assert.equal(audit.blockers.length, 0);
  assert.equal(audit.warnings.length, 1);
  assert.equal(audit.score, 75);
  assert.equal(audit.verdict, 'CONDITIONAL_REVIEW');
  assert.equal(audit.canCertify, false);
});

test('11. clinical scope excludes unrelated non-clinical Jira issues by default', () => {
  const randomTask = makeIssue('PLAT-99', 'Update marketing landing page footer', { labels: ['web'] });
  const auditClinical = evaluateClinicalCompliance({
    projectKey: 'PLAT',
    jiraIssues: [randomTask],
    confluencePages: [],
    scopeMode: 'clinical'
  });
  assert.equal(auditClinical.counts.totalRequirements, 0);
  assert.equal(auditClinical.verdict, 'NO_DATA');
  assert.equal(auditClinical.canCertify, false);

  const auditAll = evaluateClinicalCompliance({
    projectKey: 'PLAT',
    jiraIssues: [randomTask],
    confluencePages: [],
    scopeMode: 'all'
  });
  assert.equal(auditAll.counts.totalRequirements, 1);
});

test('12. links Confluence hazard pages via body HAZ-XX codes and excludes generated release snapshots', () => {
  const customHazardDoc = {
    id: '7771',
    title: 'CardioPulse ISO 14971 Risk Matrix',
    version: { number: 2, createdAt: '2026-12-10T12:00:00.000Z' },
    body: { storage: { value: '<p>Risk control HAZ-42 mitigates pump stall under &mdash; IEC 62304.</p>' } },
    _links: { webui: '/spaces/MED/pages/7771' }
  };
  const generatedSnapshotDoc = {
    id: '7772',
    title: '[ClinGate Release Snapshot] CardioPulse-v2.4.0 — SHA-256 ABCDEF123456',
    version: { number: 1, createdAt: '2026-12-10T13:00:00.000Z' },
    body: { storage: { value: '<p>Snapshot output</p>' } },
    _links: { webui: '/spaces/MED/pages/7772' }
  };
  const req = makeIssue('MED-42', '[REQ-401] Dual-Channel Pump Stall Guardrail', {
    labels: ['class-c', 'iec-62304']
  });
  req.fields.description = 'Mitigates HAZ-42 stall hazard.';

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [req],
    confluencePages: [customHazardDoc, generatedSnapshotDoc],
    verificationLedger: {
      'MED-42': [{ protocolId: 'SVP-42', outcome: 'PASSED', buildRef: 'rc2', recordedAt: '2026-12-10T12:30:00.000Z' }]
    }
  });

  assert.equal(audit.counts.totalDocs, 1);
  assert.equal(audit.requirements[0].hasHazardTrace, true);
  assert.equal(audit.requirements[0].hazardDocs[0].id, '7771');
  assert.equal(audit.clinicalDocs[0]._fullText, undefined);
});

test('13. stripHtml decodes named, decimal, and hex HTML entities cleanly', () => {
  const raw = '<p>CardioPulse&trade; &mdash; IEC 62304 &sect;5.7 &#8212; &#x2122; &amp; ISO 14971</p>';
  assert.equal(stripHtml(raw), 'CardioPulse™ — IEC 62304 §5.7 — ™ & ISO 14971');
});
