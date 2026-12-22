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
  getProjectConfig,
  setProjectConfig,
  getDemoState,
  getVerificationLedgerWithCoverage,
  saveVerificationRecord,
  getHazardBaselinesWithCoverage,
  saveHazardBaseline,
  getCapaLedgerWithCoverage,
  saveCapaMitigation,
  getReleaseCertificatesWithCoverage,
  saveReleaseCertificate
} from './kvsStore.js';
import {
  evaluateClinicalCompliance,
  computeAuditHash,
  computeRequirementRevisionHash,
  verifyCertificateIntegrity,
  isClinicalDesignIssue,
  detectClinicalRole,
  extractExactJiraKeys,
  extractExactClinicalTags,
  extractExplicitConfluencePageIds,
  EVIDENCE_SCHEMA_VERSION,
  ALLOWED_OUTCOMES,
  ALLOWED_DETERMINATIONS
} from '../engine/complianceEngine.js';
import { extractTextFromAdf } from '../utils/textUtils.js';
import { seedCardioPulseDemo } from './demoSeeder.js';

const MAX_REMOTE_LINK_ISSUES = 100;
let lastMonotonicTimestampMs = 0;

function monotonicIsoNow() {
  const now = Date.now();
  const next = now > lastMonotonicTimestampMs ? now : lastMonotonicTimestampMs + 1;
  lastMonotonicTimestampMs = next;
  return new Date(next).toISOString();
}

function looksLikeSyntheticText(val) {
  const s = String(val || '').trim();
  return /^DEMO-SYNTHETIC:\/\//i.test(s) || /^\[Synthetic Demo/i.test(s);
}

function isIssueInActiveDemoBatch(demoState, issueKey) {
  if (!demoState?.issues || !issueKey) return false;
  return Object.values(demoState.issues).includes(issueKey);
}

function isPageInActiveDemoBatch(demoState, pageId) {
  if (!demoState?.confluencePages || !pageId) return false;
  return Object.values(demoState.confluencePages).map(String).includes(String(pageId));
}

function computeIssueRevision(issue) {
  return computeRequirementRevisionHash(
    issue?.fields?.summary || '',
    extractTextFromAdf(issue?.fields?.description)
  );
}

/**
 * Resolve every requirement Jira issue associated with `targetIssue` (1-to-1, 1-to-many,
 * forward VER->REQ links, reverse REQ->VER links, exact Jira key / clinical tag refs, demo bindings,
 * or the issue itself when recording directly on a requirement).
 */
function resolveAssociatedRequirementRevisions(targetIssue, projectIssues = [], demoState = null) {
  const revisions = {};
  if (!targetIssue?.key) return revisions;

  const targetKey = targetIssue.key;
  const targetRole = detectClinicalRole(targetIssue);
  if (targetRole === 'REQUIREMENT') {
    revisions[targetKey] = computeIssueRevision(targetIssue);
  }

  const allByKey = new Map();
  for (const iss of projectIssues) {
    if (iss?.key) allByKey.set(iss.key, iss);
  }
  allByKey.set(targetKey, targetIssue);

  const reqIssues = [...allByKey.values()].filter((iss) => detectClinicalRole(iss) === 'REQUIREMENT');
  const targetText = `${targetIssue.fields?.summary || ''} ${extractTextFromAdf(targetIssue.fields?.description)}`;
  const targetRefKeys = extractExactJiraKeys(targetText);
  const targetRefTags = extractExactClinicalTags(targetText);
  const targetSummaryTags = extractExactClinicalTags(targetIssue.fields?.summary || '');

  // Native issue links on targetIssue
  const targetLinkKeys = new Set();
  for (const link of targetIssue.fields?.issuelinks || []) {
    if (link.inwardIssue?.key) targetLinkKeys.add(link.inwardIssue.key);
    if (link.outwardIssue?.key) targetLinkKeys.add(link.outwardIssue.key);
  }

  for (const req of reqIssues) {
    if (req.key === targetKey) continue;

    let linked = false;
    if (targetLinkKeys.has(req.key) || targetRefKeys.has(req.key)) {
      linked = true;
    }

    if (!linked && targetRefTags.size > 0) {
      const reqTags = extractExactClinicalTags(req.fields?.summary || '');
      for (const t of reqTags) {
        if (targetRefTags.has(t)) {
          linked = true;
          break;
        }
      }
    }

    if (!linked) {
      // Reverse check: REQ links to VER via native issuelinks, exact Jira key, or exact clinical tag
      for (const link of req.fields?.issuelinks || []) {
        if (link.inwardIssue?.key === targetKey || link.outwardIssue?.key === targetKey) {
          linked = true;
          break;
        }
      }
    }

    if (!linked) {
      const reqText = `${req.fields?.summary || ''} ${extractTextFromAdf(req.fields?.description)}`;
      if (extractExactJiraKeys(reqText).has(targetKey)) {
        linked = true;
      } else if (targetSummaryTags.size > 0) {
        const reqRefTags = extractExactClinicalTags(reqText);
        for (const t of targetSummaryTags) {
          if (reqRefTags.has(t)) {
            linked = true;
            break;
          }
        }
      }
    }

    if (!linked && Array.isArray(demoState?.reqToVerMap?.[req.key])) {
      if (demoState.reqToVerMap[req.key].includes(targetKey)) {
        linked = true;
      }
    }

    if (linked) {
      revisions[req.key] = computeIssueRevision(req);
    }
  }

  return revisions;
}

