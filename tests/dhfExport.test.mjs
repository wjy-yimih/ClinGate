import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeCsvCell,
  buildRtmCsv,
  escapeHtml,
  buildDhfHtmlReport,
} from '../static/cockpit/src/utils/dhfExport.js';

const fingerprint = 'ab12'.repeat(16);
const pillars = [
  'ISO 14971 Hazard Coverage',
  'Hazard Doc Freshness (Zero Drift)',
  'IEC 62304 Verification Closure',
  'Safety CAPA & Defect Clearance',
  'Governance & Teamwork Graph Ownership',
];

function sampleAudit() {
  return {
    projectKey: 'PLAT',
    projectName: 'Pump controller',
    releaseVersion: 'CardioPulse-v2.4.0-RC2',
    targetBuildRef: 'cardiopulse-fw-v2.4.0-rc2@e4f91b0',
    evaluatedAt: '2026-12-22T09:00:00.000Z',
    score: 94,
    verdictLabel: 'CLEARED FOR HUMAN SIGN-OFF',
    snapshotFingerprint: fingerprint,
    scanCoverage: {
      complete: true,
      jiraFetched: 21,
      confluenceFetched: 16,
      kvsTruncated: false,
      confluenceScopeMode: 'BOUND_SPACE',
      boundSpaceIds: ['space-1'],
    },
    pillars: pillars.map((label) => ({ label, score: 20, max: 20, detail: `${label} verified` })),
    requirements: [{
      key: 'PLAT-101',
      summary: 'Stop pump',
      safetyClass: 'Class-C',
      notes: 'Check alarm',
      hazardDocs: [{ title: 'HAZ-01', versionNumber: 3 }, { title: 'HAZ-02', versionNumber: 2 }],
      driftedDocs: [{ driftHours: 14 }],
      isVerified: true,
      complianceState: 'DRIFTED',
      latestVerificationSnapshots: [{
        protocolId: 'SVP-2.4-TC01',
        outcome: 'PASSED',
        buildRef: 'build-42',
        evidenceRef: 'evidence-17',
        notes: 'HIL cycle passed',
      }],
    }],
    blockers: [{
      issueKey: 'PLAT-101',
      severity: 'CRITICAL',
      code: 'HAZARD_DRIFT',
      title: 'Hazard drift on PLAT-101',
      detail: 'Alarm delayed',
      notes: 'Requires QA review',
    }],
    warnings: [],
    capas: [{
      key: 'PLAT-99',
      summary: 'Review timing',
      safetyClass: 'Class-C',
      statusName: 'In Progress',
      capaState: 'OPEN',
      notes: 'Mitigation pending',
    }],
  };
}

test('escapeCsvCell quotes RFC 4180 fields and neutralizes formulas', () => {
  assert.equal(escapeCsvCell('a,b'), '"a,b"');
  assert.equal(escapeCsvCell('a"b'), '"a""b"');
  assert.equal(escapeCsvCell('a\nb'), '"a\nb"');
  assert.equal(escapeCsvCell('a\r\nb'), '"a\r\nb"');
  for (const value of ['=CMD()', '+1', '-2', '@SUM', '  =CMD()']) {
    assert.equal(escapeCsvCell(value).replace(/^"(.*)"$/, '$1'), "'" + value);
  }
});

test('buildRtmCsv exports the BOM, nine columns, traceability and verification fallbacks', () => {
  const audit = sampleAudit();
  for (const isVerified of [true, false]) {
    audit.requirements.push({
      ...audit.requirements[0],
      key: isVerified ? 'PLAT-102' : 'PLAT-103',
      driftedDocs: [],
      isVerified,
      latestVerificationSnapshots: [],
    });
  }
  const csv = buildRtmCsv(audit);
  assert.equal(csv[0], '\uFEFF');
  const [header, first, passed, unverified] = csv.slice(1).trimEnd().split(/\r?\n/);
  assert.equal(
    header,
    'Requirement Key,Summary,Safety Class,Linked Hazard Docs,Drift Status,Latest Verification,Build Ref,Evidence Ref,Gate Status',
  );
  for (const value of ['PLAT-101', 'Stop pump', 'Class-C', 'HAZ-01 (v3)', 'HAZ-02 (v2)', 'DRIFT (14h)', 'SVP-2.4-TC01:PASSED', 'build-42', 'evidence-17']) {
    assert.ok(first.includes(value), value);
  }
  assert.match(passed, /PLAT-102.*SYNCHRONIZED.*\bPASSED\b/);
  assert.match(unverified, /PLAT-103.*SYNCHRONIZED.*\bUNVERIFIED\b/);
});

test('escapeHtml encodes markup and quotes and treats nullish values as empty', () => {
  assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
});

test('buildDhfHtmlReport escapes untrusted text in every report section', () => {
  const audit = sampleAudit();
  audit.projectName = '<script>alert(1)</script>';
  audit.requirements[0].summary = '<b>Stop pump</b>';
  audit.requirements[0].notes = '<i>Check alarm</i>';
  audit.blockers[0].detail = '<em>Alarm delayed</em>';
  audit.capas[0].summary = '<u>Review timing</u>';
  const html = buildDhfHtmlReport(audit);
  for (const value of [
    audit.projectName, audit.requirements[0].summary, audit.requirements[0].notes,
    audit.blockers[0].detail, audit.capas[0].summary,
  ]) {
    assert.ok(!html.includes(value), value);
    assert.ok(html.includes(escapeHtml(value)), value);
  }
});

test('buildDhfHtmlReport provides a self-contained printable QA release record', () => {
  const html = buildDhfHtmlReport(sampleAudit());
  assert.match(html, /<meta\b[^>]*Content-Security-Policy[^>]*default-src\s+'none'/i);
  assert.doesNotMatch(html, /<(?:link|script)\b[^>]*https?:\/\//i);
  assert.match(html, /SHA-256/i);
  assert.ok(html.includes(fingerprint));
  const rows = html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
  for (const label of [...pillars, 'PLAT-101', 'PLAT-99']) {
    assert.ok(rows.some((row) => row.includes(escapeHtml(label))), label);
  }
  assert.match(html, /Review timing/);
  assert.match(html, /@media\s+print/i);
  assert.match(html, /Formal Human QA Release Sign-Off/i);
});

test('null and empty audits produce a header-only CSV and a complete HTML document', () => {
  for (const audit of [null, {}]) {
    const csv = buildRtmCsv(audit);
    assert.equal(csv[0], '\uFEFF');
    assert.match(csv.slice(1).trimEnd(), /^[^,\r\n]+(?:,[^,\r\n]+){8}$/);
    const html = buildDhfHtmlReport(audit);
    assert.match(html, /<html\b[\s\S]*<body\b[\s\S]*<\/body>\s*<\/html>/i);
  }
});
