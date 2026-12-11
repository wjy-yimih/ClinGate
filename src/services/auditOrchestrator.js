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
  getUserActiveProjectMeta,
  setUserActiveProjectMeta,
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
  verifyCertificateIntegrity,
  isClinicalDesignIssue,
  ALLOWED_OUTCOMES,
  ALLOWED_DETERMINATIONS
} from '../engine/complianceEngine.js';
import { seedCardioPulseDemo } from './demoSeeder.js';

const MAX_REMOTE_LINK_ISSUES = 100;

async function resolveProjectContext({
  requestedProjectKey,
  accountId = null,
  requireExplicitOnMultiProject = false
}) {
  if (requestedProjectKey && String(requestedProjectKey).trim()) {
    const clean = String(requestedProjectKey).trim().replace(/[^A-Z0-9_]/gi, '').toUpperCase();
    if (!clean) {
      return { error: 'Invalid Jira projectKey format.' };
    }
    return { projectKey: clean };
  }

  const userMeta = await getUserActiveProjectMeta(accountId);
  if (userMeta?.projectKey) {
    return { projectKey: userMeta.projectKey, userMeta };
  }

  const projects = await listProjects();
  if (projects.length === 0) {
    return { error: 'No Jira project found on this site.' };
  }
  if (projects.length === 1 || !requireExplicitOnMultiProject) {
    return { projectKey: projects[0].key };
  }

  return {
    needsProject: true,
    status: 'NEEDS_PROJECT',
    message:
      'Multiple Jira projects exist on this site and no projectKey was specified. Specify projectKey explicitly to ensure accurate clinical scoping.',
    availableProjects: projects.map((p) => ({ key: p.key, name: p.name }))
  };
}

/**
 * Pure read-only project-level IEC 62304 & ISO 14971 compliance audit with cursor pagination,
 * explicit scanCoverage tracking, and ZERO mutation of shared KVS state.
 */
