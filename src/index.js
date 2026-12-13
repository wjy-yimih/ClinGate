import { makeResolver } from '@forge/resolver';
import {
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
} from './services/auditOrchestrator.js';
import { listProjects } from './services/jiraClient.js';

function extractContextMeta(context) {
  return {
    cloudId: context?.cloudId || null,
    siteUrl: context?.siteUrl || '',
    projectKey: context?.extension?.project?.key || null,
    issueKey: context?.extension?.issue?.key || null,
    contentId: context?.extension?.content?.id || null,
    moduleKey: context?.moduleKey || 'clingate-cockpit'
  };
}

export const uiHandler = makeResolver({
  getBootstrapContext: async ({ context }) => {
    const meta = extractContextMeta(context);
    let projects = [];
    let spaces = [];
    try {
      projects = await listProjects();
    } catch (err) {
      console.warn('Failed to list projects:', err.message);
    }
    try {
      spaces = await listAvailableConfluenceSpaces();
    } catch (err) {
      console.warn('Failed to list Confluence spaces:', err.message);
    }
    return {
      ...meta,
      projects: projects.map((p) => ({ key: p.key, name: p.name })),
      spaces
    };
  },

  selectActiveProject: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return recordUserProjectSelection({
      projectKey: payload?.projectKey || meta.projectKey,
      siteUrl: meta.siteUrl
    });
  },

  configureConfluenceScope: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return configureProjectConfluenceScope({
      projectKey: payload?.projectKey || meta.projectKey,
      spaceIds: payload?.spaceIds || []
    });
  },

  getProjectAudit: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return runProjectAudit({
      projectKey: payload?.projectKey || meta.projectKey,
      cloudId: meta.cloudId,
      siteUrl: meta.siteUrl,
      scopeMode: payload?.scopeMode || 'clinical',
      releaseVersion: payload?.releaseVersion || null,
      targetBuildRef: payload?.targetBuildRef || null
    });
  },

  getIssueGuardrails: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return inspectSingleIssue({
      issueKey: payload?.issueKey || meta.issueKey,
      releaseVersion: payload?.releaseVersion || null,
      targetBuildRef: payload?.targetBuildRef || null,
      cloudId: meta.cloudId,
      siteUrl: meta.siteUrl
    });
  },

  getConfluenceRadar: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return inspectConfluencePageContext({
      pageId: payload?.pageId || meta.contentId,
      projectKey: payload?.projectKey || null,
      cloudId: meta.cloudId,
      siteUrl: meta.siteUrl
    });
  },

  seedDemoScenario: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return runDemoSeed({
      projectKey: payload?.projectKey || meta.projectKey,
      siteUrl: meta.siteUrl
    });
  },

  remediateHazardDrift: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return remediateHazardDrift({
      projectKey: payload?.projectKey || meta.projectKey,
      pageId: payload?.pageId,
      requirementKey: payload?.requirementKey,
      rationale: payload?.rationale,
      determination: payload?.determination || 'NEEDS_REVIEW',
      expectedVersion: payload?.expectedVersion ?? null
    });
  },

  recordVerificationEvidence: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return recordVerificationEvidence({
      projectKey: payload?.projectKey || meta.projectKey,
      issueKey: payload?.issueKey,
      protocolId: payload?.protocolId,
      outcome: payload?.outcome,
      releaseVersion: payload?.releaseVersion,
      buildRef: payload?.buildRef,
      evidenceRef: payload?.evidenceRef,
      notes: payload?.notes,
      closeJiraIssue: payload?.closeJiraIssue === true
    });
  },

  mitigateCapa: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return mitigateCapa({
      projectKey: payload?.projectKey || meta.projectKey,
      issueKey: payload?.issueKey,
      mitigationSummary: payload?.mitigationSummary,
      closeJiraIssue: payload?.closeJiraIssue !== false
    });
  },

  issueReleaseCertificate: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return issueReleaseCertificate({
      projectKey: payload?.projectKey || meta.projectKey,
      releaseVersion: payload?.releaseVersion,
      targetBuildRef: payload?.targetBuildRef || null,
      expectedSnapshotHash: payload?.expectedSnapshotHash || null,
      publishToConfluence: payload?.publishToConfluence === true,
      spaceId: payload?.spaceId || null,
      cloudId: meta.cloudId,
      siteUrl: meta.siteUrl
    });
  },

  verifyCertificate: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return verifyStoredCertificate({
      projectKey: payload?.projectKey || meta.projectKey,
      sha256: payload?.sha256
    });
  }
});

/**
 * Rovo Agent & Atlassian MCP Action Handlers
 * Each handler is exposed to BOTH rovo:agent / rovo:skill AND rovo:mcp.
 */
