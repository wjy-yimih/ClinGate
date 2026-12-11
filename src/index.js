import { makeResolver } from '@forge/resolver';
import {
  runProjectAudit,
  inspectSingleIssue,
  inspectConfluencePageContext,
  remediateHazardDrift,
  recordVerificationEvidence,
  mitigateCapa,
  issueReleaseCertificate,
  runDemoSeed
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
    try {
      projects = await listProjects();
    } catch (err) {
      console.warn('Failed to list projects:', err.message);
    }
    return {
      ...meta,
      projects: projects.map((p) => ({ key: p.key, name: p.name }))
    };
  },

  getProjectAudit: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return runProjectAudit({
      projectKey: payload?.projectKey || meta.projectKey,
      cloudId: meta.cloudId,
      siteUrl: meta.siteUrl,
      scopeMode: payload?.scopeMode || 'clinical'
    });
  },

  getIssueGuardrails: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return inspectSingleIssue({
      issueKey: payload?.issueKey || meta.issueKey,
      cloudId: meta.cloudId,
      siteUrl: meta.siteUrl
    });
  },

  getConfluenceRadar: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return inspectConfluencePageContext({
      pageId: payload?.pageId || meta.contentId,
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
      rationale: payload?.rationale
    });
  },

  recordVerificationEvidence: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return recordVerificationEvidence({
      projectKey: payload?.projectKey || meta.projectKey,
      issueKey: payload?.issueKey,
      protocolId: payload?.protocolId,
      outcome: payload?.outcome || 'PASSED',
      buildRef: payload?.buildRef,
      notes: payload?.notes,
      closeJiraIssue: payload?.closeJiraIssue !== false
    });
  },

  mitigateCapa: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return mitigateCapa({
      projectKey: payload?.projectKey || meta.projectKey,
      issueKey: payload?.issueKey,
      mitigationSummary: payload?.mitigationSummary
    });
  },

  issueReleaseCertificate: async ({ payload, context }) => {
    const meta = extractContextMeta(context);
    return issueReleaseCertificate({
      projectKey: payload?.projectKey || meta.projectKey,
      releaseVersion: payload?.releaseVersion,
      publishToConfluence: payload?.publishToConfluence !== false,
      cloudId: meta.cloudId,
      siteUrl: meta.siteUrl
    });
  }
});

/**
 * Rovo Agent & Atlassian MCP Action Handlers
 * Each handler is exposed to BOTH rovo:agent / rovo:skill AND rovo:mcp.
 */
export async function auditReleaseGateAction(payload, context) {
  const audit = await runProjectAudit({
    projectKey: payload?.projectKey,
    cloudId: context?.cloudId || null,
    siteUrl: context?.siteUrl || ''
  });

  return {
    projectKey: audit.projectKey,
    releaseVersion: audit.releaseVersion,
    standard: audit.standard,
    phiNotice: audit.phiNotice,
    shipConfidenceScore: audit.score,
    verdict: audit.verdict,
    verdictLabel: audit.verdictLabel,
    counts: audit.counts,
    pillars: audit.pillars,
    criticalBlockers: audit.blockers,
    warnings: audit.warnings,
    teamworkGraph: audit.teamworkGraph?.summary || null,
    snapshotFingerprint: audit.snapshotFingerprint,
    latestCertificate: audit.certificates?.[0] || null
  };
}

export async function inspectIssueGuardrailsAction(payload, context) {
  if (!payload?.issueKey) {
    return { error: 'Missing required input: issueKey (e.g. PROJ-12).' };
  }
  return inspectSingleIssue({
    issueKey: payload.issueKey,
    cloudId: context?.cloudId || null,
    siteUrl: context?.siteUrl || ''
  });
}

export async function remediateHazardDriftAction(payload) {
  if (!payload?.pageId || !payload?.requirementKey) {
    return { error: 'Missing required inputs: pageId and requirementKey.' };
  }
  return remediateHazardDrift({
    pageId: payload.pageId,
    requirementKey: payload.requirementKey,
    rationale: payload.rationale
  });
}

export async function recordVerificationEvidenceAction(payload) {
  if (!payload?.issueKey || !payload?.protocolId || !payload?.outcome) {
    return { error: 'Missing required inputs: issueKey, protocolId, and outcome.' };
  }
  return recordVerificationEvidence({
    issueKey: payload.issueKey,
    protocolId: payload.protocolId,
    outcome: payload.outcome,
    buildRef: payload.buildRef,
    notes: payload.notes,
    closeJiraIssue: true
  });
}

export async function issueReleaseCertificateAction(payload, context) {
  return issueReleaseCertificate({
    projectKey: payload?.projectKey,
    releaseVersion: payload?.releaseVersion,
    publishToConfluence: payload?.publishToConfluence !== false,
    cloudId: context?.cloudId || null,
    siteUrl: context?.siteUrl || ''
  });
}
