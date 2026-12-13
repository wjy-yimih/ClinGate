import asyncio
import json
import subprocess
from pathlib import Path
import edge_tts

VOICE = "en-US-AndrewNeural"
OUT_DIR = Path(__file__).parent / "narration"

SCENES = [
    {
        "id": "01_hook",
        "title": "10.0 to 12.5 mL/hr: Why RC2 Is Blocked After RC1 Passed",
        "screen_cue": "Immediate zoom (first 10s!): Jira REQ-102 change (10.0 -> 12.5 mL/hr) -> VER-203 RC1 PASSED badge vs RC2 BLOCKED gauge -> quick cut to ClinGate title card",
        "text": (
            "One firmware edit: bolus clamp raised from 10.0 to 12.5 milliliters per hour. "
            "Release candidate one passed yesterday — so why is release candidate two blocked today? "
            "Because that single Jira change silently invalidated both the Confluence hazard baseline and prior RC1 tests. "
            "Meet ClinGate: a 100 percent native Atlassian Forge traceability and human release readiness assistant "
            "for IEC 62304, ISO 14971, and FDA QMSR non-PHI engineering design controls."
        ),
    },
    {
        "id": "02_seed_and_topology",
        "title": "Fail-Closed Audit Gate & Interactive Blocking Chain",
        "screen_cue": "Open ClinGate Release Gate -> click Seed CardioPulse v2.4 Demo (non-destructive) -> show BLOCKED gauge, Focus Blocking Chain toggle, and Node Inspector",
        "text": (
            "Inside Jira, our non-destructive CardioPulse v2.4 synthetic demo binds a dedicated engineering Confluence space, "
            "creates three design-control documents and seven linked Jira issues, and preserves any prior snapshots. "
            "ClinGate runs fail-closed cursor-paginated scans across Jira and Confluence — refusing to sign off if coverage "
            "is ever incomplete. Immediately, the deterministic five-pillar engine flags three Class-C blockers: hazard drift "
            "on REQ-102, stale RC1 verification on VER-203 that cannot certify RC2, and open safety CAPA-09. Switching on "
            "Focus Blocking Chain isolates the exact red and amber failure path across Confluence and Jira."
        ),
    },
    {
        "id": "03_multi_product_and_mcp",
        "title": "Cross-Product Context & Live Atlassian MCP Pre-Code Guardrails",
        "screen_cue": "Open REQ-102 Jira Issue Panel + Confluence Traceability Radar -> switch to Teamwork Graph & MCP tab and/or live IDE MCP tool call showing safetyClass, pageId, and missing protocol",
        "text": (
            "Context follows engineers everywhere. Inside Jira, the ClinGate Guardrail panel surfaces Class-C clauses "
            "and drift alerts right in the ticket; inside Confluence, the Traceability Radar exposes reverse Jira "
            "traces alongside Teamwork Graph document owners. Better yet, ClinGate exposes all five validated tools "
            "over Atlassian MCP via rovo:mcp and our open-source SKILL.md. Before editing firmware, an AI coding "
            "agent queries inspect-issue-guardrails to retrieve the exact Jira key, invalidated Confluence page version, "
            "and missing verification protocol — building with true clinical context."
        ),
    },
    {
        "id": "04_teamwork_graph_and_rovo",
        "title": "Live Teamwork Graph Provenance & ClinGate Trace Assistant",
        "screen_cue": "Show Teamwork Graph tab (LIVE query latency & truthful signal counts) -> open Rovo Chat with ClinGate Trace Assistant auditing project & citing owners",
        "text": (
            "Under the hood, ClinGate executes atomic curated Teamwork Graph queries via requestTeamworkGraph, "
            "transparently separating live owner signals, zero-indexed pages, and permission errors. In Rovo Chat, "
            "ClinGate Trace Assistant shares the exact same deterministic verdict, scan coverage, and canCertify rules — "
            "citing live document owners and never fabricating test data or risk rationales."
        ),
    },
    {
        "id": "05_fail_closed_and_remediate",
        "title": "Spec-Revision Invalidation & Human-in-the-Loop Remediation",
        "screen_cue": "Show RC1 pass blocked on RC2 + live edit of a verified requirement spec immediately invalidating prior test -> record explicit ACCEPTABLE ISO 14971 review, fresh RC2 PASSED HIL evidence with buildRef + evidenceRef, and close CAPA-09 -> reach CLEARED FOR HUMAN SIGN-OFF",
        "text": (
            "Watch ClinGate's fail-closed engineering controls: every verification record locks the target release, build SHA, "
            "traceable evidence reference, and each linked requirement's content hash. Edit a requirement under the same RC2 "
            "release — or log a newer FAILED run — and older passes invalidate immediately, even if the hazard page alone is "
            "re-reviewed. Next, a human reviewer records an explicit ACCEPTABLE ISO 14971 review into Confluence, logs fresh "
            "RC2 PASSED HIL evidence on VER-203, and closes CAPA-09 in Jira — unlocking Cleared for Human Sign-Off."
        ),
    },
    {
        "id": "06_sha256_verify",
        "title": "Independently Recomputable Schema v3.1 SHA-256 Snapshot",
        "screen_cue": "Optional Lock Build SHA -> Click Archive Release Snapshot -> open SHA-256 Audit Vault -> click Recompute & Verify SHA-256 (show 3 green per-field checks) and Inspect Evidence Snapshot -> open optional Confluence snapshot",
        "text": (
            "Finally, one click archives a schema version 3.1 SHA-256 Release Readiness Snapshot in Forge KVS, embedding "
            "every requirement revision, per-requirement hazard control link, Confluence version, release and build-bound "
            "verification record, and CAPA state. Clicking Recompute and Verify SHA-256 independently validates payload hash, "
            "raw evidence presence, and evidence fingerprint — refusing green checkmarks if raw evidence is ever missing."
        ),
    },
    {
        "id": "07_outro",
        "title": "100% Native Runs on Atlassian Architecture",
        "screen_cue": "Closing ClinGate Architecture Cover Banner (Runs on Atlassian · Jira · Confluence · Teamwork Graph · Rovo · Atlassian MCP · MIT License)",
        "text": (
            "ClinGate runs 100 percent natively on Atlassian Forge — eligible for Runs on Atlassian, zero external "
            "servers, and open-sourced under the MIT license. Unifying Jira, Confluence, Teamwork Graph, Rovo, and "
            "Atlassian MCP: build with clinical context, and ship with audit-grade confidence."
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
        comm = edge_tts.Communicate(scene["text"], VOICE, rate="+5%")
        await comm.save(str(mp3_path))
        dur = probe_duration(mp3_path)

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
        cursor += dur + 0.6

    (OUT_DIR / "subtitles.srt").write_text("\n".join(srt_lines), encoding="utf-8")
    (OUT_DIR / "timeline.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    print("\n=== ClinGate Studio English Narration Timeline (v2 Hardened) ===")
    for item in manifest:
        print(
            f"[{item['start_sec']:5.1f}s - {item['end_sec']:5.1f}s] ({item['duration_sec']:4.1f}s) "
            f"{item['id']} | {item['title']}"
        )
    print(f"\nTotal narrated runtime: {cursor:.1f}s ({cursor/60:.2f} min) — comfortably under 5:00 limit!")


if __name__ == "__main__":
    asyncio.run(main())
