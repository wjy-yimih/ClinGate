import {
  getCurrentUser,
  listProjects,
  getProjectDetails,
  searchProjectIssues,
  getIssueByKey,
  getIssueRemoteLinks,
  addCommentToIssue,
  transitionIssueToDone
} from './jiraClient.js';
import {
  listConfluenceSpaces,
  listConfluencePages,
  getConfluencePage,
  createConfluencePage,
  appendHazardReviewToPage,
  escapeXml
} from './confluenceClient.js';
import { fetchTeamworkGraphContext } from './teamworkGraph.js';
import {
  getActiveProjectMeta,
  setActiveProjectMeta,
  getDemoState,
  getVerificationLedger,
  saveVerificationRecord,
  getHazardBaselines,
  saveHazardBaseline,
  getCapaLedger,
  saveCapaMitigation,
  getReleaseCertificates,
  saveReleaseCertificate
} from './kvsStore.js';
import {
  evaluateClinicalCompliance,
  computeAuditHash,
  isClinicalDesignIssue
} from '../engine/complianceEngine.js';
import { seedCardioPulseDemo } from './demoSeeder.js';

async function resolveProjectKey(requestedProjectKey) {
  if (requestedProjectKey && String(requestedProjectKey).trim()) {
    return String(requestedProjectKey).trim().toUpperCase();
  }
  const active = await getActiveProjectMeta();
  if (active?.projectKey) return active.projectKey;
  const projects = await listProjects();
  if (projects.length > 0) return projects[0].key;
  throw new Error('No Jira project found on this site.');
}

/**
 * Full project-level IEC 62304 & ISO 14971 compliance audit with live Jira, Confluence,
 * Teamwork Graph, and Forge KVS ledgers.
 */
export async function runProjectAudit({ projectKey, cloudId = null, siteUrl = '', scopeMode = 'clinical' }) {
  const resolvedKey = await resolveProjectKey(projectKey);
  const [user, projectDetails, jiraIssues, demoState, verificationLedger, hazardBaselines, capaLedger, certificates, activeMeta] =
    await Promise.all([
      getCurrentUser(),
      getProjectDetails(resolvedKey),
      searchProjectIssues(resolvedKey, 100),
      getDemoState(resolvedKey),
      getVerificationLedger(resolvedKey),
      getHazardBaselines(resolvedKey),
      getCapaLedger(resolvedKey),
      getReleaseCertificates(resolvedKey),
      getActiveProjectMeta()
    ]);

  const effectiveSiteUrl = siteUrl || activeMeta?.siteUrl || '';

  // Remember active project so Rovo/MCP calls without projectKey land here seamlessly
  await setActiveProjectMeta({
    projectKey: resolvedKey,
    spaceId: demoState?.spaceId || activeMeta?.spaceId || null,
    siteUrl: effectiveSiteUrl
  });

  // Fetch Confluence pages sorted by most recently modified so large spaces never drop clinical docs
  let confluencePages = await listConfluencePages(demoState?.spaceId || null, 50);
  if (confluencePages.length === 0 && demoState?.spaceId) {
    confluencePages = await listConfluencePages(null, 50);
  }

  // Guarantee active seeded demo Confluence pages are always hydrated even on 1000+ page sites
  const demoPageIds = new Set(Object.values(demoState?.confluencePages || {}).map(String));
  const fetchedIds = new Set(confluencePages.map((p) => String(p.id)));
  const missingDemoPageIds = [...demoPageIds].filter((id) => !fetchedIds.has(id));
  if (missingDemoPageIds.length > 0) {
    const hydrated = await Promise.allSettled(missingDemoPageIds.map((id) => getConfluencePage(id)));
    for (const res of hydrated) {
      if (res.status === 'fulfilled' && res.value?.id) {
        confluencePages.unshift(res.value);
      }
    }
  }

  // Prioritize active clinical / demo Jira issues BEFORE fetching remote links & Teamwork Graph context
  const demoIssueSet = new Set(Object.values(demoState?.issues || {}));
  const prioritizedIssues = [...jiraIssues].sort((a, b) => {
    const aScore = demoIssueSet.has(a.key) ? 2 : isClinicalDesignIssue(a, null) ? 1 : 0;
    const bScore = demoIssueSet.has(b.key) ? 2 : isClinicalDesignIssue(b, null) ? 1 : 0;
    return bScore - aScore;
  });

  // Fetch Jira remote links in parallel for top 25 prioritized clinical issues
  const remoteLinksByIssue = {};
  await Promise.all(
    prioritizedIssues.slice(0, 25).map(async (issue) => {
      remoteLinksByIssue[issue.key] = await getIssueRemoteLinks(issue.key);
    })
  );

  // Prioritize active clinical / demo Confluence docs for Teamwork Graph queries
  const prioritizedPages = [...confluencePages].sort((a, b) => {
    const aIsCert = /^\[ClinGate Audit Certificate\]/i.test(a.title || '');
    const bIsCert = /^\[ClinGate Audit Certificate\]/i.test(b.title || '');
    const aScore = aIsCert
      ? -1
      : demoPageIds.has(String(a.id))
        ? 3
        : /clingate|hazard|iso\s*14971|iec\s*62304|sop/i.test(a.title || '')
          ? 2
          : 0;
    const bScore = bIsCert
      ? -1
      : demoPageIds.has(String(b.id))
        ? 3
        : /clingate|hazard|iso\s*14971|iec\s*62304|sop/i.test(b.title || '')
          ? 2
          : 0;
    return bScore - aScore;
  });

  // Query live Atlassian Teamwork Graph for organizational ownership & linked signals
  const teamworkGraph = await fetchTeamworkGraphContext({
    cloudId,
    accountId: user?.accountId,
    confluencePages: prioritizedPages,
    jiraIssues: prioritizedIssues
  });

  const audit = evaluateClinicalCompliance({
    projectKey: resolvedKey,
    projectName: projectDetails?.name || resolvedKey,
    siteUrl: effectiveSiteUrl,
    jiraIssues,
    remoteLinksByIssue,
    confluencePages,
    teamworkGraph,
    verificationLedger,
    hazardBaselines,
    capaLedger,
    certificates,
    demoState,
    scopeMode
  });

  return {
    ...audit,
    currentUser: {
      accountId: user?.accountId,
      displayName: user?.displayName
    },
    releaseVersion: demoState?.releaseVersion || `${resolvedKey}-Release-Candidate`
  };
}

