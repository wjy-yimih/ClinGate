import { createHash } from 'crypto';
import { extractTextFromAdf, stripHtml } from '../utils/textUtils.js';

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
  return 'Class-A';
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

  // 2. Explicit pageId markers or HAZ tags in issue description / summary
  const text = `${issue.fields?.summary || ''} ${extractTextFromAdf(issue.fields?.description)}`;
  const explicitMatches = text.matchAll(/(?:pageId[:=]\s*|\/pages\/)(\d+)/gi);
  for (const m of explicitMatches) {
    if (pageIdsKnown.has(m[1])) ids.add(m[1]);
  }

  // 3. Match by HAZ-XX code or ClinGate tag present in Confluence page title/body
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

  return [...ids];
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
    // Also match [REQ-101] / [VER-201] references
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

  return [...linked];
}

function isJiraDone(issue) {
  const cat = issue?.fields?.status?.statusCategory?.key;
  const name = issue?.fields?.status?.name || '';
  return cat === 'done' || /^(done|closed|resolved|verified|passed)$/i.test(name);
}

/**
 * Recursively canonicalize any JS value so object keys are deterministically sorted at every depth.
 */
function canonicalizeValue(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalizeValue(value[key]);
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
  jiraIssues = [],
  remoteLinksByIssue = {},
  confluencePages = [],
  teamworkGraph = null,
  verificationLedger = {},
  hazardBaselines = {},
  capaLedger = {},
  certificates = [],
  demoState = null,
  scopeMode = 'clinical'
}) {
  const totalProjectIssues = jiraIssues.length;

  // If a CardioPulse demo was seeded on this project, scope clinical mode to its active run
  // plus any manually tagged clinical issues created alongside it.
  const demoIssueSet = new Set(Object.values(demoState?.issues || {}));
  const scopedJiraIssues =
    scopeMode === 'all'
      ? jiraIssues
      : jiraIssues.filter((issue) => {
          if (demoIssueSet.size > 0) {
            // Keep active demo run + any non-demo manually tagged clinical issues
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
      // Never count generated ClinGate Audit Certificate output pages as input design docs
      if (/^\[ClinGate Audit Certificate\]/i.test(doc.title || '')) return false;
      if (demoPageIds.size > 0 && scopeMode !== 'all') {
        if (demoPageIds.has(doc.id)) return true;
        if (/^\[ClinGate\s+[\w-]+\]/i.test(doc.title)) return false;
      }
      return (
        doc.role !== 'CLINICAL_DOC' ||
        /clingate|iec\s*62304|iso\s*14971|cardiopulse|clinical|hazard|fda/i.test(doc.title)
      );
    });

  const docsById = new Map(clinicalDocs.map((d) => [d.id, d]));

  // Normalize Jira issues
  const normalizedIssues = scopedJiraIssues.map((issue) => {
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
    const kvsVerifications = verificationLedger[issue.key] || [];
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
  });

  const normByKey = new Map(normalizedIssues.map((i) => [i.key, i]));

  const requirements = normalizedIssues.filter((i) => i.role === 'REQUIREMENT');
  const verifications = normalizedIssues.filter((i) => i.role === 'VERIFICATION');
  const capas = normalizedIssues.filter((i) => i.role === 'CAPA');

  // Evaluate each Requirement against IEC 62304 + ISO 14971 design control rules
  const blockers = [];
  const warnings = [];
  const reqEvaluations = [];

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

      if (baseline && baseline.status === 'SYNCHRONIZED') {
        // Re-baselined after remediation; check if Jira issue changed AFTER review
        const reqTime = new Date(req.updated).getTime();
        const revTime = new Date(baseline.reviewedAt).getTime();
        if (reqTime - revTime > 5 * 60 * 1000) {
          isDrifted = true;
          driftHours = Math.max(1, Math.round((reqTime - revTime) / 3600000));
          driftReason = `${req.key} was modified after ISO 14971 re-review (${baseline.reviewedAt}).`;
        }
      } else if (seededDrift) {
        // Intentional seeded drift for clinical demonstration until remediated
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

    // Check Verification Closure (linked VER issues or KVS verification records)
    const linkedVerIssues = req.linkedIssueKeys
      .map((k) => normByKey.get(k))
      .filter((item) => item && item.role === 'VERIFICATION');

    // Also include reverse links (VER issue pointing to REQ)
    for (const ver of verifications) {
      if (
        ver.linkedIssueKeys.includes(req.key) &&
        !linkedVerIssues.some((existing) => existing.key === ver.key)
      ) {
        linkedVerIssues.push(ver);
      }
    }

    const passedKvsRecords = [
      ...req.kvsVerifications.filter((v) => String(v.outcome).toUpperCase() === 'PASSED'),
      ...linkedVerIssues.flatMap((v) =>
        (v.kvsVerifications || []).filter((rec) => String(rec.outcome).toUpperCase() === 'PASSED')
      )
    ];

    const hasDoneVerIssue = linkedVerIssues.some((v) => v.isDone);
    const isVerified = hasDoneVerIssue || passedKvsRecords.length > 0;

    // Determine requirement state & push blockers/warnings
    let complianceState = 'COMPLIANT';
    const issuesFound = [];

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
          recommendedAction: `Run ISO 14971 Design Change Impact Review on Confluence page ${drift.pageId} and re-baseline.`
        };
        issuesFound.push(finding);
        if (finding.severity === 'CRITICAL') blockers.push(finding);
        else warnings.push(finding);
      }
    }

    if (!isVerified) {
      complianceState = req.safetyClass === 'Class-C' ? 'BLOCKED' : 'DRIFTED';
      const openVer = linkedVerIssues.find((v) => !v.isDone);
      const finding = {
        id: `unverified-${req.key}`,
        code: 'UNVERIFIED_REQUIREMENT',
        severity: req.safetyClass === 'Class-C' ? 'CRITICAL' : 'MEDIUM',
        safetyClass: req.safetyClass,
        issueKey: openVer ? openVer.key : req.key,
        requirementKey: req.key,
        title: `${req.key} missing closed IEC 62304 verification evidence`,
        detail: openVer
          ? `Linked verification task ${openVer.key} is currently "${openVer.statusName}" with no PASSED test record.`
          : `No completed verification issue or PASSED protocol evidence found for ${req.key}.`,
        recommendedAction: openVer
          ? `Execute test protocol and record PASSED evidence on ${openVer.key}.`
          : `Create or execute a verification protocol for ${req.key} and record PASSED evidence.`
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
      hasHazardTrace,
      isVerified,
      complianceState,
      issuesFound
    });
  }

  // Evaluate CAPA / Safety Defects
  const capaEvaluations = capas.map((capa) => {
    const mitigated = capa.isDone || Boolean(capa.kvsCapa?.mitigated);
    if (!mitigated) {
      const finding = {
        id: `capa-${capa.key}`,
        code: 'OPEN_SAFETY_CAPA',
        severity: capa.safetyClass === 'Class-C' ? 'CRITICAL' : 'HIGH',
        safetyClass: capa.safetyClass,
        issueKey: capa.key,
        title: `Open ${capa.safetyClass} Safety CAPA: ${capa.key}`,
        detail: `${capa.summary} remains "${capa.statusName}". FDA 21 CFR 820.100 prohibits release with unresolved Class-C field safety CAPAs.`,
        recommendedAction: `Document verified CAPA containment/mitigation and close ${capa.key}.`
      };
      if (finding.severity === 'CRITICAL') blockers.push(finding);
      else warnings.push(finding);
    }
    return {
      ...capa,
      mitigated
    };
  });

  // 5-Pillar Deterministic Score (100 points total)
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
  if (totalReqs > 0) {
    if (blockers.length > 0 || score < 65) {
      verdict = 'BLOCKED';
      verdictLabel = 'BLOCKED — NON-COMPLIANT';
    } else if (score < 85 || warnings.length > 0) {
      verdict = 'CONDITIONAL_REVIEW';
      verdictLabel = 'CONDITIONAL REVIEW';
    } else {
      verdict = 'CLEARED_TO_SHIP';
      verdictLabel = 'CLEARED TO SHIP';
    }
  }

  // Build 4-Column Interactive Topology Graph
  const nodes = [];
  const edges = [];

  // Layer 0: Confluence Hazard Analysis & SOPs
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

  // Layer 1: Jira Software Requirements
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
        externalPrs: req.externalPrs
      }
    });

    // Edges: Hazard Doc -> Requirement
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

  // Layer 2: Verification Tasks & CAPA Defects
  const addedLayer2 = new Set();
  for (const ver of verifications) {
    const passedKvs = (ver.kvsVerifications || []).some(
      (rec) => String(rec.outcome).toUpperCase() === 'PASSED'
    );
    const verified = ver.isDone || passedKvs;
    addedLayer2.add(ver.key);
    nodes.push({
      id: `ver-${ver.key}`,
      layer: 2,
      kind: 'VERIFICATION',
      key: ver.key,
      title: ver.summary,
      safetyClass: ver.safetyClass,
      status: verified ? 'compliant' : 'blocked',
      webUrl: ver.webUrl,
      meta: {
        issueKey: ver.key,
        statusName: ver.statusName,
        assignee: ver.assignee,
        kvsVerifications: ver.kvsVerifications,
        verified
      }
    });
  }

  for (const req of reqEvaluations) {
    for (const ver of req.linkedVerIssues) {
      const passedKvs = (ver.kvsVerifications || []).some(
        (rec) => String(rec.outcome).toUpperCase() === 'PASSED'
      );
      const verified = ver.isDone || passedKvs;
      edges.push({
        id: `e-req-${req.key}-ver-${ver.key}`,
        from: `req-${req.key}`,
        to: `ver-${ver.key}`,
        label: verified ? 'VERIFIED' : 'PENDING TEST',
        state: verified ? 'ok' : 'broken'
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
        kvsCapa: capa.kvsCapa
      }
    });
  }

  // Layer 3: Release Gate & SHA-256 Certificate Node
  const latestCert = certificates[0] || null;
  const gateNodeId = 'gate-release-signoff';
  nodes.push({
    id: gateNodeId,
    layer: 3,
    kind: 'RELEASE_GATE',
    key: latestCert ? `CERT ${latestCert.sha256.slice(0, 8).toUpperCase()}` : 'IEC 62304 GATE',
    title: latestCert
      ? `Signed: ${latestCert.releaseVersion}`
      : verdict === 'CLEARED_TO_SHIP'
        ? 'Ready for SHA-256 Release Sign-Off'
        : `Release Blocked (${blockers.length} Critical)`,
    safetyClass: 'Class-C',
    status:
      verdict === 'CLEARED_TO_SHIP'
        ? 'compliant'
        : verdict === 'CONDITIONAL_REVIEW'
          ? 'drifted'
          : 'blocked',
    webUrl: latestCert?.confluenceUrl || '',
    meta: {
      score,
      verdict,
      latestCert
    }
  });

  // Edges into Gate Node from Layer 2 (Verifications + CAPAs)
  for (const ver of verifications) {
    const passed =
      ver.isDone ||
      (ver.kvsVerifications || []).some((r) => String(r.outcome).toUpperCase() === 'PASSED');
    edges.push({
      id: `e-ver-${ver.key}-gate`,
      from: `ver-${ver.key}`,
      to: gateNodeId,
      label: passed ? 'EVIDENCE OK' : 'MISSING PROOF',
      state: passed ? 'ok' : 'broken'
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

  // Canonical state fingerprint preview
  const snapshotPayload = {
    projectKey,
    score,
    verdict,
    requirements: reqEvaluations.map((r) => ({
      key: r.key,
      safetyClass: r.safetyClass,
      hasHazardTrace: r.hasHazardTrace,
      driftedCount: r.driftedDocs.length,
      isVerified: r.isVerified
    })),
    docs: clinicalDocs.map((d) => ({
      id: d.id,
      versionNumber: d.versionNumber,
      lastUpdated: d.lastUpdated
    })),
    capas: capaEvaluations.map((c) => ({
      key: c.key,
      mitigated: c.mitigated
    }))
  };

  return {
    projectKey,
    projectName: projectName || projectKey,
    evaluatedAt: new Date().toISOString(),
    standard: 'IEC 62304:2006+AMD1:2015 / ISO 14971:2019 / FDA 21 CFR 820.30',
    phiNotice: 'Engineering Design Controls Only — Zero Patient PHI Stored or Processed',
    score,
    verdict,
    verdictLabel,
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
        detail: `${reqsVerified}/${totalReqs} requirements backed by PASSED verification evidence`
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
          ? `${teamworkGraph.summary.queriesSucceeded}/${teamworkGraph.summary.queriesExecuted} live Teamwork Graph queries verified (${teamworkGraph.summary.totalGraphSignals} signals)`
          : `${clinicalDocs.length} design control docs indexed (Teamwork Graph ready)`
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
    snapshotFingerprint: computeAuditHash(snapshotPayload),
    hasDemoSeed: Boolean(demoState?.seededAt)
  };
}
