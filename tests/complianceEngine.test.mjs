import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateClinicalCompliance,
  detectSafetyClass,
  detectClinicalRole,
  computeAuditHash
} from '../src/engine/complianceEngine.js';
import { stripHtml } from '../src/utils/textUtils.js';

function makeIssue(key, summary, { labels = [], statusCat = 'new', statusName = 'To Do', type = 'Task', links = [] } = {}) {
  return {
    id: key.replace(/\D/g, '') || '100',
    key,
    fields: {
      summary,
      description: summary,
      labels,
      status: { name: statusName, statusCategory: { key: statusCat } },
      issuetype: { name: type },
      updated: '2026-12-10T10:00:00.000Z',
      created: '2026-12-09T10:00:00.000Z',
      issuelinks: links
    }
  };
}

test('detects IEC 62304 safety classes and roles accurately', () => {
  const reqC = makeIssue('MED-1', '[REQ-101] Arrhythmia Alarm Latency < 150ms', { labels: ['class-c', 'iec-62304'] });
  const ver = makeIssue('MED-2', '[VER-201] HIL Bench Verification', { labels: ['verification', 'class-c'] });
  const capa = makeIssue('MED-3', '[CAPA-09] Field Safety Notice', { labels: ['capa', 'class-c'], type: 'Bug' });

  assert.equal(detectSafetyClass(reqC), 'Class-C');
  assert.equal(detectClinicalRole(reqC), 'REQUIREMENT');
  assert.equal(detectClinicalRole(ver), 'VERIFICATION');
  assert.equal(detectClinicalRole(capa), 'CAPA');
});

test('blocks release when Class-C hazard drift, unverified req, and open CAPA exist, then clears once remediated', () => {
  const hazardPage = {
    id: '9001',
    title: '[ClinGate] ISO 14971 Hazard Analysis — CardioPulse v2.4 (HAZ-01..03)',
    version: { number: 1, createdAt: '2026-12-08T10:00:00.000Z' },
    body: { storage: { value: '<p>HAZ-01 HAZ-02 HAZ-03</p>' } },
    _links: { webui: '/spaces/MED/pages/9001' }
  };
  const sopPage = {
    id: '9002',
    title: '[ClinGate] Clinical Release SOP (SOP-014)',
    version: { number: 1, createdAt: '2026-12-08T10:00:00.000Z' },
    body: { storage: { value: '<p>SOP-014</p>' } },
    _links: { webui: '/spaces/MED/pages/9002' }
  };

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

  const twg = {
    connected: true,
    pageOwnership: { '9001': [{ id: 'u1', name: 'Dr. Lin' }], '9002': [{ id: 'u1', name: 'Dr. Lin' }] },
    pageContributors: { '9001': [{ id: 'u2', name: 'QA Eng' }] },
    linkedPagesMap: {},
    linkedExternalPrs: {},
    summary: { queriesExecuted: 3, queriesSucceeded: 3, totalGraphSignals: 3 }
  };

  // State 1: Initial seeded blocked state
  const blockedAudit = evaluateClinicalCompliance({
    projectKey: 'MED',
    projectName: 'CardioPulse',
    jiraIssues: [req101, req102, ver201, ver203, capa09],
    confluencePages: [hazardPage, sopPage],
    teamworkGraph: twg,
    demoState
  });

  assert.equal(blockedAudit.verdict, 'BLOCKED');
  assert.ok(blockedAudit.blockers.length >= 3, `Expected >= 3 blockers, got ${blockedAudit.blockers.length}`);
  assert.ok(blockedAudit.score < 70, `Expected low score when blocked, got ${blockedAudit.score}`);

  // State 2: After remediating drift + logging verification + mitigating CAPA
  const clearedAudit = evaluateClinicalCompliance({
    projectKey: 'MED',
    projectName: 'CardioPulse',
    jiraIssues: [req101, req102, ver201, ver203, capa09],
    confluencePages: [{ ...hazardPage, version: { number: 2, createdAt: '2026-12-10T11:00:00.000Z' } }, sopPage],
    teamworkGraph: twg,
    demoState,
    hazardBaselines: {
      'MED-1::9001': { status: 'SYNCHRONIZED', reviewedAt: '2026-12-10T11:00:00.000Z' },
      'MED-2::9001': { status: 'SYNCHRONIZED', reviewedAt: '2026-12-10T11:00:00.000Z' }
    },
    verificationLedger: {
      'MED-4': [{ protocolId: 'SVP-2.4-TC09', outcome: 'PASSED', recordedAt: '2026-12-10T11:05:00.000Z' }]
    },
    capaLedger: {
      'MED-5': { mitigated: true, approvedAt: '2026-12-10T11:06:00.000Z' }
    }
  });

  assert.equal(clearedAudit.verdict, 'CLEARED_TO_SHIP');
  assert.equal(clearedAudit.blockers.length, 0);
  assert.equal(clearedAudit.score, 100);
  assert.equal(computeAuditHash({ a: 1, b: 2 }), computeAuditHash({ b: 2, a: 1 }));
});