/**
 * Inspect clinical guardrails for a single Jira issue (used by Jira Issue Panel + Rovo/MCP tool).
 */
export async function inspectSingleIssue({ issueKey, cloudId = null, siteUrl = '' }) {
  const issue = await getIssueByKey(issueKey);
  const projectKey = issue?.fields?.project?.key;
  const audit = await runProjectAudit({ projectKey, cloudId, siteUrl });

  const req = audit.requirements.find((r) => r.key === issueKey) || null;
  const ver = audit.verifications.find((v) => v.key === issueKey) || null;
  const capa = audit.capas.find((c) => c.key === issueKey) || null;

  const target = req || ver || capa;
  const safetyClass = target?.safetyClass || 'Unclassified';
  const verPassed = Boolean(
    ver &&
      (ver.isDone ||
        (ver.kvsVerifications || []).some((rec) => String(rec.outcome).toUpperCase() === 'PASSED'))
  );

  const complianceState = !target
    ? 'OUT_OF_SCOPE'
    : req
      ? req.complianceState
      : capa
        ? capa.mitigated
          ? 'COMPLIANT'
          : 'BLOCKED'
        : verPassed
          ? 'COMPLIANT'
          : 'BLOCKED';

  const iecClauses =
    safetyClass === 'Class-C'
      ? [
          'IEC 62304 §5.5.3 — Detailed software unit design & acceptance criteria mandatory',
          'IEC 62304 §7.1–7.3 — ISO 14971 hazard risk control traceability & zero drift mandatory',
          'IEC 62304 §5.7 — Objective HIL/boundary verification evidence mandatory prior to release'
        ]
      : safetyClass === 'Class-B'
        ? [
            'IEC 62304 §5.3 — Software architectural design & interface verification required',
            'IEC 62304 §7.1 — Risk control trace required for monitoring/telemetry failure modes'
          ]
        : target
          ? ['IEC 62304 §5.1 — Standard software development planning & defect tracking']
          : ['Not enrolled in IEC 62304 Design Controls — add label `iec-62304` and `class-c`/`class-b` to activate clinical gating.'];

  const allFindings = [...(audit.blockers || []), ...(audit.warnings || [])];

  return {
    projectKey,
    issueKey,
    role: target?.role || 'NON_CLINICAL',
    safetyClass,
    summary: issue.fields?.summary,
    statusName: issue.fields?.status?.name,
    projectScore: audit.score,
    projectVerdict: audit.verdict,
    projectVerdictLabel: audit.verdictLabel,
    complianceState,
    iecClauses,
    linkedHazardDocs: req?.hazardDocs || [],
    driftedDocs: req?.driftedDocs || [],
    linkedVerifications: req?.linkedVerIssues || [],
    verificationRecords: target?.kvsVerifications || req?.passedKvsRecords || [],
    issuesFound:
      req?.issuesFound || allFindings.filter((b) => b.issueKey === issueKey || b.requirementKey === issueKey),
    teamworkGraphSummary: audit.teamworkGraph?.summary || null,
    codingGuardrails: !target
      ? [
          'This Jira issue is outside IEC 62304 clinical scope.',
          'Add label `iec-62304` and `class-c` (or `class-b`) if this issue impacts medical device firmware or SaMD.',
          'Zero PHI Policy: Ensure no patient-identifiable data is logged in telemetry, comments, or traces.'
        ]
      : [
          `Safety Classification: ${safetyClass} (${audit.standard})`,
          ...(req?.driftedDocs?.length
            ? [`BLOCKING DRIFT: Update/re-review Confluence Hazard Analysis before merging changes for ${issueKey}.`]
            : []),
          ...(req && !req.isVerified
            ? [`VERIFICATION REQUIRED: Log PASSED verification protocol evidence before design freeze.`]
            : []),
          'Zero PHI Policy: Ensure no patient-identifiable data is logged in telemetry, comments, or traces.'
        ]
  };
}

