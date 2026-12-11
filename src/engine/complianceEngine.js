import { createHash } from 'crypto';
import { extractTextFromAdf, stripHtml } from '../utils/textUtils.js';

export const REGULATORY_STANDARD =
  'IEC 62304:2006+AMD1:2015 / ISO 14971:2019 / FDA QMSR (21 CFR 820 · ISO 13485; legacy §820.30/§820.100)';

export const POLICY_PASS_THRESHOLD = 85;
export const ALLOWED_OUTCOMES = new Set(['PASSED', 'FAILED', 'CONDITIONAL']);
export const ALLOWED_DETERMINATIONS = new Set([
  'ACCEPTABLE',
  'MITIGATION_REQUIRED',
  'NEEDS_REVIEW'
]);

/**
 * Determine IEC 62304 Software Safety Class from labels, summary, or description.
 */
export function detectSafetyClass(issue) {
  const labels = (issue.fields?.labels || []).map((l) => l.toLowerCase());
  const text = `${issue.fields?.summary || ''} ${extractTextFromAdf(issue.fields?.description)}`.toLowerCase();

  if (
    labels.some((l) => l === 'class-c' || l === 'iec-class-c') ||
    /\[class[\s-]*c\]|class[\s-]*c\b|life-sustaining|arrhythmia|bolus|infusion|bradycardia|defibrillat/i.test(text)
  ) {
    return 'Class-C';
  }
  if (
    labels.some((l) => l === 'class-b' || l === 'iec-class-b') ||
    /\[class[\s-]*b\]|class[\s-]*b\b|telemetry|crc-32|diagnostic|monitoring/i.test(text)
  ) {
    return 'Class-B';
  }
  if (labels.some((l) => l === 'class-a' || l === 'iec-class-a') || /\[class[\s-]*a\]|class[\s-]*a\b/i.test(text)) {
    return 'Class-A';
  }
  return 'Unclassified';
}

/**
 * Classify Jira issue role within IEC 62304 Design Controls.
 */
export function detectClinicalRole(issue) {
  const summary = issue.fields?.summary || '';
  const labels = (issue.fields?.labels || []).map((l) => l.toLowerCase());
  const typeName = (issue.fields?.issuetype?.name || '').toLowerCase();

  if (
    /\[CAPA-\d+\]|^CAPA\b/i.test(summary) ||
    labels.some((l) => l.includes('capa') || l.includes('field-alert') || l.includes('safety-defect'))
  ) {
    return 'CAPA';
  }
  if (
    /\[VER-\d+\]|\[TEST-\d+\]|^VER\b/i.test(summary) ||
    labels.some((l) => l.includes('verification') || l.includes('hil-test') || l.includes('v-and-v'))
  ) {
    return 'VERIFICATION';
  }
  if (
    /\[REQ-\d+\]|^REQ\b/i.test(summary) ||
    labels.some((l) => l.includes('iec-62304') || l.includes('requirement') || l.includes('design-input')) ||
    ['story', 'task', 'feature', 'epic'].includes(typeName)
  ) {
    return 'REQUIREMENT';
  }
  if (typeName === 'bug') {
    return 'CAPA';
  }
  return 'REQUIREMENT';
}

/**
 * Classify Confluence document role in ISO 14971 / IEC 62304.
 */
export function detectDocRole(page) {
  const title = (page.title || '').toLowerCase();
  if (/hazard|iso\s*14971|fmea|risk\s*analysis|haz-\d+/i.test(title)) {
    return 'HAZARD_ANALYSIS';
  }
  if (/verification\s*protocol|svp|test\s*matrix|validation/i.test(title)) {
    return 'VERIFICATION_PROTOCOL';
  }
  if (/sop|change\s*control|release\s*policy|design\s*control/i.test(title)) {
    return 'CLINICAL_SOP';
  }
  return 'CLINICAL_DOC';
}

/**
 * Extract Confluence page IDs referenced in Jira remote links or issue text.
 */
function extractLinkedPageIds(issue, remoteLinks = [], allPages = [], demoState = null) {
  const ids = new Set();
  const pageIdsKnown = new Set(allPages.map((p) => String(p.id)));

  // 1. Jira Remote Links pointing to Confluence pages
  for (const rl of remoteLinks) {
    const url = rl?.object?.url || '';
    const match = url.match(/\/pages\/(\d+)/);
    if (match && pageIdsKnown.has(match[1])) {
      ids.add(match[1]);
    }
  }

  // 2. Explicit pageId markers or URLs in issue description / summary
  const text = `${issue.fields?.summary || ''} ${extractTextFromAdf(issue.fields?.description)}`;
  const explicitMatches = text.matchAll(/(?:pageId[:=]\s*|\/pages\/)(\d+)/gi);
  for (const m of explicitMatches) {
    if (pageIdsKnown.has(m[1])) ids.add(m[1]);
  }

  // 3. Match by HAZ-XX / SVP / SOP codes present in Confluence page title or body
  const hazCodes = [...text.matchAll(/\b(HAZ-\d+|SVP-[\d.]+|SOP-\d+)\b/gi)].map((m) =>
    m[1].toUpperCase()
  );
  if (hazCodes.length > 0) {
    for (const page of allPages) {
      const pageText = `${page.title || ''} ${page._fullText || stripHtml(page.body?.storage?.value || '')}`.toUpperCase();
      if (hazCodes.some((code) => pageText.includes(code))) {
        ids.add(String(page.id));
      }
    }
  }

  // 4. Demo state explicit bindings
  if (demoState?.issueToPageMap?.[issue.key]) {
    for (const pid of demoState.issueToPageMap[issue.key]) {
      if (pageIdsKnown.has(String(pid))) ids.add(String(pid));
    }
  }

  return [...ids].sort();
}

/**
 * Extract Jira issue keys linked to a given issue via native Jira issueLinks or text references.
 */
