import React, { useMemo, useState } from 'react';

const COLUMN_META = [
  { layer: 0, title: '1 · ISO 14971 HAZARDS & SOPS', sub: 'Confluence Design Controls', x: 24 },
  { layer: 1, title: '2 · IEC 62304 REQUIREMENTS', sub: 'Jira Software Changes', x: 280 },
  { layer: 2, title: '3 · VERIFICATION & CAPA', sub: 'Test Evidence & Field Alerts', x: 536 },
  { layer: 3, title: '4 · RELEASE AUDIT GATE', sub: 'SHA-256 Human Sign-Off', x: 792 }
];

const NODE_W = 216;
const NODE_H = 74;
const ROW_GAP = 18;
const TOP_PAD = 64;

function statusColors(status) {
  if (status === 'blocked') {
    return { stroke: '#dc2626', fill: '#fff5f5', pillBg: '#fee2e2', pillFg: '#b91c1c', dot: '#dc2626' };
  }
  if (status === 'drifted') {
    return { stroke: '#d97706', fill: '#fffdf2', pillBg: '#fef3c7', pillFg: '#b45309', dot: '#d97706' };
  }
  return { stroke: '#059669', fill: '#ffffff', pillBg: '#d1fae5', pillFg: '#047857', dot: '#059669' };
}

function edgeStyle(state, isDimmed) {
  const opacity = isDimmed ? 0.16 : 0.92;
  if (state === 'broken') {
    return { stroke: '#dc2626', strokeWidth: 2.2, strokeDasharray: '6 4', opacity };
  }
  if (state === 'drifted') {
    return { stroke: '#d97706', strokeWidth: 2.2, strokeDasharray: '7 4', opacity };
  }
  return { stroke: '#059669', strokeWidth: 1.9, strokeDasharray: 'none', opacity };
}