/**
 * Inspect reverse Jira requirement traceability & drift for a Confluence page (used by Content Byline Radar).
 */
export async function inspectConfluencePageContext({ pageId, cloudId = null, siteUrl = '' }) {
  const [page, activeMeta] = await Promise.all([
    getConfluencePage(pageId),
    getActiveProjectMeta()
  ]);

  let projectKey = activeMeta?.projectKey || null;
  let audit = null;
  try {
    if (!projectKey) {
      const projects = await listProjects();
      projectKey = projects[0]?.key || null;
    }
    if (projectKey) {
      audit = await runProjectAudit({ projectKey, cloudId, siteUrl });
    }
  } catch (err) {
    console.warn('Confluence Radar Jira lookup fallback:', err.message);
  }

  const docNode = audit?.clinicalDocs?.find((d) => String(d.id) === String(pageId)) || null;
  let owners = docNode?.owners || [];
  let contributors = docNode?.contributors || [];
  if (!docNode && cloudId) {
    const pageTwg = await fetchTeamworkGraphContext({
      cloudId,
      accountId: null,
      confluencePages: [page],
      jiraIssues: []
    });
    owners = pageTwg.pageOwnership?.[String(pageId)] || [];
    contributors = pageTwg.pageContributors?.[String(pageId)] || [];
  }
  const linkedRequirements = (audit?.requirements || []).filter((r) =>
    r.linkedPageIds.includes(String(pageId))
  );
  const activeDrifts = linkedRequirements
    .flatMap((r) =>
      r.driftedDocs
        .filter((d) => String(d.pageId) === String(pageId))
        .map((d) => ({ ...d, requirementKey: r.key, requirementSummary: r.summary, safetyClass: r.safetyClass }))
    );

  return {
    pageId: String(pageId),
    title: page.title,
    versionNumber: Number(page.version?.number || 1),
    lastUpdated: page.version?.createdAt || page.createdAt,
    projectKey,
    projectScore: audit?.score ?? null,
    projectVerdict: audit?.verdict ?? null,
    docRole: docNode?.role || 'CLINICAL_DOC',
    owners,
    contributors,
    linkedPages: docNode?.linkedPages || [],
    linkedRequirements: linkedRequirements.map((r) => ({
      key: r.key,
      summary: r.summary,
      safetyClass: r.safetyClass,
      statusName: r.statusName,
      complianceState: r.complianceState,
      webUrl: r.webUrl
    })),
    activeDrifts,
    hasDrift: activeDrifts.length > 0
  };
}

/**
 * Remediate ISO 14971 Hazard Drift by appending a structured Design Change Impact Review
 * to Confluence, commenting on the Jira requirement, and updating the KVS baseline.
 */
