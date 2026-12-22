import React, { useEffect, useState, useCallback, useRef } from 'react';
import { invoke, view, router } from '@forge/bridge';
import {
  Activity,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  GitBranch,
  FileSpreadsheet,
  Network,
  Lock,
  ExternalLink,
  Copy,
  Check,
  ClipboardCheck,
  FileWarning,
  Download,
  Cpu,
  CheckCircle2
} from 'lucide-react';
import { buildRtmCsv, buildDhfHtmlReport } from './utils/dhfExport.js';
import ConfidenceGauge from './components/ConfidenceGauge.jsx';
import TraceabilityGraph from './components/TraceabilityGraph.jsx';
import RemediationModal from './components/RemediationModal.jsx';
import IssueGuardrailView from './components/IssueGuardrailView.jsx';
import ConfluenceRadarView from './components/ConfluenceRadarView.jsx';

const FORGE_MCP_ENDPOINT = 'https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3';

const MCP_TOOLS_CATALOG = [
  {
    name: 'inspect-issue-guardrails',
    verb: 'GET',
    purpose: 'Fetch IEC 62304 safety class, linked ISO 14971 hazard pageId/version, latest test outcome, and coding guardrails.'
  },
  {
    name: 'audit-release-gate',
    verb: 'GET',
    purpose: 'Compute deterministic 100-pt Ship Confidence Score for a target release, scanCoverage, blockers, warnings, and canCertify.'
  },
  {
    name: 'remediate-hazard-drift',
    verb: 'UPDATE',
    purpose: 'Append ISO 14971 Design Change Impact Review with explicit human rationale & determination to Confluence.'
  },
  {
    name: 'record-verification-evidence',
    verb: 'CREATE',
    purpose: 'Log strict PASSED/FAILED/CONDITIONAL evidence bound to releaseVersion, buildRef, and traceable evidenceRef.'
  },
  {
    name: 'issue-release-certificate',
    verb: 'CREATE',
    purpose: 'Verify canCertify & snapshot hash for releaseVersion, archive recomputable v3.1 SHA-256 snapshot in KVS.'
  }
];

function buildRtmMarkdown(audit) {
  const lines = [
    `# ClinGate IEC 62304 Traceability Snapshot — ${audit.releaseVersion}`,
    '',
    `- **Project:** ${audit.projectName} (${audit.projectKey})`,
    `- **Regulatory Reference:** ${audit.standard}`,
    `- **Evaluated At (UTC):** ${audit.evaluatedAt}`,
    `- **Policy Score:** ${audit.score}/100 (Threshold ≥ ${audit.policyPassThreshold || 85}) — ${audit.verdictLabel}`,
    `- **Scan Coverage Complete:** ${audit.scanCoverage?.complete ? 'YES' : 'NO (INCOMPLETE)'}`,
    `- **Evidence Snapshot Fingerprint (SHA-256):** \`${audit.snapshotFingerprint}\``,
    `- **Scope Notice:** ${audit.phiNotice}`,
    '',
    '## Requirement Traceability Matrix (RTM)',
    '',
    '| Requirement | Safety Class | Linked ISO 14971 Hazard Doc | Drift Status | Latest Verification | Gate Status |',
    '| --- | --- | --- | --- | --- | --- |'
  ];

  for (const r of audit.requirements || []) {
    const docs = r.hazardDocs?.map((d) => `${d.title} (v${d.versionNumber})`).join('; ') || 'MISSING';
    const drift = r.driftedDocs?.length ? `DRIFT (${r.driftedDocs[0].driftHours}h)` : 'SYNCHRONIZED';
    const latestVer = r.latestVerificationSnapshots?.length
      ? r.latestVerificationSnapshots.map((v) => `${v.protocolId}:${v.outcome} (${v.buildRef || 'n/a'})`).join('; ')
      : r.isVerified
        ? 'PASSED'
        : 'UNVERIFIED';
    lines.push(`| ${r.key}: ${r.summary} | ${r.safetyClass} | ${docs} | ${drift} | ${latestVer} | ${r.complianceState} |`);
  }

  return lines.join('\n');
}

function twgStatusBadge(t) {
  if (t.status === 'LIVE_SIGNALS') {
    return { cls: 'cg-badge-cleared', label: `LIVE (${t.signalCount ?? 1})` };
  }
  if (t.status === 'LIVE_EMPTY' || t.ok) {
    return { cls: 'cg-badge-cobalt', label: 'LIVE (0)' };
  }
  if (t.status === 'FORBIDDEN') {
    return { cls: 'cg-badge-blocked', label: '403 DENIED' };
  }
  return { cls: 'cg-badge-drifted', label: 'ERROR' };
}

