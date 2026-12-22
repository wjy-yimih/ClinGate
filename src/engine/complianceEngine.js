import { createHash } from 'crypto';
import { extractTextFromAdf, stripHtml } from '../utils/textUtils.js';

export const REGULATORY_STANDARD =
  'IEC 62304:2006+AMD1:2015 / ISO 14971:2019 / FDA QMSR (21 CFR 820 · ISO 13485; legacy §820.30/§820.100)';

export const POLICY_PASS_THRESHOLD = 85;
export const EVIDENCE_SCHEMA_VERSION = '3.1';
export const ALLOWED_OUTCOMES = new Set(['PASSED', 'FAILED', 'CONDITIONAL']);
export const ALLOWED_DETERMINATIONS = new Set([
  'ACCEPTABLE',
  'MITIGATION_REQUIRED',
  'NEEDS_REVIEW'
]);

/**
 * Compute a stable short revision hash of a Jira issue's requirement text (summary + description)
 * so audit comments (which bump Jira's `updated` timestamp) do not create false positives while
 * genuine specification edits invalidate stale verification records.
 */
export function computeRequirementRevisionHash(summary = '', descriptionText = '') {
  const normSummary = String(summary || '').replace(/\s+/g, ' ').trim();
  const normDesc = String(descriptionText || '').replace(/\s+/g, ' ').trim();
  const normalized = `${normSummary}\n${normDesc}`;
  return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

/**
 * Extract exact, full Jira issue keys (e.g. QA-10) without substring collisions (QA-1 != QA-10 != QA-101).
 */
export function extractExactJiraKeys(text = '') {
  const keys = new Set();
  const matches = String(text || '').matchAll(/(?<![A-Z0-9_-])([A-Z][A-Z0-9_]+-\d+)(?![A-Z0-9_-])/gi);
  for (const m of matches) {
    keys.add(m[1].toUpperCase());
  }
  return keys;
}

/**
 * Extract exact clinical tag tokens (e.g. REQ-10, VER-201, CAPA-09) without substring collisions.
 */
export function extractExactClinicalTags(text = '') {
  const tags = new Set();
  const matches = String(text || '').matchAll(
    /(?<![A-Z0-9_-])((?:REQ|VER|TEST|CAPA)-\d+)(?![A-Z0-9_-])/gi
  );
  for (const m of matches) {
    tags.add(m[1].toUpperCase());
  }
  return tags;
}

/**
 * Extract exact ISO 14971 / IEC 62304 control codes (e.g. HAZ-01, SVP-2.4, SOP-014) without substring collisions.
 */
export function extractExactControlCodes(text = '') {
  const codes = new Set();
  const matches = String(text || '').matchAll(
    /(?<![A-Z0-9_.-])((?:HAZ-\d+|SVP-[\d.]+|SOP-\d+))(?![A-Z0-9_.-])/gi
  );
  for (const m of matches) {
    codes.add(m[1].toUpperCase());
  }
  return codes;
}

/**
 * Extract explicit Confluence page IDs referenced in Jira remote links or issue text.
 */
export function extractExplicitConfluencePageIds(issue, remoteLinks = []) {
  const ids = new Set();
  for (const rl of remoteLinks) {
    const url = rl?.object?.url || '';
    const match = url.match(/\/pages\/(\d+)(?!\d)/);
    if (match) ids.add(match[1]);
  }
  const text = `${issue?.fields?.summary || ''} ${extractTextFromAdf(issue?.fields?.description)}`;
  for (const m of text.matchAll(/(?:pageId[:=]\s*|\/pages\/)(\d+)(?!\d)/gi)) {
    ids.add(m[1]);
  }
  return [...ids].sort();
}

/**
 * Parse structured ClinGate ISO 14971 Design Change Impact Review tables embedded inside
 * Confluence storage HTML so Jira and Confluence remain synchronized even across isolated Forge KVS namespaces.
 */
export function extractEmbeddedHazardReviewsFromHtml(storageHtml = '', pageId = '') {
  const reviewsByKey = {};
  const html = String(storageHtml || '');
  if (!html || !/ClinGate ISO 14971 Design Change Impact Review/i.test(html)) {
    return reviewsByKey;
  }

  const blockRegex =
    /<h3>ClinGate ISO 14971 Design Change Impact Review \(([^)]+)\)<\/h3>\s*<table>([\s\S]*?)<\/table>/gi;

  for (const match of html.matchAll(blockRegex)) {
    const tableHtml = match[2] || '';
    const rows = {};
    for (const rowMatch of tableHtml.matchAll(/<tr>\s*<th>([\s\S]*?)<\/th>\s*<td>([\s\S]*?)<\/td>\s*<\/tr>/gi)) {
      const label = stripHtml(rowMatch[1]).toLowerCase();
      const val = stripHtml(rowMatch[2]);
      rows[label] = val;
    }

    const reqKey = (rows['triggering requirement'] || stripHtml(match[1]) || '').trim().toUpperCase();
    if (!reqKey) continue;

    const rawDet = (rows['reviewer residual risk determination'] || '').toUpperCase();
    let determination = 'NEEDS_REVIEW';
    if (rawDet.startsWith('ACCEPTABLE')) determination = 'ACCEPTABLE';
    else if (rawDet.startsWith('MITIGATION')) determination = 'MITIGATION_REQUIRED';

    const reviewedAt = rows['review timestamp (utc)'] || '';
    const baselineVerMatch = (rows['baseline page version reviewed'] || '').match(/v?(\d+)/i);
    const baselineVersion = baselineVerMatch ? Number(baselineVerMatch[1]) : null;
    const reviewedRequirementRevision = (rows['requirement revision hash'] || '').trim() || null;

    const record = {
      status: determination === 'ACCEPTABLE' ? 'SYNCHRONIZED' : 'OPEN_REVIEW',
      determination,
      pageId: String(pageId),
      requirementKey: reqKey,
      reviewedAt,
      reviewedBy: rows['human reviewer'] || 'Human Reviewer',
      reviewedVersion: baselineVersion !== null ? baselineVersion + 1 : null,
      reviewedRequirementRevision,
      rationale: rows['engineering rationale'] || '',
      source: 'confluence_page_table'
    };

    const key = `${reqKey}::${String(pageId)}`;
    const prev = reviewsByKey[key];
    if (!prev || (Date.parse(record.reviewedAt || 0) || 0) >= (Date.parse(prev.reviewedAt || 0) || 0)) {
      reviewsByKey[key] = record;
    }
  }

  return reviewsByKey;
}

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
 * Extract Confluence page IDs linked to a Jira issue along with exact verifiable provenance & matched control IDs.
 */
