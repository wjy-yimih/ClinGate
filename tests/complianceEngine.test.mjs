import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateClinicalCompliance,
  detectSafetyClass,
  detectClinicalRole,
  computeAuditHash,
  computeRequirementRevisionHash,
  verifyCertificateIntegrity,
  extractEmbeddedHazardReviewsFromHtml
} from '../src/engine/complianceEngine.js';
import { stripHtml } from '../src/utils/textUtils.js';

const REL_RC1 = 'CardioPulse-v2.4.0-RC1';
const REL_RC2 = 'CardioPulse-v2.4.0-RC2';

function makeIssue(
  key,
  summary,
  {
    description = null,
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
      description: description ?? summary,
      labels,
      status: { name: statusName, statusCategory: { key: statusCat } },
      issuetype: { name: type },
      updated,
      created: '2026-12-09T10:00:00.000Z',
      issuelinks: links
    }
  };
}

function revFor(issue) {
  return computeRequirementRevisionHash(issue.fields.summary, issue.fields.description);
}

function revMap(...issues) {
  const map = {};
  for (const iss of issues) {
    map[iss.key] = revFor(iss);
  }
  return map;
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
  summary: { queriesExecuted: 3, queriesSucceeded: 3, totalGraphSignals: 3, sampledPagesCount: 2, totalCandidatePages: 2 }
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

test('2. blocks on Class-C drift, stale RC1 verification, and open CAPA, then clears once remediated & closed in Jira', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req101 = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm < 150ms HAZ-01', { labels: ['class-c'] });
  const req102 = makeIssue('MED-2', '[REQ-102] Bolus Rate Limiter 12.5 mL/hr HAZ-02', { labels: ['class-c'] });
  const ver201 = makeIssue('MED-3', '[VER-201] HIL Alarm Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
  const ver203 = makeIssue('MED-4', '[VER-203] Bolus Boundary Test MED-2', { labels: ['verification', 'class-c'], statusCat: 'new', statusName: 'To Do' });
  const capa09Open = makeIssue('MED-5', '[CAPA-09] Bradycardia Filter Edge Case', { labels: ['capa', 'class-c'], type: 'Bug', statusCat: 'new', statusName: 'Open' });
  const capa09Done = makeIssue('MED-5', '[CAPA-09] Bradycardia Filter Edge Case', { labels: ['capa', 'class-c'], type: 'Bug', statusCat: 'done', statusName: 'Done' });

  const demoState = {
    seededAt: '2026-12-10T10:00:00.000Z',
    releaseVersion: REL_RC2,
    issues: { req101: 'MED-1', req102: 'MED-2', ver201: 'MED-3', ver203: 'MED-4', capa09: 'MED-5' },
    confluencePages: { hazardPageId: '9001', sopPageId: '9002' },
    issueToPageMap: { 'MED-1': ['9001'], 'MED-2': ['9001'] },
    reqToVerMap: { 'MED-1': ['MED-3'], 'MED-2': ['MED-4'] },
    seededDrifts: { 'MED-2::9001': { driftHours: 38, reason: 'Bolus upper bound increased after HAZ-02 baseline.' } }
  };

  const blockedAudit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req101, req102, ver201, ver203, capa09Open],
    confluencePages: [hazardPage, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req101), reviewedAt: '2026-12-10T10:00:00.000Z' }
    },
    verificationLedger: {
      'MED-3': [{ protocolId: 'SVP-TC01', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2@a1', evidenceRef: 'HIL-run-1', requirementRevisions: revMap(req101), recordedAt: '2026-12-10T09:00:00.000Z' }],
      'MED-4': [{ protocolId: 'SVP-TC09', outcome: 'PASSED', releaseVersion: REL_RC1, buildRef: 'rc1@00', evidenceRef: 'HIL-run-0', requirementRevisions: { 'MED-2': 'old-rc1-rev' }, recordedAt: '2026-12-09T09:00:00.000Z' }]
    },
    demoState
  });

  assert.equal(blockedAudit.verdict, 'BLOCKED');
  assert.equal(blockedAudit.canCertify, false);
  assert.equal(blockedAudit.blockers.length, 3);

  const clearedAudit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req101, req102, ver201, ver203, capa09Done],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    demoState,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req101), reviewedAt: '2026-12-10T11:00:00.000Z' },
      'MED-2::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req102), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-3': [{ protocolId: 'SVP-TC01', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2@a1', evidenceRef: 'HIL-run-1', requirementRevisions: revMap(req101), recordedAt: '2026-12-10T09:00:00.000Z' }],
      'MED-4': [{ protocolId: 'SVP-TC09', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2@b2', evidenceRef: 'HIL-run-2', requirementRevisions: revMap(req102), recordedAt: '2026-12-10T11:05:00.000Z' }]
    },
    capaLedger: {
      'MED-5': { mitigationRecorded: true, mitigated: true, closureState: 'CLOSED_IN_JIRA', approvedAt: '2026-12-10T11:06:00.000Z' }
    }
  });

  assert.equal(clearedAudit.verdict, 'CLEARED_TO_SHIP');
  assert.equal(clearedAudit.canCertify, true);
  assert.equal(clearedAudit.blockers.length, 0);
  assert.equal(clearedAudit.score, 100);
});