function extractLinkedIssueKeys(issue, allIssuesByKey, demoState = null) {
  const linked = new Set();
  const links = issue.fields?.issuelinks || [];
  for (const link of links) {
    if (link.inwardIssue?.key && allIssuesByKey.has(link.inwardIssue.key)) {
      linked.add(link.inwardIssue.key);
    }
    if (link.outwardIssue?.key && allIssuesByKey.has(link.outwardIssue.key)) {
      linked.add(link.outwardIssue.key);
    }
  }

  const text = `${issue.fields?.summary || ''} ${extractTextFromAdf(issue.fields?.description)}`;
  for (const [otherKey, otherIssue] of allIssuesByKey.entries()) {
    if (otherKey === issue.key) continue;
    if (text.includes(otherKey)) {
      linked.add(otherKey);
    }
    const tagMatch = (otherIssue.fields?.summary || '').match(/\[(REQ-\d+|VER-\d+|CAPA-\d+)\]/i);
    if (tagMatch && text.toUpperCase().includes(tagMatch[1].toUpperCase())) {
      linked.add(otherKey);
    }
  }

  if (demoState?.reqToVerMap?.[issue.key]) {
    for (const vk of demoState.reqToVerMap[issue.key]) {
      if (allIssuesByKey.has(vk)) linked.add(vk);
    }
  }

  return [...linked].sort();
}

function isJiraDone(issue) {
  const cat = issue?.fields?.status?.statusCategory?.key;
  const name = issue?.fields?.status?.name || '';
  return cat === 'done' || /^(done|closed|resolved|verified|passed)$/i.test(name);
}

/**
 * Sort verification records newest-first by recordedAt timestamp (ties preserve original array order where index 0 is newest).
 */
export function sortVerificationRecordsNewestFirst(records = []) {
  return records
    .map((rec, idx) => ({ rec, idx }))
    .sort((a, b) => {
      const ta = Date.parse(a.rec?.recordedAt || 0) || 0;
      const tb = Date.parse(b.rec?.recordedAt || 0) || 0;
      if (tb !== ta) return tb - ta;
      return a.idx - b.idx;
    })
    .map((item) => item.rec);
}

/**
 * Evaluate verification ledger records grouped by protocolId (latest effective outcome per protocol wins!).
 * A newer FAILED or CONDITIONAL record ALWAYS supersedes an older PASSED record AND overrides stale Jira Done status.
 */
export function evaluateVerificationEvidence(records = [], targetReleaseVersion = null) {
  const ordered = sortVerificationRecordsNewestFirst(records);
  const byProtocol = new Map();

  for (const rec of ordered) {
    const protocolKey = String(rec?.protocolId || 'DEFAULT').trim().toUpperCase();
    if (!byProtocol.has(protocolKey)) {
      byProtocol.set(protocolKey, rec);
    }
  }

  const latestByProtocol = [...byProtocol.values()];
  const latestRecord = ordered[0] || null;

  if (latestByProtocol.length === 0) {
    return {
      hasRecords: false,
      allLatestPassed: false,
      hasFailure: false,
      hasReleaseMismatch: false,
      latestRecord: null,
      latestByProtocol: []
    };
  }

  const hasFailure = latestByProtocol.some(
    (rec) => String(rec?.outcome || '').toUpperCase() !== 'PASSED'
  );

  // If a record specifies a releaseVersion and targetReleaseVersion is active, verify it isn't stale from an older release
  const hasReleaseMismatch = Boolean(
    targetReleaseVersion &&
      latestByProtocol.some(
        (rec) =>
          rec?.releaseVersion &&
          String(rec.releaseVersion).trim().toLowerCase() !==
            String(targetReleaseVersion).trim().toLowerCase()
      )
  );

  const allLatestPassed = !hasFailure && !hasReleaseMismatch;

  return {
    hasRecords: true,
    allLatestPassed,
    hasFailure,
    hasReleaseMismatch,
    latestRecord,
    latestByProtocol
  };
}

/**
 * Recursively canonicalize any JS value so object keys are deterministically sorted at every depth.
 */
