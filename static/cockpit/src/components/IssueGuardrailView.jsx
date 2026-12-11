import React, { useEffect, useState, useCallback } from 'react';
import { invoke, router } from '@forge/bridge';
import {
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  FileText,
  ClipboardCheck,
  RefreshCw,
  ExternalLink
} from 'lucide-react';
import RemediationModal from './RemediationModal.jsx';

export default function IssueGuardrailView({ issueKey }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await invoke('getIssueGuardrails', { issueKey });
      setData(res);
    } catch (err) {
      setError(err?.message || 'Failed to load IEC 62304 issue guardrails.');
    } finally {
      setLoading(false);
    }
  }, [issueKey]);

  useEffect(() => {
    load();
  }, [load]);

  const handleModalSubmit = async (action) => {
    setBusy(true);
    try {
      if (action.type === 'drift') {
        await invoke('remediateHazardDrift', {
          projectKey: data.projectKey,
          pageId: action.pageId,
          requirementKey: action.requirementKey,
          rationale: action.rationale
        });
        setToast('ISO 14971 Hazard Analysis re-baselined in Confluence.');
      } else if (action.type === 'verify') {
        await invoke('recordVerificationEvidence', {
          projectKey: data.projectKey,
          issueKey: action.issueKey,
          protocolId: action.protocolId,
          outcome: action.outcome,
          buildRef: action.buildRef,
          notes: action.notes
        });
        setToast('IEC 62304 verification evidence logged to Jira & KVS.');
      } else if (action.type === 'capa') {
        await invoke('mitigateCapa', {
          projectKey: data.projectKey,
          issueKey: action.issueKey,
          mitigationSummary: action.mitigationSummary
        });
        setToast('CAPA mitigation recorded & closed.');
      }
      setModal(null);
      await load();
    } catch (err) {
      setError(err?.message || 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="cg-compact-shell">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#43576f' }}>
          <RefreshCw size={15} className="cg-spin" />
          Evaluating IEC 62304 clinical guardrails for <strong className="cg-mono">{issueKey}</strong>…
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="cg-compact-shell">
        <div className="cg-toast cg-toast-error">{error}</div>
      </div>
    );
  }

  const isBlocked = data.complianceState === 'BLOCKED';
  const isDrifted = data.complianceState === 'DRIFTED';
  const isOutOfScope = data.complianceState === 'OUT_OF_SCOPE';

  return (
    <div className="cg-compact-shell">
      {toast && <div className="cg-toast cg-toast-success">{toast}</div>}

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          paddingBottom: 12,
          borderBottom: '1px solid #d7e1ec',
          marginBottom: 12
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="cg-badge cg-badge-navy">{data.safetyClass}</span>
          <span className="cg-badge cg-badge-cobalt">{data.role}</span>
          <span
            className={`cg-badge ${
              isOutOfScope
                ? 'cg-badge-cobalt'
                : isBlocked
                  ? 'cg-badge-blocked'
                  : isDrifted
                    ? 'cg-badge-drifted'
                    : 'cg-badge-cleared'
            }`}
          >
            {isOutOfScope ? (
              <FileText size={12} />
            ) : isBlocked ? (
              <ShieldAlert size={12} />
            ) : isDrifted ? (
              <AlertTriangle size={12} />
            ) : (
              <ShieldCheck size={12} />
            )}
            {isOutOfScope ? 'OUT OF CLINICAL SCOPE' : data.complianceState}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="cg-mono" style={{ fontSize: 12, color: '#43576f' }}>
            Project Gate: <strong>{data.projectScore}/100</strong>
          </span>
          <button type="button" className="cg-btn cg-btn-outline cg-btn-sm" onClick={load}>
            <RefreshCw size={12} /> Refresh
          </button>
        </div>
      </div>

      {/* Active Issues & Instant Remediation */}
      {data.issuesFound?.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
          {data.issuesFound.map((f) => (
            <div key={f.id} className={`cg-blocker-item ${f.code === 'HAZARD_DRIFT' ? 'is-drift' : ''}`}>
              <div className="cg-blocker-title">{f.title}</div>
              <div className="cg-blocker-detail">{f.detail}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {f.code === 'HAZARD_DRIFT' && (
                  <button
                    type="button"
                    className="cg-btn cg-btn-amber-soft cg-btn-sm"
                    onClick={() =>
                      setModal({
                        type: 'drift',
                        pageId: f.pageId,
                        pageTitle: f.pageTitle,
                        requirementKey: f.issueKey
                      })
                    }
                  >
                    Re-Baseline Hazard Doc
                  </button>
                )}
                {f.code === 'UNVERIFIED_REQUIREMENT' && (
                  <button
                    type="button"
                    className="cg-btn cg-btn-danger-soft cg-btn-sm"
                    onClick={() => setModal({ type: 'verify', issueKey: f.issueKey })}
                  >
                    <ClipboardCheck size={12} /> Log Verification Evidence
                  </button>
                )}
                {f.code === 'OPEN_SAFETY_CAPA' && (
                  <button
                    type="button"
                    className="cg-btn cg-btn-danger-soft cg-btn-sm"
                    onClick={() => setModal({ type: 'capa', issueKey: f.issueKey })}
                  >
                    Record CAPA Mitigation
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Linked ISO 14971 Hazard Docs & IEC Clauses */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
        <div style={{ background: '#f8fafd', border: '1px solid #d7e1ec', borderRadius: 9, padding: 12 }}>
          <div className="cg-eyebrow" style={{ marginBottom: 6 }}>
            Applicable IEC 62304 Clauses
          </div>
          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: '#334155' }}>
            {(data.iecClauses || []).map((c, idx) => (
              <li key={idx} style={{ marginBottom: 4 }}>
                {c}
              </li>
            ))}
          </ul>
        </div>

        <div style={{ background: '#f8fafd', border: '1px solid #d7e1ec', borderRadius: 9, padding: 12 }}>
          <div className="cg-eyebrow" style={{ marginBottom: 6 }}>
            Traced Confluence Hazard Controls ({data.linkedHazardDocs?.length || 0})
          </div>
          {data.linkedHazardDocs?.length > 0 ? (
            data.linkedHazardDocs.map((doc) => (
              <div key={doc.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <div style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <FileText size={13} color="#0284c7" />
                  {doc.title} <span className="cg-mono" style={{ color: '#64748b' }}>v{doc.versionNumber}</span>
                </div>
                {doc.webUrl && (
                  <button
                    type="button"
                    className="cg-btn cg-btn-outline cg-btn-sm"
                    onClick={() => router.open(doc.webUrl)}
                  >
                    <ExternalLink size={11} />
                  </button>
                )}
              </div>
            ))
          ) : (
            <div style={{ fontSize: 12, color: '#64748b' }}>
              No linked Hazard Analysis document detected yet.
            </div>
          )}
        </div>
      </div>

      <RemediationModal modal={modal} busy={busy} onClose={() => setModal(null)} onSubmit={handleModalSubmit} />
    </div>
  );
}