test('3. [R1 P0] newer RC2 FAILED supersedes older RC1 PASSED and overrides Jira Done status', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Alarm Test MED-1', {
    labels: ['verification', 'class-c'],
    statusCat: 'done',
    statusName: 'Done'
  });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [
        { protocolId: 'SVP-2.4-TC01', outcome: 'PASSED', releaseVersion: REL_RC1, buildRef: 'v2.4.0-rc1', evidenceRef: 'HIL-01', requirementRevisions: revMap(req), recordedAt: '2026-12-09T10:00:00.000Z' },
        { protocolId: 'SVP-2.4-TC01', outcome: 'FAILED', releaseVersion: REL_RC2, buildRef: 'v2.4.0-rc2', evidenceRef: 'HIL-02', requirementRevisions: revMap(req), recordedAt: '2026-12-10T12:00:00.000Z' }
      ]
    }
  });

  assert.equal(audit.requirements[0].isVerified, false);
  assert.equal(audit.verdict, 'BLOCKED');
  assert.equal(audit.canCertify, false);
  assert.ok(audit.blockers.some((b) => b.code === 'UNVERIFIED_REQUIREMENT' && /FAILED/i.test(b.detail)));
});

test('4. [R1 P0] requirement with 2 linked VER protocols where only 1 passed MUST stay BLOCKED', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const verA = makeIssue('MED-2', '[VER-201] HIL Latency MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
  const verB = makeIssue('MED-3', '[VER-202] Watchdog Failover MED-1', { labels: ['verification', 'class-c'], statusCat: 'new', statusName: 'To Do' });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, verA, verB],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-A', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2', evidenceRef: 'CI-101', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  });

  assert.equal(audit.requirements[0].isVerified, false);
  assert.equal(audit.verdict, 'BLOCKED');
  assert.equal(audit.canCertify, false);
});

test('5. [R1 P0] bare Jira Done ticket with ZERO objective verification records MUST NOT pass', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', {
    labels: ['verification', 'class-c'],
    statusCat: 'done',
    statusName: 'Done'
  });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {}
  });

  assert.equal(audit.requirements[0].isVerified, false);
  assert.equal(audit.verdict, 'BLOCKED');
  assert.equal(audit.canCertify, false);
});

test('6. [R1 & R2 P0] reopened CAPA in Jira blocks IMMEDIATELY even 2 minutes after approval (zero 5-min window)', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
  const capa = makeIssue('MED-5', '[CAPA-09] Reopened Safety Alert', {
    labels: ['capa', 'class-c'],
    type: 'Bug',
    statusCat: 'new',
    statusName: 'Open',
    updated: '2026-12-10T11:02:00.000Z'
  });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver, capa],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2', evidenceRef: 'CI-101', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }]
    },
    capaLedger: {
      'MED-5': { mitigationRecorded: true, mitigated: true, closureState: 'CLOSED_IN_JIRA', approvedAt: '2026-12-10T11:00:00.000Z' }
    }
  });

  assert.equal(audit.capas[0].mitigated, false);
  assert.equal(audit.capas[0].reopenedAfterApproval, true);
  assert.equal(audit.capas[0].capaState, 'REOPENED_CONFLICT');
  assert.equal(audit.verdict, 'BLOCKED');
  assert.equal(audit.canCertify, false);
});