export async function runProjectAudit({
  projectKey,
  cloudId = null,
  siteUrl = '',
  scopeMode = 'clinical',
  releaseVersion = null,
  requireExplicitProject = false
}) {
  const user = await getCurrentUser();
  const resolved = await resolveProjectContext({
    requestedProjectKey: projectKey,
    accountId: user?.accountId,
    requireExplicitOnMultiProject: requireExplicitProject
  });

  if (resolved.needsProject || resolved.error) {
    return resolved;
  }

  const resolvedKey = resolved.projectKey;
  const userMeta = resolved.userMeta || (await getUserActiveProjectMeta(user?.accountId));

  const scanErrors = [];

  const [
    projectDetails,
    jiraSearchResult,
    demoState,
    verificationLedger,
    hazardBaselines,
    capaLedger,
    certificates
  ] = await Promise.all([
    getProjectDetails(resolvedKey),
    searchProjectIssues(resolvedKey, 500).catch((err) => {
      scanErrors.push(`Jira scan error: ${err.message}`);
      return { issues: [], truncated: true, totalFetched: 0 };
    }),
    getDemoState(resolvedKey),
    getVerificationLedger(resolvedKey),
    getHazardBaselines(resolvedKey),
    getCapaLedger(resolvedKey),
    getReleaseCertificates(resolvedKey)
  ]);

  const jiraIssues = jiraSearchResult.issues || [];
  const effectiveSiteUrl = siteUrl || userMeta?.siteUrl || '';

  // Cursor-paginated Confluence fetch (from demo space if seeded, else site-wide)
  let confResult = { pages: [], truncated: false, totalFetched: 0 };
  try {
    confResult = await listConfluencePages(demoState?.spaceId || null, 250);
    if (confResult.pages.length === 0 && demoState?.spaceId) {
      confResult = await listConfluencePages(null, 250);
    }
  } catch (err) {
    scanErrors.push(`Confluence scan error: ${err.message}`);
    confResult = { pages: [], truncated: true, totalFetched: 0 };
  }

  const confluencePages = [...confResult.pages];

  // Hydrate any missing seeded demo pages explicitly so large spaces never drop them
  const demoPageIds = new Set(Object.values(demoState?.confluencePages || {}).map(String));
  const fetchedIds = new Set(confluencePages.map((p) => String(p.id)));
  const missingDemoPageIds = [...demoPageIds].filter((id) => !fetchedIds.has(id));
  if (missingDemoPageIds.length > 0) {
    const hydrated = await Promise.allSettled(missingDemoPageIds.map((id) => getConfluencePage(id)));
    for (const res of hydrated) {
      if (res.status === 'fulfilled' && res.value?.id) {
        confluencePages.unshift(res.value);
      } else if (res.status === 'rejected') {
        scanErrors.push(`Missing demo Confluence doc: ${res.reason?.message || 'unreadable'}`);
      }
    }
  }

  // Prioritize active clinical / demo Jira issues BEFORE fetching remote links
  const demoIssueSet = new Set(Object.values(demoState?.issues || {}));
  const clinicalCandidates = jiraIssues.filter(
    (issue) => scopeMode === 'all' || demoIssueSet.has(issue.key) || isClinicalDesignIssue(issue, demoState)
  );
  const prioritizedIssues = [...clinicalCandidates].sort((a, b) => {
    const aScore = demoIssueSet.has(a.key) ? 2 : 1;
    const bScore = demoIssueSet.has(b.key) ? 2 : 1;
    return bScore - aScore;
  });

  const remoteLinksTarget = prioritizedIssues.slice(0, MAX_REMOTE_LINK_ISSUES);
  const remoteLinksTruncated = prioritizedIssues.length > MAX_REMOTE_LINK_ISSUES;
  const remoteLinksByIssue = {};
  let remoteLinkErrorCount = 0;

  // Fetch remote links in bounded parallel batches of 15 to avoid Jira rate limits
  for (let i = 0; i < remoteLinksTarget.length; i += 15) {
    const chunk = remoteLinksTarget.slice(i, i + 15);
    await Promise.all(
      chunk.map(async (issue) => {
        const res = await getIssueRemoteLinks(issue.key);
        remoteLinksByIssue[issue.key] = res.links || [];
        if (!res.ok) remoteLinkErrorCount += 1;
      })
    );
  }
  if (remoteLinkErrorCount > 0) {
    scanErrors.push(`Failed to read Jira remote links for ${remoteLinkErrorCount} clinical issue(s)`);
  }

  // Prioritize active clinical / demo Confluence docs for Teamwork Graph queries
  const prioritizedPages = [...confluencePages].sort((a, b) => {
    const aIsCert = /^\[ClinGate (Audit Certificate|Release Snapshot)\]/i.test(a.title || '');
    const bIsCert = /^\[ClinGate (Audit Certificate|Release Snapshot)\]/i.test(b.title || '');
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

  const teamworkGraph = await fetchTeamworkGraphContext({
    cloudId,
    accountId: user?.accountId,
    confluencePages: prioritizedPages,
    jiraIssues: prioritizedIssues
  });

  const scanCoverage = {
    complete:
      !jiraSearchResult.truncated &&
      !confResult.truncated &&
      !remoteLinksTruncated &&
      scanErrors.length === 0,
    jiraFetched: jiraSearchResult.totalFetched,
    jiraTruncated: Boolean(jiraSearchResult.truncated),
    confluenceFetched: confResult.totalFetched,
    confluenceTruncated: Boolean(confResult.truncated),
    remoteLinksFetched: remoteLinksTarget.length,
    remoteLinksTruncated,
    errors: scanErrors
  };

  const audit = evaluateClinicalCompliance({
    projectKey: resolvedKey,
    projectName: projectDetails?.name || resolvedKey,
    siteUrl: effectiveSiteUrl,
    releaseVersion: releaseVersion || demoState?.releaseVersion || `${resolvedKey}-Release-Candidate`,
    jiraIssues,
    remoteLinksByIssue,
    confluencePages,
    teamworkGraph,
    verificationLedger,
    hazardBaselines,
    capaLedger,
    certificates,
    demoState,
    scopeMode,
    scanCoverage
  });

  return {
    ...audit,
    currentUser: {
      accountId: user?.accountId,
      displayName: user?.displayName
    }
  };
}

/**
 * Inspect clinical guardrails for a single Jira issue (Jira Issue Panel + Rovo/MCP tool).
 * Explicitly classifies INVALID_KEY, NOT_FOUND, FORBIDDEN, OUT_OF_SCAN_SCOPE, and OUT_OF_CLINICAL_SCOPE.
 */
export async function inspectSingleIssue({ issueKey, cloudId = null, siteUrl = '' }) {
  let issue;
  try {
    issue = await getIssueByKey(issueKey);
  } catch (err) {
    return {
      ok: false,
      status: err.code || 'ERROR',
      issueKey: String(issueKey || '').trim().toUpperCase(),
      error: err.message
    };
  }

  // Always trust the canonical key returned by Jira (handles moved issues cleanly!)
  const canonicalKey = issue.key;
  const projectKey = issue?.fields?.project?.key;
  const audit = await runProjectAudit({ projectKey, cloudId, siteUrl });

  if (audit.error || audit.needsProject) {
    return { ok: false, status: 'PROJECT_ERROR', issueKey: canonicalKey, ...audit };
  }

  const req = audit.requirements.find((r) => r.key === canonicalKey) || null;
  const ver = audit.verifications.find((v) => v.key === canonicalKey) || null;
  const capa = audit.capas.find((c) => c.key === canonicalKey) || null;

  const target = req || ver || capa;
  const inScan =
    Boolean(target) ||
    audit.counts.totalProjectIssues === 0 ||
    !audit.scanCoverage.jiraTruncated;

  if (!target && !inScan) {
    return {
      ok: true,
      status: 'OUT_OF_SCAN_SCOPE',
      projectKey,
      issueKey: canonicalKey,
      role: 'UNKNOWN',
      safetyClass: 'Unclassified',
      summary: issue.fields?.summary,
      statusName: issue.fields?.status?.name,
      projectScore: audit.score,
      projectVerdict: audit.verdict,
      projectCanCertify: audit.canCertify,
      scanCoverage: audit.scanCoverage,
      complianceState: 'INCOMPLETE_SCAN',
      iecClauses: ['Issue lies outside truncated Jira scan window — cannot certify completeness.'],
      linkedHazardDocs: [],
      driftedDocs: [],
      linkedVerifications: [],
      verificationRecords: [],
      issuesFound: audit.blockers.filter((b) => b.code === 'INCOMPLETE_SCAN'),
      codingGuardrails: [
        `INCOMPLETE SCAN: ${canonicalKey} was beyond the fetched issue window. Resolve scan truncation before release sign-off.`
      ]
    };
  }

  const safetyClass = target?.safetyClass || 'Unclassified';
  const complianceState = !target
    ? 'OUT_OF_SCOPE'
    : req
      ? req.complianceState
      : capa
        ? capa.mitigated
          ? 'COMPLIANT'
          : 'BLOCKED'
        : ver?.verified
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
        : safetyClass === 'Class-A'
          ? ['IEC 62304 §5.1 — Standard software development planning & defect tracking']
          : target
            ? ['IEC 62304 §4.3 — Assign explicit Class-A, Class-B, or Class-C safety classification label.']
            : ['Not enrolled in IEC 62304 Design Controls — add label `iec-62304` and `class-c`/`class-b` to activate clinical gating.'];

  const allFindings = [...(audit.blockers || []), ...(audit.warnings || [])];

  return {
    ok: true,
    status: target ? 'IN_CLINICAL_SCOPE' : 'OUT_OF_CLINICAL_SCOPE',
    projectKey,
    issueKey: canonicalKey,
    role: target?.role || 'NON_CLINICAL',
    safetyClass,
    summary: issue.fields?.summary,
    statusName: issue.fields?.status?.name,
    projectScore: audit.score,
    projectVerdict: audit.verdict,
    projectVerdictLabel: audit.verdictLabel,
    projectCanCertify: audit.canCertify,
    scanCoverage: audit.scanCoverage,
    complianceState,
    iecClauses,
    linkedHazardDocs: req?.hazardDocs || [],
    driftedDocs: req?.driftedDocs || [],
    linkedVerifications: req?.linkedVerIssues || [],
    verificationRecords: target?.kvsVerifications || req?.latestVerificationSnapshots || [],
    latestVerificationOutcome: ver?.latestOutcome || req?.latestVerificationSnapshots?.[0]?.outcome || null,
    issuesFound:
      req?.issuesFound || allFindings.filter((b) => b.issueKey === canonicalKey || b.requirementKey === canonicalKey),
    teamworkGraphSummary: audit.teamworkGraph?.summary || null,
    codingGuardrails: !target
      ? [
          'This Jira issue is outside IEC 62304 clinical scope.',
          'Add label `iec-62304` and `class-c` (or `class-b`) if this issue impacts medical device firmware or SaMD.',
          'Non-PHI Scope: Keep patient-identifiable data out of engineering issues, telemetry, and MCP prompts.'
        ]
      : [
          `Safety Classification: ${safetyClass} (${audit.standard})`,
          ...(req?.driftedDocs?.length
            ? [
                `BLOCKING DRIFT: Linked Confluence Hazard doc(s) invalidated — ${req.driftedDocs
                  .map((d) => `pageId:${d.pageId} v${d.versionNumber}`)
                  .join(', ')}. Human ISO 14971 re-review required before release.`
              ]
            : []),
          ...(req && !req.isVerified
            ? [`VERIFICATION REQUIRED: Current PASSED objective verification evidence is required before release sign-off.`]
            : []),
          ...(capa && !capa.mitigated
            ? [`SAFETY CAPA OPEN: Document verified mitigation & close ${canonicalKey} before release.`]
            : []),
          'Non-PHI Scope: Keep patient-identifiable data out of engineering issues, telemetry, and MCP prompts.'
        ]
  };
}

/**
 * Inspect reverse Jira requirement traceability & drift for a Confluence page (Content Byline Radar).
 */
export async function inspectConfluencePageContext({ pageId, cloudId = null, siteUrl = '', projectKey: explicitKey = null }) {
  const user = await getCurrentUser();
  const [page, userMeta] = await Promise.all([
    getConfluencePage(pageId),
    getUserActiveProjectMeta(user?.accountId)
  ]);

  let projectKey = explicitKey || userMeta?.projectKey || null;
  let audit = null;
  let projectAmbiguous = false;
  let availableProjects = [];

  try {
    if (!projectKey) {
      const projects = await listProjects();
      availableProjects = projects.map((p) => ({ key: p.key, name: p.name }));
      if (projects.length === 1) {
        projectKey = projects[0].key;
      } else if (projects.length > 1) {
        projectAmbiguous = true;
      }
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
  let twgStatus = 'UNKNOWN';

  if (docNode) {
    twgStatus = owners.length > 0 || contributors.length > 0 ? 'LIVE_SIGNALS' : 'LIVE_EMPTY';
  } else if (cloudId) {
    const pageTwg = await fetchTeamworkGraphContext({
      cloudId,
      accountId: null,
      confluencePages: [page],
      jiraIssues: []
    });
    owners = pageTwg.pageOwnership?.[String(pageId)] || [];
    contributors = pageTwg.pageContributors?.[String(pageId)] || [];
    twgStatus =
      pageTwg.summary.forbiddenCount > 0
        ? 'FORBIDDEN'
        : owners.length > 0 || contributors.length > 0
          ? 'LIVE_SIGNALS'
          : pageTwg.connected
            ? 'LIVE_EMPTY'
            : 'ERROR';
  }

  const linkedRequirements = (audit?.requirements || []).filter((r) =>
    r.linkedPageIds.includes(String(pageId))
  );
  const activeDrifts = linkedRequirements.flatMap((r) =>
    r.driftedDocs
      .filter((d) => String(d.pageId) === String(pageId))
      .map((d) => ({
        ...d,
        requirementKey: r.key,
        requirementSummary: r.summary,
        safetyClass: r.safetyClass
      }))
  );

  return {
    pageId: String(pageId),
    title: page.title,
    versionNumber: Number(page.version?.number || 1),
    lastUpdated: page.version?.createdAt || page.createdAt,
    projectKey,
    projectAmbiguous,
    availableProjects,
    projectScore: audit?.score ?? null,
    projectVerdict: audit?.verdict ?? null,
    docRole: docNode?.role || 'CLINICAL_DOC',
    owners,
    contributors,
    twgStatus,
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
 * Remediate ISO 14971 Hazard Drift.
 * Enforces explicit human rationale & explicit determination (ACCEPTABLE / MITIGATION_REQUIRED / NEEDS_REVIEW),
 * verifies project/issue integrity, updates Confluence FIRST, then Jira comment, then KVS baseline.
 */
export async function remediateHazardDrift({
  projectKey,
  pageId,
  requirementKey,
  rationale,
  determination = 'NEEDS_REVIEW',
  expectedVersion = null
}) {
  const trimmedRationale = String(rationale || '').trim();
  const normalizedDet = String(determination || 'NEEDS_REVIEW').trim().toUpperCase();

  if (!pageId || !requirementKey) {
    return {
      success: false,
      status: 'VALIDATION_ERROR',
      message: 'Both pageId and requirementKey are required.'
    };
  }

  if (!ALLOWED_DETERMINATIONS.has(normalizedDet)) {
    return {
      success: false,
      status: 'VALIDATION_ERROR',
      message: `Invalid determination "${determination}". Must be one of: ACCEPTABLE, MITIGATION_REQUIRED, NEEDS_REVIEW.`
    };
  }

  if (!trimmedRationale || trimmedRationale.length < 12) {
    return {
      success: false,
      status: 'DRAFT_ONLY',
      pageId: String(pageId),
      requirementKey: String(requirementKey).trim().toUpperCase(),
      message:
        'ClinGate does not fabricate clinical risk rationale. Provide a substantive human engineering rationale (>= 12 chars) and explicit determination (ACCEPTABLE, MITIGATION_REQUIRED, or NEEDS_REVIEW) to record this review.'
    };
  }

  // Verify the Jira requirement exists and resolve canonical key & project from Jira itself
  const issue = await getIssueByKey(requirementKey);
  const canonicalReqKey = issue.key;
  const issueProjectKey = issue?.fields?.project?.key;

  if (projectKey && projectKey.toUpperCase() !== issueProjectKey) {
    return {
      success: false,
      status: 'PROJECT_MISMATCH',
      message: `Issue ${canonicalReqKey} belongs to project ${issueProjectKey}, not ${projectKey}.`
    };
  }

  const user = await getCurrentUser();
  const reviewerName = user?.displayName || 'Human Reviewer';

  // Step 1: Write to Confluence FIRST (aborts cleanly on 403 or version conflict before touching KVS!)
  const updatedPage = await appendHazardReviewToPage({
    pageId: String(pageId),
    requirementKey: canonicalReqKey,
    rationale: trimmedRationale,
    reviewerName,
    determination: normalizedDet,
    expectedVersion
  });

  const reviewedAt = new Date().toISOString();
  const baselineKey = `${canonicalReqKey}::${String(pageId)}`;

  // Step 2: Post Jira audit comment (report exact outcome)
  let jiraCommented = false;
  let jiraCommentError = null;
  try {
    await addCommentToIssue(
      canonicalReqKey,
      `[ClinGate ISO 14971 Design Change Impact Review]\nConfluence Page: ${updatedPage?.title || pageId} (ID: ${pageId}, updated to v${updatedPage?.version?.number || '?'})\nDetermination: ${normalizedDet}\nHuman Reviewer: ${reviewerName}\nTimestamp (UTC): ${reviewedAt}\nRationale: ${trimmedRationale}`
    );
    jiraCommented = true;
  } catch (err) {
    jiraCommentError = err.message;
  }

  // Step 3: Persist KVS baseline ONLY after Confluence write succeeded
  await saveHazardBaseline(issueProjectKey, baselineKey, {
    status: normalizedDet === 'ACCEPTABLE' ? 'SYNCHRONIZED' : 'OPEN_REVIEW',
    determination: normalizedDet,
    pageId: String(pageId),
    requirementKey: canonicalReqKey,
    reviewedAt,
    reviewedBy: reviewerName,
    newVersion: Number(updatedPage?.version?.number || 2),
    rationale: trimmedRationale
  });

  return {
    success: true,
    status: normalizedDet === 'ACCEPTABLE' ? 'SYNCHRONIZED' : 'RECORDED_NOT_CLEARED',
    projectKey: issueProjectKey,
    pageId: String(pageId),
    pageTitle: updatedPage?.title,
    newVersion: updatedPage?.version?.number,
    requirementKey: canonicalReqKey,
    determination: normalizedDet,
    clearsDrift: normalizedDet === 'ACCEPTABLE',
    reviewedAt,
    reviewedBy: reviewerName,
    steps: {
      confluenceUpdated: true,
      jiraCommented,
      jiraCommentError,
      kvsSaved: true
    }
  };
}

/**
 * Record objective IEC 62304 verification test evidence.
 * Validates outcome/protocolId/buildRef/notes strictly, writes Jira comment FIRST,
 * then KVS ledger, and separates optional Jira ticket closure from recording results.
 */
export async function recordVerificationEvidence({
  projectKey,
  issueKey,
  protocolId,
  outcome,
  buildRef,
  evidenceRef = '',
  notes,
  closeJiraIssue = false
}) {
  const normalizedOutcome = String(outcome || '').trim().toUpperCase();
  const cleanProtocol = String(protocolId || '').trim();
  const cleanBuild = String(buildRef || '').trim();
  const cleanNotes = String(notes || '').trim();
  const cleanEvidenceRef = String(evidenceRef || '').trim();

  if (!ALLOWED_OUTCOMES.has(normalizedOutcome)) {
    return {
      success: false,
      status: 'VALIDATION_ERROR',
      message: `Invalid outcome "${outcome}". Must be PASSED, FAILED, or CONDITIONAL.`
    };
  }
  if (!cleanProtocol || !cleanBuild || cleanNotes.length < 8) {
    return {
      success: false,
      status: 'VALIDATION_ERROR',
      message:
        'Objective verification requires non-empty protocolId, buildRef, and notes (>= 8 chars). ClinGate does not auto-fill test results.'
    };
  }

  const issue = await getIssueByKey(issueKey);
  const canonicalKey = issue.key;
  const issueProjectKey = issue?.fields?.project?.key;

  if (projectKey && projectKey.toUpperCase() !== issueProjectKey) {
    return {
      success: false,
      status: 'PROJECT_MISMATCH',
      message: `Issue ${canonicalKey} belongs to project ${issueProjectKey}, not ${projectKey}.`
    };
  }

  const user = await getCurrentUser();
  const record = {
    protocolId: cleanProtocol,
    outcome: normalizedOutcome,
    buildRef: cleanBuild,
    evidenceRef: cleanEvidenceRef,
    notes: cleanNotes,
    recordedBy: user?.displayName || 'Verification Engineer',
    recordedAt: new Date().toISOString()
  };

  // Step 1: Write Jira audit trail comment FIRST (if Jira rejects write, KVS is NOT polluted!)
  await addCommentToIssue(
    canonicalKey,
    `[ClinGate IEC 62304 Verification Evidence]\nProtocol: ${record.protocolId}\nOutcome: ${record.outcome}\nBuild Reference: ${record.buildRef}${record.evidenceRef ? `\nEvidence Reference: ${record.evidenceRef}` : ''}\nRecorded By: ${record.recordedBy}\nTimestamp (UTC): ${record.recordedAt}\nNotes: ${record.notes}`
  );

  // Step 2: Persist in KVS verification ledger
  await saveVerificationRecord(issueProjectKey, canonicalKey, record);

  // Step 3: Optionally close Jira ticket ONLY when caller explicitly requests closeJiraIssue=true AND outcome is PASSED
  let jiraTransitioned = false;
  if (closeJiraIssue === true && normalizedOutcome === 'PASSED') {
    jiraTransitioned = await transitionIssueToDone(canonicalKey);
  }

  return {
    success: true,
    projectKey: issueProjectKey,
    issueKey: canonicalKey,
    record,
    transitionedToDone: jiraTransitioned,
    steps: {
      jiraCommented: true,
      kvsSaved: true,
      jiraTransitioned
    }
  };
}

/**
 * Mitigate & close a Safety-Critical CAPA issue with explicit human summary (no fabricated defaults).
 */
export async function mitigateCapa({ projectKey, issueKey, mitigationSummary, closeJiraIssue = true }) {
  const cleanSummary = String(mitigationSummary || '').trim();
  if (cleanSummary.length < 12) {
    return {
      success: false,
      status: 'VALIDATION_ERROR',
      message: 'A substantive human CAPA mitigation summary (>= 12 chars) is required.'
    };
  }

  const issue = await getIssueByKey(issueKey);
  const canonicalKey = issue.key;
  const issueProjectKey = issue?.fields?.project?.key;

  if (projectKey && projectKey.toUpperCase() !== issueProjectKey) {
    return {
      success: false,
      status: 'PROJECT_MISMATCH',
      message: `Issue ${canonicalKey} belongs to project ${issueProjectKey}, not ${projectKey}.`
    };
  }

  const user = await getCurrentUser();
  const record = {
    mitigated: true,
    mitigationSummary: cleanSummary,
    approvedBy: user?.displayName || 'Quality & Regulatory Reviewer',
    approvedAt: new Date().toISOString()
  };

  // Step 1: Write Jira comment FIRST
  await addCommentToIssue(
    canonicalKey,
    `[ClinGate CAPA Mitigation — FDA QMSR / ISO 13485]\nStatus: MITIGATED & VERIFIED BY HUMAN REVIEWER\nApproved By: ${record.approvedBy}\nTimestamp (UTC): ${record.approvedAt}\nMitigation Evidence: ${record.mitigationSummary}`
  );

  // Step 2: Transition Jira ticket if requested
  const jiraTransitioned = closeJiraIssue ? await transitionIssueToDone(canonicalKey) : false;

  // Step 3: Save KVS CAPA record
  await saveCapaMitigation(issueProjectKey, canonicalKey, record);

  return {
    success: true,
    projectKey: issueProjectKey,
    issueKey: canonicalKey,
    record,
    transitionedToDone: jiraTransitioned,
    steps: {
      jiraCommented: true,
      jiraTransitioned,
      kvsSaved: true
    }
  };
}

/**
 * Archive an independently recomputable SHA-256 Release Readiness Snapshot once the gate passes.
 * Enforces identical canCertify checks across UI, Rovo, and MCP, checks expectedSnapshotHash if given,
 * defaults publishToConfluence=false for external tools unless explicitly opted-in, and stores the full
 * evidenceSnapshot alongside signedPayload so any third party can independently recompute the hash.
 */
export async function issueReleaseCertificate({
  projectKey,
  releaseVersion,
  expectedSnapshotHash = null,
  publishToConfluence = false,
  spaceId: requestedSpaceId = null,
  cloudId = null,
  siteUrl = '',
  requireExplicitProject = false
}) {
  const audit = await runProjectAudit({
    projectKey,
    releaseVersion,
    cloudId,
    siteUrl,
    requireExplicitProject
  });

  if (audit.needsProject || audit.error) {
    return { success: false, ...audit };
  }

  if (!audit.canCertify) {
    return {
      success: false,
      blocked: true,
      score: audit.score,
      verdict: audit.verdict,
      verdictLabel: audit.verdictLabel,
      canCertify: false,
      scanCoverage: audit.scanCoverage,
      criticalBlockers: audit.blockers,
      warnings: audit.warnings,
      message:
        audit.verdict === 'INCOMPLETE_SCAN'
          ? `Sign-off blocked: audit scan is incomplete (${audit.scanCoverage.errors.join('; ') || 'truncated results'}).`
          : `Sign-off blocked: verdict is ${audit.verdict} (${audit.score}/100) with ${audit.blockers.length} critical blocker(s) and ${audit.warnings.length} warning(s). Resolve all findings first.`
    };
  }

  if (
    expectedSnapshotHash &&
    String(expectedSnapshotHash).trim().toLowerCase() !== audit.snapshotFingerprint.toLowerCase()
  ) {
    return {
      success: false,
      blocked: true,
      status: 'SNAPSHOT_MISMATCH',
      expectedSnapshotHash,
      liveSnapshotHash: audit.snapshotFingerprint,
      message:
        'Live project state changed since your last audit preview (snapshot hash mismatch). Re-run audit-release-gate and verify current evidence before archiving.'
    };
  }

  const user = await getCurrentUser();
  const issuedAt = new Date().toISOString();
  const versionLabel = String(releaseVersion || audit.releaseVersion || `${audit.projectKey}-RC`).trim();

  const signedPayload = {
    schemaVersion: '2.0',
    standard: audit.standard,
    projectKey: audit.projectKey,
    releaseVersion: versionLabel,
    score: audit.score,
    policyPassThreshold: audit.policyPassThreshold,
    verdict: audit.verdict,
    issuedAt,
    issuedBy: user?.displayName || 'Human Release Reviewer',
    issuedByAccountId: user?.accountId || 'unknown',
    snapshotFingerprint: audit.snapshotFingerprint,
    requirementCount: audit.counts.totalRequirements,
    classCCount: audit.counts.classCRequirements,
    docCount: audit.counts.totalDocs
  };

  const sha256 = computeAuditHash(signedPayload);

  let confluencePage = null;
  let confluenceUrl = '';
  let confluencePublishError = null;

  if (publishToConfluence === true) {
    try {
      const demoState = await getDemoState(audit.projectKey);
      let spaceId = requestedSpaceId || demoState?.spaceId || null;
      if (!spaceId) {
        const spaces = await listConfluenceSpaces();
        const candidate =
          spaces.find((s) => s.type === 'global' && s.status === 'current') || spaces[0];
        spaceId = candidate?.id || null;
      }
      if (!spaceId) {
        confluencePublishError = 'No target Confluence spaceId available for snapshot publication.';
      } else {
        const rowsHtml = audit.requirements
          .map((r) => {
            const latestVerStr =
              r.latestVerificationSnapshots
                ?.map((v) => `${v.protocolId}: ${v.outcome} (${v.buildRef || 'n/a'})`)
                .join('; ') || 'N/A';
            return `<tr><td><strong>${escapeXml(r.key)}</strong></td><td>${escapeXml(r.safetyClass)}</td><td>${escapeXml(r.summary)}</td><td>${escapeXml(r.hazardDocs.map((d) => `${d.title} (v${d.versionNumber})`).join(', ') || 'N/A')}</td><td>${escapeXml(latestVerStr)}</td></tr>`;
          })
          .join('');

        confluencePage = await createConfluencePage({
          spaceId,
          title: `[ClinGate Release Snapshot] ${versionLabel} — SHA-256 ${sha256.slice(0, 12).toUpperCase()}`,
          storageHtml: `
            <p><strong>Human Release Review Verdict:</strong> CLEARED FOR HUMAN SIGN-OFF | <strong>Policy Score:</strong> ${audit.score}/100 (Threshold ≥ ${audit.policyPassThreshold})</p>
            <p><strong>Regulatory Reference:</strong> ${escapeXml(audit.standard)}</p>
            <p><strong>Recorded By:</strong> ${escapeXml(signedPayload.issuedBy)} | <strong>Recorded (UTC):</strong> ${escapeXml(issuedAt)}</p>
            <p><strong>Recomputable Snapshot SHA-256:</strong> <code>${escapeXml(sha256)}</code></p>
            <p><strong>Evidence Fingerprint SHA-256:</strong> <code>${escapeXml(audit.snapshotFingerprint)}</code></p>
            <p><em>Human-in-the-Loop Notice: This traceability snapshot supports qualified QA/RA human sign-off and does not replace statutory regulatory clearance.</em></p>
            <h2>IEC 62304 / ISO 14971 Design Control Traceability Matrix</h2>
            <table>
              <thead>
                <tr><th>Requirement</th><th>Safety Class</th><th>Summary</th><th>Linked ISO 14971 Hazard Doc</th><th>Latest Verification Evidence</th></tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          `
        });

        const userMeta = await getUserActiveProjectMeta(user?.accountId);
        const base = siteUrl || userMeta?.siteUrl || '';
        confluenceUrl = base
          ? `${base}/wiki${confluencePage._links?.webui || `/pages/${confluencePage.id}`}`
          : `/wiki/pages/${confluencePage.id}`;
      }
    } catch (err) {
      confluencePublishError = err.message;
      console.warn('Could not publish traceability snapshot to Confluence:', err.message);
    }
  }

  const certificate = {
    ...signedPayload,
    sha256,
    signedPayload,
    evidenceSnapshot: audit.evidenceSnapshot,
    confluencePageId: confluencePage?.id ? String(confluencePage.id) : null,
    confluenceUrl
  };

  await saveReleaseCertificate(audit.projectKey, certificate);
  const integrityCheck = verifyCertificateIntegrity(certificate);

  return {
    success: true,
    certificate,
    integrityCheck,
    steps: {
      kvsSaved: true,
      confluenceRequested: Boolean(publishToConfluence),
      confluencePublished: Boolean(confluencePage),
      confluencePublishError
    }
  };
}

/**
 * Trigger the one-click CardioPulse v2.4 synthetic demo seeder (non-destructive).
 */
export async function runDemoSeed({ projectKey, siteUrl = '' }) {
  const user = await getCurrentUser();
  const resolved = await resolveProjectContext({
    requestedProjectKey: projectKey,
    accountId: user?.accountId,
    requireExplicitOnMultiProject: false
  });
  if (resolved.error) throw new Error(resolved.error);

  return seedCardioPulseDemo({
    projectKey: resolved.projectKey,
    siteUrl,
    accountId: user?.accountId,
    userDisplayName: user?.displayName || 'Clinical QA Lead'
  });
}

/**
 * Recompute and verify SHA-256 integrity of a stored certificate by hash.
 */
export async function verifyStoredCertificate({ projectKey, sha256 }) {
  const certs = await getReleaseCertificates(projectKey);
  const cert = certs.find((c) => c.sha256 === sha256);
  if (!cert) {
    return { valid: false, reason: 'Snapshot not found in project Audit Vault.' };
  }
  return verifyCertificateIntegrity(cert);
}

export async function recordUserProjectSelection({ projectKey, siteUrl = '' }) {
  const user = await getCurrentUser();
  if (projectKey && user?.accountId) {
    await setUserActiveProjectMeta(user.accountId, { projectKey, siteUrl });
  }
  return { ok: true };
}