function CockpitView({ initialProjectKey, projects = [], spaces = [] }) {
  const [projectKey, setProjectKey] = useState(initialProjectKey || projects[0]?.key || '');
  const [scopeMode, setScopeMode] = useState('clinical');
  const [targetBuildRef, setTargetBuildRef] = useState('');
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [guideHidden, setGuideHidden] = useState(false);
  const [activeTab, setActiveTab] = useState('topology');
  const [selectedNode, setSelectedNode] = useState(null);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState(null);
  const [copiedId, setCopiedId] = useState('');
  const [verifiedCerts, setVerifiedCerts] = useState({});
  const [expandedCertHash, setExpandedCertHash] = useState('');
  const auditSeqRef = useRef(0);
  const targetBuildRefLatest = useRef('');

  const showToast = (kind, message) => {
    setToast({ kind, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 7500);
  };

  const loadAudit = useCallback(
    async (targetKey, targetScope, explicitBuild = null) => {
      const key = targetKey || projectKey;
      const mode = targetScope || scopeMode;
      const build = explicitBuild !== null ? explicitBuild : targetBuildRefLatest.current;
      const reqSeq = ++auditSeqRef.current;
      setLoading(true);
      try {
        const res = await invoke('getProjectAudit', {
          projectKey: key,
          scopeMode: mode,
          targetBuildRef: build?.trim() || null
        });
        if (reqSeq !== auditSeqRef.current) return;
        if (res?.error) {
          showToast('error', res.error);
          return;
        }
        setAudit(res);
        if (res?.projectKey && res.projectKey !== projectKey) {
          setProjectKey(res.projectKey);
        }
        setSelectedNode((prev) => {
          if (!res?.graph?.nodes?.length) return null;
          if (prev) {
            const match = res.graph.nodes.find((n) => n.id === prev.id);
            if (match) return match;
          }
          return res.graph.nodes.find((n) => n.status !== 'compliant') || res.graph.nodes[0];
        });
      } catch (err) {
        if (reqSeq !== auditSeqRef.current) return;
        showToast('error', err?.message || 'Failed to execute live IEC 62304 compliance audit.');
      } finally {
        if (reqSeq === auditSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [projectKey, scopeMode]
  );

  useEffect(() => {
    loadAudit(projectKey, scopeMode);
  }, [projectKey, scopeMode, loadAudit]);

  const handleProjectChange = (nextKey) => {
    setProjectKey(nextKey);
    invoke('selectActiveProject', { projectKey: nextKey }).catch(() => {});
  };

  const handleBindConfluenceSpace = async (spaceId) => {
    try {
      const nextIds = spaceId ? [spaceId] : [];
      const res = await invoke('configureConfluenceScope', { projectKey, spaceIds: nextIds });
      if (res?.ok === false || res?.error) {
        showToast('error', res?.error || 'Failed to update Confluence space scope.');
        return;
      }
      showToast(
        'success',
        spaceId
          ? `Confluence scope locked to selected non-PHI engineering space (ID: ${spaceId}).`
          : 'Confluence space binding cleared — ClinGate now reads linked pages only (zero site-wide enumeration).'
      );
      await loadAudit(projectKey, scopeMode);
    } catch (err) {
      showToast('error', err?.message || 'Failed to update Confluence space scope.');
    }
  };

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      const res = await invoke('seedDemoScenario', { projectKey });
      if (res?.error || res?.ok === false) {
        showToast('error', res?.error || 'Failed to seed CardioPulse demo scenario.');
        return;
      }
      setScopeMode('clinical');
      showToast(
        'success',
        'Synthetic CardioPulse v2.4 demo seeded safely (3 Confluence docs + 7 Jira issues + 3 Class-C blockers; prior project certificates preserved).'
      );
      await loadAudit(projectKey, 'clinical');
    } catch (err) {
      showToast('error', err?.message || 'Failed to seed CardioPulse demo scenario.');
    } finally {
      setSeeding(false);
    }
  };

  const handleVerifyCert = async (sha256) => {
    try {
      const res = await invoke('verifyCertificate', { projectKey: audit?.projectKey || projectKey, sha256 });
      setVerifiedCerts((prev) => ({ ...prev, [sha256]: res }));
      if (res?.valid) {
        showToast('success', `SHA-256 verified! Independent recomputation matches ${sha256.slice(0, 12).toUpperCase()}.`);
      } else {
        showToast('error', res?.reason || 'SHA-256 verification failed!');
      }
    } catch (err) {
      showToast('error', err?.message || 'Failed to verify certificate hash.');
    }
  };

  const handleModalSubmit = async (action) => {
    setBusy(true);
    try {
      if (action.type === 'drift') {
        const res = await invoke('remediateHazardDrift', {
          projectKey,
          pageId: action.pageId,
          requirementKey: action.requirementKey,
          determination: action.determination,
          rationale: action.rationale
        });
        if (!res?.success) {
          showToast('error', res?.message || 'Could not record ISO 14971 review.');
          return;
        }
        showToast(
          res.clearsDrift ? 'success' : 'error',
          `ISO 14971 review saved (${res.determination}) · Confluence v${res.newVersion} · Jira comment: ${res.steps?.jiraCommented ? 'ok' : 'failed'}${res.clearsDrift ? ' · Hazard Drift cleared.' : ' · Drift remains open until ACCEPTABLE.'}`
        );
      } else if (action.type === 'verify') {
        const res = await invoke('recordVerificationEvidence', {
          projectKey,
          issueKey: action.issueKey,
          protocolId: action.protocolId,
          outcome: action.outcome,
          releaseVersion: action.releaseVersion,
          buildRef: action.buildRef,
          evidenceRef: action.evidenceRef,
          notes: action.notes,
          closeJiraIssue: action.closeJiraIssue
        });
        if (!res?.success) {
          showToast('error', res?.message || 'Could not record verification evidence.');
          return;
        }
        showToast(
          action.outcome === 'PASSED' ? 'success' : 'error',
          `Verification ${action.protocolId} (${action.outcome} for ${action.releaseVersion}, ${action.buildRef}) logged to ${action.issueKey} · Jira comment: ok · Transitioned: ${res.steps?.jiraTransitioned ? 'Done' : 'No'}.`
        );
      } else if (action.type === 'capa') {
        const res = await invoke('mitigateCapa', {
          projectKey,
          issueKey: action.issueKey,
          mitigationSummary: action.mitigationSummary
        });
        if (!res?.success) {
          showToast('error', res?.message || 'Could not record CAPA mitigation.');
          return;
        }
        showToast(
          'success',
          `Safety CAPA ${action.issueKey} mitigated · Jira comment: ok · Transitioned: ${res.steps?.jiraTransitioned ? 'Done' : 'Manual close required'}.`
        );
      } else if (action.type === 'cert') {
        const res = await invoke('issueReleaseCertificate', {
          projectKey,
          releaseVersion: action.releaseVersion,
          targetBuildRef: action.targetBuildRef || targetBuildRef.trim() || null,
          expectedSnapshotHash: action.expectedSnapshotHash,
          publishToConfluence: action.publishToConfluence
        });
        if (!res?.success) {
          showToast('error', res?.message || 'Release gate not yet cleared.');
          return;
        }
        const confNote = res.steps?.confluenceRequested
          ? res.steps?.confluencePublished
            ? ' · Published to Confluence'
            : ` · Confluence publish skipped (${res.steps?.confluencePublishError || 'unavailable'})`
          : '';
        showToast(
          'success',
          `SHA-256 Snapshot ${res.certificate.sha256.slice(0, 12).toUpperCase()} archived in KVS${confNote}.`
        );
        setActiveTab('vault');
      }
      setModal(null);
      await loadAudit(projectKey);
    } catch (err) {
      showToast('error', err?.message || 'Operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      showToast('error', 'Clipboard copy unavailable in this browser frame.');
    }
  };

  const download = (build, prefix, extension, mime) => {
    if (!audit) return;
    const date = new Date().toISOString().slice(0, 10);
    const blob = new Blob([build(audit)], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${prefix}-${audit.projectKey}-${date}.${extension}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadReport = () => download(buildRtmMarkdown, 'ClinGate-IEC62304', 'md', 'text/markdown;charset=utf-8');
  const downloadCsvReport = () => download(buildRtmCsv, 'ClinGate-RTM', 'csv', 'text/csv;charset=utf-8');
  const downloadDhfReport = () => {
    if (!audit) return;
    download(buildDhfHtmlReport, 'ClinGate-DHF-Report', 'html', 'text/html;charset=utf-8');
    showToast('success', 'Open the downloaded DHF report in your browser and press Ctrl+P / Cmd+P to save as PDF.');
  };

  const exportButtons = (
    <div className="cg-export-actions" role="group" aria-label="Export current audit">
      {activeTab === 'matrix' && (
        <button type="button" className="cg-btn cg-btn-outline cg-btn-sm" onClick={downloadReport}>
          <Download size={13} /> Export RTM (.md)
        </button>
      )}
      <button type="button" className="cg-btn cg-btn-outline cg-btn-sm" onClick={downloadCsvReport}>
        <Download size={13} /> Export RTM (.csv)
      </button>
      <button type="button" className="cg-btn cg-btn-primary cg-btn-sm" onClick={downloadDhfReport}>
        <Download size={13} /> Export DHF Report (.html / PDF)
      </button>
    </div>
  );

  const isBuildFilterDirty = targetBuildRef.trim() !== String(audit?.targetBuildRef || '').trim();
  const canCertify = Boolean(audit?.canCertify) && !isBuildFilterDirty;
  const allQueueFindings = [...(audit?.blockers || []), ...(audit?.warnings || [])];
  const blockersCleared = !audit?.blockers?.length;
  const controlsClosed = allQueueFindings.length === 0 && canCertify;
  const archived = (audit?.certificates?.length || 0) > 0;
  const demoIssueKeys = new Set(audit?.demoBatch?.issueKeys || []);
  const demoPageIds = new Set(audit?.demoBatch?.pageIds || []);
  const boundSpaceId = audit?.scanCoverage?.boundSpaceIds?.[0] || '';
  const featuredMcpIssueKey =
    audit?.requirements?.find((r) => r.driftedDocs?.length)?.key ||
    audit?.requirements?.find((r) => r.safetyClass === 'Class-C')?.key ||
    audit?.requirements?.[0]?.key ||
    `${projectKey || 'PROJ'}-1`;
  const featuredMcpPrompt = `Before editing firmware code for ${featuredMcpIssueKey}, call ClinGate MCP tool inspect-issue-guardrails with issueKey="${featuredMcpIssueKey}", releaseVersion="${audit?.releaseVersion || 'CardioPulse-v2.4.0-RC2'}"${targetBuildRef.trim() ? `, targetBuildRef="${targetBuildRef.trim()}"` : ''} to verify IEC 62304 safety class, linked ISO 14971 hazard doc version, and latest verification outcome.`;

  return (
    <div className="cg-shell">
      <header className="cg-header">
        <div className="cg-header-inner">
          <div className="cg-header-top">
            <div className="cg-brand">
              <div className="cg-brand-icon">
                <Activity size={21} color="#00d2a8" strokeWidth={2.4} />
              </div>
              <div>
                <h1 className="cg-brand-title">
                  ClinGate
                  <span className="cg-pill-zero-phi">IEC 62304 · ISO 14971 · FDA QMSR · NON-PHI</span>
                </h1>
                <p className="cg-brand-sub">
                  <span>Medical device software traceability &amp; human release readiness assistant.</span>
                  {audit?.releaseVersion && (
                    <span className="cg-mono" style={{ color: '#5eead4' }}>
                      · Target: {audit.releaseVersion}
                      {audit.targetBuildRef ? ` [${audit.targetBuildRef}]` : ''}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <div className="cg-header-primary-actions">
              <button
                type="button"
                className="cg-btn cg-btn-ghost-dark"
                onClick={handleSeedDemo}
                disabled={seeding || loading}
              >
                <Sparkles size={14} color="#00d2a8" />
                {seeding ? 'Seeding CardioPulse v2.4…' : 'Seed CardioPulse v2.4 Demo'}
              </button>

              <button
                type="button"
                className="cg-btn cg-btn-ghost-dark"
                onClick={() => loadAudit(projectKey)}
                disabled={loading}
              >
                <RefreshCw size={14} className={loading ? 'cg-spin' : undefined} />
                Audit Now
              </button>

              <button
                type="button"
                className="cg-btn cg-btn-teal"
                disabled={!canCertify || loading}
                title={
                  isBuildFilterDirty
                    ? 'Target Build SHA changed — press Enter or click Audit Now to re-evaluate before archiving'
                    : canCertify
                      ? 'All controls & complete scan verified — archive SHA-256 snapshot for human sign-off'
                      : 'Resolve all blockers, warnings, and scan coverage gaps (>= 85 policy score) before archiving'
                }
                onClick={() =>
                  setModal({
                    type: 'cert',
                    releaseVersion: audit?.releaseVersion,
                    targetBuildRef: audit?.targetBuildRef || targetBuildRef.trim() || '',
                    expectedSnapshotHash: audit?.snapshotFingerprint
                  })
                }
              >
                <Lock size={14} />
                Archive Release Snapshot
              </button>
            </div>
          </div>
          <div className="cg-header-controls">
            {projects.length > 0 && (
              <select
                className="cg-select"
                value={projectKey}
                onChange={(e) => handleProjectChange(e.target.value)}
                aria-label="Select Jira Project"
              >
                {projects.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.key} — {p.name}
                  </option>
                ))}
              </select>
            )}

            {spaces.length > 0 && (
              <select
                className="cg-select"
                value={boundSpaceId}
                onChange={(e) => handleBindConfluenceSpace(e.target.value)}
                aria-label="Bind Non-PHI Confluence Engineering Space"
                title="Technical privacy boundary: restrict Confluence reads to a specific non-PHI engineering space or linked pages only"
              >
                <option value="">Confluence: Linked Pages Only</option>
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    Space: {s.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              className="cg-btn cg-btn-ghost-dark"
              onClick={() => setScopeMode((prev) => (prev === 'clinical' ? 'all' : 'clinical'))}
              title="Toggle between IEC 62304 tagged clinical issues and all Jira issues in this project"
            >
              Scope:{' '}
              {scopeMode === 'clinical'
                ? `Clinical (${audit?.counts?.scopedIssues ?? 0})`
                : `All Issues (${audit?.counts?.totalProjectIssues ?? 0})`}
            </button>

            <input
              type="text"
              className="cg-select cg-mono"
              style={{ width: 185, fontSize: 11.5 }}
              value={targetBuildRef}
              onChange={(e) => {
                targetBuildRefLatest.current = e.target.value;
                setTargetBuildRef(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadAudit(projectKey, scopeMode, e.currentTarget.value);
              }}
              placeholder="Lock Build SHA (optional)"
              title="Optional immutable build tag or Git commit SHA to enforce across all protocols under this release"
              aria-label="Optional Target Build Reference"
            />
          </div>
        </div>
      </header>

      <main className="cg-container">
        {toast && (
          <div className={`cg-toast ${toast.kind === 'error' ? 'cg-toast-error' : 'cg-toast-success'}`}>
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700, color: 'inherit' }}
            >
              ×
            </button>
          </div>
        )}

        {loading && !audit ? (
          <div className="cg-card" style={{ padding: 48, textAlign: 'center', color: '#43576f' }}>
            <RefreshCw size={24} className="cg-spin" style={{ marginBottom: 10, color: '#0284c7' }} />
            <div style={{ fontWeight: 600 }}>Running live IEC 62304 audit across Jira, Confluence &amp; Teamwork Graph…</div>
          </div>
        ) : (
          <>
            {audit && audit.counts?.totalRequirements === 0 && (
              <div
                className="cg-card"
                style={{
                  marginBottom: 18,
                  background: 'linear-gradient(135deg, #081426 0%, #102a46 100%)',
                  color: '#f8fafc',
                  borderColor: 'rgba(0, 210, 168, 0.4)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                  <div>
                    <div className="cg-eyebrow" style={{ color: '#5eead4', marginBottom: 4 }}>
                      Quickstart &amp; Prerequisites (Jira + Confluence · Writable Space · Non-PHI Engineering Scope)
                    </div>
                    <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>
                      No IEC 62304 requirements detected in project {audit.projectKey} yet
                    </h2>
                    <p style={{ margin: 0, fontSize: 13, color: '#cbd5e1', maxWidth: 720 }}>
                      Click <strong>Seed CardioPulse v2.4 Demo</strong> to safely create 3 synthetic Confluence Design
                      Control documents and 7 linked Jira items with 3 intentional Class-C blockers (preserving any
                      existing project snapshots/ledgers). Requires Jira + Confluence installed and at least one writable
                      Confluence space. Never enter real patient PHI.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="cg-btn cg-btn-teal"
                    onClick={handleSeedDemo}
                    disabled={seeding}
                    style={{ padding: '11px 18px', fontSize: 13.5 }}
                  >
                    <Sparkles size={16} />
                    {seeding ? 'Generating Synthetic Clinical Data…' : 'Seed CardioPulse v2.4 Demo'}
                  </button>
                </div>
              </div>
            )}

            {audit && audit.counts?.totalRequirements > 0 && (
              guideHidden ? (
                <button type="button" className="cg-guide-link cg-guide-show" onClick={() => setGuideHidden(false)}>
                  Show 90s Guided Walkthrough
                </button>
              ) : (
                <section className="cg-guide-strip" aria-label="90s Guided Walkthrough">
                  <button type="button" className="cg-guide-step" data-done={blockersCleared}
                    onClick={() => setActiveTab('topology')}>
                    1. Trace Blockers <span>{blockersCleared ? 'Done' : 'Active'}</span>
                  </button>
                  <button type="button" className="cg-guide-step" data-done={controlsClosed}
                    onClick={() => document.getElementById('cg-action-queue')?.focus()}>
                    2. Close Human Controls <span>{controlsClosed ? 'Done' : `${allQueueFindings.length} open`}</span>
                  </button>
                  <button type="button" className="cg-guide-step" data-done={archived}
                    onClick={() => setActiveTab('vault')}>
                    3. Archive &amp; Verify SHA-256 <span>{archived ? 'Done' : 'Pending'}</span>
                  </button>
                  <small>Fresh Confluence pages may score 68→94/100 until Teamwork Graph indexes owners (74→100/100); &gt;= 85 clears release.</small>
                  <button type="button" className="cg-guide-link" onClick={() => setGuideHidden(true)}>Hide</button>
                </section>
              )
            )}

            {audit && (
              <section className="cg-hero-grid">
                <div className="cg-card">
                  <ConfidenceGauge
                    score={audit.score}
                    verdict={audit.verdict}
                    verdictLabel={audit.verdictLabel}
                    counts={audit.counts}
                  />
                </div>

                <div className="cg-card">
                  <div className="cg-card-header">
                    <div>
                      <div className="cg-eyebrow">Deterministic 5-Pillar Regulatory Formula</div>
                      <div style={{ fontSize: 12, color: '#6c8097' }}>
                        Explainable rule engine · Scan:{' '}
                        <strong style={{ color: audit.scanCoverage?.complete ? '#059669' : '#dc2626' }}>
                          {audit.scanCoverage?.complete ? 'COMPLETE' : 'INCOMPLETE'}
                        </strong>{' '}
                        ({audit.scanCoverage?.jiraFetched ?? 0} Jira · {audit.scanCoverage?.confluenceFetched ?? 0} Docs ·{' '}
                        KVS: {audit.scanCoverage?.kvsTruncated ? 'INCOMPLETE' : 'OK'} ·{' '}
                        {audit.scanCoverage?.confluenceScopeMode === 'BOUND_SPACE'
                          ? 'Bound Space'
                          : 'Linked Pages Only'}
                        )
                      </div>
                    </div>
                    <span className="cg-mono" style={{ fontSize: 11, color: '#6c8097' }}>
                      HASH {audit.snapshotFingerprint?.slice(0, 10).toUpperCase()}
                    </span>
                  </div>

                  <div className="cg-pillar-list">
                    {(audit.pillars || []).map((p) => {
                      const pct = p.max > 0 ? Math.round((p.score / p.max) * 100) : 0;
                      const barColor = pct >= 85 ? '#059669' : pct >= 55 ? '#d97706' : '#dc2626';
                      return (
                        <div key={p.key} className="cg-pillar-row">
                          <div className="cg-pillar-meta">
                            <span className="cg-pillar-title">{p.label}</span>
                            <span className="cg-pillar-pts">
                              {p.score} / {p.max}
                            </span>
                          </div>
                          <div className="cg-bar-track">
                            <div className="cg-bar-fill" style={{ width: `${pct}%`, background: barColor }} />
                          </div>
                          <div className="cg-pillar-detail">{p.detail}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Unified Action Queue: Incomplete Scan + Critical Blockers + Warnings */}
                <div className="cg-card" id="cg-action-queue" tabIndex={-1}>
                  <div className="cg-card-header">
                    <div className="cg-eyebrow">Release Gate Action Queue</div>
                    <span
                      className={`cg-badge ${
                        audit.blockers?.length || !audit.scanCoverage?.complete
                          ? 'cg-badge-blocked'
                          : audit.warnings?.length
                            ? 'cg-badge-drifted'
                            : 'cg-badge-cleared'
                      }`}
                    >
                      {audit.blockers?.length
                        ? `${audit.blockers.length} CRITICAL${audit.warnings?.length ? ` · ${audit.warnings.length} WARN` : ''}`
                        : audit.warnings?.length
                          ? `${audit.warnings.length} WARNING(S)`
                          : '0 FINDINGS'}
                    </span>
                  </div>

                  {allQueueFindings.length > 0 ? (
                    <div className="cg-blocker-list">
                      {allQueueFindings.map((f) => {
                        const isWarn = f.severity !== 'CRITICAL';
                        return (
                          <div
                            key={f.id}
                            className={`cg-blocker-item ${f.code === 'HAZARD_DRIFT' || isWarn ? 'is-drift' : ''}`}
                          >
                            <div className="cg-blocker-title">
                              [{f.severity}] {f.title}
                            </div>
                            <div className="cg-blocker-detail">{f.detail}</div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {f.code === 'HAZARD_DRIFT' && (
                                <button
                                  type="button"
                                  className="cg-btn cg-btn-amber-soft cg-btn-sm"
                                  onClick={() =>
                                    setModal({
                                      type: 'drift',
                                      pageId: f.pageId,
                                      pageTitle: f.pageTitle,
                                      requirementKey: f.issueKey,
                                      isSyntheticDemoTarget: Boolean(
                                        f.isSyntheticDemoItem ||
                                          (demoIssueKeys.has(f.issueKey) && demoPageIds.has(String(f.pageId)))
                                      )
                                    })
                                  }
                                >
                                  <FileWarning size={12} /> Record ISO 14971 Review
                                </button>
                              )}
                              {f.code === 'UNVERIFIED_REQUIREMENT' && (
                                <button
                                  type="button"
                                  className="cg-btn cg-btn-danger-soft cg-btn-sm"
                                  onClick={() =>
                                    setModal({
                                      type: 'verify',
                                      issueKey: f.issueKey,
                                      releaseVersion: audit.releaseVersion,
                                      isSyntheticDemoTarget: Boolean(f.isSyntheticDemoItem || demoIssueKeys.has(f.issueKey))
                                    })
                                  }
                                >
                                  <ClipboardCheck size={12} /> Log Verification Evidence
                                </button>
                              )}
                              {f.code === 'OPEN_SAFETY_CAPA' && (
                                <button
                                  type="button"
                                  className="cg-btn cg-btn-danger-soft cg-btn-sm"
                                  onClick={() =>
                                    setModal({
                                      type: 'capa',
                                      issueKey: f.issueKey,
                                      isSyntheticDemoTarget: Boolean(f.isSyntheticDemoItem || demoIssueKeys.has(f.issueKey))
                                    })
                                  }
                                >
                                  <ShieldCheck size={12} /> Record CAPA Mitigation
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : canCertify ? (
                    <div
                      style={{
                        padding: 18,
                        borderRadius: 10,
                        background: '#ecfdf5',
                        border: '1px solid #a7f3d0',
                        textAlign: 'center'
                      }}
                    >
                      <ShieldCheck size={28} color="#059669" style={{ marginBottom: 6 }} />
                      <div style={{ fontWeight: 700, color: '#065f46', marginBottom: 4 }}>
                        Cleared for Human Release Sign-Off
                      </div>
                      <div style={{ fontSize: 12, color: '#047857', marginBottom: 12 }}>
                        Complete scan verified with zero blockers and zero warnings. Ready to archive a recomputable
                        SHA-256 snapshot.
                      </div>
                      <button
                        type="button"
                        className="cg-btn cg-btn-teal"
                        disabled={!canCertify || loading || busy}
                        onClick={() =>
                          setModal({
                            type: 'cert',
                            releaseVersion: audit.releaseVersion,
                            targetBuildRef: audit.targetBuildRef || targetBuildRef.trim() || '',
                            expectedSnapshotHash: audit.snapshotFingerprint
                          })
                        }
                      >
                        <Lock size={14} /> Archive SHA-256 Snapshot
                      </button>
                    </div>
                  ) : audit.counts?.totalRequirements > 0 ? (
                    <div
                      style={{
                        padding: 16,
                        borderRadius: 10,
                        background: '#fffbeb',
                        border: '1px solid #fde68a',
                        textAlign: 'center'
                      }}
                    >
                      <AlertTriangle size={24} color="#d97706" style={{ marginBottom: 6 }} />
                      <div style={{ fontWeight: 700, color: '#92400e', marginBottom: 4 }}>
                        {audit.verdictLabel}
                      </div>
                      <div style={{ fontSize: 12, color: '#b45309' }}>
                        Score ({audit.score}/100) or scan completeness does not yet meet policy threshold ≥{' '}
                        {audit.policyPassThreshold || 85}.
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12.5, color: '#6c8097', padding: 12 }}>
                      Seed the synthetic demo or tag Jira issues with <code className="cg-mono">class-c</code> and{' '}
                      <code className="cg-mono">iec-62304</code> to begin auditing.
                    </div>
                  )}
                </div>
              </section>
            )}

            <nav className="cg-tabs">
              <button
                type="button"
                className={`cg-tab ${activeTab === 'topology' ? 'active' : ''}`}
                onClick={() => setActiveTab('topology')}
              >
                <GitBranch size={15} /> Traceability Topology
              </button>
              <button
                type="button"
                className={`cg-tab ${activeTab === 'matrix' ? 'active' : ''}`}
                onClick={() => setActiveTab('matrix')}
              >
                <FileSpreadsheet size={15} /> Design Control Matrix (RTM)
              </button>
              <button
                type="button"
                className={`cg-tab ${activeTab === 'graph' ? 'active' : ''}`}
                onClick={() => setActiveTab('graph')}
              >
                <Network size={15} /> Teamwork Graph &amp; Atlassian MCP
              </button>
              <button
                type="button"
                className={`cg-tab ${activeTab === 'vault' ? 'active' : ''}`}
                onClick={() => setActiveTab('vault')}
              >
                <Lock size={15} /> SHA-256 Audit Vault ({audit?.certificates?.length || 0})
              </button>
            </nav>

            {activeTab === 'topology' && audit && (
              <div className="cg-topology-layout">
                <TraceabilityGraph
                  graph={audit.graph}
                  selectedNodeId={selectedNode?.id}
                  onSelectNode={setSelectedNode}
                />

                <aside className="cg-card cg-inspector">
                  <div className="cg-eyebrow" style={{ marginBottom: 8 }}>
                    Clinical Node Inspector
                  </div>
                  {selectedNode ? (
                    <div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
                        <span className="cg-badge cg-badge-navy">{selectedNode.key}</span>
                        <span className="cg-badge cg-badge-cobalt">{selectedNode.safetyClass}</span>
                        <span
                          className={`cg-badge ${
                            selectedNode.status === 'blocked'
                              ? 'cg-badge-blocked'
                              : selectedNode.status === 'drifted'
                                ? 'cg-badge-drifted'
                                : 'cg-badge-cleared'
                          }`}
                        >
                          {selectedNode.status.toUpperCase()}
                        </span>
                        {(selectedNode.meta?.issueKey || selectedNode.meta?.pageId) && (
                          <button
                            type="button"
                            className="cg-btn cg-btn-outline cg-btn-sm"
                            title="Copy exact Jira key or Confluence page ID"
                            onClick={() =>
                              copyText(
                                `node-${selectedNode.id}`,
                                selectedNode.meta?.issueKey || selectedNode.meta?.pageId
                              )
                            }
                          >
                            {copiedId === `node-${selectedNode.id}` ? <Check size={11} /> : <Copy size={11} />}
                          </button>
                        )}
                      </div>

                      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>{selectedNode.title}</div>

                      {selectedNode.meta?.excerpt && (
                        <p style={{ fontSize: 12, color: '#43576f', margin: '0 0 10px' }}>
                          {selectedNode.meta.excerpt}…
                        </p>
                      )}

                      {selectedNode.meta?.owners && (
                        <div
                          style={{
                            fontSize: 12,
                            background: '#f0f9ff',
                            border: '1px solid #bae6fd',
                            borderRadius: 8,
                            padding: 9,
                            marginBottom: 10
                          }}
                        >
                          <div style={{ fontWeight: 700, color: '#0369a1', marginBottom: 3 }}>
                            Teamwork Graph Provenance (Page {selectedNode.meta.pageId})
                          </div>
                          <div>
                            Owners:{' '}
                            {selectedNode.meta.owners.length
                              ? selectedNode.meta.owners.map((o) => o.name || o.id).join(', ')
                              : 'Unknown / not yet indexed'}
                          </div>
                          <div>
                            Contributors:{' '}
                            {selectedNode.meta.contributors?.length
                              ? selectedNode.meta.contributors.map((c) => c.name || c.id).join(', ')
                              : 'Unknown / not yet indexed'}
                          </div>
                        </div>
                      )}

                      {selectedNode.meta?.issuesFound?.length > 0 && (
                        <div style={{ marginBottom: 10 }}>
                          <div className="cg-eyebrow" style={{ marginBottom: 5 }}>
                            Active Findings
                          </div>
                          {selectedNode.meta.issuesFound.map((f) => (
                            <div
                              key={f.id}
                              style={{
                                fontSize: 12,
                                padding: 8,
                                borderRadius: 7,
                                background: f.severity === 'CRITICAL' ? '#fef2f2' : '#fffbeb',
                                border: `1px solid ${f.severity === 'CRITICAL' ? '#fecaca' : '#fde68a'}`,
                                marginBottom: 6
                              }}
                            >
                              <strong>{f.code}</strong>: {f.detail}
                            </div>
                          ))}
                        </div>
                      )}

                      {selectedNode.meta?.kvsVerifications?.length > 0 && (
                        <div style={{ marginBottom: 10 }}>
                          <div className="cg-eyebrow" style={{ marginBottom: 5 }}>
                            Verification Ledger History (Newest First)
                          </div>
                          {selectedNode.meta.kvsVerifications.slice(0, 4).map((rec, i) => {
                            const isPass = String(rec.outcome).toUpperCase() === 'PASSED';
                            return (
                              <div
                                key={i}
                                style={{
                                  fontSize: 11.5,
                                  padding: 8,
                                  borderRadius: 7,
                                  background: isPass ? '#ecfdf5' : '#fef2f2',
                                  border: `1px solid ${isPass ? '#a7f3d0' : '#fecaca'}`,
                                  marginBottom: 6
                                }}
                              >
                                <div
                                  className="cg-mono"
                                  style={{ fontWeight: 700, color: isPass ? '#047857' : '#b91c1c' }}
                                >
                                  {i === 0 ? '[LATEST] ' : ''}
                                  {rec.protocolId} · {rec.outcome}
                                </div>
                                <div>Build: {rec.buildRef || 'unspecified'}</div>
                                {rec.evidenceRef && <div className="cg-mono" style={{ fontSize: 10.5 }}>Ref: {rec.evidenceRef}</div>}
                                <div style={{ color: '#43576f' }}>{rec.notes}</div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 12 }}>
                        {selectedNode.kind === 'VERIFICATION' && (
                          <button
                            type="button"
                            className="cg-btn cg-btn-teal"
                            onClick={() =>
                              setModal({
                                type: 'verify',
                                issueKey: selectedNode.meta.issueKey,
                                releaseVersion: audit.releaseVersion,
                                isSyntheticDemoTarget: Boolean(
                                  selectedNode.meta?.isSyntheticDemoItem || demoIssueKeys.has(selectedNode.meta.issueKey)
                                )
                              })
                            }
                          >
                            <ClipboardCheck size={14} /> Log Verification Evidence
                          </button>
                        )}
                        {selectedNode.kind === 'CAPA' && selectedNode.status === 'blocked' && (
                          <button
                            type="button"
                            className="cg-btn cg-btn-teal"
                            onClick={() =>
                              setModal({
                                type: 'capa',
                                issueKey: selectedNode.meta.issueKey,
                                isSyntheticDemoTarget: Boolean(
                                  selectedNode.meta?.isSyntheticDemoItem || demoIssueKeys.has(selectedNode.meta.issueKey)
                                )
                              })
                            }
                          >
                            <ShieldCheck size={14} /> Record CAPA Mitigation
                          </button>
                        )}
                        {selectedNode.meta?.driftedDocs?.length > 0 && (
                          <button
                            type="button"
                            className="cg-btn cg-btn-amber-soft"
                            onClick={() =>
                              setModal({
                                type: 'drift',
                                pageId: selectedNode.meta.driftedDocs[0].pageId,
                                pageTitle: selectedNode.meta.driftedDocs[0].pageTitle,
                                requirementKey: selectedNode.meta.issueKey,
                                isSyntheticDemoTarget: Boolean(
                                  demoIssueKeys.has(selectedNode.meta.issueKey) &&
                                    demoPageIds.has(String(selectedNode.meta.driftedDocs[0].pageId))
                                )
                              })
                            }
                          >
                            <FileWarning size={14} /> Record ISO 14971 Review
                          </button>
                        )}
                        {selectedNode.webUrl && (
                          <button
                            type="button"
                            className="cg-btn cg-btn-outline"
                            onClick={() => router.open(selectedNode.webUrl)}
                          >
                            <ExternalLink size={14} /> Open Source Record in Atlassian
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12.5, color: '#6c8097' }}>
                      Select any node in the clinical topology to view its live design control provenance.
                    </div>
                  )}
                </aside>
              </div>
            )}

            {activeTab === 'matrix' && audit && (
              <div className="cg-card">
                <div className="cg-card-header">
                  <div>
                    <div className="cg-eyebrow">FDA QMSR / ISO 13485 Design Control Traceability Matrix</div>
                    <div style={{ fontSize: 12, color: '#6c8097' }}>
                      Real-time Requirement ↔ ISO 14971 Hazard ↔ Latest Verification Outcome
                    </div>
                  </div>
                  {exportButtons}
                </div>

                <div className="cg-table-wrap">
                  <table className="cg-table">
                    <thead>
                      <tr>
                        <th>Requirement</th>
                        <th>Safety Class</th>
                        <th>ISO 14971 Hazard Control</th>
                        <th>Drift Check</th>
                        <th>Latest Verification</th>
                        <th>Gate State</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(audit.requirements || []).map((r) => (
                        <tr key={r.key}>
                          <td>
                            <div className="cg-mono" style={{ fontWeight: 700 }}>
                              {r.key}
                            </div>
                            <div>{r.summary}</div>
                          </td>
                          <td>
                            <span
                              className={`cg-badge ${
                                r.safetyClass === 'Class-C'
                                  ? 'cg-badge-navy'
                                  : r.safetyClass === 'Unclassified'
                                    ? 'cg-badge-drifted'
                                    : 'cg-badge-cobalt'
                              }`}
                            >
                              {r.safetyClass}
                            </span>
                          </td>
                          <td>
                            {r.hazardDocs?.length ? (
                              r.hazardDocs.map((d) => (
                                <div key={d.id} style={{ fontSize: 12 }}>
                                  {d.title} <span className="cg-mono">(v{d.versionNumber})</span>
                                </div>
                              ))
                            ) : (
                              <span className="cg-badge cg-badge-blocked">MISSING</span>
                            )}
                          </td>
                          <td>
                            {r.driftedDocs?.length ? (
                              <span className="cg-badge cg-badge-drifted">DRIFT ({r.driftedDocs[0].driftHours}h)</span>
                            ) : (
                              <span className="cg-badge cg-badge-cleared">SYNCED</span>
                            )}
                          </td>
                          <td>
                            {r.isVerified ? (
                              <span className="cg-badge cg-badge-cleared">PASSED</span>
                            ) : (
                              <span className="cg-badge cg-badge-blocked">
                                {r.latestVerificationSnapshots?.[0]?.outcome || 'UNVERIFIED'}
                              </span>
                            )}
                          </td>
                          <td>
                            <span
                              className={`cg-badge ${
                                r.complianceState === 'COMPLIANT'
                                  ? 'cg-badge-cleared'
                                  : r.complianceState === 'DRIFTED'
                                    ? 'cg-badge-drifted'
                                    : 'cg-badge-blocked'
                              }`}
                            >
                              {r.complianceState}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'graph' && audit && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))', gap: 16 }}>
                <div className="cg-card">
                  <div className="cg-card-header">
                    <div>
                      <div className="cg-eyebrow">Live Atlassian Teamwork Graph Queries</div>
                      <div style={{ fontSize: 12, color: '#6c8097' }}>
                        Executed via <code className="cg-mono">asUser().requestTeamworkGraph()</code> · Heartbeat:{' '}
                        <strong>{audit.teamworkGraph?.heartbeatOk ? 'OK' : 'DOWN'}</strong> · Signals:{' '}
                        <strong>{audit.teamworkGraph?.summary?.totalGraphSignals ?? 0}</strong> · Sampled:{' '}
                        <strong>
                          {audit.teamworkGraphMetrics?.docsSampledInGraph ?? 0}/
                          {audit.teamworkGraphMetrics?.docsEvaluated ?? 0} docs
                        </strong>{' '}
                        · Graph Owners Score:{' '}
                        <strong>
                          {audit.teamworkGraphMetrics?.graphOwnershipPoints ?? 0}/
                          {audit.teamworkGraphMetrics?.maxGraphOwnershipPoints ?? 6}
                        </strong>{' '}
                        ({audit.teamworkGraphMetrics?.docsWithVerifiedOwners ?? 0} verified · Scope:{' '}
                        {audit.scanCoverage?.confluenceScopeMode === 'BOUND_SPACE'
                          ? 'Bound Space'
                          : 'Linked Pages Only'}
                        )
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <span className={`cg-badge ${audit.teamworkGraph?.connected ? 'cg-badge-cleared' : 'cg-badge-blocked'}`}>
                        {audit.teamworkGraph?.summary?.queriesSucceeded ?? 0}/{audit.teamworkGraph?.summary?.queriesExecuted ?? 0} OK
                      </span>
                      {(audit.teamworkGraph?.summary?.forbiddenCount ?? 0) > 0 && (
                        <span className="cg-badge cg-badge-blocked">
                          {audit.teamworkGraph.summary.forbiddenCount} DENIED
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="cg-table-wrap">
                    <table className="cg-table">
                      <thead>
                        <tr>
                          <th>Curated Graph Operation</th>
                          <th>Target Node</th>
                          <th>Status</th>
                          <th>Latency</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(audit.teamworkGraph?.telemetry || []).map((t, idx) => {
                          const badge = twgStatusBadge(t);
                          return (
                            <tr key={idx}>
                              <td className="cg-mono" style={{ fontSize: 11, fontWeight: 600, wordBreak: 'break-word' }}>
                                {t.operationName}
                                {!t.ok && t.error && (
                                  <div style={{ fontSize: 10, fontWeight: 400, color: '#991b1b', marginTop: 2 }}>
                                    {t.error.slice(0, 100)}
                                  </div>
                                )}
                              </td>
                              <td style={{ fontSize: 11, color: '#43576f', wordBreak: 'break-word' }}>{t.target}</td>
                              <td>
                                <span className={`cg-badge ${badge.cls}`}>{badge.label}</span>
                              </td>
                              <td className="cg-mono" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                                {t.latencyMs}ms
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="cg-card">
                  <div className="cg-card-header">
                    <div>
                      <div className="cg-eyebrow">Atlassian MCP (rovo:mcp) · IDE Coding Guardrails</div>
                      <div style={{ fontSize: 12, color: '#6c8097' }}>
                        Exposed under tag <code className="cg-mono">clingate</code> (enable app in Connected Apps for external IDEs)
                      </div>
                    </div>
                    <span className="cg-badge cg-badge-navy">
                      <Cpu size={12} /> 5 MCP TOOLS
                    </span>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: '#f0f9ff',
                      border: '1px solid #bae6fd',
                      marginBottom: 12,
                      fontSize: 11
                    }}
                  >
                    <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <div style={{ fontWeight: 700, color: '#0369a1' }}>Forge MCP Endpoint</div>
                      <code className="cg-mono" style={{ color: '#0c1b2e', wordBreak: 'break-all' }}>
                        {FORGE_MCP_ENDPOINT}
                      </code>
                    </div>
                    <button
                      type="button"
                      className="cg-btn cg-btn-outline cg-btn-sm"
                      onClick={() => copyText('mcp-url', FORGE_MCP_ENDPOINT)}
                    >
                      {copiedId === 'mcp-url' ? <Check size={12} /> : <Copy size={12} />} Copy URL
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
                    {MCP_TOOLS_CATALOG.map((tool) => (
                      <div
                        key={tool.name}
                        style={{
                          padding: '9px 11px',
                          borderRadius: 8,
                          border: '1px solid #d7e1ec',
                          background: '#f8fafd'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                          <span className="cg-mono" style={{ fontWeight: 700, fontSize: 12, color: '#081426' }}>
                            clingate:{tool.name}
                          </span>
                          <span className="cg-badge cg-badge-cobalt">{tool.verb}</span>
                        </div>
                        <div style={{ fontSize: 12, color: '#43576f' }}>{tool.purpose}</div>
                      </div>
                    ))}
                  </div>

                  <div
                    style={{
                      background: '#081426',
                      color: '#e2e8f0',
                      borderRadius: 9,
                      padding: 12,
                      fontSize: 11.5
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span className="cg-mono" style={{ color: '#5eead4', fontWeight: 600 }}>
                        IDE Prompt Example (Atlassian MCP)
                      </span>
                      <button
                        type="button"
                        className="cg-btn cg-btn-ghost-dark cg-btn-sm"
                        onClick={() => copyText('mcp-prompt', featuredMcpPrompt)}
                      >
                        {copiedId === 'mcp-prompt' ? <Check size={12} /> : <Copy size={12} />} Copy
                      </button>
                    </div>
                    <div className="cg-mono" style={{ lineHeight: 1.55, color: '#cbd5e1' }}>
                      &quot;{featuredMcpPrompt}&quot;
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'vault' && audit && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="cg-vault-exports">
                  <div className="cg-eyebrow">Current audit</div>
                  {exportButtons}
                </div>
                {audit.certificates?.length > 0 ? (
                  audit.certificates.map((cert) => {
                    const check = verifiedCerts[cert.sha256];
                    const isExpanded = expandedCertHash === cert.sha256;
                    return (
                      <div key={cert.sha256} className="cg-cert-card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                          <div>
                            <div className="cg-eyebrow" style={{ color: '#5eead4' }}>
                              IEC 62304 / FDA QMSR Human Release Readiness Snapshot
                            </div>
                            <h3 style={{ margin: '4px 0 4px', fontSize: 18 }}>
                              {cert.releaseVersion}
                              {cert.targetBuildRef ? ` · Build ${cert.targetBuildRef}` : ''} · Score {cert.score}/100
                            </h3>
                            <div style={{ fontSize: 12, color: '#9bb3cc' }}>
                              Recorded by <strong>{cert.issuedBy}</strong> on {new Date(cert.issuedAt).toUTCString()}
                            </div>
                          </div>

                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="cg-btn cg-btn-ghost-dark cg-btn-sm"
                              onClick={() => handleVerifyCert(cert.sha256)}
                            >
                              <CheckCircle2 size={12} color="#5eead4" /> Recompute &amp; Verify SHA-256
                            </button>
                            <button
                              type="button"
                              className="cg-btn cg-btn-ghost-dark cg-btn-sm"
                              onClick={() => copyText(cert.sha256, cert.sha256)}
                            >
                              {copiedId === cert.sha256 ? <Check size={12} /> : <Copy size={12} />} Copy Hash
                            </button>
                            {cert.evidenceSnapshot && (
                              <button
                                type="button"
                                className="cg-btn cg-btn-ghost-dark cg-btn-sm"
                                onClick={() => setExpandedCertHash(isExpanded ? '' : cert.sha256)}
                              >
                                {isExpanded ? 'Hide Evidence JSON' : 'Inspect Evidence Snapshot'}
                              </button>
                            )}
                            {cert.confluenceUrl && (
                              <button
                                type="button"
                                className="cg-btn cg-btn-teal cg-btn-sm"
                                onClick={() => router.open(cert.confluenceUrl)}
                              >
                                <ExternalLink size={12} /> Open Confluence Snapshot
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="cg-cert-hash">
                          <div>SNAPSHOT SHA-256: {cert.sha256}</div>
                          {cert.snapshotFingerprint && (
                            <div style={{ marginTop: 3, color: '#9bb3cc' }}>
                              EVIDENCE SHA-256: {cert.snapshotFingerprint}
                            </div>
                          )}
                        </div>

                        {check && (
                          <div
                            style={{
                              padding: '8px 10px',
                              borderRadius: 7,
                              marginBottom: 10,
                              fontSize: 12,
                              background:
                                check.valid && check.verificationStatus === 'VERIFIED'
                                  ? 'rgba(5, 150, 105, 0.2)'
                                  : check.verificationStatus === 'LEGACY_UNVERIFIABLE'
                                    ? 'rgba(217, 119, 6, 0.24)'
                                    : 'rgba(220, 38, 38, 0.25)',
                              border: `1px solid ${
                                check.valid && check.verificationStatus === 'VERIFIED'
                                  ? '#10b981'
                                  : check.verificationStatus === 'LEGACY_UNVERIFIABLE'
                                    ? '#f59e0b'
                                    : '#f87171'
                              }`,
                              color:
                                check.valid && check.verificationStatus === 'VERIFIED'
                                  ? '#a7f3d0'
                                  : check.verificationStatus === 'LEGACY_UNVERIFIABLE'
                                    ? '#fde68a'
                                    : '#fecaca'
                            }}
                          >
                            <div style={{ fontWeight: 700, marginBottom: 4 }}>
                              {check.valid && check.verificationStatus === 'VERIFIED'
                                ? '✓ INDEPENDENT SHA-256 RECOMPUTATION VERIFIED'
                                : check.verificationStatus === 'LEGACY_UNVERIFIABLE'
                                  ? '⚠ LEGACY SNAPSHOT FORMAT — MISSING RAW EVIDENCE (NOT VERIFIABLE)'
                                  : `✕ VERIFICATION FAILED (${check.verificationStatus || 'ERROR'})`}
                            </div>
                            <div style={{ fontSize: 11.5, marginBottom: 4 }}>{check.reason}</div>
                            <div className="cg-mono" style={{ fontSize: 10.5, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                              <span>Payload Hash: {check.certHashMatches ? 'MATCH' : 'MISMATCH/MISSING'}</span>
                              <span>Raw Evidence: {check.hasEvidenceSnapshot ? 'PRESENT' : 'MISSING'}</span>
                              <span>
                                Evidence Fingerprint:{' '}
                                {check.snapshotHashMatches ? 'MATCH' : check.hasEvidenceSnapshot ? 'MISMATCH' : 'UNVERIFIABLE'}
                              </span>
                            </div>
                          </div>
                        )}

                        {isExpanded && cert.evidenceSnapshot && (
                          <pre
                            className="cg-mono"
                            style={{
                              background: 'rgba(0, 0, 0, 0.42)',
                              border: '1px solid rgba(148, 163, 184, 0.28)',
                              borderRadius: 8,
                              padding: 10,
                              fontSize: 11,
                              color: '#e2e8f0',
                              overflowX: 'auto',
                              maxHeight: 260,
                              margin: '0 0 10px'
                            }}
                          >
                            {JSON.stringify(cert.evidenceSnapshot, null, 2)}
                          </pre>
                        )}

                        <div style={{ display: 'flex', gap: 18, fontSize: 12, color: '#cbd5e1', flexWrap: 'wrap' }}>
                          <span>Requirements Traced: <strong>{cert.requirementCount}</strong></span>
                          <span>Class-C Controls: <strong>{cert.classCCount}</strong></span>
                          <span>Design Docs Verified: <strong>{cert.docCount}</strong></span>
                          <span>Reference: <strong>{cert.standard}</strong></span>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="cg-card" style={{ padding: 36, textAlign: 'center', color: '#6c8097' }}>
                    <Lock size={28} style={{ marginBottom: 8, color: '#94a3b8' }} />
                    <div style={{ fontWeight: 700, color: '#0c1b2e', marginBottom: 4 }}>No Release Snapshots Archived Yet</div>
                    <div style={{ fontSize: 12.5 }}>
                      Achieve complete scan coverage with zero blockers and zero warnings to archive an independently
                      verifiable SHA-256 snapshot for human release sign-off.
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      <RemediationModal
        modal={modal}
        busy={busy}
        isSyntheticDemoTarget={Boolean(modal?.isSyntheticDemoTarget)}
        onClose={() => setModal(null)}
        onSubmit={handleModalSubmit}
      />
    </div>
  );
}

export default function App() {
  const [ctx, setCtx] = useState(null);
  const [projects, setProjects] = useState([]);
  const [spaces, setSpaces] = useState([]);
  const [bootError, setBootError] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [viewCtx, bootstrap] = await Promise.all([
          view.getContext(),
          invoke('getBootstrapContext')
        ]);
        if (!mounted) return;
        setCtx({
          moduleKey: viewCtx?.moduleKey || bootstrap?.moduleKey || 'clingate-cockpit',
          projectKey: viewCtx?.extension?.project?.key || bootstrap?.projectKey || '',
          issueKey: viewCtx?.extension?.issue?.key || bootstrap?.issueKey || '',
          contentId: viewCtx?.extension?.content?.id || bootstrap?.contentId || ''
        });
        setProjects(bootstrap?.projects || []);
        setSpaces(bootstrap?.spaces || []);
      } catch (err) {
        if (!mounted) return;
        setBootError(err?.message || 'Unable to connect to Atlassian Forge bridge.');
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  if (bootError) {
    return (
      <div className="cg-compact-shell">
        <div className="cg-toast cg-toast-error">ClinGate Initialization Error: {bootError}</div>
      </div>
    );
  }

  if (!ctx) {
    return (
      <div className="cg-compact-shell" style={{ padding: 32, textAlign: 'center', color: '#43576f' }}>
        <RefreshCw size={20} className="cg-spin" style={{ marginBottom: 8, color: '#00c49a' }} />
        <div>Initializing ClinGate IEC 62304 Runtime…</div>
      </div>
    );
  }

  if (ctx.moduleKey === 'clingate-issue-guardrail' && ctx.issueKey) {
    return <IssueGuardrailView issueKey={ctx.issueKey} />;
  }

  if (ctx.moduleKey === 'clingate-confluence-radar' && ctx.contentId) {
    return <ConfluenceRadarView contentId={ctx.contentId} />;
  }

  return <CockpitView initialProjectKey={ctx.projectKey} projects={projects} spaces={spaces} />;
}