test('7. [R1 P0] ISO 14971 review with MITIGATION_REQUIRED or NEEDS_REVIEW does NOT clear drift', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Bolus Limiter HAZ-02', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'OPEN_REVIEW', determination: 'MITIGATION_REQUIRED', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2', evidenceRef: 'CI-101', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  });

  assert.equal(audit.requirements[0].driftedDocs.length, 1);
  assert.equal(audit.verdict, 'BLOCKED');
  assert.equal(audit.canCertify, false);
});

test('8. [R1 P0] changing Confluence doc v1->v2 or buildRef ALWAYS alters snapshotFingerprint & verifyCertificateIntegrity catches tampering', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

  const baseArgs = {
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'build-A', evidenceRef: 'CI-101', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }]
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
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'build-B', evidenceRef: 'CI-101', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  });
  const auditReordered = evaluateClinicalCompliance({
    ...baseArgs,
    jiraIssues: [ver, req],
    confluencePages: [sopPage, { ...hazardPage, version: { number: 1, createdAt: '2026-12-10T11:00:00.000Z' } }]
  });

  assert.notEqual(auditV1.snapshotFingerprint, auditV2.snapshotFingerprint);
  assert.notEqual(auditV1.snapshotFingerprint, auditBuildB.snapshotFingerprint);
  assert.equal(auditV1.snapshotFingerprint, auditReordered.snapshotFingerprint);

  const signedPayload = {
    schemaVersion: '3.1',
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    snapshotFingerprint: auditV2.snapshotFingerprint,
    issuedAt: '2026-12-10T12:00:00.000Z'
  };
  const cert = {
    ...signedPayload,
    sha256: computeAuditHash(signedPayload),
    signedPayload,
    evidenceSnapshot: auditV2.evidenceSnapshot
  };

  const okCheck = verifyCertificateIntegrity(cert);
  assert.equal(okCheck.valid, true);
  assert.equal(okCheck.verificationStatus, 'VERIFIED');

  const tampered = structuredClone(cert);
  tampered.evidenceSnapshot.docs[0].versionNumber = 99;
  const tamperedCheck = verifyCertificateIntegrity(tampered);
  assert.equal(tamperedCheck.valid, false);
  assert.equal(tamperedCheck.verificationStatus, 'TAMPERED_OR_MISMATCH');
});

test('9. [R1 P0] truncated or errored scan forces INCOMPLETE_SCAN and hard-blocks canCertify', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2', evidenceRef: 'CI-101', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }]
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

test('10. [R1 P1] Class-B warnings set CONDITIONAL_REVIEW and canCertify MUST be false', () => {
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
    releaseVersion: REL_RC2,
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

test('12. links Confluence hazard pages via exact HAZ-XX codes and excludes generated release snapshots', () => {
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
    description: 'Mitigates HAZ-42 stall hazard.',
    labels: ['class-c', 'iec-62304']
  });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req],
    confluencePages: [customHazardDoc, generatedSnapshotDoc],
    verificationLedger: {
      'MED-42': [{ protocolId: 'SVP-42', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2', evidenceRef: 'HIL-42', requirementRevisions: revMap(req), recordedAt: '2026-12-10T12:30:00.000Z' }]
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

/* ================= ROUND 2 & ROUND 3 ADVERSARIAL COUNTEREXAMPLES ================= */

test('14. [R2 P0-1a] RC1 PASSED alone MUST block RC2 release until RC2 PASSED with evidenceRef & revision is logged', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Alarm Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

  const rc2WithoutRc2Evidence = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [
        { protocolId: 'SVP-TC01', outcome: 'PASSED', releaseVersion: REL_RC1, buildRef: 'fw-rc1@111', evidenceRef: 'HIL-RC1-01', requirementRevisions: revMap(req), recordedAt: '2026-12-09T10:00:00.000Z' }
      ]
    }
  });

  assert.equal(rc2WithoutRc2Evidence.verifications[0].verified, false);
  assert.equal(rc2WithoutRc2Evidence.verifications[0].latestOutcome, 'STALE_RELEASE');
  assert.equal(rc2WithoutRc2Evidence.verdict, 'BLOCKED');
  assert.equal(rc2WithoutRc2Evidence.canCertify, false);

  const rc2WithRc2Evidence = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [
        { protocolId: 'SVP-TC01', outcome: 'PASSED', releaseVersion: REL_RC1, buildRef: 'fw-rc1@111', evidenceRef: 'HIL-RC1-01', requirementRevisions: revMap(req), recordedAt: '2026-12-09T10:00:00.000Z' },
        { protocolId: 'SVP-TC01', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'fw-rc2@222', evidenceRef: 'HIL-RC2-02', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }
      ]
    }
  });

  assert.equal(rc2WithRc2Evidence.verifications[0].verified, true);
  assert.equal(rc2WithRc2Evidence.verdict, 'CLEARED_TO_SHIP');
  assert.equal(rc2WithRc2Evidence.canCertify, true);
});