export async function remediateHazardDrift({
  projectKey,
  pageId,
  requirementKey,
  rationale
}) {
  const inferredProjectKey =
    projectKey ||
    (requirementKey && /^[A-Z][A-Z0-9_]+-\d+$/i.test(String(requirementKey).trim())
      ? String(requirementKey).trim().split('-')[0].toUpperCase()
      : null);
  const resolvedKey = await resolveProjectKey(inferredProjectKey);
  const user = await getCurrentUser();
  const reviewerName = user?.displayName || 'Clinical QA Engineer';

  const updatedPage = await appendHazardReviewToPage({
    pageId,
    requirementKey,
    rationale,
    reviewerName
  });

  const reviewedAt = new Date().toISOString();
  const baselineKey = `${requirementKey}::${String(pageId)}`;

  await saveHazardBaseline(resolvedKey, baselineKey, {
    status: 'SYNCHRONIZED',
    pageId: String(pageId),
    requirementKey,
    reviewedAt,
    reviewedBy: reviewerName,
    newVersion: Number(updatedPage?.version?.number || 2),
    rationale:
      rationale ||
      'ISO 14971 residual risk re-verified against updated firmware parameters. Dual-channel hardware safety clamps remain intact.'
  });

  // Also log an audit trail comment on the Jira requirement issue
  try {
    await addCommentToIssue(
      requirementKey,
      `[ClinGate ISO 14971 Re-Baseline]\nHazard Analysis page (ID: ${pageId}, v${updatedPage?.version?.number || 'updated'}) has been reviewed and synchronized with ${requirementKey}.\nReviewer: ${reviewerName}\nTimestamp: ${reviewedAt}\nRationale: ${rationale || 'Residual risk verified acceptable.'}`
    );
  } catch (err) {
    console.warn('Could not post Jira comment during drift remediation:', err.message);
  }

  return {
    success: true,
    projectKey: resolvedKey,
    pageId: String(pageId),
    pageTitle: updatedPage?.title,
    newVersion: updatedPage?.version?.number,
    requirementKey,
    reviewedAt,
    reviewedBy: reviewerName
  };
}

/**
 * Record objective IEC 62304 verification test evidence against a Jira issue + KVS ledger.
 */
export async function recordVerificationEvidence({
  projectKey,
  issueKey,
  protocolId,
  outcome = 'PASSED',
  buildRef = 'cardiopulse-fw-v2.4.0-rc2',
  notes = '',
  closeJiraIssue = true
}) {
  const issue = await getIssueByKey(issueKey);
  const resolvedKey = projectKey || issue?.fields?.project?.key || (await resolveProjectKey(null));
  const user = await getCurrentUser();
  const normalizedOutcome = String(outcome || 'PASSED').toUpperCase();

  const record = {
    protocolId: protocolId || 'SVP-2.4-TC09',
    outcome: normalizedOutcome,
    buildRef: buildRef || 'cardiopulse-fw-v2.4.0-rc2@e4f91b0',
    notes:
      notes ||
      'Closed-loop bolus safety boundary HIL bench test executed across 5,000 fault-injection cycles at 12.5 mL/hr upper clamp; zero over-infusion excursions observed.',
    recordedBy: user?.displayName || 'Verification Engineer',
    recordedAt: new Date().toISOString()
  };

  await saveVerificationRecord(resolvedKey, issueKey, record);

  await addCommentToIssue(
    issueKey,
    `[ClinGate IEC 62304 Verification Evidence]\nProtocol: ${record.protocolId}\nOutcome: ${record.outcome}\nBuild Reference: ${record.buildRef}\nVerified By: ${record.recordedBy}\nTimestamp: ${record.recordedAt}\nNotes: ${record.notes}`
  );

  let transitioned = false;
  if (closeJiraIssue && normalizedOutcome === 'PASSED') {
    transitioned = await transitionIssueToDone(issueKey);
  }

  return {
    success: true,
    projectKey: resolvedKey,
    issueKey,
    record,
    transitionedToDone: transitioned
  };
}

/**
 * Mitigate & close a Safety-Critical CAPA issue with FDA 21 CFR 820.100 rationale.
 */
export async function mitigateCapa({ projectKey, issueKey, mitigationSummary }) {
  const issue = await getIssueByKey(issueKey);
  const resolvedKey = projectKey || issue?.fields?.project?.key || (await resolveProjectKey(null));
  const user = await getCurrentUser();

  const record = {
    mitigated: true,
    mitigationSummary:
      mitigationSummary ||
      'Verified 60Hz digital notch filter v2.4 patch eliminates false-negative bradycardia suppression at 38 BPM under electrocautery stress bench test (500/500 cycles passed).',
    approvedBy: user?.displayName || 'Quality & Regulatory Lead',
    approvedAt: new Date().toISOString()
  };

  await saveCapaMitigation(resolvedKey, issueKey, record);

  await addCommentToIssue(
    issueKey,
    `[ClinGate FDA 21 CFR 820.100 CAPA Closure]\nStatus: MITIGATED & VERIFIED\nApproved By: ${record.approvedBy}\nTimestamp: ${record.approvedAt}\nMitigation Evidence: ${record.mitigationSummary}`
  );

  const transitioned = await transitionIssueToDone(issueKey);

  return {
    success: true,
    projectKey: resolvedKey,
    issueKey,
    record,
    transitionedToDone: transitioned
  };
}