const DEFAULT_DEPS = {
  getCurrentUser,
  listProjects,
  getProjectDetails,
  searchProjectIssues,
  getIssueByKey,
  getIssueRemoteLinks,
  addCommentToIssue,
  transitionIssueToDone,
  listConfluenceSpaces,
  listConfluencePages,
  getConfluencePage,
  createConfluencePage,
  appendHazardReviewToPage,
  fetchTeamworkGraphContext,
  getUserActiveProjectMeta,
  setUserActiveProjectMeta,
  getProjectConfig,
  setProjectConfig,
  getDemoState,
  getVerificationLedgerWithCoverage,
  saveVerificationRecord,
  getHazardBaselinesWithCoverage,
  saveHazardBaseline,
  getCapaLedgerWithCoverage,
  saveCapaMitigation,
  getReleaseCertificatesWithCoverage,
  saveReleaseCertificate,
  seedCardioPulseDemo
};

/**
 * Create the ClinGate Audit Orchestrator bound to live Atlassian clients (default)
 * or injected stubs for deterministic end-to-end service verification.
 */
export function createAuditService(overrides = {}) {
  const deps = { ...DEFAULT_DEPS, ...overrides };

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

    const userMeta = await deps.getUserActiveProjectMeta(accountId);
    if (userMeta?.projectKey) {
      return { projectKey: userMeta.projectKey, userMeta };
    }

    const projects = await deps.listProjects();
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
   * Pure read-only project-level IEC 62304 & ISO 14971 compliance audit with fail-closed
   * Jira/Confluence/KVS pagination coverage tracking, non-PHI Confluence engineering space scoping,
   * and ZERO mutation of shared KVS state.
   */
  async function runProjectAudit({
    projectKey,
    cloudId = null,
    siteUrl = '',
    scopeMode = 'clinical',
    releaseVersion = null,
    targetBuildRef = null,
    requireExplicitProject = false,
    ensurePageIds = []
  }) {
    const user = await deps.getCurrentUser();
    const resolved = await resolveProjectContext({
      requestedProjectKey: projectKey,
      accountId: user?.accountId,
      requireExplicitOnMultiProject: requireExplicitProject
    });

    if (resolved.needsProject || resolved.error) {
      return resolved;
    }

    const resolvedKey = resolved.projectKey;
    const userMeta = resolved.userMeta || (await deps.getUserActiveProjectMeta(user?.accountId));

    const scanErrors = [];

    const safeLedgerRead = (promise, ledgerName, emptyData) =>
      promise.catch((err) => ({
        data: emptyData,
        coverage: {
          ledgerName,
          complete: false,
          truncated: true,
          truncationReason: `KVS ${ledgerName} ledger read error: ${err?.message || String(err)}`,
          fetched: 0,
          rounds: 0
        }
      }));

    const [
      projectDetails,
      projectConfig,
      demoState,
      verLedgerRes,
      hazLedgerRes,
      capaLedgerRes,
      certLedgerRes
    ] = await Promise.all([
      deps.getProjectDetails(resolvedKey),
      deps.getProjectConfig(resolvedKey).catch((err) => {
        scanErrors.push(`KVS project-config read error: ${err.message}`);
        return null;
      }),
      deps.getDemoState(resolvedKey).catch((err) => {
        scanErrors.push(`KVS demo-state read error: ${err.message}`);
        return null;
      }),
      safeLedgerRead(deps.getVerificationLedgerWithCoverage(resolvedKey), 'verifications', {}),
      safeLedgerRead(deps.getHazardBaselinesWithCoverage(resolvedKey), 'hazards', {}),
      safeLedgerRead(deps.getCapaLedgerWithCoverage(resolvedKey), 'capas', {}),
      safeLedgerRead(deps.getReleaseCertificatesWithCoverage(resolvedKey), 'certificates', [])
    ]);

    const jiraSearchResult = await deps
      .searchProjectIssues(resolvedKey, 500, {
        scopeMode,
        includeIssueKeys: Object.values(demoState?.issues || {})
      })
      .catch((err) => {
        scanErrors.push(`Jira scan error: ${err.message}`);
        return { issues: [], truncated: true, truncationReason: err.message, totalFetched: 0 };
      });

    if (jiraSearchResult.truncationReason) {
      scanErrors.push(jiraSearchResult.truncationReason);
    }

    const kvsLedgers = {
      verifications: verLedgerRes.coverage,
      hazards: hazLedgerRes.coverage,
      capas: capaLedgerRes.coverage,
      certificates: certLedgerRes.coverage
    };

    let kvsTruncated = false;
    for (const [name, cov] of Object.entries(kvsLedgers)) {
      if (!cov || !cov.complete) {
        kvsTruncated = true;
        scanErrors.push(cov?.truncationReason || `KVS ${name} ledger scan incomplete.`);
      }
    }

    const jiraIssues = jiraSearchResult.issues || [];
    const effectiveSiteUrl = siteUrl || userMeta?.siteUrl || '';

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

    for (let i = 0; i < remoteLinksTarget.length; i += 15) {
      const chunk = remoteLinksTarget.slice(i, i + 15);
      await Promise.all(
        chunk.map(async (issue) => {
          const res = await deps.getIssueRemoteLinks(issue.key);
          remoteLinksByIssue[issue.key] = res.links || [];
          if (!res.ok) remoteLinkErrorCount += 1;
        })
      );
    }
    if (remoteLinkErrorCount > 0) {
      scanErrors.push(`Failed to read Jira remote links for ${remoteLinkErrorCount} clinical issue(s)`);
    }

    const boundSpaceIds = [
      ...new Set(
        [
          ...(projectConfig?.allowedSpaceIds || []).map(String),
          ...(demoState?.spaceId ? [String(demoState.spaceId)] : [])
        ].filter(Boolean)
      )
    ].sort();

    const confluencePages = [];
    const seenPageIds = new Set();
    let confluenceTruncated = false;
    let confluenceFetched = 0;
    const confluenceScopeMode = boundSpaceIds.length > 0 ? 'BOUND_SPACE' : 'LINKED_PAGES_ONLY';

    if (boundSpaceIds.length > 0) {
      for (const sid of boundSpaceIds) {
        try {
          const res = await deps.listConfluencePages(sid, 250);
          confluenceFetched += res.totalFetched || 0;
          if (res.truncated) {
            confluenceTruncated = true;
            if (res.truncationReason) scanErrors.push(res.truncationReason);
          }
          for (const p of res.pages || []) {
            const pid = String(p.id);
            if (!seenPageIds.has(pid)) {
              seenPageIds.add(pid);
              confluencePages.push(p);
            }
          }
        } catch (err) {
          scanErrors.push(`Confluence space ${sid} scan error: ${err.message}`);
          confluenceTruncated = true;
        }
      }
    } else {
      const referencedPageIds = new Set();
      for (const issue of prioritizedIssues) {
        for (const pid of extractExplicitConfluencePageIds(issue, remoteLinksByIssue[issue.key] || [])) {
          referencedPageIds.add(String(pid));
        }
      }
      const idsToFetch = [...referencedPageIds].sort().slice(0, 60);
      if (referencedPageIds.size > 60) {
        confluenceTruncated = true;
        scanErrors.push(`Linked Confluence page reference limit (60) exceeded (${referencedPageIds.size} referenced).`);
      }
      const hydrated = await Promise.allSettled(idsToFetch.map((id) => deps.getConfluencePage(id)));
      for (let i = 0; i < hydrated.length; i++) {
        const res = hydrated[i];
        if (res.status === 'fulfilled' && res.value?.id) {
          const pid = String(res.value.id);
          if (!seenPageIds.has(pid)) {
            seenPageIds.add(pid);
            confluencePages.push(res.value);
            confluenceFetched += 1;
          }
        } else if (res.status === 'rejected') {
          scanErrors.push(
            `Unable to read linked Confluence page ${idsToFetch[i]}: ${res.reason?.message || 'unreadable'}`
          );
        }
      }
    }

    const demoPageIds = new Set(Object.values(demoState?.confluencePages || {}).map(String));
    const extraPageIds = new Set([...demoPageIds, ...(ensurePageIds || []).map(String).filter(Boolean)]);
    const missingPageIds = [...extraPageIds].filter((id) => !seenPageIds.has(id));
    if (missingPageIds.length > 0) {
      const hydrated = await Promise.allSettled(missingPageIds.map((id) => deps.getConfluencePage(id)));
      for (const res of hydrated) {
        if (res.status === 'fulfilled' && res.value?.id) {
          const pid = String(res.value.id);
          seenPageIds.add(pid);
          confluencePages.unshift(res.value);
          confluenceFetched += 1;
        } else if (res.status === 'rejected') {
          scanErrors.push(`Missing referenced Confluence doc: ${res.reason?.message || 'unreadable'}`);
        }
      }
    }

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

    const teamworkGraph = await deps.fetchTeamworkGraphContext({
      cloudId,
      accountId: user?.accountId,
      confluencePages: prioritizedPages,
      jiraIssues: prioritizedIssues
    });

    const scanCoverage = {
      complete:
        !jiraSearchResult.truncated &&
        !confluenceTruncated &&
        !remoteLinksTruncated &&
        !kvsTruncated &&
        scanErrors.length === 0,
      jiraFetched: jiraSearchResult.totalFetched,
      jiraTruncated: Boolean(jiraSearchResult.truncated),
      confluenceFetched,
      confluenceTruncated,
      confluenceScopeMode,
      boundSpaceIds,
      boundSpaceNames:
        projectConfig?.allowedSpaceNames ||
        (demoState?.spaceId ? { [String(demoState.spaceId)]: demoState.spaceName || String(demoState.spaceId) } : {}),
      remoteLinksFetched: remoteLinksTarget.length,
      remoteLinksTruncated,
      kvsTruncated,
      kvsLedgers,
      errors: scanErrors
    };

    const audit = evaluateClinicalCompliance({
      projectKey: resolvedKey,
      projectName: projectDetails?.name || resolvedKey,
      siteUrl: effectiveSiteUrl,
      releaseVersion:
        (releaseVersion && String(releaseVersion).trim()) ||
        demoState?.releaseVersion ||
        `${resolvedKey}-Release-Candidate`,
      targetBuildRef: targetBuildRef && String(targetBuildRef).trim() ? String(targetBuildRef).trim() : null,
      jiraIssues,
      remoteLinksByIssue,
      confluencePages,
      teamworkGraph,
      verificationLedger: verLedgerRes.data,
      hazardBaselines: hazLedgerRes.data,
      capaLedger: capaLedgerRes.data,
      certificates: certLedgerRes.data,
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
   */
  async function inspectSingleIssue({
    issueKey,
    releaseVersion = null,
    targetBuildRef = null,
    cloudId = null,
    siteUrl = ''
  }) {
    let issue;
    try {
      issue = await deps.getIssueByKey(issueKey);
    } catch (err) {
      return {
        ok: false,
        status: err.code || 'ERROR',
        issueKey: String(issueKey || '').trim().toUpperCase(),
        error: err.message
      };
    }

    const canonicalKey = issue.key;
    const projectKey = issue?.fields?.project?.key;
    const audit = await runProjectAudit({ projectKey, releaseVersion, targetBuildRef, cloudId, siteUrl });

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
        releaseVersion: audit.releaseVersion,
        targetBuildRef: audit.targetBuildRef,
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
            'IEC 62304 §5.7 — Objective HIL/boundary verification bound to releaseVersion & current spec revision mandatory'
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
      releaseVersion: audit.releaseVersion,
      targetBuildRef: audit.targetBuildRef,
      issueKey: canonicalKey,
      role: target?.role || 'NON_CLINICAL',
      safetyClass,
      revisionHash: target?.revisionHash || computeIssueRevision(issue),
      isSyntheticDemoItem: Boolean(target?.isSyntheticDemoItem),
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
            `Target Release: ${audit.releaseVersion}${audit.targetBuildRef ? ` · Build: ${audit.targetBuildRef}` : ''}`,
            ...(req?.driftedDocs?.length
              ? [
                  `BLOCKING DRIFT: Linked Confluence Hazard doc(s) invalidated — ${req.driftedDocs
                    .map((d) => `pageId:${d.pageId} v${d.versionNumber}`)
                    .join(', ')}. Human ISO 14971 re-review required before release.`
                ]
              : []),
            ...(req && !req.isVerified
              ? [
                  `VERIFICATION REQUIRED: Current PASSED objective verification bound to ${audit.releaseVersion}${audit.targetBuildRef ? ` (${audit.targetBuildRef})` : ''} and spec rev ${req.revisionHash} is required before release sign-off.`
                ]
              : []),
            ...(capa && !capa.mitigated
              ? [`SAFETY CAPA OPEN (${capa.capaState}): Document verified mitigation & confirm Jira Done closure on ${canonicalKey}.`]
              : []),
            'Non-PHI Scope: Keep patient-identifiable data out of engineering issues, telemetry, and MCP prompts.'
          ]
    };
  }

  /**
   * Inspect reverse Jira requirement traceability & drift for a Confluence page (Content Byline Radar).
   */
  async function inspectConfluencePageContext({
    pageId,
    cloudId = null,
    siteUrl = '',
    projectKey: explicitKey = null
  }) {
    const user = await deps.getCurrentUser();
    const [page, userMeta] = await Promise.all([
      deps.getConfluencePage(pageId),
      deps.getUserActiveProjectMeta(user?.accountId)
    ]);

    let projectKey = explicitKey || userMeta?.projectKey || null;
    let audit = null;
    let projectAmbiguous = false;
    let availableProjects = [];

    let jiraAuditError = null;
    let jiraAuditComplete = false;
    try {
      if (!projectKey) {
        const projects = await deps.listProjects();
        availableProjects = projects.map((p) => ({ key: p.key, name: p.name }));
        if (projects.length === 1) {
          projectKey = projects[0].key;
        } else if (projects.length > 1) {
          projectAmbiguous = true;
        }
      }
      if (projectKey) {
        audit = await runProjectAudit({
          projectKey,
          cloudId,
          siteUrl,
          ensurePageIds: [String(pageId)]
        });
        if (audit?.error) {
          jiraAuditError = audit.error;
          jiraAuditComplete = false;
        } else if (audit?.scanCoverage?.complete === false) {
          jiraAuditComplete = false;
          jiraAuditError =
            (audit.scanCoverage.errors || []).filter(Boolean).join('; ') ||
            'Reverse Jira traceability scan was incomplete.';
        } else {
          jiraAuditComplete = Boolean(audit);
        }
      }
    } catch (err) {
      jiraAuditError = err?.message || 'Failed to query Jira reverse traceability.';
      jiraAuditComplete = false;
      console.warn('Confluence Radar Jira lookup fallback:', err.message);
    }

    const docNode = audit?.clinicalDocs?.find((d) => String(d.id) === String(pageId)) || null;
    let owners = docNode?.owners || [];
    let contributors = docNode?.contributors || [];
    let twgStatus = 'UNKNOWN';

    if (docNode) {
      twgStatus = owners.length > 0 || contributors.length > 0 ? 'LIVE_SIGNALS' : 'LIVE_EMPTY';
    } else if (cloudId) {
      const pageTwg = await deps.fetchTeamworkGraphContext({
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
      hasDrift: activeDrifts.length > 0,
      jiraAuditComplete,
      jiraAuditError
    };
  }

  /**
   * Remediate ISO 14971 Hazard Drift.
   * Captures exact requirement content revision hash (`reviewedRequirementRevision`) so any substantive
   * requirement edit even 1 second later immediately re-triggers Hazard Drift (zero 5-min bypass!).
   */
  async function remediateHazardDrift({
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

    const issue = await deps.getIssueByKey(requirementKey);
    const canonicalReqKey = issue.key;
    const issueProjectKey = issue?.fields?.project?.key;
    const reviewedRequirementRevision = computeIssueRevision(issue);

    if (projectKey && projectKey.toUpperCase() !== issueProjectKey) {
      return {
        success: false,
        status: 'PROJECT_MISMATCH',
        message: `Issue ${canonicalReqKey} belongs to project ${issueProjectKey}, not ${projectKey}.`
      };
    }

    const demoState = await deps.getDemoState(issueProjectKey);
    const isDemoTarget =
      isIssueInActiveDemoBatch(demoState, canonicalReqKey) && isPageInActiveDemoBatch(demoState, pageId);
    if (!isDemoTarget && looksLikeSyntheticText(trimmedRationale)) {
      return {
        success: false,
        status: 'SYNTHETIC_EVIDENCE_REJECTED',
        message: `Synthetic demo review rationale cannot be recorded against non-demo engineering items (${canonicalReqKey} / page ${pageId}).`
      };
    }

    const user = await deps.getCurrentUser();
    const reviewerName = user?.displayName || 'Human Reviewer';

    // Step 1: Write to Confluence FIRST (aborts cleanly on 403 or version conflict before touching KVS!)
    const updatedPage = await deps.appendHazardReviewToPage({
      pageId: String(pageId),
      requirementKey: canonicalReqKey,
      requirementRevision: reviewedRequirementRevision,
      rationale: trimmedRationale,
      reviewerName,
      determination: normalizedDet,
      expectedVersion
    });

    // Step 2: Post Jira audit comment BEFORE finalizing reviewedAt timestamp
    let jiraCommented = false;
    let jiraCommentError = null;
    try {
      await deps.addCommentToIssue(
        canonicalReqKey,
        `[ClinGate ISO 14971 Design Change Impact Review]\nConfluence Page: ${updatedPage?.title || pageId} (ID: ${pageId}, updated to v${updatedPage?.version?.number || '?'})\nRequirement Revision: ${reviewedRequirementRevision}\nDetermination: ${normalizedDet}\nHuman Reviewer: ${reviewerName}\nRationale: ${trimmedRationale}`
      );
      jiraCommented = true;
    } catch (err) {
      jiraCommentError = err.message;
    }

    const reviewedAt = monotonicIsoNow();
    const baselineKey = `${canonicalReqKey}::${String(pageId)}`;

    // Step 3: Persist independent KVS baseline ONLY after Confluence write succeeded
    await deps.saveHazardBaseline(issueProjectKey, baselineKey, {
      status: normalizedDet === 'ACCEPTABLE' ? 'SYNCHRONIZED' : 'OPEN_REVIEW',
      determination: normalizedDet,
      pageId: String(pageId),
      requirementKey: canonicalReqKey,
      reviewedRequirementRevision,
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
      reviewedRequirementRevision,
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
   * Captures exact content revision hashes (`requirementRevisions`) for EVERY associated requirement
   * (1-to-1 and 1-to-many) so subsequent requirement spec edits ALWAYS invalidate prior tests!
   */
  async function recordVerificationEvidence({
    projectKey,
    issueKey,
    protocolId,
    outcome,
    releaseVersion,
    buildRef,
    evidenceRef,
    notes,
    closeJiraIssue = false,
    syntheticDemo = false
  }) {
    const normalizedOutcome = String(outcome || '').trim().toUpperCase();
    const cleanProtocol = String(protocolId || '').trim();
    const cleanRelease = String(releaseVersion || '').trim();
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
    if (!cleanProtocol || !cleanRelease || !cleanBuild || cleanEvidenceRef.length < 4 || cleanNotes.length < 8) {
      return {
        success: false,
        status: 'VALIDATION_ERROR',
        message:
          'Objective verification requires non-empty protocolId, releaseVersion, buildRef, traceable evidenceRef (>= 4 chars), and notes (>= 8 chars). ClinGate does not auto-fill test results.'
      };
    }

    const issue = await deps.getIssueByKey(issueKey);
    const canonicalKey = issue.key;
    const issueProjectKey = issue?.fields?.project?.key;

    if (projectKey && projectKey.toUpperCase() !== issueProjectKey) {
      return {
        success: false,
        status: 'PROJECT_MISMATCH',
        message: `Issue ${canonicalKey} belongs to project ${issueProjectKey}, not ${projectKey}.`
      };
    }

    const demoState = await deps.getDemoState(issueProjectKey);
    let projectSearch;
    try {
      projectSearch = await deps.searchProjectIssues(issueProjectKey, 500, {
        scopeMode: 'clinical',
        includeIssueKeys: [canonicalKey, ...Object.values(demoState?.issues || {})]
      });
    } catch (err) {
      return {
        success: false,
        status: 'JIRA_SEARCH_ERROR',
        message: `Unable to resolve linked Jira requirements for ${canonicalKey} before logging verification evidence: ${err?.message || 'Jira search failed'}.`
      };
    }
    if (projectSearch?.error || projectSearch?.truncated) {
      return {
        success: false,
        status: 'JIRA_SEARCH_ERROR',
        message: `Unable to completely resolve linked Jira requirements for ${canonicalKey} before logging verification evidence: ${projectSearch.error || projectSearch.truncationReason || 'Jira issue scan truncated'}.`
      };
    }

    const isDemoTarget = isIssueInActiveDemoBatch(demoState, canonicalKey);
    const payloadIsSynthetic =
      Boolean(syntheticDemo) || looksLikeSyntheticText(cleanEvidenceRef) || looksLikeSyntheticText(cleanNotes);

    if (!isDemoTarget && payloadIsSynthetic) {
      return {
        success: false,
        status: 'SYNTHETIC_EVIDENCE_REJECTED',
        message: `Synthetic demo verification evidence cannot be recorded against non-demo issue ${canonicalKey}.`
      };
    }

    const issueRevisionHash = computeIssueRevision(issue);
    const requirementRevisions = resolveAssociatedRequirementRevisions(
      issue,
      projectSearch.issues || [],
      demoState
    );
    const verifiedRequirementKeys = Object.keys(requirementRevisions).sort();

    const user = await deps.getCurrentUser();
    const record = {
      protocolId: cleanProtocol,
      outcome: normalizedOutcome,
      releaseVersion: cleanRelease,
      buildRef: cleanBuild,
      evidenceRef: cleanEvidenceRef,
      notes: cleanNotes,
      issueRevisionHash,
      requirementRevisions,
      verifiedRequirementKeys,
      recordedBy: user?.displayName || 'Verification Engineer',
      recordedAt: monotonicIsoNow(),
      syntheticDemo: Boolean(isDemoTarget && payloadIsSynthetic)
    };

    const reqRevSummary =
      verifiedRequirementKeys.length > 0
        ? verifiedRequirementKeys.map((k) => `${k}@${requirementRevisions[k]}`).join(', ')
        : 'none-linked';

    // Step 1: Write Jira audit trail comment FIRST (if Jira rejects write, KVS is NOT polluted!)
    await deps.addCommentToIssue(
      canonicalKey,
      `[ClinGate IEC 62304 Verification Evidence]\nRelease Version: ${record.releaseVersion}\nProtocol: ${record.protocolId}\nOutcome: ${record.outcome}\nBuild Reference: ${record.buildRef}\nEvidence Reference: ${record.evidenceRef}\nVerified Requirement Revisions: ${reqRevSummary}\nRecorded By: ${record.recordedBy}\nTimestamp (UTC): ${record.recordedAt}\nNotes: ${record.notes}`
    );

    // Step 2: Persist in concurrency-safe per-event KVS key
    await deps.saveVerificationRecord(issueProjectKey, canonicalKey, record);

    // Step 3: Optionally close Jira ticket ONLY when caller explicitly requests closeJiraIssue=true AND outcome is PASSED
    let jiraTransitioned = false;
    if (closeJiraIssue === true && normalizedOutcome === 'PASSED') {
      jiraTransitioned = await deps.transitionIssueToDone(canonicalKey);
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
   * Mitigate & close a Safety-Critical CAPA issue with explicit separation between
   * mitigation-recorded vs closed-in-Jira (ZERO 5-minute bypass window!).
   */
  async function mitigateCapa({ projectKey, issueKey, mitigationSummary, closeJiraIssue = true }) {
    const cleanSummary = String(mitigationSummary || '').trim();
    if (cleanSummary.length < 12) {
      return {
        success: false,
        status: 'VALIDATION_ERROR',
        message: 'A substantive human CAPA mitigation summary (>= 12 chars) is required.'
      };
    }

    const issue = await deps.getIssueByKey(issueKey);
    const canonicalKey = issue.key;
    const issueProjectKey = issue?.fields?.project?.key;

    if (projectKey && projectKey.toUpperCase() !== issueProjectKey) {
      return {
        success: false,
        status: 'PROJECT_MISMATCH',
        message: `Issue ${canonicalKey} belongs to project ${issueProjectKey}, not ${projectKey}.`
      };
    }

    const demoState = await deps.getDemoState(issueProjectKey);
    if (!isIssueInActiveDemoBatch(demoState, canonicalKey) && looksLikeSyntheticText(cleanSummary)) {
      return {
        success: false,
        status: 'SYNTHETIC_EVIDENCE_REJECTED',
        message: `Synthetic demo CAPA mitigation cannot be recorded against non-demo issue ${canonicalKey}.`
      };
    }

    const user = await deps.getCurrentUser();
    const approvedAt = monotonicIsoNow();
    const approvedBy = user?.displayName || 'Quality & Regulatory Reviewer';

    await deps.addCommentToIssue(
      canonicalKey,
      `[ClinGate CAPA Mitigation — FDA QMSR / ISO 13485]\nStatus: MITIGATION EVIDENCE RECORDED BY HUMAN REVIEWER\nApproved By: ${approvedBy}\nTimestamp (UTC): ${approvedAt}\nMitigation Evidence: ${cleanSummary}`
    );

    const alreadyDone =
      issue?.fields?.status?.statusCategory?.key === 'done' ||
      /^(done|closed|resolved|verified|passed)$/i.test(issue?.fields?.status?.name || '');
    const jiraTransitioned = alreadyDone
      ? true
      : closeJiraIssue
        ? await deps.transitionIssueToDone(canonicalKey)
        : false;

    const closureState = jiraTransitioned
      ? 'CLOSED_IN_JIRA'
      : 'MITIGATION_RECORDED_PENDING_JIRA_CLOSE';

    const record = {
      mitigationRecorded: true,
      mitigated: Boolean(jiraTransitioned),
      closureState,
      jiraTransitioned: Boolean(jiraTransitioned),
      mitigationSummary: cleanSummary,
      approvedBy,
      approvedAt
    };

    await deps.saveCapaMitigation(issueProjectKey, canonicalKey, record);

    return {
      success: true,
      projectKey: issueProjectKey,
      issueKey: canonicalKey,
      closureState,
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
   * Strictly requires explicit releaseVersion, evaluates against targetBuildRef when given, and
   * refuses to archive on any INCOMPLETE_SCAN (Jira, Confluence, remote links, or KVS ledgers).
   */
  async function issueReleaseCertificate({
    projectKey,
    releaseVersion,
    targetBuildRef = null,
    expectedSnapshotHash = null,
    publishToConfluence = false,
    spaceId: requestedSpaceId = null,
    cloudId = null,
    siteUrl = '',
    requireExplicitProject = false
  }) {
    const cleanRelease = String(releaseVersion || '').trim();
    if (!cleanRelease) {
      return {
        success: false,
        status: 'VALIDATION_ERROR',
        message:
          'Explicit releaseVersion is required before archiving a release snapshot (e.g. CardioPulse-v2.4.0-RC2).'
      };
    }

    const audit = await runProjectAudit({
      projectKey,
      releaseVersion: cleanRelease,
      targetBuildRef,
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
        releaseVersion: audit.releaseVersion,
        targetBuildRef: audit.targetBuildRef,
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
            : `Sign-off blocked for ${audit.releaseVersion}: verdict is ${audit.verdict} (${audit.score}/100) with ${audit.blockers.length} critical blocker(s) and ${audit.warnings.length} warning(s). Resolve all findings first.`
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

    const user = await deps.getCurrentUser();
    const issuedAt = new Date().toISOString();

    const signedPayload = {
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      standard: audit.standard,
      projectKey: audit.projectKey,
      releaseVersion: cleanRelease,
      targetBuildRef: audit.targetBuildRef || null,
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
        const [demoState, projectConfig] = await Promise.all([
          deps.getDemoState(audit.projectKey),
          deps.getProjectConfig(audit.projectKey)
        ]);
        const spaceId =
          requestedSpaceId ||
          projectConfig?.allowedSpaceIds?.[0] ||
          demoState?.spaceId ||
          null;

        if (!spaceId) {
          confluencePublishError =
            'No configured engineering Confluence spaceId bound to this project. Bind a non-PHI engineering space or specify spaceId explicitly.';
        } else {
          const rowsHtml = audit.requirements
            .map((r) => {
              const latestVerStr =
                r.latestVerificationSnapshots
                  ?.map((v) => `${v.protocolId}: ${v.outcome} [${v.releaseVersion || 'unbound'} · ${v.buildRef || 'n/a'} · ${v.evidenceRef || 'no-ref'}]`)
                  .join('; ') || 'N/A';
              return `<tr><td><strong>${escapeXml(r.key)}</strong></td><td>${escapeXml(r.safetyClass)}</td><td>${escapeXml(r.summary)}</td><td>${escapeXml(r.hazardDocs.map((d) => `${d.title} (v${d.versionNumber})`).join(', ') || 'N/A')}</td><td>${escapeXml(latestVerStr)}</td></tr>`;
            })
            .join('');

          confluencePage = await deps.createConfluencePage({
            spaceId,
            title: `[ClinGate Release Snapshot] ${cleanRelease} — SHA-256 ${sha256.slice(0, 12).toUpperCase()}`,
            storageHtml: `
              <p><strong>Human Release Review Verdict:</strong> CLEARED FOR HUMAN SIGN-OFF | <strong>Policy Score:</strong> ${audit.score}/100 (Threshold ≥ ${audit.policyPassThreshold})</p>
              <p><strong>Release Version:</strong> ${escapeXml(cleanRelease)}${audit.targetBuildRef ? ` | <strong>Locked Target Build:</strong> ${escapeXml(audit.targetBuildRef)}` : ''}</p>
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

          const userMeta = await deps.getUserActiveProjectMeta(user?.accountId);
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

    await deps.saveReleaseCertificate(audit.projectKey, certificate);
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

  async function runDemoSeed({ projectKey, siteUrl = '' }) {
    const user = await deps.getCurrentUser();
    const resolved = await resolveProjectContext({
      requestedProjectKey: projectKey,
      accountId: user?.accountId,
      requireExplicitOnMultiProject: false
    });
    if (resolved.error) throw new Error(resolved.error);

    return deps.seedCardioPulseDemo({
      projectKey: resolved.projectKey,
      siteUrl,
      accountId: user?.accountId,
      userDisplayName: user?.displayName || 'Clinical QA Lead'
    });
  }

  async function verifyStoredCertificate({ projectKey, sha256 }) {
    const { data: certs, coverage } = await deps.getReleaseCertificatesWithCoverage(projectKey);
    const cert = certs.find((c) => c.sha256 === sha256);
    if (!cert) {
      if (coverage?.kvsTruncated || (coverage?.errors && coverage.errors.length > 0)) {
        return {
          valid: false,
          verificationStatus: 'INCOMPLETE_SCAN',
          reason: `Unable to complete Audit Vault scan (${(coverage.errors?.length ? coverage.errors : ['KVS pagination truncated']).join('; ')}). Cannot confirm snapshot presence.`
        };
      }
      return {
        valid: false,
        verificationStatus: 'NOT_FOUND',
        reason: 'Snapshot not found in project Audit Vault.'
      };
    }
    return verifyCertificateIntegrity(cert);
  }

  async function recordUserProjectSelection({ projectKey, siteUrl = '' }) {
    const user = await deps.getCurrentUser();
    if (projectKey && user?.accountId) {
      await deps.setUserActiveProjectMeta(user.accountId, { projectKey, siteUrl });
    }
    return { ok: true };
  }

  async function configureProjectConfluenceScope({ projectKey, spaceIds = [] }) {
    if (!projectKey) {
      return { ok: false, error: 'projectKey is required.' };
    }
    let projectDetails = null;
    try {
      projectDetails = await deps.getProjectDetails(projectKey);
    } catch (err) {
      return {
        ok: false,
        status: 'PROJECT_ACCESS_DENIED',
        error: `Cannot authorize Confluence scope change for Jira project "${projectKey}": ${err?.message || 'access denied'}`
      };
    }
    if (!projectDetails) {
      return {
        ok: false,
        status: 'PROJECT_ACCESS_DENIED',
        error: `Jira project "${projectKey}" is not accessible to the signed-in user.`
      };
    }
    const canonicalProjectKey = projectDetails.key || projectKey;
    const spaces = await deps.listConfluenceSpaces();
    const spaceNameMap = {};
    for (const s of spaces) {
      spaceNameMap[String(s.id)] = s.name || String(s.id);
    }
    const cleanIds = [...new Set((spaceIds || []).map(String).filter(Boolean))].sort();
    const allowedSpaceNames = {};
    for (const id of cleanIds) {
      allowedSpaceNames[id] = spaceNameMap[id] || id;
    }
    const saved = await deps.setProjectConfig(canonicalProjectKey, {
      allowedSpaceIds: cleanIds,
      allowedSpaceNames
    });
    return { ok: true, projectKey: canonicalProjectKey, config: saved };
  }

  async function listAvailableConfluenceSpaces() {
    const spaces = await deps.listConfluenceSpaces();
    return spaces.map((s) => ({
      id: String(s.id),
      key: s.key || '',
      name: s.name || String(s.id),
      type: s.type || 'global',
      status: s.status || 'current'
    }));
  }

  return {
    runProjectAudit,
    inspectSingleIssue,
    inspectConfluencePageContext,
    remediateHazardDrift,
    recordVerificationEvidence,
    mitigateCapa,
    issueReleaseCertificate,
    runDemoSeed,
    verifyStoredCertificate,
    recordUserProjectSelection,
    configureProjectConfluenceScope,
    listAvailableConfluenceSpaces
  };
}

const defaultService = createAuditService();

export const runProjectAudit = defaultService.runProjectAudit;
export const inspectSingleIssue = defaultService.inspectSingleIssue;
export const inspectConfluencePageContext = defaultService.inspectConfluencePageContext;
export const remediateHazardDrift = defaultService.remediateHazardDrift;
export const recordVerificationEvidence = defaultService.recordVerificationEvidence;
export const mitigateCapa = defaultService.mitigateCapa;
export const issueReleaseCertificate = defaultService.issueReleaseCertificate;
export const runDemoSeed = defaultService.runDemoSeed;
export const verifyStoredCertificate = defaultService.verifyStoredCertificate;
export const recordUserProjectSelection = defaultService.recordUserProjectSelection;
export const configureProjectConfluenceScope = defaultService.configureProjectConfluenceScope;
export const listAvailableConfluenceSpaces = defaultService.listAvailableConfluenceSpaces;