function truncate(str, max) {
  const s = String(str || '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export default function TraceabilityGraph({ graph = { nodes: [], edges: [] }, selectedNodeId, onSelectNode }) {
  const [hoveredId, setHoveredId] = useState(null);
  const [blockersOnly, setBlockersOnly] = useState(false);

  const visibleGraph = useMemo(() => {
    if (!blockersOnly) return graph;
    const problemNodes = new Set(
      (graph.nodes || []).filter((n) => n.status !== 'compliant' || n.kind === 'RELEASE_GATE').map((n) => n.id)
    );
    // Keep neighbors directly connected to any non-compliant node so the blocking path stays complete
    for (const edge of graph.edges || []) {
      if (problemNodes.has(edge.from) || problemNodes.has(edge.to)) {
        problemNodes.add(edge.from);
        problemNodes.add(edge.to);
      }
    }
    const nodes = (graph.nodes || []).filter((n) => problemNodes.has(n.id));
    const edges = (graph.edges || []).filter((e) => problemNodes.has(e.from) && problemNodes.has(e.to));
    return { nodes, edges };
  }, [graph, blockersOnly]);

  const layout = useMemo(() => {
    const byLayer = { 0: [], 1: [], 2: [], 3: [] };
    for (const node of visibleGraph.nodes || []) {
      const l = Math.max(0, Math.min(3, Number(node.layer) || 0));
      byLayer[l].push(node);
    }

    const maxRows = Math.max(1, ...Object.values(byLayer).map((arr) => arr.length));
    const totalHeight = TOP_PAD + maxRows * (NODE_H + ROW_GAP) + 28;
    const positions = {};

    for (const col of COLUMN_META) {
      const items = byLayer[col.layer];
      const colHeight = items.length * NODE_H + Math.max(0, items.length - 1) * ROW_GAP;
      const startY = TOP_PAD + Math.max(0, (maxRows * (NODE_H + ROW_GAP) - ROW_GAP - colHeight) / 2);

      items.forEach((node, idx) => {
        positions[node.id] = {
          node,
          x: col.x,
          y: startY + idx * (NODE_H + ROW_GAP)
        };
      });
    }

    return { positions, width: 1032, height: Math.max(360, totalHeight) };
  }, [visibleGraph]);

  const activeFocusId = hoveredId || selectedNodeId;
  const connectedIds = useMemo(() => {
    if (!activeFocusId) return null;
    const set = new Set([activeFocusId]);
    for (const edge of visibleGraph.edges || []) {
      if (edge.from === activeFocusId) set.add(edge.to);
      if (edge.to === activeFocusId) set.add(edge.from);
    }
    return set;
  }, [activeFocusId, visibleGraph.edges]);

  const hasNonCompliant = (graph.nodes || []).some((n) => n.status !== 'compliant');

  if (!graph.nodes || graph.nodes.length === 0) {
    return (
      <div style={{ padding: 36, textAlign: 'center', color: '#6c8097' }}>
        No design control nodes discovered yet. Click <strong>Seed CardioPulse v2.4 Demo</strong> above to generate a live IEC 62304 traceability topology.
      </div>
    );
  }

  return (
    <div className="cg-graph-canvas-wrap">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 8,
          flexWrap: 'wrap',
          gap: 10
        }}
      >
        <div className="cg-eyebrow">Interactive Design Control Topology · Click or Tab + Enter To Inspect</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 11, color: '#43576f', flexWrap: 'wrap' }}>
          {hasNonCompliant && (
            <button
              type="button"
              className={`cg-btn cg-btn-sm ${blockersOnly ? 'cg-btn-danger-soft' : 'cg-btn-outline'}`}
              onClick={() => setBlockersOnly((prev) => !prev)}
            >
              {blockersOnly ? 'Showing Blocking Chain Only' : 'Focus Blocking Chain'}
            </button>
          )}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 3, background: '#059669', display: 'inline-block' }} /> Verified Trace
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 3, background: '#d97706', display: 'inline-block' }} /> Hazard Drift
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 3, background: '#dc2626', display: 'inline-block' }} /> Critical Blocker
          </span>
        </div>
      </div>

      <svg
        width="100%"
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        style={{ minWidth: 880, display: 'block' }}
      >
        {COLUMN_META.map((col) => (
          <g key={col.layer}>
            <rect x={col.x} y={10} width={NODE_W} height={38} rx={7} fill="#081426" />
            <text
              x={col.x + 11}
              y={26}
              fill="#5eead4"
              fontSize="9.5"
              fontWeight="700"
              fontFamily="IBM Plex Mono, monospace"
            >
              {col.title}
            </text>
            <text x={col.x + 11} y={40} fill="#9bb3cc" fontSize="10" fontFamily="Instrument Sans, sans-serif">
              {col.sub}
            </text>
          </g>
        ))}

        {(visibleGraph.edges || []).map((edge) => {
          const fromPos = layout.positions[edge.from];
          const toPos = layout.positions[edge.to];
          if (!fromPos || !toPos) return null;

          const x1 = fromPos.x + NODE_W;
          const y1 = fromPos.y + NODE_H / 2;
          const x2 = toPos.x;
          const y2 = toPos.y + NODE_H / 2;
          const dx = Math.max(36, (x2 - x1) * 0.5);
          const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

          const isDimmed = connectedIds && !(connectedIds.has(edge.from) && connectedIds.has(edge.to));
          const style = edgeStyle(edge.state, isDimmed);

          return (
            <g key={edge.id}>
              <path d={d} fill="none" {...style} />
              <circle cx={x2} cy={y2} r={3.2} fill={style.stroke} opacity={style.opacity} />
            </g>
          );
        })}

        {Object.values(layout.positions).map(({ node, x, y }) => {
          const colors = statusColors(node.status);
          const isSelected = node.id === selectedNodeId;
          const isDimmed = connectedIds && !connectedIds.has(node.id);

          return (
            <g
              key={node.id}
              transform={`translate(${x}, ${y})`}
              role="button"
              tabIndex={0}
              aria-label={`${node.key}: ${node.title} (${node.status})`}
              onClick={() => onSelectNode(node)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectNode(node);
                }
              }}
              onMouseEnter={() => setHoveredId(node.id)}
              onMouseLeave={() => setHoveredId(null)}
              onFocus={() => setHoveredId(node.id)}
              onBlur={() => setHoveredId(null)}
              style={{ cursor: 'pointer', outline: 'none', opacity: isDimmed ? 0.35 : 1, transition: 'opacity 0.18s ease' }}
            >
              {isSelected && (
                <rect
                  x={-4}
                  y={-4}
                  width={NODE_W + 8}
                  height={NODE_H + 8}
                  rx={12}
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth={2.2}
                />
              )}
              <rect
                width={NODE_W}
                height={NODE_H}
                rx={9}
                fill={colors.fill}
                stroke={isSelected ? '#0284c7' : colors.stroke}
                strokeWidth={isSelected ? 2 : 1.5}
              />
              <rect x={0} y={0} width={5} height={NODE_H} rx={3} fill={colors.stroke} />

              <text
                x={14}
                y={20}
                fill="#0c1b2e"
                fontSize="11"
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {truncate(node.key, 17)}
              </text>

              <rect x={NODE_W - 64} y={8} width={54} height={17} rx={4} fill={colors.pillBg} />
              <text
                x={NODE_W - 37}
                y={20}
                textAnchor="middle"
                fill={colors.pillFg}
                fontSize="9.5"
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {truncate(node.safetyClass, 8)}
              </text>

              <text
                x={14}
                y={40}
                fill="#1e293b"
                fontSize="11.5"
                fontWeight="600"
                fontFamily="Instrument Sans, sans-serif"
              >
                {truncate(node.title, 28)}
              </text>

              <circle
                cx={18}
                cy={58}
                r={3.8}
                fill={colors.dot}
                className={node.status === 'blocked' ? 'cg-pulse' : undefined}
              />
              <text
                x={27}
                y={61.5}
                fill="#64748b"
                fontSize="10"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                {node.status === 'blocked'
                  ? 'CRITICAL BLOCKER'
                  : node.status === 'drifted'
                    ? 'HAZARD DRIFT'
                    : 'COMPLIANT'}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