/**
 * Issue a cryptographically hashed SHA-256 Clinical Release Certificate once the gate passes.
 */
export async function issueReleaseCertificate({
  projectKey,
  releaseVersion,
  publishToConfluence = true,
  cloudId = null,
  siteUrl = ''
}) {
  const audit = await runProjectAudit({ projectKey, cloudId, siteUrl });

  if (audit.verdict !== 'CLEARED_TO_SHIP') {
    return {
      success: false,
      blocked: true,
      score: audit.score,
      verdict: audit.verdict,
      criticalBlockers: audit.blockers,
      message: `Cannot certify release: Ship Confidence Score is ${audit.score}/100 with ${audit.blockers.length} critical Class-C blocker(s). Resolve all blockers first.`
    };
  }

  const user = await getCurrentUser();
  const issuedAt = new Date().toISOString();
  const versionLabel = releaseVersion || audit.releaseVersion || `${audit.projectKey}-v2.4.0`;

  const certPayload = {
    certificateVersion: '1.0',
    standard: audit.standard,
    projectKey: audit.projectKey,
    releaseVersion: versionLabel,
    score: audit.score,
    verdict: audit.verdict,
    issuedAt,
    issuedBy: user?.displayName || 'Clinical Release Authority',
    snapshotFingerprint: audit.snapshotFingerprint,
    requirementCount: audit.counts.totalRequirements,
    classCCount: audit.counts.classCRequirements,
    docCount: audit.counts.totalDocs
  };

  const sha256 = computeAuditHash(certPayload);

  let confluencePage = null;
  let confluenceUrl = '';
  if (publishToConfluence) {
    try {
      const demoState = await getDemoState(audit.projectKey);
      let spaceId = demoState?.spaceId;
      if (!spaceId) {
        const spaces = await listConfluenceSpaces();
        spaceId = spaces[0]?.id;
      }
      if (spaceId) {
        const rowsHtml = audit.requirements
          .map(
            (r) =>
              `<tr><td><strong>${escapeXml(r.key)}</strong></td><td>${escapeXml(r.safetyClass)}</td><td>${escapeXml(r.summary)}</td><td>${escapeXml(r.hazardDocs.map((d) => `${d.title} (v${d.versionNumber})`).join(', ') || 'N/A')}</td><td>${r.isVerified ? 'PASSED' : 'PENDING'}</td></tr>`
          )
          .join('');

        confluencePage = await createConfluencePage({
          spaceId,
          title: `[ClinGate Audit Certificate] ${versionLabel} — SHA-256 ${sha256.slice(0, 12).toUpperCase()}`,
          storageHtml: `
            <p><strong>Release Verdict:</strong> CLEARED TO SHIP | <strong>Ship Confidence Score:</strong> ${audit.score}/100</p>
            <p><strong>Regulatory Standard:</strong> ${escapeXml(audit.standard)}</p>
            <p><strong>Signed By:</strong> ${escapeXml(certPayload.issuedBy)} | <strong>Issued (UTC):</strong> ${escapeXml(issuedAt)}</p>
            <p><strong>Immutable SHA-256 Audit Hash:</strong> <code>${escapeXml(sha256)}</code></p>
            <p><em>${escapeXml(audit.phiNotice)}</em></p>
            <h2>IEC 62304 Design Control Traceability Matrix</h2>
            <table>
              <thead>
                <tr><th>Requirement</th><th>Safety Class</th><th>Summary</th><th>Linked ISO 14971 Hazard Doc</th><th>Verification</th></tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          `
        });

        const base = siteUrl || (await getActiveProjectMeta())?.siteUrl || '';
        confluenceUrl = base
          ? `${base}/wiki${confluencePage._links?.webui || `/pages/${confluencePage.id}`}`
          : `/wiki/pages/${confluencePage.id}`;
      }
    } catch (err) {
      console.warn('Could not publish audit report to Confluence:', err.message);
    }
  }

  const certificate = {
    ...certPayload,
    sha256,
    confluencePageId: confluencePage?.id ? String(confluencePage.id) : null,
    confluenceUrl
  };

  await saveReleaseCertificate(audit.projectKey, certificate);

  return {
    success: true,
    certificate
  };
}

/**
 * Trigger the one-click CardioPulse v2.4 clinical demo seeder.
 */
export async function runDemoSeed({ projectKey, siteUrl = '' }) {
  const resolvedKey = await resolveProjectKey(projectKey);
  const user = await getCurrentUser();
  return seedCardioPulseDemo({
    projectKey: resolvedKey,
    siteUrl,
    userDisplayName: user?.displayName || 'Clinical QA Lead'
  });
}
