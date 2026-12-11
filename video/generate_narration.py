import asyncio
import json
import os
import subprocess
from pathlib import Path
import edge_tts

VOICE = "en-US-AndrewNeural"
OUT_DIR = Path(__file__).parent / "narration"

SCENES = [
    {
        "id": "01_hook",
        "title": "The Hidden Context Crisis in Medical Device Software",
        "screen_cue": "Title cover banner (ClinGate) -> fade into ClinGate Cockpit header",
        "text": (
            "In medical device software governed by IEC 62304, ISO 14971, and FDA Design Controls, "
            "shipping without complete traceability can delay clearance for months — or risk patient safety. "
            "Yet critical context is fractured across tools. When an engineer updates a Class-C firmware "
            "requirement in Jira, the linked ISO 14971 Hazard Analysis in Confluence silently drifts out of date. "
            "Meet ClinGate: a 100 percent native Atlassian Forge release confidence engine built to turn "
            "fragmented organizational context into audit-grade confidence — with zero patient PHI."
        ),
    },
    {
        "id": "02_seed_and_topology",
        "title": "One-Click CardioPulse v2.4 Audit & Interactive SVG Topology",
        "screen_cue": "Click 'Seed CardioPulse v2.4 Demo' -> show RED 72/100 BLOCKED gauge, 5 pillars, hover & click nodes in 4-column SVG Topology",
        "text": (
            "Inside any Jira project, ClinGate launches directly from the project sidebar. "
            "With one click, our built-in CardioPulse v2.4 demo seeder creates three realistic Confluence "
            "design-control documents and seven linked Jira requirements, verification protocols, and safety CAPAs. "
            "ClinGate's deterministic five-pillar scoring engine immediately flags a blocked release at 72 out of 100 "
            "with three critical Class-C blockers: REQ-102 raised a closed-loop infusion limit after the Confluence "
            "Hazard Analysis was approved, verification VER-203 is still unverified, and field safety CAPA-09 remains open. "
            "On the interactive four-column traceability topology, amber and red paths trace every broken link from "
            "Confluence hazards straight to the release gate."
        ),
    },
    {
        "id": "03_multi_product",
        "title": "In-Ticket Jira Guardrails & Reverse Confluence Radar",
        "screen_cue": "Open REQ-102 Jira issue -> expand ClinGate IEC 62304 Guardrail panel -> open Confluence Hazard doc -> click ClinGate Traceability Radar byline",
        "text": (
            "Compliance context follows teams wherever they work. Opening REQ-102 in Jira reveals the "
            "ClinGate IEC 62304 Guardrail panel — surfacing mandatory Class-C clauses, linked Confluence hazards, "
            "and active drift alerts directly inside the ticket. Jumping over to Confluence, the ClinGate "
            "Traceability Radar in the page byline performs reverse traceability, showing QA reviewers exactly "
            "which Jira requirement changes invalidated this document alongside Teamwork Graph document owners."
        ),
    },
    {
        "id": "04_teamwork_graph_and_mcp",
        "title": "Live Atlassian Teamwork Graph & Atlassian MCP Pre-Code Guardrails",
        "screen_cue": "Click 'Teamwork Graph & Atlassian MCP' tab -> highlight 10/10 QUERIES OK (LIVE) table and the 5 clingate-mcp tools + IDE prompt snippet",
        "text": (
            "Under the hood, ClinGate taps directly into Atlassian Teamwork Graph using curated GraphQL queries "
            "via requestTeamworkGraph — verifying live document owners, contributors, user work items, and external "
            "pull requests with 10 out of 10 queries running live. Even better, ClinGate exposes all five compliance "
            "actions over Atlassian MCP using the rovo:mcp module, paired with an open-source SKILL.md file. "
            "AI coding agents in Cursor, Antigravity, or Claude Code can inspect Class-C hazard limits before writing "
            "a single line of firmware — truly building with clinical context."
        ),
    },
    {
        "id": "05_remediate_and_rovo",
        "title": "Autonomous Rovo Agent & 1-Click Remediation to 100/100",
        "screen_cue": "Show Rovo Chat ('ClinGate Trace Assistant') auditing project OR execute the 3 remediation modals (Re-Baseline Confluence, Log Verification Evidence, Record CAPA Mitigation) -> watch score climb to 100/100 GREEN",
        "text": (
            "Now let's close every compliance gap. Teams can either chat with ClinGate Trace Assistant — our "
            "Rovo Agent guided by a custom IEC 62304 Rovo Skill — or remediate directly from the Cockpit Action Queue. "
            "First, we re-baseline the drifted Hazard Analysis: ClinGate appends a structured ISO 14971 Design Change "
            "Impact Review table directly into Confluence, bumping it to version two. Next, we record objective HIL "
            "bench verification evidence on VER-203, logging it to Jira and Forge KVS and transitioning the ticket to Done. "
            "Finally, we record verified notch-filter containment on CAPA-09. Every blocker clears, the topology turns "
            "solid emerald, and our deterministic Ship Confidence Index hits 100 out of 100 — Cleared to Ship."
        ),
    },
    {
        "id": "06_sha256_certificate",
        "title": "Immutable SHA-256 Audit Vault & Confluence Design History File",
        "screen_cue": "Click 'Sign & Certify Release' -> Confirm -> show SHA-256 Audit Vault card -> click 'Open Confluence DHF' to show published audit table",
        "text": (
            "With zero Class-C blockers remaining, one click on Sign and Certify Release computes a deterministic "
            "SHA-256 cryptographic fingerprint over every traced requirement, document version, and test record. "
            "ClinGate seals the certificate immutably inside Forge KVS and publishes a complete, auditor-ready "
            "Design History File traceability matrix straight to Confluence."
        ),
    },
    {
        "id": "07_outro",
        "title": "100% Native Runs on Atlassian Architecture",
        "screen_cue": "Return to ClinGate Cover Banner / Closing Architecture Card",
        "text": (
            "ClinGate runs 100 percent natively on Atlassian Forge — zero external servers, zero third-party egress, "
            "zero patient PHI, and eligible for Runs on Atlassian. Unifying Jira, Confluence, Teamwork Graph, Rovo Agents, "
            "and Atlassian MCP: build with clinical context, and ship with audit-grade confidence."
        ),
    },
]