test('15. [R2/R3 P0] unbound legacy record (no releaseVersion), missing evidenceRef, OR missing requirement revision MUST block', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Alarm Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
  const common = {
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    }
  };

  const unboundAudit = evaluateClinicalCompliance({
    ...common,
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-TC01', outcome: 'PASSED', buildRef: 'fw-rc2@222', evidenceRef: 'HIL-01', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  });
  assert.equal(unboundAudit.verifications[0].latestOutcome, 'UNBOUND_RELEASE');
  assert.equal(unboundAudit.canCertify, false);

  const missingRefAudit = evaluateClinicalCompliance({
    ...common,
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-TC01', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'fw-rc2@222', evidenceRef: '', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  });
  assert.equal(missingRefAudit.verifications[0].latestOutcome, 'MISSING_EVIDENCE_REF');
  assert.equal(missingRefAudit.canCertify, false);

  const missingReqRevAudit = evaluateClinicalCompliance({
    ...common,
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-TC01', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'fw-rc2@222', evidenceRef: 'HIL-01', recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  });
  assert.equal(missingReqRevAudit.verifications[0].latestOutcome, 'UNBOUND_REQ_REVISION');
  assert.equal(missingReqRevAudit.canCertify, false);
});

test('16. [R2 P0-2] exact Jira key & HAZ code matching: QA-20 referencing QA-10 MUST NOT verify QA-1 or QA-101', () => {
  const haz1 = {
    id: '71',
    title: 'ISO 14971 Hazard Analysis HAZ-1',
    version: { number: 1, createdAt: '2026-12-10T11:00:00.000Z' },
    body: { storage: { value: '<p>HAZ-1 control</p>' } }
  };
  const haz10 = {
    id: '72',
    title: 'ISO 14971 Hazard Analysis HAZ-10',
    version: { number: 1, createdAt: '2026-12-10T11:00:00.000Z' },
    body: { storage: { value: '<p>HAZ-10 control</p>' } }
  };
  const qa1 = makeIssue('QA-1', '[REQ-1] Infusion Sensor HAZ-1', { labels: ['class-c', 'iec-62304'] });
  const qa10 = makeIssue('QA-10', '[REQ-10] Bolus Clamp HAZ-10', { labels: ['class-c', 'iec-62304'] });
  const qa101 = makeIssue('QA-101', '[REQ-101] Alarm Audio HAZ-10', { labels: ['class-c', 'iec-62304'] });
  const qa20 = makeIssue('QA-20', '[VER-20] HIL Test for QA-10', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });

  const audit = evaluateClinicalCompliance({
    projectKey: 'QA',
    releaseVersion: REL_RC2,
    jiraIssues: [qa1, qa10, qa101, qa20],
    confluencePages: [haz1, haz10],
    teamworkGraph: LIVE_TWG,
    verificationLedger: {
      'QA-20': [{ protocolId: 'SVP-10', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2@1', evidenceRef: 'HIL-10', requirementRevisions: revMap(qa10), recordedAt: '2026-12-10T11:30:00.000Z' }]
    }
  });

  const eval1 = audit.requirements.find((r) => r.key === 'QA-1');
  const eval10 = audit.requirements.find((r) => r.key === 'QA-10');
  const eval101 = audit.requirements.find((r) => r.key === 'QA-101');

  assert.equal(eval1.isVerified, false);
  assert.deepEqual(eval1.linkedVerIssues.map((v) => v.key), []);
  assert.deepEqual(eval1.hazardDocs.map((d) => d.id), ['71']);

  assert.equal(eval10.isVerified, true);
  assert.deepEqual(eval10.linkedVerIssues.map((v) => v.key), ['QA-20']);
  assert.deepEqual(eval10.hazardDocs.map((d) => d.id), ['72']);

  assert.equal(eval101.isVerified, false);
  assert.deepEqual(eval101.linkedVerIssues.map((v) => v.key), []);
  assert.equal(audit.canCertify, false);
});

test('17. [R2 P0-4b] CAPA mitigation recorded without Jira closure stays blocked (MITIGATION_PENDING_CLOSURE)', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
  const capa = makeIssue('MED-5', '[CAPA-09] Open CAPA', { labels: ['capa', 'class-c'], type: 'Bug', statusCat: 'new', statusName: 'Open' });

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver, capa],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: LIVE_TWG,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', determination: 'ACCEPTABLE', reviewedRequirementRevision: revFor(req), reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2', evidenceRef: 'CI-101', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }]
    },
    capaLedger: {
      'MED-5': {
        mitigationRecorded: true,
        mitigated: false,
        closureState: 'MITIGATION_RECORDED_PENDING_JIRA_CLOSE',
        approvedAt: '2026-12-10T11:00:00.000Z'
      }
    }
  });

  assert.equal(audit.capas[0].mitigated, false);
  assert.equal(audit.capas[0].capaState, 'MITIGATION_PENDING_CLOSURE');
  assert.equal(audit.canCertify, false);
});

