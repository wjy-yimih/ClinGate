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
      if (res?.ok === false) {
        setError(res.error || 'Failed to inspect issue.');
      } else {
        setData(res);
      }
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
    setError('');
    try {
      let res;
      if (action.type === 'drift') {
        res = await invoke('remediateHazardDrift', {
          projectKey: data.projectKey,
          pageId: action.pageId,
          requirementKey: action.requirementKey,
          determination: action.determination,
          rationale: action.rationale
        });
        if (!res?.success) {
          setError(res?.message || 'Could not record ISO 14971 review.');
          return;
        }
        setToast(
          `ISO 14971 review recorded (${res.determination}, Confluence v${res.newVersion}, Jira comment: ${res.steps?.jiraCommented ? 'ok' : 'failed'}).`
        );
      } else if (action.type === 'verify') {
        res = await invoke('recordVerificationEvidence', {
          projectKey: data.projectKey,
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
          setError(res?.message || 'Could not record verification evidence.');
          return;
        }
        setToast(
          `Verification ${action.protocolId} (${action.outcome}) logged · Jira commented · Transitioned: ${res.steps?.jiraTransitioned ? 'Done' : 'No'}.`
        );
      } else if (action.type === 'capa') {
        res = await invoke('mitigateCapa', {
          projectKey: data.projectKey,
          issueKey: action.issueKey,
          mitigationSummary: action.mitigationSummary
        });
        if (!res?.success) {
          setError(res?.message || 'Could not record CAPA mitigation.');
          return;
        }
        setToast(`CAPA mitigation logged · Jira closed: ${res.steps?.jiraTransitioned ? 'Yes' : 'No'}.`);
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

  if (error && !data) {
    return (
      <div className="cg-compact-shell">
        <div className="cg-toast cg-toast-error">{error}</div>
      </div>
    );
  }

  const isBlocked = data.complianceState === 'BLOCKED' || data.complianceState === 'INCOMPLETE_SCAN';
  const isDrifted = data.complianceState === 'DRIFTED';
  const isOutOfScope = data.complianceState === 'OUT_OF_SCOPE';

  return (
    <div className="cg-compact-shell">
      {error && <div className="cg-toast cg-toast-error">{error}</div>}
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
          {data.latestVerificationOutcome && (
            <span
              className={`cg-badge ${
                data.latestVerificationOutcome === 'PASSED'
                  ? 'cg-badge-cleared'
                  : data.latestVerificationOutcome === 'FAILED'
                    ? 'cg-badge-blocked'
                    : 'cg-badge-drifted'
              }`}
            >
              LATEST TEST: {data.latestVerificationOutcome}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="cg-mono" style={{ fontSize: 12, color: '#43576f' }}>
            Project Gate: <strong>{data.projectScore}/100</strong> ({data.projectVerdict})
          </span>
          <button type="button" className="cg-btn cg-btn-outline cg-btn-sm" onClick={load}>
            <RefreshCw size={12} /> Refresh
          </button>
        </div>
      </div>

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
                    Record ISO 14971 Review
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
                        releaseVersion: data.releaseVersion,
                        isSyntheticDemoTarget: Boolean(data.isSyntheticDemoItem)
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