export async function auditReleaseGateAction(payload, context) {
  const audit = await runProjectAudit({
    projectKey: payload?.projectKey || context?.extension?.project?.key || null,
    releaseVersion: payload?.releaseVersion || null,
    targetBuildRef: payload?.targetBuildRef || null,
    cloudId: context?.cloudId || null,
    siteUrl: context?.siteUrl || '',
    requireExplicitProject: true
  });

  if (audit.needsProject || audit.error) {
    return audit;
  }

  return {
    projectKey: audit.projectKey,
    releaseVersion: audit.releaseVersion,
    targetBuildRef: audit.targetBuildRef,
    standard: audit.standard,
    phiNotice: audit.phiNotice,
    shipConfidenceScore: audit.score,
    policyPassThreshold: audit.policyPassThreshold,
    verdict: audit.verdict,
    verdictLabel: audit.verdictLabel,
    canCertify: audit.canCertify,
    scanCoverage: audit.scanCoverage,
    teamworkGraphMetrics: audit.teamworkGraphMetrics,
    counts: audit.counts,
    pillars: audit.pillars,
    criticalBlockers: audit.blockers,
    warnings: audit.warnings,
    teamworkGraph: audit.teamworkGraph?.summary || null,
    snapshotFingerprint: audit.snapshotFingerprint,
    latestCertificate: audit.certificates?.[0]
      ? {
          sha256: audit.certificates[0].sha256,
          releaseVersion: audit.certificates[0].releaseVersion,
          issuedAt: audit.certificates[0].issuedAt,
          issuedBy: audit.certificates[0].issuedBy
        }
      : null
  };
}

export async function inspectIssueGuardrailsAction(payload, context) {
  if (!payload?.issueKey) {
    return { ok: false, status: 'VALIDATION_ERROR', error: 'Missing required input: issueKey (e.g. PLAT-12).' };
  }
  return inspectSingleIssue({
    issueKey: payload.issueKey,
    releaseVersion: payload?.releaseVersion || null,
    targetBuildRef: payload?.targetBuildRef || null,
    cloudId: context?.cloudId || null,
    siteUrl: context?.siteUrl || ''
  });
}

export async function remediateHazardDriftAction(payload) {
  if (!payload?.pageId || !payload?.requirementKey) {
    return {
      success: false,
      status: 'VALIDATION_ERROR',
      error: 'Missing required inputs: pageId and requirementKey.'
    };
  }
  return remediateHazardDrift({
    pageId: payload.pageId,
    requirementKey: payload.requirementKey,
    rationale: payload.rationale,
    determination: payload.determination || 'NEEDS_REVIEW',
    expectedVersion: payload.expectedVersion ?? null
  });
}

export async function recordVerificationEvidenceAction(payload) {
  if (
    !payload?.issueKey ||
    !payload?.protocolId ||
    !payload?.outcome ||
    !payload?.releaseVersion ||
    !payload?.buildRef ||
    !payload?.evidenceRef ||
    !payload?.notes
  ) {
    return {
      success: false,
      status: 'VALIDATION_ERROR',
      error:
        'Missing required inputs: issueKey, protocolId, outcome (PASSED|FAILED|CONDITIONAL), releaseVersion, buildRef, evidenceRef, and notes.'
    };
  }
  return recordVerificationEvidence({
    issueKey: payload.issueKey,
    protocolId: payload.protocolId,
    outcome: payload.outcome,
    releaseVersion: payload.releaseVersion,
    buildRef: payload.buildRef,
    evidenceRef: payload.evidenceRef,
    notes: payload.notes,
    closeJiraIssue: payload.closeJiraIssue === true
  });
}

export async function issueReleaseCertificateAction(payload, context) {
  if (!payload?.releaseVersion || !String(payload.releaseVersion).trim()) {
    return {
      success: false,
      status: 'VALIDATION_ERROR',
      error: 'Missing required input: releaseVersion (e.g. CardioPulse-v2.4.0-RC2). Ask the user for the exact release label before archiving.'
    };
  }
  return issueReleaseCertificate({
    projectKey: payload?.projectKey || context?.extension?.project?.key || null,
    releaseVersion: payload.releaseVersion,
    targetBuildRef: payload?.targetBuildRef || null,
    expectedSnapshotHash: payload?.expectedSnapshotHash || null,
    publishToConfluence: payload?.publishToConfluence === true,
    spaceId: payload?.spaceId || null,
    cloudId: context?.cloudId || null,
    siteUrl: context?.siteUrl || '',
    requireExplicitProject: true
  });
}