test('18. [R2 P0-5] verifyCertificateIntegrity rejects missing evidenceSnapshot & marks legacy v1.0 unverifiable', () => {
  const signedPayloadV3 = {
    schemaVersion: '3.1',
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    snapshotFingerprint: 'abc123def456',
    issuedAt: '2026-12-10T12:00:00.000Z'
  };
  const missingEvidenceCert = {
    ...signedPayloadV3,
    sha256: computeAuditHash(signedPayloadV3),
    signedPayload: signedPayloadV3
  };

  const missingRes = verifyCertificateIntegrity(missingEvidenceCert);
  assert.equal(missingRes.valid, false);
  assert.equal(missingRes.snapshotHashMatches, false);
  assert.equal(missingRes.hasEvidenceSnapshot, false);
  assert.equal(missingRes.recomputedSnapshotFingerprint, null);
  assert.equal(missingRes.verificationStatus, 'UNVERIFIABLE_MISSING_EVIDENCE');

  const legacyCert = {
    schemaVersion: '1.0',
    projectKey: 'MED',
    sha256: 'deadbeef',
    issuedAt: '2026-11-01T00:00:00.000Z'
  };
  const legacyRes = verifyCertificateIntegrity(legacyCert);
  assert.equal(legacyRes.valid, false);
  assert.equal(legacyRes.isLegacyFormat, true);
  assert.equal(legacyRes.verificationStatus, 'LEGACY_UNVERIFIABLE');
});

test('19. [R2 P0-6] switching a requirement hazard link from Page 71 -> Page 72 MUST change snapshotFingerprint (order-invariant)', () => {
  const doc71 = {
    id: '71',
    title: 'ISO 14971 Hazard Analysis A',
    version: { number: 1, createdAt: '2026-12-10T11:00:00.000Z' },
    body: { storage: { value: '<p>Hazard control set A</p>' } }
  };
  const doc72 = {
    id: '72',
    title: 'ISO 14971 Hazard Analysis B',
    version: { number: 1, createdAt: '2026-12-10T11:00:00.000Z' },
    body: { storage: { value: '<p>Hazard control set B</p>' } }
  };
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm', { labels: ['class-c', 'iec-62304'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
  const verLedger = {
    'MED-2': [{ protocolId: 'SVP-1', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2@1', evidenceRef: 'HIL-01', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z' }]
  };

  const auditPage71 = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    remoteLinksByIssue: { 'MED-1': [{ object: { url: 'https://example.atlassian.net/wiki/pages/71' } }] },
    confluencePages: [doc71, doc72],
    teamworkGraph: LIVE_TWG,
    verificationLedger: verLedger
  });

  const auditPage72 = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    remoteLinksByIssue: { 'MED-1': [{ object: { url: 'https://example.atlassian.net/wiki/pages/72' } }] },
    confluencePages: [doc71, doc72],
    teamworkGraph: LIVE_TWG,
    verificationLedger: verLedger
  });

  const auditPage71Reordered = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [ver, req],
    remoteLinksByIssue: { 'MED-1': [{ object: { url: 'https://example.atlassian.net/wiki/pages/71' } }] },
    confluencePages: [doc72, doc71],
    teamworkGraph: LIVE_TWG,
    verificationLedger: verLedger
  });

  assert.notEqual(auditPage71.snapshotFingerprint, auditPage72.snapshotFingerprint);
  assert.equal(auditPage71.snapshotFingerprint, auditPage71Reordered.snapshotFingerprint);
  assert.equal(auditPage71.evidenceSnapshot.requirements[0].hazardTraces[0].hazardPageId, '71');
  assert.equal(auditPage72.evidenceSnapshot.requirements[0].hazardTraces[0].hazardPageId, '72');
});