export function canonicalizeValue(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) {
        sorted[key] = canonicalizeValue(v);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Compute deterministic SHA-256 audit fingerprint over canonical compliance state.
 */
export function computeAuditHash(snapshot) {
  const canonical = JSON.stringify(canonicalizeValue(snapshot));
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * Independently recompute and verify a stored Release Certificate's SHA-256 integrity.
 */
export function verifyCertificateIntegrity(certificate) {
  if (!certificate || !certificate.sha256 || !certificate.signedPayload) {
    return {
      valid: false,
      reason: 'Certificate is missing signedPayload or sha256 digest.'
    };
  }
  const recomputedHash = computeAuditHash(certificate.signedPayload);
  const recomputedSnapshotHash = certificate.evidenceSnapshot
    ? computeAuditHash(certificate.evidenceSnapshot)
    : null;
  const certMatches = recomputedHash === certificate.sha256;
  const snapshotMatches =
    !recomputedSnapshotHash ||
    !certificate.signedPayload.snapshotFingerprint ||
    recomputedSnapshotHash === certificate.signedPayload.snapshotFingerprint;

  return {
    valid: certMatches && snapshotMatches,
    certHashMatches: certMatches,
    snapshotHashMatches: snapshotMatches,
    expectedSha256: certificate.sha256,
    recomputedSha256: recomputedHash,
    expectedSnapshotFingerprint: certificate.signedPayload.snapshotFingerprint || null,
    recomputedSnapshotFingerprint: recomputedSnapshotHash
  };
}

/**
 * Determine whether a Jira issue belongs to IEC 62304 / ISO 14971 clinical design controls.
 */
export function isClinicalDesignIssue(issue, demoState = null) {
  if (demoState?.issues && Object.values(demoState.issues).includes(issue.key)) {
    return true;
  }
  const labels = (issue.fields?.labels || []).map((l) => l.toLowerCase());
  const clinicalLabels = [
    'iec-62304',
    'iso-14971',
    'class-c',
    'class-b',
    'class-a',
    'iec-class-c',
    'iec-class-b',
    'iec-class-a',
    'clingate-demo',
    'verification',
    'hil-test',
    'capa',
    'safety-defect',
    'design-input'
  ];
  if (labels.some((l) => clinicalLabels.includes(l))) {
    return true;
  }
  const text = `${issue.fields?.summary || ''} ${extractTextFromAdf(issue.fields?.description)}`;
  return /\[(REQ|VER|TEST|CAPA)-\d+\]|IEC\s*62304|ISO\s*14971|\bHAZ-\d+\b|\[Class-[ABC]\]/i.test(text);
}

/**
 * Core Deterministic IEC 62304 & ISO 14971 Compliance Audit Evaluator.
 */
export function evaluateClinicalCompliance({
  projectKey,
  projectName,
  siteUrl = '',
  releaseVersion = null,
  jiraIssues = [],
  remoteLinksByIssue = {},
  confluencePages = [],
  teamworkGraph = null,
  verificationLedger = {},
  hazardBaselines = {},
  capaLedger = {},
  certificates = [],
  demoState = null,
  scopeMode = 'clinical',
  scanCoverage = null
}) {
  const effectiveReleaseVersion =
    releaseVersion || demoState?.releaseVersion || `${projectKey}-Release-Candidate`;

  const coverage = {
    complete: scanCoverage ? Boolean(scanCoverage.complete) : true,
    jiraFetched: scanCoverage?.jiraFetched ?? jiraIssues.length,
    jiraTruncated: Boolean(scanCoverage?.jiraTruncated),
    confluenceFetched: scanCoverage?.confluenceFetched ?? confluencePages.length,
    confluenceTruncated: Boolean(scanCoverage?.confluenceTruncated),
    remoteLinksFetched: scanCoverage?.remoteLinksFetched ?? Object.keys(remoteLinksByIssue).length,
    remoteLinksTruncated: Boolean(scanCoverage?.remoteLinksTruncated),
    errors: Array.isArray(scanCoverage?.errors) ? scanCoverage.errors : []
  };
  if (
    coverage.jiraTruncated ||
    coverage.confluenceTruncated ||
    coverage.remoteLinksTruncated ||
    coverage.errors.length > 0
  ) {
    coverage.complete = false;
  }

  const totalProjectIssues = jiraIssues.length;
  const demoIssueSet = new Set(Object.values(demoState?.issues || {}));

  const scopedJiraIssues =
    scopeMode === 'all'
      ? jiraIssues
      : jiraIssues.filter((issue) => {
          if (demoIssueSet.size > 0) {
            const labels = (issue.fields?.labels || []).map((l) => l.toLowerCase());
            if (demoIssueSet.has(issue.key)) return true;
            if (labels.includes('clingate-demo')) return false;
            return isClinicalDesignIssue(issue, null);
          }
          return isClinicalDesignIssue(issue, demoState);
        });

  const issuesByKey = new Map(scopedJiraIssues.map((i) => [i.key, i]));

  // Normalize Confluence documents relevant to Design Controls
  const demoPageIds = new Set(Object.values(demoState?.confluencePages || {}).map(String));
  const clinicalDocs = confluencePages
    .map((p) => {
      const role = detectDocRole(p);
      const idStr = String(p.id);
      const owners = teamworkGraph?.pageOwnership?.[idStr] || [];
      const contributors = teamworkGraph?.pageContributors?.[idStr] || [];
      const linkedPages = teamworkGraph?.linkedPagesMap?.[idStr] || [];
      const versionNumber = Number(p.version?.number || 1);
      const lastUpdated = p.version?.createdAt || p.createdAt || new Date().toISOString();
      const webPath = p._links?.webui ? `/wiki${p._links.webui}` : `/wiki/pages/${idStr}`;
      const fullText = stripHtml(p.body?.storage?.value || '');

      return {
        id: idStr,
        title: p.title,
        role,
        versionNumber,
        lastUpdated,
        spaceId: p.spaceId,
        webUrl: siteUrl ? `${siteUrl}${webPath}` : webPath,
        owners,
        contributors,
        linkedPages,
        excerpt: fullText.slice(0, 260),
        _fullText: fullText
      };
    })
    .filter((doc) => {
      // Never count generated ClinGate Audit Certificate/Snapshot pages as input design docs
      if (/^\[ClinGate (Audit Certificate|Release Snapshot)\]/i.test(doc.title || '')) return false;
      if (demoPageIds.size > 0 && scopeMode !== 'all') {
        if (demoPageIds.has(doc.id)) return true;
        if (/^\[ClinGate\s+[\w-]+\]/i.test(doc.title)) return false;
      }
      return (
        doc.role !== 'CLINICAL_DOC' ||
        /clingate|iec\s*62304|iso\s*14971|cardiopulse|clinical|hazard|fda|qmsr/i.test(doc.title)
      );
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const docsById = new Map(clinicalDocs.map((d) => [d.id, d]));

  // Normalize Jira issues (sorted stably by key for deterministic snapshots)
  const normalizedIssues = scopedJiraIssues
    .map((issue) => {
      const role = detectClinicalRole(issue);
      const safetyClass = detectSafetyClass(issue);
      const done = isJiraDone(issue);
      const linkedPageIds = extractLinkedPageIds(
        issue,
        remoteLinksByIssue[issue.key] || [],
        clinicalDocs,
        demoState
      );
      const linkedIssueKeys = extractLinkedIssueKeys(issue, issuesByKey, demoState);
      const kvsVerifications = sortVerificationRecordsNewestFirst(verificationLedger[issue.key] || []);
      const kvsCapa = capaLedger[issue.key] || null;
      const externalPrs = teamworkGraph?.linkedExternalPrs?.[issue.key] || [];

      return {
        id: issue.id,
        key: issue.key,
        summary: issue.fields?.summary || issue.key,
        descriptionText: extractTextFromAdf(issue.fields?.description),
        role,
        safetyClass,
        statusName: issue.fields?.status?.name || 'Open',
        statusCategory: issue.fields?.status?.statusCategory?.key || 'new',
        isDone: done,
        labels: issue.fields?.labels || [],
        assignee: issue.fields?.assignee?.displayName || 'Unassigned',
        updated: issue.fields?.updated || issue.fields?.created || new Date().toISOString(),
        created: issue.fields?.created || new Date().toISOString(),
        webUrl: siteUrl ? `${siteUrl}/browse/${issue.key}` : `/browse/${issue.key}`,
        linkedPageIds,
        linkedIssueKeys,
        kvsVerifications,
        kvsCapa,
        externalPrs
      };
    })
    .sort((a, b) => a.key.localeCompare(b.key));

  const normByKey = new Map(normalizedIssues.map((i) => [i.key, i]));

  const requirements = normalizedIssues.filter((i) => i.role === 'REQUIREMENT');
  const rawVerifications = normalizedIssues.filter((i) => i.role === 'VERIFICATION');
  const capas = normalizedIssues.filter((i) => i.role === 'CAPA');

  // Evaluate each Verification item strictly by its LATEST effective evidence (no stale PASSED masking a newer FAILED!)
  const verifications = rawVerifications.map((ver) => {
    const evalRes = evaluateVerificationEvidence(ver.kvsVerifications, null);
    // If KVS verification records exist, the LATEST record per protocol governs unconditionally
    // (a newer FAILED/CONDITIONAL overrides Jira Done status!). If no KVS record exists,
    // require explicit PASSED evidence rather than assuming bare Jira Done is objective proof,
    // UNLESS no KVS records exist AND Jira is Done (legacy Jira-only workflow fallback with explicit note).
    const verified = evalRes.hasRecords ? evalRes.allLatestPassed : false;
    const latestOutcome = evalRes.latestRecord?.outcome || (ver.isDone ? 'NO_OBJECTIVE_RECORD' : 'PENDING');

    return {
      ...ver,
      verificationEval: evalRes,
      verified,
      latestOutcome,
      latestRecord: evalRes.latestRecord
    };
  });

  const verByKey = new Map(verifications.map((v) => [v.key, v]));

  // Evaluate each Requirement against IEC 62304 + ISO 14971 design control rules
  const blockers = [];
  const warnings = [];
  const reqEvaluations = [];

  if (!coverage.complete) {
    const reasons = [];
    if (coverage.jiraTruncated) reasons.push(`Jira issue scan truncated at ${coverage.jiraFetched} issues`);
    if (coverage.confluenceTruncated) reasons.push(`Confluence page scan truncated at ${coverage.confluenceFetched} pages`);
    if (coverage.remoteLinksTruncated) reasons.push(`Jira remote-link scan truncated at ${coverage.remoteLinksFetched} issues`);
    if (coverage.errors.length > 0) reasons.push(coverage.errors.join('; '));

    blockers.push({
      id: 'incomplete-scan-coverage',
      code: 'INCOMPLETE_SCAN',
      severity: 'CRITICAL',
      safetyClass: 'System',
      issueKey: projectKey,
      title: 'Incomplete Audit Coverage — Sign-Off Blocked',
      detail: `${reasons.join('. ')}. ClinGate refuses to certify a release on partial or truncated evidence.`,
      recommendedAction: 'Narrow project/space scope or resolve read permissions and re-run Audit Now.'
    });
  }

  for (const req of requirements) {
    const linkedDocs = req.linkedPageIds.map((pid) => docsById.get(pid)).filter(Boolean);
    const hazardDocs = linkedDocs.filter((d) => d.role === 'HAZARD_ANALYSIS');
    const hasHazardTrace = hazardDocs.length > 0;

    // Check Hazard Drift on each linked Hazard Analysis doc
    const driftedDocs = [];
    for (const hdoc of hazardDocs) {
      const baselineKey = `${req.key}::${hdoc.id}`;
      const baseline = hazardBaselines[baselineKey] || null;
      const seededDrift = demoState?.seededDrifts?.[baselineKey] || null;

      let isDrifted = false;
      let driftReason = '';
      let driftHours = 0;

      if (baseline) {
        const determination = String(baseline.determination || 'ACCEPTABLE').toUpperCase();
        if (determination !== 'ACCEPTABLE') {
          isDrifted = true;
          driftHours = 1;
          driftReason = `ISO 14971 review recorded determination "${determination}" on "${hdoc.title}" (v${hdoc.versionNumber}) — residual risk not yet accepted.`;
        } else {
          // Re-baselined with ACCEPTABLE determination; check if Jira requirement changed AFTER review
          const reqTime = new Date(req.updated).getTime();
          const revTime = new Date(baseline.reviewedAt).getTime();
          if (reqTime - revTime > 5 * 60 * 1000) {
            isDrifted = true;
            driftHours = Math.max(1, Math.round((reqTime - revTime) / 3600000));
            driftReason = `${req.key} was modified after ISO 14971 re-review (${baseline.reviewedAt}).`;
          }
        }
      } else if (seededDrift) {
        isDrifted = true;
        driftHours = seededDrift.driftHours || 38;
        driftReason =
          seededDrift.reason ||
          `${req.key} firmware upper bound changed ${driftHours}h after Hazard Analysis v${hdoc.versionNumber} was approved.`;
      } else {
        // Real timestamp comparison: Jira requirement edited > 5 min after Confluence Hazard doc
        const reqTime = new Date(req.updated).getTime();
        const docTime = new Date(hdoc.lastUpdated).getTime();
        if (reqTime - docTime > 5 * 60 * 1000) {
          isDrifted = true;
          driftHours = Math.max(1, Math.round((reqTime - docTime) / 3600000));
          driftReason = `${req.key} updated ${driftHours}h after "${hdoc.title}" (v${hdoc.versionNumber}).`;
        }
      }

      if (isDrifted) {
        driftedDocs.push({
          pageId: hdoc.id,
          pageTitle: hdoc.title,
          versionNumber: hdoc.versionNumber,
          driftHours,
          reason: driftReason
        });
      }
    }

    // Check Verification Closure: ALL linked VER issues must pass by their LATEST effective record!
    const linkedVerIssues = [];
    const seenVerKeys = new Set();

    for (const k of req.linkedIssueKeys) {
      const v = verByKey.get(k);
      if (v && !seenVerKeys.has(v.key)) {
        seenVerKeys.add(v.key);
        linkedVerIssues.push(v);
      }
    }
    for (const ver of verifications) {
      if (ver.linkedIssueKeys.includes(req.key) && !seenVerKeys.has(ver.key)) {
        seenVerKeys.add(ver.key);
        linkedVerIssues.push(ver);
      }
    }
    linkedVerIssues.sort((a, b) => a.key.localeCompare(b.key));

    const directEval = evaluateVerificationEvidence(req.kvsVerifications, null);

    // Every linked verification ticket must be verified (ALL, never SOME!), AND if direct KVS records
    // exist on the requirement itself, their latest record per protocol must also be PASSED.
    let isVerified = false;
    let verificationFailureDetail = '';

    if (linkedVerIssues.length > 0) {
      const failingVers = linkedVerIssues.filter((v) => !v.verified);
      const directFailed = directEval.hasRecords && !directEval.allLatestPassed;
      isVerified = failingVers.length === 0 && !directFailed;

      if (!isVerified) {
        if (directFailed) {
          const rec = directEval.latestRecord;
          verificationFailureDetail = `Latest verification record on ${req.key} (${rec.protocolId}, build ${rec.buildRef || 'unspecified'}) is ${rec.outcome}.`;
        } else {
          const firstFail = failingVers[0];
          const latest = firstFail.latestRecord;
          if (latest && String(latest.outcome).toUpperCase() !== 'PASSED') {
            verificationFailureDetail = `Latest verification on ${firstFail.key} (${latest.protocolId}, build ${latest.buildRef || 'unspecified'}) is ${latest.outcome} — supersedes any prior PASSED result.`;
          } else {
            verificationFailureDetail = `Linked verification ${firstFail.key} (${firstFail.statusName}) lacks a current PASSED objective verification record (${linkedVerIssues.length - failingVers.length}/${linkedVerIssues.length} passed).`;
          }
        }
      }
    } else {
      // No linked VER issue: require direct objective PASSED record on the requirement itself
      isVerified = directEval.hasRecords && directEval.allLatestPassed;
      if (!isVerified) {
        if (directEval.hasRecords && directEval.latestRecord) {
          const rec = directEval.latestRecord;
          verificationFailureDetail = `Latest verification on ${req.key} (${rec.protocolId}, build ${rec.buildRef || 'unspecified'}) is ${rec.outcome}.`;
        } else {
          verificationFailureDetail = `No objective PASSED verification protocol record found for ${req.key}.`;
        }
      }
    }

    const latestVerificationSnapshots = [
      ...directEval.latestByProtocol.map((rec) => ({
        issueKey: req.key,
        protocolId: rec.protocolId,
        outcome: rec.outcome,
        buildRef: rec.buildRef || '',
        evidenceRef: rec.evidenceRef || '',
        recordedAt: rec.recordedAt || ''
      })),
      ...linkedVerIssues.flatMap((v) =>
        (v.verificationEval?.latestByProtocol || []).map((rec) => ({
          issueKey: v.key,
          protocolId: rec.protocolId,
          outcome: rec.outcome,
          buildRef: rec.buildRef || '',
          evidenceRef: rec.evidenceRef || '',
          recordedAt: rec.recordedAt || ''
        }))
      )
    ];

    const passedKvsRecords = latestVerificationSnapshots.filter(
      (r) => String(r.outcome).toUpperCase() === 'PASSED'
    );

    // Determine requirement state & push blockers/warnings
    let complianceState = 'COMPLIANT';
    const issuesFound = [];

    if (req.safetyClass === 'Unclassified') {
      complianceState = 'DRIFTED';
      const finding = {
        id: `unclassified-${req.key}`,
        code: 'UNCLASSIFIED_SAFETY_CLASS',
        severity: 'MEDIUM',
        safetyClass: 'Unclassified',
        issueKey: req.key,
        title: `${req.key} lacks an explicit IEC 62304 safety class`,
        detail: `IEC 62304 §4.3 requires explicit Class-A, Class-B, or Class-C classification (ClinGate does not silently default unknown items to Class-A).`,
        recommendedAction: `Add label class-c, class-b, or class-a to ${req.key}.`
      };
      issuesFound.push(finding);
      warnings.push(finding);
    }

    if (!hasHazardTrace && (req.safetyClass === 'Class-C' || req.safetyClass === 'Class-B')) {
      complianceState = req.safetyClass === 'Class-C' ? 'BLOCKED' : 'DRIFTED';
      const finding = {
        id: `missing-haz-${req.key}`,
        code: 'MISSING_HAZARD_TRACE',
        severity: req.safetyClass === 'Class-C' ? 'CRITICAL' : 'HIGH',
        safetyClass: req.safetyClass,
        issueKey: req.key,
        title: `${req.key} lacks ISO 14971 Hazard Analysis trace`,
        detail: `IEC 62304 §7.1 requires every ${req.safetyClass} software requirement to trace to a documented risk control in Confluence.`,
        recommendedAction: 'Link an ISO 14971 Hazard Analysis Confluence page to this requirement.'
      };
      issuesFound.push(finding);
      if (finding.severity === 'CRITICAL') blockers.push(finding);
      else warnings.push(finding);
    }

    if (driftedDocs.length > 0) {
      if (complianceState !== 'BLOCKED') {
        complianceState = req.safetyClass === 'Class-C' ? 'BLOCKED' : 'DRIFTED';
      }
      for (const drift of driftedDocs) {
        const finding = {
          id: `drift-${req.key}-${drift.pageId}`,
          code: 'HAZARD_DRIFT',
          severity: req.safetyClass === 'Class-C' ? 'CRITICAL' : 'HIGH',
          safetyClass: req.safetyClass,
          issueKey: req.key,
          pageId: drift.pageId,
          pageTitle: drift.pageTitle,
          title: `Hazard Drift: ${req.key} invalidated "${drift.pageTitle}"`,
          detail: drift.reason,
          recommendedAction: `Run ISO 14971 Design Change Impact Review on Confluence page ${drift.pageId} and record an explicit human decision.`
        };
        issuesFound.push(finding);
        if (finding.severity === 'CRITICAL') blockers.push(finding);
        else warnings.push(finding);
      }
    }

    if (!isVerified) {
      complianceState = req.safetyClass === 'Class-C' ? 'BLOCKED' : 'DRIFTED';
      const openVer = linkedVerIssues.find((v) => !v.verified);
      const finding = {
        id: `unverified-${req.key}`,
        code: 'UNVERIFIED_REQUIREMENT',
        severity: req.safetyClass === 'Class-C' ? 'CRITICAL' : 'MEDIUM',
        safetyClass: req.safetyClass,
        issueKey: openVer ? openVer.key : req.key,
        requirementKey: req.key,
        title: `${req.key} missing current PASSED IEC 62304 verification`,
        detail: verificationFailureDetail,
        recommendedAction: openVer
          ? `Execute test protocol and record PASSED evidence (with build SHA & evidence ref) on ${openVer.key}.`
          : `Execute a verification protocol for ${req.key} and record PASSED evidence.`
      };
      issuesFound.push(finding);
      if (finding.severity === 'CRITICAL') blockers.push(finding);
      else warnings.push(finding);
    }

    reqEvaluations.push({
      ...req,
      hazardDocs,
      driftedDocs,
      linkedVerIssues,
      passedKvsRecords,
      latestVerificationSnapshots,
      hasHazardTrace,
      isVerified,
      complianceState,
      issuesFound
    });
  }

  // Evaluate CAPA / Safety Defects (reopened Jira CAPA overrides stale KVS closure!)
  const capaEvaluations = capas.map((capa) => {
    const kvsMitigated = Boolean(capa.kvsCapa?.mitigated);
    let reopenedAfterApproval = false;
    if (kvsMitigated && !capa.isDone) {
      const updatedMs = Date.parse(capa.updated || 0) || 0;
      const approvedMs = Date.parse(capa.kvsCapa?.approvedAt || 0) || 0;
      // If Jira CAPA is NOT Done and was updated > 5 minutes after KVS approval, treat as reopened!
      if (updatedMs - approvedMs > 5 * 60 * 1000) {
        reopenedAfterApproval = true;
      }
    }
    const mitigated = !reopenedAfterApproval && (capa.isDone || kvsMitigated);

    if (!mitigated) {
      const finding = {
        id: `capa-${capa.key}`,
        code: 'OPEN_SAFETY_CAPA',
        severity: capa.safetyClass === 'Class-C' ? 'CRITICAL' : 'HIGH',
        safetyClass: capa.safetyClass,
        issueKey: capa.key,
        title: reopenedAfterApproval
          ? `Reopened ${capa.safetyClass} Safety CAPA: ${capa.key}`
          : `Open ${capa.safetyClass} Safety CAPA: ${capa.key}`,
        detail: reopenedAfterApproval
          ? `${capa.key} was reopened in Jira ("${capa.statusName}") after prior CAPA closure (${capa.kvsCapa?.approvedAt}). Re-review and updated containment evidence are mandatory.`
          : `${capa.summary} remains "${capa.statusName}". FDA QMSR / ISO 13485 (legacy 21 CFR 820.100) prohibits shipping with unresolved Class-C safety CAPAs.`,
        recommendedAction: `Document verified CAPA containment/mitigation and close ${capa.key}.`
      };
      if (finding.severity === 'CRITICAL') blockers.push(finding);
      else warnings.push(finding);
    }
    return {
      ...capa,
      mitigated,
      reopenedAfterApproval
    };
  });

  // 5-Pillar Deterministic Score (100 points total; policy threshold >= 85)
  const totalReqs = reqEvaluations.length;
  const reqsWithHazard = reqEvaluations.filter((r) => r.hasHazardTrace).length;
  const reqsDrifted = reqEvaluations.filter((r) => r.driftedDocs.length > 0).length;
  const reqsVerified = reqEvaluations.filter((r) => r.isVerified).length;
  const totalCapas = capaEvaluations.length;
  const closedCapas = capaEvaluations.filter((c) => c.mitigated).length;

  const hasSopDoc = clinicalDocs.some(
    (d) => d.role === 'CLINICAL_SOP' || d.role === 'VERIFICATION_PROTOCOL'
  );
  const docsWithOwners = clinicalDocs.filter(
    (d) => (d.owners?.length || 0) > 0 || (d.contributors?.length || 0) > 0
  ).length;

  const pillarHazardCoverage =
    totalReqs === 0 ? 0 : Math.round((reqsWithHazard / totalReqs) * 30);
  const pillarHazardFreshness =
    reqsWithHazard === 0
      ? 0
      : Math.round(((reqsWithHazard - reqsDrifted) / reqsWithHazard) * 25);
  const pillarVerificationClosure =
    totalReqs === 0 ? 0 : Math.round((reqsVerified / totalReqs) * 25);
  const pillarCapaClearance =
    totalReqs === 0 ? 0 : totalCapas === 0 ? 10 : Math.round((closedCapas / totalCapas) * 10);

  let pillarGraphAccountability = 0;
  if (totalReqs > 0 && clinicalDocs.length > 0) {
    const docScore = hasSopDoc ? 4 : 2;
    const twgOwnershipRatio = docsWithOwners / clinicalDocs.length;
    const twgBonus = teamworkGraph?.connected
      ? Math.max(4, Math.round(twgOwnershipRatio * 6))
      : 4;
    pillarGraphAccountability = Math.min(10, docScore + twgBonus);
  }

  const score =
    totalReqs === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            100,
            pillarHazardCoverage +
              pillarHazardFreshness +
              pillarVerificationClosure +
              pillarCapaClearance +
              pillarGraphAccountability
          )
        );

  let verdict = 'NO_DATA';
  let verdictLabel = 'Awaiting Clinical Scenario';
  if (!coverage.complete) {
    verdict = 'INCOMPLETE_SCAN';
    verdictLabel = 'INCOMPLETE SCAN — SIGN-OFF BLOCKED';
  } else if (totalReqs > 0) {
    if (blockers.length > 0 || score < 65) {
      verdict = 'BLOCKED';
      verdictLabel = 'BLOCKED — NON-COMPLIANT';
    } else if (score < POLICY_PASS_THRESHOLD || warnings.length > 0) {
      verdict = 'CONDITIONAL_REVIEW';
      verdictLabel = 'CONDITIONAL REVIEW';
    } else {
      verdict = 'CLEARED_TO_SHIP';
      verdictLabel = 'CLEARED FOR HUMAN SIGN-OFF';
    }
  }

  const canCertify =
    verdict === 'CLEARED_TO_SHIP' &&
    coverage.complete &&
    blockers.length === 0 &&
    warnings.length === 0;

  // Build 4-Column Interactive Topology Graph
  const nodes = [];
  const edges = [];

  for (const doc of clinicalDocs) {
    const affectedByDrift = reqEvaluations.some((r) =>
      r.driftedDocs.some((d) => d.pageId === doc.id)
    );
    nodes.push({
      id: `doc-${doc.id}`,
      layer: 0,
      kind: doc.role,
      key: doc.role === 'HAZARD_ANALYSIS' ? `ISO-14971 v${doc.versionNumber}` : `DOC v${doc.versionNumber}`,
      title: doc.title,
      safetyClass: doc.role === 'HAZARD_ANALYSIS' ? 'Class-C' : 'SOP',
      status: affectedByDrift ? 'drifted' : 'compliant',
      webUrl: doc.webUrl,
      meta: {
        pageId: doc.id,
        versionNumber: doc.versionNumber,
        lastUpdated: doc.lastUpdated,
        owners: doc.owners,
        contributors: doc.contributors,
        linkedPages: doc.linkedPages,
        excerpt: doc.excerpt
      }
    });
  }

  for (const req of reqEvaluations) {
    nodes.push({
      id: `req-${req.key}`,
      layer: 1,
      kind: 'REQUIREMENT',
      key: req.key,
      title: req.summary,
      safetyClass: req.safetyClass,
      status:
        req.complianceState === 'BLOCKED'
          ? 'blocked'
          : req.complianceState === 'DRIFTED'
            ? 'drifted'
            : 'compliant',
      webUrl: req.webUrl,
      meta: {
        issueKey: req.key,
        statusName: req.statusName,
        assignee: req.assignee,
        updated: req.updated,
        labels: req.labels,
        driftedDocs: req.driftedDocs,
        issuesFound: req.issuesFound,
        passedKvsRecords: req.passedKvsRecords,
        latestVerificationSnapshots: req.latestVerificationSnapshots,
        externalPrs: req.externalPrs
      }
    });

    for (const hdoc of req.hazardDocs) {
      const isDrift = req.driftedDocs.some((d) => d.pageId === hdoc.id);
      edges.push({
        id: `e-doc-${hdoc.id}-req-${req.key}`,
        from: `doc-${hdoc.id}`,
        to: `req-${req.key}`,
        label: isDrift ? 'HAZARD DRIFT' : 'ISO 14971 TRACE',
        state: isDrift ? 'drifted' : 'ok'
      });
    }
  }

  for (const ver of verifications) {
    nodes.push({
      id: `ver-${ver.key}`,
      layer: 2,
      kind: 'VERIFICATION',
      key: ver.key,
      title: ver.summary,
      safetyClass: ver.safetyClass,
      status: ver.verified ? 'compliant' : 'blocked',
      webUrl: ver.webUrl,
      meta: {
        issueKey: ver.key,
        statusName: ver.statusName,
        assignee: ver.assignee,
        kvsVerifications: ver.kvsVerifications,
        latestOutcome: ver.latestOutcome,
        verified: ver.verified
      }
    });
  }

  for (const req of reqEvaluations) {
    for (const ver of req.linkedVerIssues) {
      edges.push({
        id: `e-req-${req.key}-ver-${ver.key}`,
        from: `req-${req.key}`,
        to: `ver-${ver.key}`,
        label: ver.verified ? 'VERIFIED' : ver.latestOutcome === 'FAILED' ? 'FAILED' : 'PENDING TEST',
        state: ver.verified ? 'ok' : 'broken'
      });
    }
  }

  for (const capa of capaEvaluations) {
    nodes.push({
      id: `capa-${capa.key}`,
      layer: 2,
      kind: 'CAPA',
      key: capa.key,
      title: capa.summary,
      safetyClass: capa.safetyClass,
      status: capa.mitigated ? 'compliant' : 'blocked',
      webUrl: capa.webUrl,
      meta: {
        issueKey: capa.key,
        statusName: capa.statusName,
        mitigated: capa.mitigated,
        reopenedAfterApproval: capa.reopenedAfterApproval,
        kvsCapa: capa.kvsCapa
      }
    });
  }

  // Layer 3: Release Gate & SHA-256 Snapshot Node
  const latestCert = certificates[0] || null;
  const gateNodeId = 'gate-release-signoff';
  nodes.push({
    id: gateNodeId,
    layer: 3,
    kind: 'RELEASE_GATE',
    key: latestCert ? `SNAP ${latestCert.sha256.slice(0, 8).toUpperCase()}` : 'IEC 62304 GATE',
    title: latestCert
      ? `Archived: ${latestCert.releaseVersion}`
      : canCertify
        ? 'Ready for Human Release Sign-Off'
        : verdict === 'INCOMPLETE_SCAN'
          ? 'Blocked: Incomplete Scan'
          : `Gate Blocked (${blockers.length} Critical, ${warnings.length} Warnings)`,
    safetyClass: 'Class-C',
    status: canCertify
      ? 'compliant'
      : verdict === 'CONDITIONAL_REVIEW'
        ? 'drifted'
        : 'blocked',
    webUrl: latestCert?.confluenceUrl || '',
    meta: {
      score,
      verdict,
      canCertify,
      latestCert
    }
  });

  for (const ver of verifications) {
    edges.push({
      id: `e-ver-${ver.key}-gate`,
      from: `ver-${ver.key}`,
      to: gateNodeId,
      label: ver.verified ? 'EVIDENCE OK' : ver.latestOutcome === 'FAILED' ? 'TEST FAILED' : 'MISSING PROOF',
      state: ver.verified ? 'ok' : 'broken'
    });
  }
  for (const capa of capaEvaluations) {
    edges.push({
      id: `e-capa-${capa.key}-gate`,
      from: `capa-${capa.key}`,
      to: gateNodeId,
      label: capa.mitigated ? 'CAPA CLOSED' : 'SAFETY BLOCK',
      state: capa.mitigated ? 'ok' : 'broken'
    });
  }

  // Versioned, independently recomputable canonical Evidence Snapshot
  const evidenceSnapshot = {
    schemaVersion: '2.0',
    projectKey,
    releaseVersion: effectiveReleaseVersion,
    policyPassThreshold: POLICY_PASS_THRESHOLD,
    scanCoverageComplete: coverage.complete,
    score,
    verdict,
    requirements: reqEvaluations.map((r) => ({
      key: r.key,
      updated: r.updated,
      safetyClass: r.safetyClass,
      hasHazardTrace: r.hasHazardTrace,
      driftedDocIds: r.driftedDocs.map((d) => d.pageId).sort(),
      isVerified: r.isVerified,
      verifications: r.latestVerificationSnapshots
    })),
    docs: clinicalDocs.map((d) => ({
      id: d.id,
      role: d.role,
      versionNumber: d.versionNumber,
      lastUpdated: d.lastUpdated
    })),
    capas: capaEvaluations.map((c) => ({
      key: c.key,
      statusName: c.statusName,
      updated: c.updated,
      mitigated: c.mitigated,
      approvedAt: c.kvsCapa?.approvedAt || null
    }))
  };

  return {
    projectKey,
    projectName: projectName || projectKey,
    releaseVersion: effectiveReleaseVersion,
    evaluatedAt: new Date().toISOString(),
    standard: REGULATORY_STANDARD,
    phiNotice:
      'Intended for non-PHI engineering design controls only. ClinGate reads Jira/Confluence text within the selected engineering scope and surfaces excerpts to authorized Atlassian & MCP clients.',
    score,
    policyPassThreshold: POLICY_PASS_THRESHOLD,
    verdict,
    verdictLabel,
    canCertify,
    scanCoverage: coverage,
    pillars: [
      {
        key: 'hazardCoverage',
        label: 'ISO 14971 Hazard Coverage',
        score: pillarHazardCoverage,
        max: 30,
        detail: `${reqsWithHazard}/${totalReqs} requirements traced to Confluence Hazard Controls`
      },
      {
        key: 'hazardFreshness',
        label: 'Hazard Doc Freshness (Zero Drift)',
        score: pillarHazardFreshness,
        max: 25,
        detail:
          reqsDrifted === 0
            ? 'All linked Confluence hazard analyses are synchronized with latest specs'
            : `${reqsDrifted} requirement change(s) invalidated linked Confluence hazard docs`
      },
      {
        key: 'verificationClosure',
        label: 'IEC 62304 Verification Closure',
        score: pillarVerificationClosure,
        max: 25,
        detail: `${reqsVerified}/${totalReqs} requirements backed by current PASSED objective evidence`
      },
      {
        key: 'capaClearance',
        label: 'Safety CAPA & Defect Clearance',
        score: pillarCapaClearance,
        max: 10,
        detail:
          totalCapas === 0
            ? 'No open safety-critical CAPAs'
            : `${closedCapas}/${totalCapas} safety-critical CAPAs mitigated & closed`
      },
      {
        key: 'graphAccountability',
        label: 'Teamwork Graph Ownership',
        score: pillarGraphAccountability,
        max: 10,
        detail: teamworkGraph?.connected
          ? `${teamworkGraph.summary.queriesSucceeded}/${teamworkGraph.summary.queriesExecuted} live Teamwork Graph queries verified (${teamworkGraph.summary.totalGraphSignals} signals, ${docsWithOwners}/${clinicalDocs.length} docs with owners)`
          : `${clinicalDocs.length} design control docs indexed (Teamwork Graph unavailable/unindexed)`
      }
    ],
    counts: {
      totalProjectIssues,
      scopedIssues: scopedJiraIssues.length,
      scopeMode,
      totalRequirements: totalReqs,
      classCRequirements: reqEvaluations.filter((r) => r.safetyClass === 'Class-C').length,
      totalVerifications: verifications.length,
      totalCapas,
      totalDocs: clinicalDocs.length,
      criticalBlockers: blockers.length,
      warnings: warnings.length
    },
    blockers,
    warnings,
    requirements: reqEvaluations,
    verifications,
    capas: capaEvaluations,
    clinicalDocs: clinicalDocs.map(({ _fullText, ...doc }) => doc),
    graph: { nodes, edges },
    teamworkGraph,
    certificates,
    evidenceSnapshot,
    snapshotFingerprint: computeAuditHash(evidenceSnapshot),
    hasDemoSeed: Boolean(demoState?.seededAt)
  };
}
