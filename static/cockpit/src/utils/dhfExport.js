const columns = [
  'Requirement Key', 'Summary', 'Safety Class', 'Linked Hazard Docs', 'Drift Status',
  'Latest Verification', 'Build Ref', 'Evidence Ref', 'Gate Status'
];

export function escapeCsvCell(value) {
  let cell = String(value ?? '');
  if (/^\s*[=+@\t\r-]/.test(cell)) cell = "'" + cell;
  return /[,"\n\r]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

function requirementRow(r) {
  const snapshots = r.latestVerificationSnapshots || [];
  return [
    r.key, r.summary, r.safetyClass,
    r.hazardDocs?.map(d => `${d.title} (v${d.versionNumber})`).join('; ') || 'MISSING',
    r.driftedDocs?.length ? `DRIFT (${r.driftedDocs[0].driftHours}h)` : 'SYNCHRONIZED',
    snapshots.map(v => `${v.protocolId}:${v.outcome} (${v.buildRef || 'n/a'})`).join('; ')
      || (r.isVerified ? 'PASSED' : 'UNVERIFIED'),
    snapshots.map(v => v.buildRef || 'n/a').join('; '),
    snapshots.map(v => v.evidenceRef || 'n/a').join('; '),
    r.complianceState
  ];
}

export function buildRtmCsv(audit) {
  const rows = (audit?.requirements || []).map(requirementRow);
  return '\uFEFF' + [columns, ...rows].map(row => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function table(headers, rows) {
  const head = headers.map(h => `<th scope="col">${escapeHtml(h)}</th>`).join('');
  const body = rows.map(row =>
    `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
  ).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body ||
    `<tr><td colspan="${headers.length}">None recorded</td></tr>`}</tbody></table>`;
}

export function buildDhfHtmlReport(audit) {
  const a = audit || {};
  const coverage = a.scanCoverage || {};
  const title = 'ClinGate — Design History File (DHF) Release Readiness Report';
  const metadata = [
    ['Project', `${a.projectName || '—'} (${a.projectKey || '—'})`],
    ['Target Release', a.releaseVersion || '—'],
    ['Target Build Lock', a.targetBuildRef || 'Unrestricted'],
    ['Evaluated At UTC', a.evaluatedAt || '—'],
    ['Deterministic Policy Score', `${a.score ?? '—'}/100 ${a.verdictLabel || ''} · Policy pass threshold >= 85`],
    ['Scan Coverage', [
      coverage.complete ? 'COMPLETE' : 'INCOMPLETE',
      `Jira: ${coverage.jiraFetched ?? '—'}${coverage.jiraTruncated ? ' (incomplete)' : ''}`,
      `Docs: ${coverage.confluenceFetched ?? '—'}${coverage.confluenceTruncated ? ' (incomplete)' : ''}`,
      `KVS: ${coverage.kvsTruncated == null ? 'Unknown' : coverage.kvsTruncated ? 'INCOMPLETE' : 'OK'}`,
      `Scope: ${coverage.confluenceScopeMode || '—'} ${(coverage.boundSpaceIds || []).join(', ')}`
    ].join(' · ')],
    ['Evidence Snapshot SHA-256 Fingerprint', a.snapshotFingerprint || '—']
  ];
  const findings = (items, kind) => (items || []).map(f => [
    kind, f.issueKey, f.severity, f.title || f.code, f.detail, f.notes
  ]);
  const notes = (a.requirements || []).flatMap(r => [
    [r.key, r.notes],
    ...(r.latestVerificationSnapshots || []).map(v => [`${r.key} / ${v.protocolId}`, v.notes])
  ]).filter(([, note]) => note);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
*{box-sizing:border-box}
body{margin:24px auto;padding:0 20px;max-width:1280px;color:#102943;font:14px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}
header{background:#091d34;color:white;padding:24px;border-left:6px solid #00caa1}
h1{font-size:22px;margin:0 0 8px}
header small,dt{font:600 11px/1.5 monospace;letter-spacing:.04em}
header small{color:#80efda}
dl,.lines{display:grid;grid-template-columns:1fr 1fr;gap:12px 24px}
dl{padding:16px;background:#f1f6fa}
dt{color:#006858;text-transform:uppercase}
dd{margin:3px 0 0}
dl div:last-child{grid-column:1/-1;font-family:monospace}
h2{margin:24px 0 8px;font-size:17px;border-bottom:2px solid #008979;padding-bottom:5px;break-after:avoid}
h3{font-size:14px;break-after:avoid}
table{border-collapse:collapse;width:100%;font-size:12px}
th,td{padding:7px;border:1px solid #c7d5df;text-align:left;vertical-align:top;white-space:pre-wrap}
th{background:#e6f6f3;color:#005e52}
tr,section,dl div{break-inside:avoid}
.lines div{padding:10px 0 22px;border-bottom:1px solid #334b60}
@page{size:landscape;margin:13mm}
@media print{
body{margin:0;padding:0;max-width:none;font-size:10pt}
header,header small{background:white;color:#091d34}
table{font-size:8pt;table-layout:fixed}
th,td{padding:4px}
thead{display:table-header-group}
}
</style></head>
<body>
<header><h1>${title}</h1><small>IEC 62304 · ISO 14971 · FDA QMSR (21 CFR Part 820 / ISO 13485) · NON-PHI ENGINEERING DESIGN CONTROLS ONLY</small></header>
<dl>${metadata.map(([label, value]) =>
    `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>
<h2>5-Pillar Regulatory Formula</h2>
${table(['Pillar', 'Score / Max', 'Detail'], (a.pillars || []).map(p => [p.label, `${p.score}/${p.max}`, p.detail]))}
<h2>Requirement Traceability Matrix (RTM)</h2>
${table(columns, (a.requirements || []).map(requirementRow))}
${notes.length ? table(['Requirement / Protocol', 'Notes'], notes) : ''}
<h2>Open Findings &amp; Safety CAPAs</h2>
${table(['Type', 'Issue', 'Severity', 'Finding', 'Detail', 'Notes'], [
    ...findings(a.blockers, 'Blocker'), ...findings(a.warnings, 'Warning')
  ])}
<h3>Safety CAPAs</h3>
${table(['Key', 'Summary', 'Safety Class', 'Jira Status', 'CAPA State', 'Notes'],
    (a.capas || []).map(c => [c.key, c.summary, c.safetyClass, c.statusName, c.capaState || c.status, c.notes || c.kvsCapa?.notes]))}
<section>
<h2>Formal Human QA Release Sign-Off</h2>
<p>ClinGate is a decision-support tool. Final clinical release authority remains with qualified human QA reviewers.</p>
<p>Determination: ☐ APPROVED &nbsp; ☐ REJECTED</p>
<div class="lines"><div>QA Release Approver Name</div><div>Title/Role</div>
<div>Signature (physical or electronic)</div><div>UTC Date</div></div>
</section></body></html>`;
}