test('20. [R2 P1-1 & P1-3] synthetic evidence rejected on real items, zero Graph floor when unavailable, and Confluence HTML review reconciliation works cross-context', () => {
  const [hazardPage, sopPage] = makeBaseDocs();
  const req = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm HAZ-01', { labels: ['class-c'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Test MED-1', { labels: ['verification', 'class-c'], statusCat: 'done', statusName: 'Done' });
  const reviewedHtml = `
    <p>HAZ-01</p>
    <hr />
    <h3>ClinGate ISO 14971 Design Change Impact Review (MED-1)</h3>
    <table>
      <tbody>
        <tr><th>Triggering Requirement</th><td>MED-1</td></tr>
        <tr><th>Requirement Revision Hash</th><td>${revFor(req)}</td></tr>
        <tr><th>Baseline Page Version Reviewed</th><td>v1</td></tr>
        <tr><th>Review Timestamp (UTC)</th><td>2026-12-10T11:00:00.000Z</td></tr>
        <tr><th>Human Reviewer</th><td>Dr. Lin</td></tr>
        <tr><th>Reviewer Residual Risk Determination</th><td><strong>ACCEPTABLE — Human Reviewer Confirmed Controls Effective</strong></td></tr>
        <tr><th>Engineering Rationale</th><td>Verified acceptable in Confluence Radar.</td></tr>
      </tbody>
    </table>
  `;
  const parsedReviews = extractEmbeddedHazardReviewsFromHtml(reviewedHtml, '9001');
  assert.equal(parsedReviews['MED-1::9001'].determination, 'ACCEPTABLE');
  assert.equal(parsedReviews['MED-1::9001'].reviewedRequirementRevision, revFor(req));

  const syntheticRejectedAudit = evaluateClinicalCompliance({
    projectKey: 'MED',
    releaseVersion: REL_RC2,
    jiraIssues: [req, ver],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' }, body: { storage: { value: reviewedHtml } } }, sopPage],
    teamworkGraph: { connected: false, summary: { queriesExecuted: 2, queriesSucceeded: 0, forbiddenCount: 2, totalGraphSignals: 0 } },
    verificationLedger: {
      'MED-2': [
        { protocolId: 'SVP-1', outcome: 'PASSED', releaseVersion: REL_RC2, buildRef: 'rc2@1', evidenceRef: 'DEMO-SYNTHETIC://run-1', requirementRevisions: revMap(req), recordedAt: '2026-12-10T11:30:00.000Z', syntheticDemo: true }
      ]
    }
  });

  assert.equal(syntheticRejectedAudit.requirements[0].driftedDocs.length, 0);
  assert.equal(syntheticRejectedAudit.verifications[0].verified, false);
  assert.equal(syntheticRejectedAudit.verifications[0].latestOutcome, 'SYNTHETIC_REJECTED');
  assert.equal(syntheticRejectedAudit.canCertify, false);
  assert.equal(syntheticRejectedAudit.teamworkGraphMetrics.graphOwnershipPoints, 0);
  assert.equal(syntheticRejectedAudit.teamworkGraphMetrics.sopGovernancePoints, 4);
  assert.equal(syntheticRejectedAudit.teamworkGraphMetrics.connectivity, 'FORBIDDEN');
});