test('clinical scope excludes unrelated non-clinical Jira issues by default', () => {
  const randomTask = makeIssue('PLAT-99', 'Update marketing landing page footer', { labels: ['web'] });
  const auditClinical = evaluateClinicalCompliance({
    projectKey: 'PLAT',
    jiraIssues: [randomTask],
    confluencePages: [],
    scopeMode: 'clinical'
  });
  assert.equal(auditClinical.counts.totalRequirements, 0);
  assert.equal(auditClinical.verdict, 'NO_DATA');
  assert.equal(auditClinical.counts.totalProjectIssues, 1);

  const auditAll = evaluateClinicalCompliance({
    projectKey: 'PLAT',
    jiraIssues: [randomTask],
    confluencePages: [],
    scopeMode: 'all'
  });
  assert.equal(auditAll.counts.totalRequirements, 1);
});

test('computeAuditHash canonicalizes nested objects and detects single-field tampering', () => {
  const snapA = {
    projectKey: 'MED',
    score: 100,
    requirements: [{ key: 'MED-1', isVerified: true, safetyClass: 'Class-C' }]
  };
  const snapReordered = {
    requirements: [{ safetyClass: 'Class-C', key: 'MED-1', isVerified: true }],
    score: 100,
    projectKey: 'MED'
  };
  const snapTampered = {
    projectKey: 'MED',
    score: 100,
    requirements: [{ key: 'MED-1', isVerified: false, safetyClass: 'Class-C' }]
  };

  assert.equal(computeAuditHash(snapA), computeAuditHash(snapReordered));
  assert.notEqual(computeAuditHash(snapA), computeAuditHash(snapTampered));
});

test('links Confluence hazard pages via body HAZ-XX codes and excludes generated audit certificates', () => {
  const customHazardDoc = {
    id: '7771',
    title: 'CardioPulse ISO 14971 Risk Matrix',
    version: { number: 2, createdAt: '2026-12-10T12:00:00.000Z' },
    body: { storage: { value: '<p>Risk control HAZ-42 mitigates pump stall under &mdash; IEC 62304.</p>' } },
    _links: { webui: '/spaces/MED/pages/7771' }
  };
  const generatedCertDoc = {
    id: '7772',
    title: '[ClinGate Audit Certificate] CardioPulse-v2.4.0 — SHA-256 ABCDEF123456',
    version: { number: 1, createdAt: '2026-12-10T13:00:00.000Z' },
    body: { storage: { value: '<p>Certificate output</p>' } },
    _links: { webui: '/spaces/MED/pages/7772' }
  };
  const req = makeIssue('MED-42', '[REQ-401] Dual-Channel Pump Stall Guardrail', {
    labels: ['class-c', 'iec-62304']
  });
  req.fields.description = 'Mitigates HAZ-42 stall hazard.';

  const audit = evaluateClinicalCompliance({
    projectKey: 'MED',
    jiraIssues: [req],
    confluencePages: [customHazardDoc, generatedCertDoc],
    verificationLedger: {
      'MED-42': [{ protocolId: 'SVP-42', outcome: 'PASSED', recordedAt: '2026-12-10T12:30:00.000Z' }]
    }
  });

  assert.equal(audit.counts.totalDocs, 1);
  assert.equal(audit.requirements[0].hasHazardTrace, true);
  assert.equal(audit.requirements[0].hazardDocs[0].id, '7771');
  assert.equal(audit.clinicalDocs[0]._fullText, undefined);
});

test('stripHtml decodes named, decimal, and hex HTML entities cleanly', () => {
  const raw = '<p>CardioPulse&trade; &mdash; IEC 62304 &sect;5.7 &#8212; &#x2122; &amp; ISO 14971</p>';
  assert.equal(stripHtml(raw), 'CardioPulse™ — IEC 62304 §5.7 — ™ & ISO 14971');
});

test('Class-B unverified requirement triggers CONDITIONAL_REVIEW rather than hard Class-C BLOCKED when score >= 65', () => {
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
});