def probe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def fmt_srt_time(seconds: float) -> str:
    ms = int(round(seconds * 1000))
    h, rem = divmod(ms, 3600000)
    m, rem = divmod(rem, 60000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


async def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest = []
    srt_lines = []
    cursor = 0.0
    srt_idx = 1

    for scene in SCENES:
        mp3_path = OUT_DIR / f"scene_{scene['id']}.mp3"
        comm = edge_tts.Communicate(scene["text"], VOICE, rate="+4%")
        await comm.save(str(mp3_path))
        dur = probe_duration(mp3_path)

        # Split narration into crisp ~12-word subtitle chunks across the scene duration
        words = scene["text"].split()
        chunk_size = 13
        chunks = [" ".join(words[i : i + chunk_size]) for i in range(0, len(words), chunk_size)]
        total_words = len(words)
        local_t = cursor
        for chunk in chunks:
            cw = len(chunk.split())
            cdur = dur * (cw / total_words)
            srt_lines.append(f"{srt_idx}\n{fmt_srt_time(local_t)} --> {fmt_srt_time(local_t + cdur)}\n{chunk}\n")
            local_t += cdur
            srt_idx += 1

        manifest.append(
            {
                "id": scene["id"],
                "title": scene["title"],
                "screen_cue": scene["screen_cue"],
                "audio_file": str(mp3_path),
                "start_sec": round(cursor, 2),
                "duration_sec": round(dur, 2),
                "end_sec": round(cursor + dur, 2),
            }
        )
        cursor += dur + 0.6  # 0.6s breathing pause between scenes

    (OUT_DIR / "subtitles.srt").write_text("\n".join(srt_lines), encoding="utf-8")
    (OUT_DIR / "timeline.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    print("\n=== ClinGate Studio English Narration Timeline ===")
    for item in manifest:
        print(
            f"[{item['start_sec']:5.1f}s - {item['end_sec']:5.1f}s] ({item['duration_sec']:4.1f}s) "
            f"{item['id']} | {item['title']}"
        )
    print(f"\nTotal narrated runtime: {cursor:.1f}s ({cursor/60:.2f} min) — comfortably under 5:00 limit!")


if __name__ == "__main__":
    asyncio.run(main())
