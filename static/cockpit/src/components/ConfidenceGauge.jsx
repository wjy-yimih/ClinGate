import React from 'react';
import { ShieldAlert, ShieldCheck, AlertTriangle, Activity } from 'lucide-react';

export default function ConfidenceGauge({ score = 0, verdict = 'NO_DATA', verdictLabel = '', counts = {} }) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 0.75; // 270-degree precision instrumentation dial
  const arcLength = circumference * arcFraction;
  const dashOffset = arcLength * (1 - clamped / 100);

  let accent = '#64748b';
  let badgeClass = 'cg-badge-cobalt';
  let VerdictIcon = Activity;

  if (verdict === 'CLEARED_TO_SHIP') {
    accent = '#059669';
    badgeClass = 'cg-badge-cleared';
    VerdictIcon = ShieldCheck;
  } else if (verdict === 'CONDITIONAL_REVIEW') {
    accent = '#d97706';
    badgeClass = 'cg-badge-drifted';
    VerdictIcon = AlertTriangle;
  } else if (verdict === 'BLOCKED') {
    accent = '#dc2626';
    badgeClass = 'cg-badge-blocked';
    VerdictIcon = ShieldAlert;
  }

  // Generate 21 precision dial ticks around 270°
  const ticks = Array.from({ length: 21 }, (_, idx) => {
    const angleDeg = 135 + (idx / 20) * 270;
    const rad = (angleDeg * Math.PI) / 180;
    const inner = idx % 5 === 0 ? 74 : 77;
    const outer = 82;
    return {
      x1: 90 + inner * Math.cos(rad),
      y1: 90 + inner * Math.sin(rad),
      x2: 90 + outer * Math.cos(rad),
      y2: 90 + outer * Math.sin(rad),
      major: idx % 5 === 0
    };
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      <div className="cg-eyebrow" style={{ marginBottom: 4 }}>
        Ship Confidence Index
      </div>

      <svg width="180" height="162" viewBox="0 0 180 180" style={{ overflow: 'visible' }}>
        {ticks.map((t, i) => (
          <line
            key={i}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke={t.major ? '#94a3b8' : '#cbd5e1'}
            strokeWidth={t.major ? 1.8 : 1}
          />
        ))}
        {/* Background Track */}
        <circle
          cx="90"
          cy="90"
          r={radius}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth="12"
          strokeDasharray={`${arcLength} ${circumference}`}
          strokeLinecap="round"
          transform="rotate(135 90 90)"
        />
        {/* Active Precision Arc */}
        <circle
          cx="90"
          cy="90"
          r={radius}
          fill="none"
          stroke={accent}
          strokeWidth="12"
          strokeDasharray={`${arcLength} ${circumference}`}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          transform="rotate(135 90 90)"
          style={{ transition: 'stroke-dashoffset 0.65s cubic-bezier(0.22, 1, 0.36, 1), stroke 0.3s ease' }}
        />
        <text
          x="90"
          y="88"
          textAnchor="middle"
          fill="#0c1b2e"
          fontSize="36"
          fontWeight="700"
          fontFamily="IBM Plex Mono, monospace"
        >
          {clamped}
        </text>
        <text
          x="90"
          y="108"
          textAnchor="middle"
          fill="#6c8097"
          fontSize="11"
          fontWeight="600"
          fontFamily="IBM Plex Mono, monospace"
        >
          / 100 PTS
        </text>
        <text
          x="90"
          y="156"
          textAnchor="middle"
          fill="#6c8097"
          fontSize="10"
          fontFamily="IBM Plex Mono, monospace"
        >
          PASS THRESHOLD ≥ 85 · 0 CLASS-C BLOCKS
        </text>
      </svg>

      <div style={{ marginTop: 4 }}>
        <span className={`cg-badge ${badgeClass}`} style={{ padding: '5px 11px', fontSize: 11.5 }}>
          <VerdictIcon size={14} />
          {verdictLabel || verdict}
        </span>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 8,
          width: '100%',
          marginTop: 14,
          paddingTop: 12,
          borderTop: '1px solid #edf2f7'
        }}
      >
        <div>
          <div className="cg-mono" style={{ fontSize: 16, fontWeight: 700, color: '#0c1b2e' }}>
            {counts.classCRequirements ?? 0}
          </div>
          <div style={{ fontSize: 10.5, color: '#6c8097' }}>Class-C Reqs</div>
        </div>
        <div>
          <div
            className="cg-mono"
            style={{
              fontSize: 16,
              fontWeight: 700,
              color: (counts.criticalBlockers ?? 0) > 0 ? '#dc2626' : '#059669'
            }}
          >
            {counts.criticalBlockers ?? 0}
          </div>
          <div style={{ fontSize: 10.5, color: '#6c8097' }}>Critical Blocks</div>
        </div>
        <div>
          <div className="cg-mono" style={{ fontSize: 16, fontWeight: 700, color: '#0284c7' }}>
            {counts.totalDocs ?? 0}
          </div>
          <div style={{ fontSize: 10.5, color: '#6c8097' }}>Confluence Docs</div>
        </div>
      </div>
    </div>
  );
}
