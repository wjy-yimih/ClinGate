import React, { useEffect, useState, useCallback } from 'react';
import { invoke, view, router } from '@forge/bridge';
import {
  Activity,
  ShieldCheck,
  ShieldAlert,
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
  Cpu
} from 'lucide-react';
import ConfidenceGauge from './components/ConfidenceGauge.jsx';
import TraceabilityGraph from './components/TraceabilityGraph.jsx';
import RemediationModal from './components/RemediationModal.jsx';
import IssueGuardrailView from './components/IssueGuardrailView.jsx';
import ConfluenceRadarView from './components/ConfluenceRadarView.jsx';

const MCP_TOOLS_CATALOG = [
  {
    name: 'inspect-issue-guardrails',
    verb: 'GET',
    purpose: 'Fetch IEC 62304 safety class, linked ISO 14971 hazards, drift warnings, and coding guardrails before modifying code.'
  },
  {
    name: 'audit-release-gate',
    verb: 'GET',
    purpose: 'Compute deterministic 100-pt Ship Confidence Score, Teamwork Graph ownership signals, and Class-C blockers.'
  },
  {
    name: 'remediate-hazard-drift',
    verb: 'UPDATE',
    purpose: 'Append ISO 14971 Design Change Impact Review table directly to drifted Confluence Hazard Analysis page.'
  },
  {
    name: 'record-verification-evidence',
    verb: 'CREATE',
    purpose: 'Log objective HIL/bench protocol verification results to Jira & Forge KVS and transition verification ticket to Done.'
  },
  {
    name: 'issue-release-certificate',
    verb: 'CREATE',
    purpose: 'Mint deterministic SHA-256 Clinical Release Certificate in Forge KVS and publish Design History File to Confluence.'
  }
];

function buildRtmMarkdown(audit) {
  const lines = [
    `# ClinGate IEC 62304 Traceability Audit Report — ${audit.releaseVersion}`,
    '',
    `- **Project:** ${audit.projectName} (${audit.projectKey})`,
    `- **Standard:** ${audit.standard}`,
    `- **Evaluated At (UTC):** ${audit.evaluatedAt}`,
    `- **Ship Confidence Score:** ${audit.score}/100 (${audit.verdictLabel})`,
    `- **Audit Snapshot Fingerprint (SHA-256):** \`${audit.snapshotFingerprint}\``,
    `- **Privacy Notice:** ${audit.phiNotice}`,
    '',
    '## Requirement Traceability Matrix (RTM)',
    '',
    '| Requirement | Safety Class | Linked ISO 14971 Hazard Doc | Drift Status | Verification | Gate Status |',
    '| --- | --- | --- | --- | --- | --- |'
  ];

  for (const r of audit.requirements || []) {
    const docs = r.hazardDocs?.map((d) => `${d.title} (v${d.versionNumber})`).join('; ') || 'MISSING';
    const drift = r.driftedDocs?.length ? `DRIFT (${r.driftedDocs[0].driftHours}h)` : 'SYNCHRONIZED';
    const ver = r.isVerified ? 'PASSED' : 'UNVERIFIED';
    lines.push(`| ${r.key}: ${r.summary} | ${r.safetyClass} | ${docs} | ${drift} | ${ver} | ${r.complianceState} |`);
  }

  return lines.join('\n');
}