function extractLinkedPageDetails(issue, remoteLinks = [], allPages = [], demoState = null) {
  const pageIdsKnown = new Set(allPages.map((p) => String(p.id)));
  const sourcesByPageId = new Map();
  const controlsByPageId = new Map();

  const addLink = (pid, source, controlId = null) => {
    const idStr = String(pid);
    if (!pageIdsKnown.has(idStr)) return;
    if (!sourcesByPageId.has(idStr)) sourcesByPageId.set(idStr, new Set());
    sourcesByPageId.get(idStr).add(source);
    if (controlId) {
      if (!controlsByPageId.has(idStr)) controlsByPageId.set(idStr, new Set());
      controlsByPageId.get(idStr).add(controlId);
    }
  };

  // 1. Native Jira Remote Links pointing to Confluence pages
  for (const rl of remoteLinks) {
    const url = rl?.object?.url || '';
    const match = url.match(/\/pages\/(\d+)(?!\d)/);
    if (match) {
      addLink(match[1], 'jira_remotelink');
    }
  }

  // 2. Explicit pageId markers or exact URLs in issue description / summary
  const text = `${issue.fields?.summary || ''} ${extractTextFromAdf(issue.fields?.description)}`;
  for (const m of text.matchAll(/(?:pageId[:=]\s*|\/pages\/)(\d+)(?!\d)/gi)) {
    addLink(m[1], 'explicit_page_id');
  }

  // 3. Exact token match on HAZ-XX / SVP-X.Y / SOP-XX control codes (ZERO substring matching!)
  const issueControlCodes = extractExactControlCodes(text);
  if (issueControlCodes.size > 0) {
    for (const page of allPages) {
      const pageCodes =
        page._controlCodes ||
        extractExactControlCodes(`${page.title || ''} ${page._fullText || stripHtml(page.body?.storage?.value || '')}`);
      for (const code of issueControlCodes) {
        if (pageCodes.has(code)) {
          addLink(page.id, 'exact_control_code', code);
        }
      }
    }
  }

  // 4. Demo state explicit bindings
  if (demoState?.issueToPageMap?.[issue.key]) {
    for (const pid of demoState.issueToPageMap[issue.key]) {
      addLink(pid, 'demo_binding');
    }
  }

  const pageIds = [...sourcesByPageId.keys()].sort();
  const pageLinkSources = {};
  const pageControlIds = {};
  for (const pid of pageIds) {
    pageLinkSources[pid] = [...sourcesByPageId.get(pid)].sort();
    pageControlIds[pid] = [...(controlsByPageId.get(pid) || [])].sort();
  }

  return { pageIds, pageLinkSources, pageControlIds };
}

/**
 * Extract Jira issue keys linked to a given issue via native Jira issueLinks, demo bindings,
 * or EXACT full Jira key / clinical tag tokens (never substring matching: QA-10 will NEVER match QA-1).
 */
function extractLinkedIssueDetails(issue, allIssuesByKey, demoState = null) {
  const sourcesByKey = new Map();
  const addLink = (targetKey, source) => {
    if (!targetKey || targetKey === issue.key || !allIssuesByKey.has(targetKey)) return;
    if (!sourcesByKey.has(targetKey)) sourcesByKey.set(targetKey, new Set());
    sourcesByKey.get(targetKey).add(source);
  };

  // 1. Native Jira issueLinks (primary verifiable relation)
  const links = issue.fields?.issuelinks || [];
  for (const link of links) {
    if (link.inwardIssue?.key) addLink(link.inwardIssue.key, 'jira_issuelink');
    if (link.outwardIssue?.key) addLink(link.outwardIssue.key, 'jira_issuelink');
  }

  // 2. Exact full Jira issue keys & exact clinical tags extracted from summary/description
  const text = `${issue.fields?.summary || ''} ${extractTextFromAdf(issue.fields?.description)}`;
  const referencedKeys = extractExactJiraKeys(text);
  const referencedTags = extractExactClinicalTags(text);

  for (const refKey of referencedKeys) {
    addLink(refKey, 'exact_key_reference');
  }

  if (referencedTags.size > 0) {
    for (const [otherKey, otherIssue] of allIssuesByKey.entries()) {
      if (otherKey === issue.key) continue;
      const summaryTags = extractExactClinicalTags(otherIssue.fields?.summary || '');
      for (const tag of summaryTags) {
        if (referencedTags.has(tag)) {
          addLink(otherKey, 'exact_tag_reference');
        }
      }
    }
  }

  // 3. Explicit demo batch bindings
  if (demoState?.reqToVerMap?.[issue.key]) {
    for (const vk of demoState.reqToVerMap[issue.key]) {
      addLink(vk, 'demo_binding');
    }
  }

  const issueKeys = [...sourcesByKey.keys()].sort();
  const issueLinkSources = {};
  for (const k of issueKeys) {
    issueLinkSources[k] = [...sourcesByKey.get(k)].sort();
  }

  return { issueKeys, issueLinkSources };
}

function isJiraDone(issue) {
  const cat = issue?.fields?.status?.statusCategory?.key;
  const name = issue?.fields?.status?.name || '';
  return cat === 'done' || /^(done|closed|resolved|verified|passed)$/i.test(name);
}

/**
 * Sort verification records newest-first by recordedAt timestamp (ties preserve original array order).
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
 * Check if a verification record carries synthetic demo markers.
 */