function CockpitView({ initialProjectKey, projects = [] }) {
  const [projectKey, setProjectKey] = useState(initialProjectKey || projects[0]?.key || '');
  const [scopeMode, setScopeMode] = useState('clinical');
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState('topology');
  const [selectedNode, setSelectedNode] = useState(null);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState(null);
  const [copiedId, setCopiedId] = useState('');

  const showToast = (kind, message) => {
    setToast({ kind, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 6500);
  };

  const loadAudit = useCallback(
    async (targetKey, targetScope) => {
      const key = targetKey || projectKey;
      const mode = targetScope || scopeMode;
      setLoading(true);
      try {
        const res = await invoke('getProjectAudit', { projectKey: key, scopeMode: mode });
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
        showToast('error', err?.message || 'Failed to execute live IEC 62304 compliance audit.');
      } finally {
        setLoading(false);
      }
    },
    [projectKey, scopeMode]
  );

  useEffect(() => {
    loadAudit(projectKey, scopeMode);
  }, [projectKey, scopeMode, loadAudit]);

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      await invoke('seedDemoScenario', { projectKey });
      setScopeMode('clinical');
      showToast(
        'success',
        'CardioPulse v2.4 clinical scenario seeded (3 Confluence docs + 7 Jira issues + 3 intentional Class-C blockers).'
      );
      await loadAudit(projectKey, 'clinical');
    } catch (err) {
      showToast('error', err?.message || 'Failed to seed CardioPulse demo scenario.');
    } finally {
      setSeeding(false);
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
          rationale: action.rationale
        });
        showToast(
          'success',
          `ISO 14971 review appended to Confluence (v${res.newVersion}) — Hazard Drift cleared for ${action.requirementKey}.`
        );
      } else if (action.type === 'verify') {
        await invoke('recordVerificationEvidence', {
          projectKey,
          issueKey: action.issueKey,
          protocolId: action.protocolId,
          outcome: action.outcome,
          buildRef: action.buildRef,
          notes: action.notes
        });
        showToast('success', `Verification evidence (${action.protocolId} · ${action.outcome}) logged to ${action.issueKey}.`);
      } else if (action.type === 'capa') {
        await invoke('mitigateCapa', {
          projectKey,
          issueKey: action.issueKey,
          mitigationSummary: action.mitigationSummary
        });
        showToast('success', `Safety CAPA ${action.issueKey} mitigated & closed under FDA 21 CFR 820.100.`);
      } else if (action.type === 'cert') {
        const res = await invoke('issueReleaseCertificate', {
          projectKey,
          releaseVersion: action.releaseVersion,
          publishToConfluence: action.publishToConfluence
        });
        if (!res?.success) {
          showToast('error', res?.message || 'Release gate not yet cleared.');
        } else {
          showToast(
            'success',
            `SHA-256 Certificate ${res.certificate.sha256.slice(0, 12).toUpperCase()} minted and archived!`
          );
          setActiveTab('vault');
        }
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

  const downloadReport = () => {
    if (!audit) return;
    const md = buildRtmMarkdown(audit);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ClinGate-IEC62304-${audit.projectKey}-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const canCertify = audit?.verdict === 'CLEARED_TO_SHIP';
  const featuredMcpIssueKey =
    audit?.requirements?.find((r) => r.driftedDocs?.length)?.key ||
    audit?.requirements?.find((r) => r.safetyClass === 'Class-C')?.key ||
    audit?.requirements?.[0]?.key ||
    'REQ-102';

  return (
    <div className="cg-shell">
      {/* Precision Surgical Navy Command Header */}
      <header className="cg-header">
        <div className="cg-header-inner">
          <div className="cg-brand">
            <div className="cg-brand-icon">
              <Activity size={21} color="#00d2a8" strokeWidth={2.4} />
            </div>
            <div>
              <h1 className="cg-brand-title">
                ClinGate
                <span className="cg-pill-zero-phi">IEC 62304 · ISO 14971 · ZERO PHI</span>
              </h1>
              <p className="cg-brand-sub">
                <span>Build with clinical context. Ship with audit-grade confidence.</span>
                {audit?.releaseVersion && (
                  <span className="cg-mono" style={{ color: '#5eead4' }}>
                    · Target: {audit.releaseVersion}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="cg-header-actions">
            {projects.length > 0 && (
              <select
                className="cg-select"
                value={projectKey}
                onChange={(e) => setProjectKey(e.target.value)}
                aria-label="Select Jira Project"
              >
                {projects.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.key} — {p.name}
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
              Scope: {scopeMode === 'clinical' ? `Clinical (${audit?.counts?.scopedIssues ?? 0})` : `All Issues (${audit?.counts?.totalProjectIssues ?? 0})`}
            </button>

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
                canCertify
                  ? 'All IEC 62304 checks passed — mint SHA-256 Release Certificate'
                  : 'Resolve all Class-C blockers and reach >= 85 score to certify release'
              }
              onClick={() => setModal({ type: 'cert', releaseVersion: audit?.releaseVersion })}
            >
              <Lock size={14} />
              Sign &amp; Certify Release
            </button>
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
            {/* Empty State Onboarding Banner if no clinical requirements yet */}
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
                      Quickstart for Judges &amp; Clinical QA Teams
                    </div>
                    <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>
                      No IEC 62304 requirements detected in project {audit.projectKey} yet
                    </h2>
                    <p style={{ margin: 0, fontSize: 13, color: '#cbd5e1', maxWidth: 680 }}>
                      Click <strong>Seed CardioPulse v2.4 Demo</strong> to automatically create 3 realistic Confluence
                      Design Control documents (ISO 14971 Hazard Analysis, Verification Protocol, Release SOP) and 7 linked
                      Jira requirements/verifications/CAPAs with 3 intentional Class-C blockers so you can experience the
                      complete red-to-green audit workflow in 30 seconds.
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
                    {seeding ? 'Generating Live Clinical Data…' : 'Seed CardioPulse v2.4 Demo'}
                  </button>
                </div>
              </div>
            )}

            {/* Hero 3-Column Precision Telemetry Band */}
            {audit && (
              <section className="cg-hero-grid">
                {/* 1. Radial Gauge */}
                <div className="cg-card">
                  <ConfidenceGauge
                    score={audit.score}
                    verdict={audit.verdict}
                    verdictLabel={audit.verdictLabel}
                    counts={audit.counts}
                  />
                </div>

                {/* 2. Deterministic 5-Pillar Formula */}
                <div className="cg-card">
                  <div className="cg-card-header">
                    <div>
                      <div className="cg-eyebrow">Deterministic 5-Pillar Regulatory Formula</div>
                      <div style={{ fontSize: 12, color: '#6c8097' }}>
                        Explainable rule engine · Zero black-box LLM guessing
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

                {/* 3. Active Critical Blockers & Instant Remediation */}
                <div className="cg-card">
                  <div className="cg-card-header">
                    <div className="cg-eyebrow">Release Gate Action Queue</div>
                    <span className={`cg-badge ${audit.blockers?.length ? 'cg-badge-blocked' : 'cg-badge-cleared'}`}>
                      {audit.blockers?.length ? `${audit.blockers.length} CRITICAL BLOCKS` : '0 BLOCKERS'}
                    </span>
                  </div>

                  {audit.blockers?.length > 0 ? (
                    <div className="cg-blocker-list">
                      {audit.blockers.map((b) => (
                        <div key={b.id} className={`cg-blocker-item ${b.code === 'HAZARD_DRIFT' ? 'is-drift' : ''}`}>
                          <div className="cg-blocker-title">{b.title}</div>
                          <div className="cg-blocker-detail">{b.detail}</div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {b.code === 'HAZARD_DRIFT' && (
                              <button
                                type="button"
                                className="cg-btn cg-btn-amber-soft cg-btn-sm"
                                onClick={() =>
                                  setModal({
                                    type: 'drift',
                                    pageId: b.pageId,
                                    pageTitle: b.pageTitle,
                                    requirementKey: b.issueKey
                                  })
                                }
                              >
                                <FileWarning size={12} /> Re-Baseline in Confluence
                              </button>
                            )}
                            {b.code === 'UNVERIFIED_REQUIREMENT' && (
                              <button
                                type="button"
                                className="cg-btn cg-btn-danger-soft cg-btn-sm"
                                onClick={() => setModal({ type: 'verify', issueKey: b.issueKey })}
                              >
                                <ClipboardCheck size={12} /> Log Verification Evidence
                              </button>
                            )}
                            {b.code === 'OPEN_SAFETY_CAPA' && (
                              <button
                                type="button"
                                className="cg-btn cg-btn-danger-soft cg-btn-sm"
                                onClick={() => setModal({ type: 'capa', issueKey: b.issueKey })}
                              >
                                <ShieldCheck size={12} /> Record CAPA Mitigation
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : audit.counts?.totalRequirements > 0 ? (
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
                        All IEC 62304 &amp; ISO 14971 Controls Cleared!
                      </div>
                      <div style={{ fontSize: 12, color: '#047857', marginBottom: 12 }}>
                        Zero Class-C blockers remain. Ready to mint an immutable SHA-256 Design History File certificate.
                      </div>
                      <button
                        type="button"
                        className="cg-btn cg-btn-teal"
                        onClick={() => setModal({ type: 'cert', releaseVersion: audit.releaseVersion })}
                      >
                        <Lock size={14} /> Issue SHA-256 Certificate
                      </button>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12.5, color: '#6c8097', padding: 12 }}>
                      Seed a clinical demo scenario or tag Jira issues with <code className="cg-mono">class-c</code> and{' '}
                      <code className="cg-mono">iec-62304</code> to begin auditing.
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Navigation Tabs */}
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

            {/* TAB 1: Interactive Traceability Topology + Node Inspector */}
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
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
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
                            Teamwork Graph Provenance
                          </div>
                          <div>
                            Owners:{' '}
                            {selectedNode.meta.owners.length
                              ? selectedNode.meta.owners.map((o) => o.name || o.id).join(', ')
                              : 'Site owner indexed'}
                          </div>
                          <div>
                            Contributors:{' '}
                            {selectedNode.meta.contributors?.length
                              ? selectedNode.meta.contributors.map((c) => c.name || c.id).join(', ')
                              : 'Verified'}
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
                                background: '#fef2f2',
                                border: '1px solid #fecaca',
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
                            Verification Ledger Proof
                          </div>
                          {selectedNode.meta.kvsVerifications.map((rec, i) => (
                            <div
                              key={i}
                              style={{
                                fontSize: 11.5,
                                padding: 8,
                                borderRadius: 7,
                                background: '#ecfdf5',
                                border: '1px solid #a7f3d0',
                                marginBottom: 6
                              }}
                            >
                              <div className="cg-mono" style={{ fontWeight: 700, color: '#047857' }}>
                                {rec.protocolId} · {rec.outcome}
                              </div>
                              <div>Build: {rec.buildRef}</div>
                              <div style={{ color: '#43576f' }}>{rec.notes}</div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 12 }}>
                        {selectedNode.kind === 'VERIFICATION' && selectedNode.status === 'blocked' && (
                          <button
                            type="button"
                            className="cg-btn cg-btn-teal"
                            onClick={() => setModal({ type: 'verify', issueKey: selectedNode.meta.issueKey })}
                          >
                            <ClipboardCheck size={14} /> Log Verification Evidence
                          </button>
                        )}
                        {selectedNode.kind === 'CAPA' && selectedNode.status === 'blocked' && (
                          <button
                            type="button"
                            className="cg-btn cg-btn-teal"
                            onClick={() => setModal({ type: 'capa', issueKey: selectedNode.meta.issueKey })}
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
                                requirementKey: selectedNode.meta.issueKey
                              })
                            }
                          >
                            <FileWarning size={14} /> Re-Baseline Hazard Doc in Confluence
                          </button>
                        )}
                        {selectedNode.webUrl && (
                          <button
                            type="button"
                            className="cg-btn cg-btn-outline"
                            onClick={() => router.open(selectedNode.webUrl)}
                          >
                            <ExternalLink size={14} /> Open in Atlassian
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

            {/* TAB 2: Requirement Traceability Matrix (RTM) */}
            {activeTab === 'matrix' && audit && (
              <div className="cg-card">
                <div className="cg-card-header">
                  <div>
                    <div className="cg-eyebrow">FDA 21 CFR 820.30 Design History File · Traceability Matrix</div>
                    <div style={{ fontSize: 12, color: '#6c8097' }}>
                      Real-time Requirement ↔ ISO 14971 Hazard ↔ Verification traceability table
                    </div>
                  </div>
                  <button type="button" className="cg-btn cg-btn-primary cg-btn-sm" onClick={downloadReport}>
                    <Download size={13} /> Export RTM (.md)
                  </button>
                </div>

                <div className="cg-table-wrap">
                  <table className="cg-table">
                    <thead>
                      <tr>
                        <th>Requirement</th>
                        <th>Safety Class</th>
                        <th>ISO 14971 Hazard Control</th>
                        <th>Drift Check</th>
                        <th>Verification</th>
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
                            <span className={`cg-badge ${r.safetyClass === 'Class-C' ? 'cg-badge-navy' : 'cg-badge-cobalt'}`}>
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
                              <span className="cg-badge cg-badge-blocked">UNVERIFIED</span>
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

            {/* TAB 3: Live Teamwork Graph Telemetry & Atlassian MCP Bridge */}
            {activeTab === 'graph' && audit && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))', gap: 16 }}>
                <div className="cg-card">
                  <div className="cg-card-header">
                    <div>
                      <div className="cg-eyebrow">Live Atlassian Teamwork Graph Queries</div>
                      <div style={{ fontSize: 12, color: '#6c8097' }}>
                        Executed via <code className="cg-mono">api.asUser().requestTeamworkGraph()</code>
                      </div>
                    </div>
                    <span className={`cg-badge ${audit.teamworkGraph?.connected ? 'cg-badge-cleared' : 'cg-badge-cobalt'}`}>
                      {audit.teamworkGraph?.summary?.queriesSucceeded ?? 0}/{audit.teamworkGraph?.summary?.queriesExecuted ?? 0} QUERIES OK
                    </span>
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
                        {(audit.teamworkGraph?.telemetry || []).map((t, idx) => (
                          <tr key={idx}>
                            <td className="cg-mono" style={{ fontSize: 11, fontWeight: 600, wordBreak: 'break-word' }}>
                              {t.operationName}
                              {!t.ok && t.error && (
                                <div style={{ fontSize: 10, fontWeight: 400, color: '#9a3412', marginTop: 2 }}>
                                  {t.error.slice(0, 90)}
                                </div>
                              )}
                            </td>
                            <td style={{ fontSize: 11, color: '#43576f', wordBreak: 'break-word' }}>{t.target}</td>
                            <td>
                              <span className={`cg-badge ${t.ok ? 'cg-badge-cleared' : 'cg-badge-drifted'}`}>
                                {t.ok ? 'LIVE' : 'INDEXING'}
                              </span>
                            </td>
                            <td className="cg-mono" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                              {t.latencyMs}ms
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="cg-card">
                  <div className="cg-card-header">
                    <div>
                      <div className="cg-eyebrow">Atlassian MCP (rovo:mcp) · IDE Coding Guardrails</div>
                      <div style={{ fontSize: 12, color: '#6c8097' }}>
                        Exposed to Rovo Studio, Cursor, Claude Code &amp; Antigravity under tag{' '}
                        <code className="cg-mono">clingate</code>
                      </div>
                    </div>
                    <span className="cg-badge cg-badge-navy">
                      <Cpu size={12} /> 5 MCP TOOLS
                    </span>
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
                        onClick={() =>
                          copyText(
                            'mcp-prompt',
                            `Before editing firmware code for ${featuredMcpIssueKey}, call ClinGate MCP tool inspect-issue-guardrails to verify IEC 62304 safety class and ISO 14971 hazard limits.`
                          )
                        }
                      >
                        {copiedId === 'mcp-prompt' ? <Check size={12} /> : <Copy size={12} />} Copy
                      </button>
                    </div>
                    <div className="cg-mono" style={{ lineHeight: 1.55, color: '#cbd5e1' }}>
                      &quot;Before editing firmware code for {featuredMcpIssueKey}, call ClinGate MCP tool
                      inspect-issue-guardrails to verify IEC 62304 Class-C safety limits and ISO 14971 hazard drift.&quot;
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: Immutable SHA-256 Audit Certificate Vault */}
            {activeTab === 'vault' && audit && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {audit.certificates?.length > 0 ? (
                  audit.certificates.map((cert) => (
                    <div key={cert.sha256} className="cg-cert-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                        <div>
                          <div className="cg-eyebrow" style={{ color: '#5eead4' }}>
                            IEC 62304 / FDA 21 CFR 820.30 Signed Release Certificate
                          </div>
                          <h3 style={{ margin: '4px 0 4px', fontSize: 18 }}>
                            {cert.releaseVersion} · Score {cert.score}/100
                          </h3>
                          <div style={{ fontSize: 12, color: '#9bb3cc' }}>
                            Signed by <strong>{cert.issuedBy}</strong> on {new Date(cert.issuedAt).toUTCString()}
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className="cg-btn cg-btn-ghost-dark cg-btn-sm"
                            onClick={() => copyText(cert.sha256, cert.sha256)}
                          >
                            {copiedId === cert.sha256 ? <Check size={12} /> : <Copy size={12} />} Copy SHA-256
                          </button>
                          {cert.confluenceUrl && (
                            <button
                              type="button"
                              className="cg-btn cg-btn-teal cg-btn-sm"
                              onClick={() => router.open(cert.confluenceUrl)}
                            >
                              <ExternalLink size={12} /> Open Confluence DHF
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="cg-cert-hash">SHA-256: {cert.sha256}</div>

                      <div style={{ display: 'flex', gap: 18, fontSize: 12, color: '#cbd5e1', flexWrap: 'wrap' }}>
                        <span>Requirements Traced: <strong>{cert.requirementCount}</strong></span>
                        <span>Class-C Controls: <strong>{cert.classCCount}</strong></span>
                        <span>Design Docs Verified: <strong>{cert.docCount}</strong></span>
                        <span>Standard: <strong>{cert.standard}</strong></span>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="cg-card" style={{ padding: 36, textAlign: 'center', color: '#6c8097' }}>
                    <Lock size={28} style={{ marginBottom: 8, color: '#94a3b8' }} />
                    <div style={{ fontWeight: 700, color: '#0c1b2e', marginBottom: 4 }}>No Release Certificates Minted Yet</div>
                    <div style={{ fontSize: 12.5 }}>
                      Clear all Class-C blockers to unlock deterministic SHA-256 Design History File certification.
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      <RemediationModal modal={modal} busy={busy} onClose={() => setModal(null)} onSubmit={handleModalSubmit} />
    </div>
  );
}

export default function App() {
  const [ctx, setCtx] = useState(null);
  const [projects, setProjects] = useState([]);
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

  return <CockpitView initialProjectKey={ctx.projectKey} projects={projects} />;
}