export function isSyntheticVerificationRecord(rec) {
  if (!rec) return false;
  if (rec.syntheticDemo === true) return true;
  if (/^DEMO-SYNTHETIC:\/\//i.test(String(rec.evidenceRef || '').trim())) return true;
  if (/^\[Synthetic Demo/i.test(String(rec.notes || '').trim())) return true;
  return false;
}

/**
 * Evaluate verification ledger records grouped by protocolId (latest effective outcome per protocol wins).
 * Enforces:
 * 1. Latest outcome per protocol must be PASSED (newer FAILED/CONDITIONAL supersedes prior PASSED / Jira Done).
 * 2. Every latest record must carry a non-empty traceable evidenceRef (>= 4 chars).
 * 3. When targetReleaseVersion is active, every latest record MUST declare a matching releaseVersion.
 * 4. When targetBuildRef is active, every latest record MUST match that exact buildRef.
 * 5. When requirementKey + requirementRevision are evaluated, every latest record MUST carry a matching
 *    requirement revision hash (in requirementRevisions[reqKey] or requirementRevision); missing or changed
 *    requirement revision hashes IMMEDIATELY block release (handles 1-to-1 and 1-to-many requirements).
 * 6. Synthetic demo evidence cannot pass on real (non-demo) engineering releases.
 */
export function evaluateVerificationEvidence(
  records = [],
  targetReleaseVersion = null,
  {
    requirementKey = null,
    requirementRevision = null,
    targetBuildRef = null,
    allowSyntheticDemo = true
  } = {}
) {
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
      hasUnboundRelease: false,
      hasBuildMismatch: false,
      hasMissingEvidenceRef: false,
      hasStaleRevision: false,
      hasMissingRequirementRevision: false,
      hasSyntheticEvidenceBlocked: false,
      failureReason: null,
      latestRecord: null,
      latestByProtocol: []
    };
  }

  const normalizedTarget = targetReleaseVersion ? String(targetReleaseVersion).trim().toLowerCase() : null;
  const normalizedTargetBuild = targetBuildRef ? String(targetBuildRef).trim().toLowerCase() : null;
  const normalizedReqKey = requirementKey ? String(requirementKey).trim().toUpperCase() : null;

  let hasFailure = false;
  let hasReleaseMismatch = false;
  let hasUnboundRelease = false;
  let hasBuildMismatch = false;
  let hasMissingEvidenceRef = false;
  let hasStaleRevision = false;
  let hasMissingRequirementRevision = false;
  let hasSyntheticEvidenceBlocked = false;
  const reasons = [];

  for (const rec of latestByProtocol) {
    const outcome = String(rec?.outcome || '').toUpperCase();
    const proto = rec?.protocolId || 'DEFAULT';
    const recRelease = String(rec?.releaseVersion || '').trim();
    const recBuild = String(rec?.buildRef || '').trim();
    const recEvidence = String(rec?.evidenceRef || '').trim();

    if (outcome !== 'PASSED') {
      hasFailure = true;
      reasons.push(
        `protocol ${proto} latest outcome is ${outcome || 'UNKNOWN'} (build ${recBuild || 'unspecified'})`
      );
    }

    if (!allowSyntheticDemo && isSyntheticVerificationRecord(rec)) {
      hasSyntheticEvidenceBlocked = true;
      reasons.push(`protocol ${proto} contains synthetic demo evidence which is prohibited on real releases`);
    }

    if (recEvidence.length < 4) {
      hasMissingEvidenceRef = true;
      reasons.push(`protocol ${proto} lacks a traceable evidenceRef (CI run, bench report, or HIL log ID)`);
    }

    if (normalizedTarget) {
      if (!recRelease) {
        hasUnboundRelease = true;
        reasons.push(
          `protocol ${proto} (build ${recBuild || 'unspecified'}) has no releaseVersion binding — pending verification against ${targetReleaseVersion}`
        );
      } else if (recRelease.toLowerCase() !== normalizedTarget) {
        hasReleaseMismatch = true;
        reasons.push(
          `protocol ${proto} only holds evidence for release "${recRelease}", not target release "${targetReleaseVersion}"`
        );
      }
    }

    if (normalizedTargetBuild) {
      if (!recBuild) {
        hasBuildMismatch = true;
        reasons.push(`protocol ${proto} has no buildRef binding for target build "${targetBuildRef}"`);
      } else if (recBuild.toLowerCase() !== normalizedTargetBuild) {
        hasBuildMismatch = true;
        reasons.push(
          `protocol ${proto} verified build "${recBuild}", not target build "${targetBuildRef}"`
        );
      }
    }

    if (requirementRevision) {
      const revMap = rec?.requirementRevisions && typeof rec.requirementRevisions === 'object'
        ? rec.requirementRevisions
        : null;
      let recordedRev = null;
      if (revMap && normalizedReqKey && revMap[normalizedReqKey]) {
        recordedRev = String(revMap[normalizedReqKey]).trim();
      } else if (!revMap && rec?.requirementRevision) {
        recordedRev = String(rec.requirementRevision).trim();
      }

      if (!recordedRev) {
        hasMissingRequirementRevision = true;
        reasons.push(
          `protocol ${proto} lacks content revision binding for ${normalizedReqKey || 'linked requirement'} (current revision ${requirementRevision})`
        );
      } else if (recordedRev !== requirementRevision) {
        hasStaleRevision = true;
        reasons.push(
          `protocol ${proto} verified older ${normalizedReqKey || 'requirement'} revision (${recordedRev}), superseded by current spec (${requirementRevision})`
        );
      }
    }
  }

  const allLatestPassed =
    !hasFailure &&
    !hasReleaseMismatch &&
    !hasUnboundRelease &&
    !hasBuildMismatch &&
    !hasMissingEvidenceRef &&
    !hasStaleRevision &&
    !hasMissingRequirementRevision &&
    !hasSyntheticEvidenceBlocked;

  return {
    hasRecords: true,
    allLatestPassed,
    hasFailure,
    hasReleaseMismatch,
    hasUnboundRelease,
    hasBuildMismatch,
    hasMissingEvidenceRef,
    hasStaleRevision,
    hasMissingRequirementRevision,
    hasSyntheticEvidenceBlocked,
    failureReason: reasons.length > 0 ? reasons.join('; ') : null,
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
 * Fail-closed: NEVER returns valid=true or snapshotHashMatches=true if evidenceSnapshot,
 * signedPayload, or expected snapshotFingerprint is missing. Legacy v1.0 records without
 * raw evidenceSnapshot are explicitly labeled LEGACY_UNVERIFIABLE.
 */
export function verifyCertificateIntegrity(certificate) {
  if (!certificate || typeof certificate !== 'object') {
    return {
      valid: false,
      verificationStatus: 'UNVERIFIABLE_MISSING_EVIDENCE',
      isLegacyFormat: false,
      hasSignedPayload: false,
      hasExpectedSnapshotFingerprint: false,
      hasEvidenceSnapshot: false,
      certHashMatches: false,
      snapshotHashMatches: false,
      expectedSha256: null,
      recomputedSha256: null,
      expectedSnapshotFingerprint: null,
      recomputedSnapshotFingerprint: null,
      reason: 'Certificate object is missing.'
    };
  }

  const hasSha = typeof certificate.sha256 === 'string' && certificate.sha256.trim().length > 0;
  const hasSignedPayload = Boolean(certificate.signedPayload && typeof certificate.signedPayload === 'object');
  const expectedFp =
    (hasSignedPayload && typeof certificate.signedPayload.snapshotFingerprint === 'string'
      ? certificate.signedPayload.snapshotFingerprint.trim()
      : '') || '';
  const hasExpectedSnapshotFingerprint = expectedFp.length > 0;
  const hasEvidenceSnapshot = Boolean(
    certificate.evidenceSnapshot && typeof certificate.evidenceSnapshot === 'object'
  );

  const schemaVersion = String(
    certificate.signedPayload?.schemaVersion || certificate.schemaVersion || ''
  ).trim();
  const isLegacyFormat = !schemaVersion || schemaVersion.startsWith('1.');

  const recomputedSha256 = hasSignedPayload ? computeAuditHash(certificate.signedPayload) : null;
  const certHashMatches = Boolean(hasSha && recomputedSha256 && recomputedSha256 === certificate.sha256);

  const recomputedSnapshotFingerprint = hasEvidenceSnapshot
    ? computeAuditHash(certificate.evidenceSnapshot)
    : null;
  const snapshotHashMatches = Boolean(
    hasEvidenceSnapshot &&
      hasExpectedSnapshotFingerprint &&
      recomputedSnapshotFingerprint === expectedFp
  );

  if (isLegacyFormat && (!hasSignedPayload || !hasEvidenceSnapshot || !hasExpectedSnapshotFingerprint)) {
    return {
      valid: false,
      verificationStatus: 'LEGACY_UNVERIFIABLE',
      isLegacyFormat: true,
      hasSignedPayload,
      hasExpectedSnapshotFingerprint,
      hasEvidenceSnapshot,
      certHashMatches,
      snapshotHashMatches: false,
      expectedSha256: certificate.sha256 || null,
      recomputedSha256,
      expectedSnapshotFingerprint: expectedFp || null,
      recomputedSnapshotFingerprint,
      reason:
        'Legacy snapshot format (missing embedded raw evidenceSnapshot or signedPayload); cannot be independently recomputed.'
    };
  }

  const missingFields = [];
  if (!hasSha) missingFields.push('sha256');
  if (!hasSignedPayload) missingFields.push('signedPayload');
  if (!hasExpectedSnapshotFingerprint) missingFields.push('signedPayload.snapshotFingerprint');
  if (!hasEvidenceSnapshot) missingFields.push('evidenceSnapshot');

  if (missingFields.length > 0) {
    return {
      valid: false,
      verificationStatus: 'UNVERIFIABLE_MISSING_EVIDENCE',
      isLegacyFormat: false,
      hasSignedPayload,
      hasExpectedSnapshotFingerprint,
      hasEvidenceSnapshot,
      certHashMatches,
      snapshotHashMatches: false,
      expectedSha256: certificate.sha256 || null,
      recomputedSha256,
      expectedSnapshotFingerprint: expectedFp || null,
      recomputedSnapshotFingerprint,
      reason: `Cannot independently verify snapshot — missing required field(s): ${missingFields.join(', ')}.`
    };
  }

  const valid = certHashMatches && snapshotHashMatches;
  let reason = 'Independent SHA-256 recomputation matched both signedPayload and embedded evidenceSnapshot.';
  if (!certHashMatches && !snapshotHashMatches) {
    reason = 'Both signedPayload SHA-256 and embedded evidenceSnapshot SHA-256 failed recomputation.';
  } else if (!certHashMatches) {
    reason = 'signedPayload SHA-256 digest does not match stored certificate sha256.';
  } else if (!snapshotHashMatches) {
    reason = 'Recomputed evidenceSnapshot SHA-256 does not match signedPayload.snapshotFingerprint.';
  }

  return {
    valid,
    verificationStatus: valid ? 'VERIFIED' : 'TAMPERED_OR_MISMATCH',
    isLegacyFormat: false,
    hasSignedPayload,
    hasExpectedSnapshotFingerprint,
    hasEvidenceSnapshot,
    certHashMatches,
    snapshotHashMatches,
    expectedSha256: certificate.sha256,
    recomputedSha256,
    expectedSnapshotFingerprint: expectedFp,
    recomputedSnapshotFingerprint,
    reason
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
  targetBuildRef = null,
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
    (releaseVersion && String(releaseVersion).trim()) ||
    demoState?.releaseVersion ||
    `${projectKey}-Release-Candidate`;
  const effectiveTargetBuildRef =
    targetBuildRef && String(targetBuildRef).trim() ? String(targetBuildRef).trim() : null;

  const coverage = {
    complete: scanCoverage ? Boolean(scanCoverage.complete) : true,
    jiraFetched: scanCoverage?.jiraFetched ?? jiraIssues.length,
    jiraTruncated: Boolean(scanCoverage?.jiraTruncated),
    confluenceFetched: scanCoverage?.confluenceFetched ?? confluencePages.length,
    confluenceTruncated: Boolean(scanCoverage?.confluenceTruncated),
    confluenceScopeMode: scanCoverage?.confluenceScopeMode || (demoState?.spaceId ? 'BOUND_SPACE' : 'EXPLICIT_INPUT'),
    boundSpaceIds: Array.isArray(scanCoverage?.boundSpaceIds) ? scanCoverage.boundSpaceIds : [],
    boundSpaceNames: scanCoverage?.boundSpaceNames || {},
    remoteLinksFetched: scanCoverage?.remoteLinksFetched ?? Object.keys(remoteLinksByIssue).length,
    remoteLinksTruncated: Boolean(scanCoverage?.remoteLinksTruncated),
    kvsTruncated: Boolean(scanCoverage?.kvsTruncated),
    kvsLedgers: scanCoverage?.kvsLedgers || null,
    errors: Array.isArray(scanCoverage?.errors) ? scanCoverage.errors : []
  };
  if (
    coverage.jiraTruncated ||
    coverage.confluenceTruncated ||
    coverage.remoteLinksTruncated ||
    coverage.kvsTruncated ||
    coverage.errors.length > 0
  ) {
    coverage.complete = false;
  }

  const totalProjectIssues = jiraIssues.length;
  const demoIssueSet = new Set(Object.values(demoState?.issues || {}));
  const demoPageIds = new Set(Object.values(demoState?.confluencePages || {}).map(String));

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

  // Normalize Confluence documents relevant to Design Controls & extract embedded ISO 14971 review tables
  const embeddedHazardBaselines = {};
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
      const rawHtml = p.body?.storage?.value || '';
      const fullText = stripHtml(rawHtml);

      const embedded = extractEmbeddedHazardReviewsFromHtml(rawHtml, idStr);
      for (const [k, rec] of Object.entries(embedded)) {
        embeddedHazardBaselines[k] = rec;
      }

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
        isSyntheticDemoItem: demoPageIds.has(idStr),
        excerpt: fullText.slice(0, 260),
        _fullText: fullText,
        _controlCodes: extractExactControlCodes(`${p.title || ''} ${fullText}`)
      };
    })
    .filter((doc) => {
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

  // Reconcile KVS hazardBaselines with embedded Confluence HTML review tables (newest reviewedAt wins)
  const effectiveHazardBaselines = { ...embeddedHazardBaselines };
  for (const [k, kvsRec] of Object.entries(hazardBaselines || {})) {
    const htmlRec = effectiveHazardBaselines[k];
    if (
      !htmlRec ||
      (Date.parse(kvsRec?.reviewedAt || 0) || 0) >= (Date.parse(htmlRec?.reviewedAt || 0) || 0)
    ) {
      effectiveHazardBaselines[k] = kvsRec;
    }
  }

  // Normalize Jira issues (sorted stably by key for deterministic snapshots)
  const normalizedIssues = scopedJiraIssues
    .map((issue) => {
      const role = detectClinicalRole(issue);
      const safetyClass = detectSafetyClass(issue);
      const done = isJiraDone(issue);
      const descriptionText = extractTextFromAdf(issue.fields?.description);
      const summary = issue.fields?.summary || issue.key;
      const revisionHash = computeRequirementRevisionHash(summary, descriptionText);
      const pageLinkDetails = extractLinkedPageDetails(
        issue,
        remoteLinksByIssue[issue.key] || [],
        clinicalDocs,
        demoState
      );
      const issueLinkDetails = extractLinkedIssueDetails(issue, issuesByKey, demoState);
      const kvsVerifications = sortVerificationRecordsNewestFirst(verificationLedger[issue.key] || []);
      const kvsCapa = capaLedger[issue.key] || null;
      const externalPrs = teamworkGraph?.linkedExternalPrs?.[issue.key] || [];

      return {
        id: issue.id,
        key: issue.key,
        summary,
        descriptionText,
        revisionHash,
        role,
        safetyClass,
        statusName: issue.fields?.status?.name || 'Open',
        statusCategory: issue.fields?.status?.statusCategory?.key || 'new',
        isDone: done,
        isSyntheticDemoItem: demoIssueSet.has(issue.key),
        labels: issue.fields?.labels || [],
        assignee: issue.fields?.assignee?.displayName || 'Unassigned',
        updated: issue.fields?.updated || issue.fields?.created || new Date().toISOString(),
        created: issue.fields?.created || new Date().toISOString(),
        webUrl: siteUrl ? `${siteUrl}/browse/${issue.key}` : `/browse/${issue.key}`,
        linkedPageIds: pageLinkDetails.pageIds,
        pageLinkSources: pageLinkDetails.pageLinkSources,
        pageControlIds: pageLinkDetails.pageControlIds,
        linkedIssueKeys: issueLinkDetails.issueKeys,
        issueLinkSources: issueLinkDetails.issueLinkSources,
        kvsVerifications,
        kvsCapa,
        externalPrs
      };
    })
    .sort((a, b) => a.key.localeCompare(b.key));

  const requirements = normalizedIssues.filter((i) => i.role === 'REQUIREMENT');
  const rawVerifications = normalizedIssues.filter((i) => i.role === 'VERIFICATION');
  const capas = normalizedIssues.filter((i) => i.role === 'CAPA');

  const reqByKey = new Map(requirements.map((r) => [r.key, r]));

  // Evaluate each Verification item across ALL its linked requirements (1-to-1 AND 1-to-many!)
  const verifications = rawVerifications.map((ver) => {
    const linkedReqs = [];
    const seenLinkedReqKeys = new Set();
    for (const k of ver.linkedIssueKeys) {
      const r = reqByKey.get(k);
      if (r && !seenLinkedReqKeys.has(r.key)) {
        seenLinkedReqKeys.add(r.key);
        linkedReqs.push(r);
      }
    }
    for (const r of requirements) {
      if (r.linkedIssueKeys.includes(ver.key) && !seenLinkedReqKeys.has(r.key)) {
        seenLinkedReqKeys.add(r.key);
        linkedReqs.push(r);
      }
    }
    linkedReqs.sort((a, b) => a.key.localeCompare(b.key));

    // Per-requirement evaluation map (so 1-to-many VER tickets evaluate every linked requirement's revision hash!)
    const evalByRequirement = {};
    for (const r of linkedReqs) {
      evalByRequirement[r.key] = evaluateVerificationEvidence(ver.kvsVerifications, effectiveReleaseVersion, {
        requirementKey: r.key,
        requirementRevision: r.revisionHash,
        targetBuildRef: effectiveTargetBuildRef,
        allowSyntheticDemo: ver.isSyntheticDemoItem
      });
    }

    const baseEval = evaluateVerificationEvidence(ver.kvsVerifications, effectiveReleaseVersion, {
      targetBuildRef: effectiveTargetBuildRef,
      allowSyntheticDemo: ver.isSyntheticDemoItem
    });

    const reqEvalList = Object.values(evalByRequirement);
    const firstFailingReqEval = reqEvalList.find((ev) => !ev.allLatestPassed) || null;
    const evalRes = firstFailingReqEval || (reqEvalList.length > 0 ? reqEvalList[0] : baseEval);
    const verified =
      reqEvalList.length > 0
        ? reqEvalList.every((ev) => ev.hasRecords && ev.allLatestPassed)
        : baseEval.hasRecords && baseEval.allLatestPassed;

    let latestOutcome = 'PENDING';
    if (!evalRes.hasRecords) {
      latestOutcome = ver.isDone ? 'NO_OBJECTIVE_RECORD' : 'PENDING';
    } else if (evalRes.hasFailure) {
      const protoOutcomes = Object.values(evalRes.latestByProtocol || {}).map((r) =>
        String(r?.outcome || '').toUpperCase()
      );
      latestOutcome = protoOutcomes.includes('FAILED')
        ? 'FAILED'
        : protoOutcomes.includes('CONDITIONAL')
          ? 'CONDITIONAL'
          : 'FAILED';
    } else if (evalRes.hasSyntheticEvidenceBlocked) {
      latestOutcome = 'SYNTHETIC_REJECTED';
    } else if (evalRes.hasReleaseMismatch) {
      latestOutcome = 'STALE_RELEASE';
    } else if (evalRes.hasUnboundRelease) {
      latestOutcome = 'UNBOUND_RELEASE';
    } else if (evalRes.hasBuildMismatch) {
      latestOutcome = 'STALE_BUILD';
    } else if (evalRes.hasMissingEvidenceRef) {
      latestOutcome = 'MISSING_EVIDENCE_REF';
    } else if (evalRes.hasStaleRevision) {
      latestOutcome = 'STALE_REQ_REVISION';
    } else if (evalRes.hasMissingRequirementRevision) {
      latestOutcome = 'UNBOUND_REQ_REVISION';
    } else {
      latestOutcome = 'PASSED';
    }

    return {
      ...ver,
      evalByRequirement,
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
    if (coverage.jiraTruncated) reasons.push(`Jira issue scan incomplete (${coverage.jiraFetched} issues fetched)`);
    if (coverage.confluenceTruncated)
      reasons.push(`Confluence page scan incomplete (${coverage.confluenceFetched} pages fetched)`);
    if (coverage.remoteLinksTruncated)
      reasons.push(`Jira remote-link scan truncated at ${coverage.remoteLinksFetched} issues`);
    if (coverage.kvsTruncated) {
      const badLedgers = Object.entries(coverage.kvsLedgers || {})
        .filter(([, meta]) => meta && !meta.complete)
        .map(([name, meta]) => `${name} (${meta.truncationReason || 'truncated/unreadable'})`);
      reasons.push(
        badLedgers.length > 0
          ? `Forge KVS ledger scan incomplete: ${badLedgers.join('; ')}`
          : 'Forge KVS ledger scan incomplete'
      );
    }
    if (coverage.errors.length > 0) reasons.push(coverage.errors.join('; '));

    blockers.push({
      id: 'incomplete-scan-coverage',
      code: 'INCOMPLETE_SCAN',
      severity: 'CRITICAL',
      safetyClass: 'System',
      issueKey: projectKey,
      title: 'Incomplete Audit Coverage — Sign-Off Blocked',
      detail: `${reasons.join('. ')}. ClinGate refuses to certify a release on partial, truncated, or unreadable evidence.`,
      recommendedAction:
        'Narrow project/space scope, prune/archive excessive historical KVS entries, or resolve read permissions and re-run Audit Now.'
    });
  }

  for (const req of requirements) {
    const linkedDocs = req.linkedPageIds.map((pid) => docsById.get(pid)).filter(Boolean);
    const hazardDocs = linkedDocs.filter((d) => d.role === 'HAZARD_ANALYSIS');
    const hasHazardTrace = hazardDocs.length > 0;

    // Check Hazard Drift & capture structured hazard trace edges for SHA-256 fingerprint
    const driftedDocs = [];
    const hazardTraceEdges = [];

    for (const hdoc of hazardDocs) {
      const baselineKey = `${req.key}::${hdoc.id}`;
      const baseline = effectiveHazardBaselines[baselineKey] || null;
      const seededDrift = demoState?.seededDrifts?.[baselineKey] || null;

      let isDrifted = false;
      let driftReason = '';
      let driftHours = 0;

      if (baseline) {
        const determination = String(baseline.determination || 'NEEDS_REVIEW').toUpperCase();
        if (determination !== 'ACCEPTABLE') {
          isDrifted = true;
          driftHours = 1;
          driftReason = `ISO 14971 review recorded determination "${determination}" on "${hdoc.title}" (v${hdoc.versionNumber}) — residual risk not yet accepted.`;
        } else if (
          baseline.reviewedRequirementRevision &&
          baseline.reviewedRequirementRevision !== req.revisionHash
        ) {
          // Substantive requirement text changed after ISO 14971 review — ZERO time-window blind spot!
          isDrifted = true;
          const reqTime = new Date(req.updated).getTime();
          const revTime = new Date(baseline.reviewedAt || 0).getTime();
          driftHours = Math.max(1, Math.round(Math.max(0, reqTime - revTime) / 3600000));
          driftReason = `${req.key} content revision changed (${baseline.reviewedRequirementRevision} → ${req.revisionHash}) after ISO 14971 review (${baseline.reviewedAt}). Human re-review required.`;
        } else if (!baseline.reviewedRequirementRevision) {
          // Legacy baseline lacking content hash: strict timestamp comparison (zero 5-minute bypass window!)
          const reqTime = new Date(req.updated).getTime();
          const revTime = new Date(baseline.reviewedAt || 0).getTime();
          if (reqTime > revTime) {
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
        // Strict timestamp comparison: ANY modification to Jira requirement after Confluence Hazard doc triggers drift!
        const reqTime = new Date(req.updated).getTime();
        const docTime = new Date(hdoc.lastUpdated).getTime();
        if (reqTime > docTime) {
          isDrifted = true;
          driftHours = Math.max(1, Math.round((reqTime - docTime) / 3600000));
          driftReason = `${req.key} updated after "${hdoc.title}" (v${hdoc.versionNumber}) was last modified (${hdoc.lastUpdated}).`;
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

      hazardTraceEdges.push({
        requirementKey: req.key,
        pageId: hdoc.id,
        versionNumber: hdoc.versionNumber,
        controlIds: req.pageControlIds?.[hdoc.id] || [],
        linkSources: req.pageLinkSources?.[hdoc.id] || [],
        drifted: isDrifted,
        reviewRecord: baseline
          ? {
              determination: String(baseline.determination || 'NEEDS_REVIEW').toUpperCase(),
              reviewedAt: baseline.reviewedAt || null,
              reviewedBy: baseline.reviewedBy || '',
              reviewedVersion: baseline.newVersion ?? baseline.reviewedVersion ?? null
            }
          : null
      });
    }

    hazardTraceEdges.sort((a, b) => a.pageId.localeCompare(b.pageId));

    // Check Verification Closure: ALL linked VER issues must pass for effectiveReleaseVersion!
    const linkedVerIssues = [];
    const linkedVerSources = {};
    const seenVerKeys = new Set();

    for (const k of req.linkedIssueKeys) {
      const v = verByKey.get(k);
      if (v) {
        if (!seenVerKeys.has(v.key)) {
          seenVerKeys.add(v.key);
          linkedVerIssues.push(v);
        }
        linkedVerSources[v.key] = [
          ...new Set([...(linkedVerSources[v.key] || []), ...(req.issueLinkSources?.[k] || [])])
        ].sort();
      }
    }
    for (const ver of verifications) {
      if (ver.linkedIssueKeys.includes(req.key)) {
        if (!seenVerKeys.has(ver.key)) {
          seenVerKeys.add(ver.key);
          linkedVerIssues.push(ver);
        }
        linkedVerSources[ver.key] = [
          ...new Set([...(linkedVerSources[ver.key] || []), ...(ver.issueLinkSources?.[req.key] || [])])
        ].sort();
      }
    }
    linkedVerIssues.sort((a, b) => a.key.localeCompare(b.key));

    const directEval = evaluateVerificationEvidence(req.kvsVerifications, effectiveReleaseVersion, {
      requirementKey: req.key,
      requirementRevision: req.revisionHash,
      targetBuildRef: effectiveTargetBuildRef,
      allowSyntheticDemo: req.isSyntheticDemoItem
    });

    let isVerified = false;
    let verificationFailureDetail = '';

    if (linkedVerIssues.length > 0) {
      // Evaluate EVERY linked VER issue strictly against THIS requirement's exact content revision hash!
      const failingVers = linkedVerIssues.filter((v) => {
        const reqSpecificEval = v.evalByRequirement?.[req.key] || v.verificationEval;
        return !(reqSpecificEval?.hasRecords && reqSpecificEval?.allLatestPassed);
      });
      const directFailed = directEval.hasRecords && !directEval.allLatestPassed;
      isVerified = failingVers.length === 0 && !directFailed;

      if (!isVerified) {
        if (directFailed) {
          verificationFailureDetail = `Direct verification on ${req.key} failed release gate for ${effectiveReleaseVersion}: ${directEval.failureReason}.`;
        } else {
          const firstFail = failingVers[0];
          const ev = firstFail.evalByRequirement?.[req.key] || firstFail.verificationEval;
          if (ev?.hasRecords && ev.failureReason) {
            verificationFailureDetail = `Verification ${firstFail.key} blocked for ${req.key} (${effectiveReleaseVersion}): ${ev.failureReason}.`;
          } else {
            verificationFailureDetail = `Linked verification ${firstFail.key} (${firstFail.statusName}) lacks a current PASSED objective record bound to ${effectiveReleaseVersion} and ${req.key} rev ${req.revisionHash} (${linkedVerIssues.length - failingVers.length}/${linkedVerIssues.length} passed).`;
          }
        }
      }
    } else {
      isVerified = directEval.hasRecords && directEval.allLatestPassed;
      if (!isVerified) {
        if (directEval.hasRecords && directEval.failureReason) {
          verificationFailureDetail = `Verification on ${req.key} blocked for ${effectiveReleaseVersion}: ${directEval.failureReason}.`;
        } else {
          verificationFailureDetail = `No objective PASSED verification protocol record bound to ${effectiveReleaseVersion} and ${req.key} rev ${req.revisionHash} found.`;
        }
      }
    }

    const latestVerificationSnapshots = [
      ...directEval.latestByProtocol.map((rec) => ({
        issueKey: req.key,
        protocolId: rec.protocolId,
        outcome: rec.outcome,
        releaseVersion: rec.releaseVersion || '',
        buildRef: rec.buildRef || '',
        evidenceRef: rec.evidenceRef || '',
        requirementRevision: rec.requirementRevisions?.[req.key] || rec.requirementRevision || '',
        recordedAt: rec.recordedAt || '',
        syntheticDemo: isSyntheticVerificationRecord(rec)
      })),
      ...linkedVerIssues.flatMap((v) =>
        ((v.evalByRequirement?.[req.key] || v.verificationEval)?.latestByProtocol || []).map((rec) => ({
          issueKey: v.key,
          protocolId: rec.protocolId,
          outcome: rec.outcome,
          releaseVersion: rec.releaseVersion || '',
          buildRef: rec.buildRef || '',
          evidenceRef: rec.evidenceRef || '',
          requirementRevision: rec.requirementRevisions?.[req.key] || rec.requirementRevision || '',
          recordedAt: rec.recordedAt || '',
          syntheticDemo: isSyntheticVerificationRecord(rec)
        }))
      )
    ].sort((a, b) =>
      `${a.issueKey}::${a.protocolId}::${a.recordedAt}`.localeCompare(
        `${b.issueKey}::${b.protocolId}::${b.recordedAt}`
      )
    );

    const passedKvsRecords = latestVerificationSnapshots.filter(
      (r) => String(r.outcome).toUpperCase() === 'PASSED'
    );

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
        isSyntheticDemoItem: req.isSyntheticDemoItem,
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
        isSyntheticDemoItem: req.isSyntheticDemoItem,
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
          isSyntheticDemoItem: req.isSyntheticDemoItem && demoPageIds.has(String(drift.pageId)),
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
        isSyntheticDemoItem: openVer ? openVer.isSyntheticDemoItem : req.isSyntheticDemoItem,
        title: `${req.key} missing valid ${effectiveReleaseVersion} PASSED verification`,
        detail: verificationFailureDetail,
        recommendedAction: openVer
          ? `Execute test protocol for ${effectiveReleaseVersion} and record PASSED evidence (with build SHA & evidenceRef) on ${openVer.key}.`
          : `Execute a verification protocol for ${req.key} on ${effectiveReleaseVersion} and record PASSED evidence.`
      };
      issuesFound.push(finding);
      if (finding.severity === 'CRITICAL') blockers.push(finding);
      else warnings.push(finding);
    }

    reqEvaluations.push({
      ...req,
      hazardDocs,
      hazardTraceEdges,
      driftedDocs,
      linkedVerIssues,
      linkedVerSources,
      passedKvsRecords,
      latestVerificationSnapshots,
      hasHazardTrace,
      isVerified,
      complianceState,
      issuesFound
    });
  }

  // Evaluate CAPA / Safety Defects — ZERO time-window grace period!
  // Explicit separation: CLOSED_WITH_MITIGATION / CLOSED_IN_JIRA / MITIGATION_PENDING_CLOSURE / REOPENED_CONFLICT / OPEN
  const capaEvaluations = capas.map((capa) => {
    const rec = capa.kvsCapa || null;
    const hasMitigationRecord = Boolean(rec?.mitigationRecorded || rec?.mitigated);
    const hadClosureEvidence = Boolean(rec?.closureState === 'CLOSED_IN_JIRA' || rec?.mitigated === true);

    let capaState = 'OPEN';
    let mitigated = false;
    let reopenedAfterApproval = false;

    if (capa.isDone) {
      mitigated = true;
      capaState = hasMitigationRecord ? 'CLOSED_WITH_MITIGATION' : 'CLOSED_IN_JIRA';
    } else if (hadClosureEvidence) {
      // Live Jira state is NOT Done despite prior closure/approval record -> immediate REOPENED_CONFLICT!
      mitigated = false;
      reopenedAfterApproval = true;
      capaState = 'REOPENED_CONFLICT';
    } else if (hasMitigationRecord || rec?.closureState === 'MITIGATION_RECORDED_PENDING_JIRA_CLOSE') {
      mitigated = false;
      capaState = 'MITIGATION_PENDING_CLOSURE';
    } else {
      mitigated = false;
      capaState = 'OPEN';
    }

    if (!mitigated) {
      const title =
        capaState === 'REOPENED_CONFLICT'
          ? `Reopened / Status-Conflict ${capa.safetyClass} Safety CAPA: ${capa.key}`
          : capaState === 'MITIGATION_PENDING_CLOSURE'
            ? `Unclosed ${capa.safetyClass} Safety CAPA (Pending Jira Done): ${capa.key}`
            : `Open ${capa.safetyClass} Safety CAPA: ${capa.key}`;

      const detail =
        capaState === 'REOPENED_CONFLICT'
          ? `${capa.key} is currently "${capa.statusName}" in Jira, conflicting with prior CAPA closure evidence (${rec?.approvedAt || 'recorded'}). Human re-review and confirmed Jira closure are mandatory before release.`
          : capaState === 'MITIGATION_PENDING_CLOSURE'
            ? `Mitigation notes were logged on ${capa.key}, but the Jira ticket remains "${capa.statusName}" (not transitioned to Done). Complete Jira closure before release.`
            : `${capa.summary} remains "${capa.statusName}". FDA QMSR / ISO 13485 (legacy 21 CFR 820.100) prohibits shipping with unresolved Class-C safety CAPAs.`;

      const finding = {
        id: `capa-${capa.key}`,
        code: 'OPEN_SAFETY_CAPA',
        severity: capa.safetyClass === 'Class-C' ? 'CRITICAL' : 'HIGH',
        safetyClass: capa.safetyClass,
        issueKey: capa.key,
        capaState,
        isSyntheticDemoItem: capa.isSyntheticDemoItem,
        title,
        detail,
        recommendedAction: `Document verified CAPA containment/mitigation and confirm ${capa.key} is closed (Done) in Jira.`
      };
      if (finding.severity === 'CRITICAL') blockers.push(finding);
      else warnings.push(finding);
    }

    return {
      ...capa,
      capaState,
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

  // Honest Governance & Teamwork Graph Ownership Pillar (ZERO artificial floor when Graph unavailable!)
  // - 4 pts: SOP / Verification Protocol governance document present
  // - 6 pts: strictly proportional to actual Confluence docs with verified Teamwork Graph owners/contributors
  let sopGovernancePoints = 0;
  let graphOwnershipPoints = 0;
  if (totalReqs > 0 && clinicalDocs.length > 0) {
    sopGovernancePoints = hasSopDoc ? 4 : 0;
    if (teamworkGraph?.connected) {
      graphOwnershipPoints = Math.round((docsWithOwners / clinicalDocs.length) * 6);
    }
  }
  const pillarGraphAccountability = Math.min(10, sopGovernancePoints + graphOwnershipPoints);

  const twgConnectivity = teamworkGraph?.connected
    ? 'CONNECTED'
    : (teamworkGraph?.summary?.forbiddenCount || 0) > 0
      ? 'FORBIDDEN'
      : 'UNAVAILABLE';

  const teamworkGraphMetrics = {
    connectivity: twgConnectivity,
    confluenceScopeMode: coverage.confluenceScopeMode,
    boundSpaceIds: coverage.boundSpaceIds,
    docsEvaluated: clinicalDocs.length,
    docsSampledInGraph: teamworkGraph?.summary?.sampledPagesCount ?? Math.min(3, clinicalDocs.length),
    docsWithVerifiedOwners: docsWithOwners,
    sopGovernancePoints,
    graphOwnershipPoints,
    maxGraphOwnershipPoints: 6,
    maxSopGovernancePoints: 4
  };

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
        isSyntheticDemoItem: doc.isSyntheticDemoItem,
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
        revisionHash: req.revisionHash,
        isSyntheticDemoItem: req.isSyntheticDemoItem,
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
        isSyntheticDemoItem: ver.isSyntheticDemoItem,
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
        label: ver.verified
          ? 'VERIFIED'
          : ver.latestOutcome === 'FAILED'
            ? 'FAILED'
            : ver.latestOutcome === 'STALE_RELEASE'
              ? 'STALE RELEASE'
              : 'PENDING TEST',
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
        isSyntheticDemoItem: capa.isSyntheticDemoItem,
        capaState: capa.capaState,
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
    key: latestCert?.sha256 ? `SNAP ${String(latestCert.sha256).slice(0, 8).toUpperCase()}` : 'IEC 62304 GATE',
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
      label: ver.verified
        ? 'EVIDENCE OK'
        : ver.latestOutcome === 'FAILED'
          ? 'TEST FAILED'
          : ver.latestOutcome === 'STALE_RELEASE'
            ? 'OLD RELEASE'
            : 'MISSING PROOF',
      state: ver.verified ? 'ok' : 'broken'
    });
  }
  for (const capa of capaEvaluations) {
    edges.push({
      id: `e-capa-${capa.key}-gate`,
      from: `capa-${capa.key}`,
      to: gateNodeId,
      label: capa.mitigated ? 'CAPA CLOSED' : capa.reopenedAfterApproval ? 'CAPA REOPENED' : 'SAFETY BLOCK',
      state: capa.mitigated ? 'ok' : 'broken'
    });
  }

  // Schema v3.1 independently recomputable canonical Evidence Snapshot
  // Includes per-requirement hazard control edges (requirementKey, hazardPageId, pageVersion, controlIds, reviewRecord)
  // and verification edges so changing ANY hazard trace source or release binding immediately changes the fingerprint!
  const evidenceSnapshot = {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    projectKey,
    releaseVersion: effectiveReleaseVersion,
    targetBuildRef: effectiveTargetBuildRef,
    policyPassThreshold: POLICY_PASS_THRESHOLD,
    scanCoverageComplete: coverage.complete,
    confluenceScopeMode: coverage.confluenceScopeMode,
    score,
    verdict,
    requirements: reqEvaluations.map((r) => ({
      key: r.key,
      updated: r.updated,
      revisionHash: r.revisionHash,
      safetyClass: r.safetyClass,
      hasHazardTrace: r.hasHazardTrace,
      hazardTraces: r.hazardTraceEdges.map((edge) => ({
        requirementKey: edge.requirementKey,
        hazardPageId: edge.pageId,
        pageVersion: edge.versionNumber,
        controlIds: [...edge.controlIds].sort(),
        linkSources: [...edge.linkSources].sort(),
        drifted: edge.drifted,
        reviewRecord: edge.reviewRecord
      })),
      driftedDocIds: r.driftedDocs.map((d) => d.pageId).sort(),
      isVerified: r.isVerified,
      verificationLinks: r.linkedVerIssues.map((v) => ({
        verificationKey: v.key,
        linkSources: [...(r.linkedVerSources?.[v.key] || [])].sort()
      })),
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
      isDone: c.isDone,
      updated: c.updated,
      capaState: c.capaState,
      mitigated: c.mitigated,
      reopenedAfterApproval: c.reopenedAfterApproval,
      approvedAt: c.kvsCapa?.approvedAt || null
    }))
  };

  return {
    projectKey,
    projectName: projectName || projectKey,
    releaseVersion: effectiveReleaseVersion,
    targetBuildRef: effectiveTargetBuildRef,
    evaluatedAt: new Date().toISOString(),
    standard: REGULATORY_STANDARD,
    phiNotice:
      'Intended for non-PHI engineering design controls only. ClinGate restricts Confluence reads to configured engineering spaces (or explicitly linked pages) and surfaces excerpts to authorized Atlassian & MCP clients.',
    score,
    policyPassThreshold: POLICY_PASS_THRESHOLD,
    verdict,
    verdictLabel,
    canCertify,
    scanCoverage: coverage,
    teamworkGraphMetrics,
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
        detail: `${reqsVerified}/${totalReqs} requirements backed by current ${effectiveReleaseVersion} PASSED evidence`
      },
      {
        key: 'capaClearance',
        label: 'Safety CAPA & Defect Clearance',
        score: pillarCapaClearance,
        max: 10,
        detail:
          totalCapas === 0
            ? 'No open safety-critical CAPAs'
            : `${closedCapas}/${totalCapas} safety-critical CAPAs mitigated & closed in Jira`
      },
      {
        key: 'graphAccountability',
        label: 'Governance & Teamwork Graph Ownership',
        score: pillarGraphAccountability,
        max: 10,
        detail:
          twgConnectivity === 'CONNECTED'
            ? `SOP Governance ${sopGovernancePoints}/4 · Graph Owners ${graphOwnershipPoints}/6 (${docsWithOwners}/${clinicalDocs.length} docs verified; sampled ${teamworkGraphMetrics.docsSampledInGraph}/${clinicalDocs.length} docs)`
            : `SOP Governance ${sopGovernancePoints}/4 · Graph Owners 0/6 (${twgConnectivity === 'FORBIDDEN' ? '403 permission denied' : 'Teamwork Graph unavailable'})`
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
    clinicalDocs: clinicalDocs.map(({ _fullText, _controlCodes, ...doc }) => doc),
    graph: { nodes, edges },
    teamworkGraph,
    certificates,
    evidenceSnapshot,
    snapshotFingerprint: computeAuditHash(evidenceSnapshot),
    hasDemoSeed: Boolean(demoState?.seededAt),
    demoBatch: demoState?.seededAt
      ? {
          batchId: demoState.batchId,
          releaseVersion: demoState.releaseVersion,
          issueKeys: [...demoIssueSet].sort(),
          pageIds: [...demoPageIds].sort()
        }
      : null
  };
}
