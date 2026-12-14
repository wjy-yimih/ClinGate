import argparse
import json
import sys
import subprocess
from pathlib import Path

ROOT = Path(__file__).parent.parent
VIDEO_DIR = Path(__file__).parent
NARR_DIR = VIDEO_DIR / "narration"
COVER_IMG = ROOT / "docs" / "clingate-cover.jpg"
OUTPUT_MP4 = VIDEO_DIR / "ClinGate_Codegeist2026_Demo.mp4"

# Only intro/outro scenes may use the static cover banner.
# All live product, MCP, Rovo, remediation, and SHA-256 proof scenes MUST have real recorded video clips!
REQUIRED_LIVE_SCENES = {
    "02_seed_and_topology",
    "03_multi_product_and_mcp",
    "04_teamwork_graph_and_rovo",
    "05_fail_closed_and_remediate",
    "06_sha256_verify",
}


def run(cmd):
    print("+", " ".join(str(c) for c in cmd))
    subprocess.check_call(cmd)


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


def build_combined_audio(timeline):
    """Concatenate all scene MP3 files with 0.6s silence padding between scenes."""
    silence = NARR_DIR / "silence_06s.mp3"
    run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=24000:cl=mono",
            "-t",
            "0.6",
            "-q:a",
            "4",
            str(silence),
        ]
    )

    concat_list = NARR_DIR / "audio_concat.txt"
    lines = []
    for idx, item in enumerate(timeline):
        p = Path(item["audio_file"]).resolve().as_posix()
        lines.append(f"file '{p}'")
        if idx < len(timeline) - 1:
            lines.append(f"file '{silence.resolve().as_posix()}'")
    concat_list.write_text("\n".join(lines), encoding="utf-8")

    out_m4a = NARR_DIR / "narration_full.m4a"
    run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_list),
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            str(out_m4a),
        ]
    )
    return out_m4a


def render_image_segment(img_path: Path, duration: float, out_path: Path):
    run(
        [
            "ffmpeg",
            "-y",
            "-loop",
            "1",
            "-i",
            str(img_path),
            "-t",
            f"{duration:.2f}",
            "-vf",
            "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=#081426,fps=30,format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "18",
            "-an",
            str(out_path),
        ]
    )


def normalize_video_segment(src_mp4: Path, target_duration: float, out_path: Path):
    src_dur = probe_duration(src_mp4)
    speed_factor = target_duration / max(0.5, src_dur)
    if speed_factor > 1.35:
        pad_tail = target_duration - src_dur
        vf = (
            f"scale=1920:1080:force_original_aspect_ratio=decrease,"
            f"pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=#081426,"
            f"tpad=stop_mode=clone:stop_duration={pad_tail:.2f},fps=30,format=yuv420p"
        )
    else:
        vf = (
            f"setpts={speed_factor:.4f}*PTS,"
            f"scale=1920:1080:force_original_aspect_ratio=decrease,"
            f"pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=#081426,fps=30,format=yuv420p"
        )

    run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(src_mp4),
            "-t",
            f"{target_duration:.2f}",
            "-vf",
            vf,
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "18",
            "-an",
            str(out_path),
        ]
    )


def main():
    parser = argparse.ArgumentParser(description="Assemble ClinGate Codegeist 2026 Demo Video (fail-closed on missing live evidence clips)")
    parser.add_argument("--raw", type=str, help="Single continuous 1080p screen recording MP4 (>= 30s)")
    parser.add_argument("--burn-subtitles", action="store_true", default=True)
    args = parser.parse_args()

    timeline = json.loads((NARR_DIR / "timeline.json").read_text(encoding="utf-8"))

    # Fail-closed validation BEFORE rendering any FFmpeg segments
    if args.raw:
        raw_path = Path(args.raw).resolve()
        if not raw_path.exists():
            print(f"ERROR: Raw demo recording not found: {raw_path}", file=sys.stderr)
            sys.exit(1)
        raw_dur = probe_duration(raw_path)
        if raw_dur < 30.0:
            print(
                f"ERROR: Raw demo recording ({raw_dur:.1f}s) is too short (< 30s). Refusing to assemble a placeholder demo.",
                file=sys.stderr,
            )
            sys.exit(1)
    else:
        clips_dir = VIDEO_DIR / "clips"
        missing_required = []
        for item in timeline:
            if item["id"] in REQUIRED_LIVE_SCENES:
                clip_candidate = clips_dir / f"{item['id']}.mp4"
                if not clip_candidate.exists():
                    missing_required.append(str(clip_candidate))
        if missing_required:
            print(
                "ERROR: Missing required live evidence video clip(s) (product, MCP, Rovo, remediation, SHA-256). "
                "Refusing to substitute static cover images for live scenes:\n  - "
                + "\n  - ".join(missing_required),
                file=sys.stderr,
            )
            sys.exit(1)

    audio_m4a = build_combined_audio(timeline)
    total_dur = probe_duration(audio_m4a)

    tmp_dir = VIDEO_DIR / "build_tmp"
    tmp_dir.mkdir(exist_ok=True)
    segments = []

    if args.raw:
        raw_path = Path(args.raw).resolve()
        intro_dur = timeline[0]["duration_sec"] + 0.6
        outro_dur = timeline[-1]["duration_sec"]
        mid_dur = max(10.0, total_dur - intro_dur - outro_dur)

        intro_seg = tmp_dir / "seg_intro.mp4"
        mid_seg = tmp_dir / "seg_mid.mp4"
        outro_seg = tmp_dir / "seg_outro.mp4"

        render_image_segment(COVER_IMG, intro_dur, intro_seg)
        normalize_video_segment(raw_path, mid_dur, mid_seg)
        render_image_segment(COVER_IMG, outro_dur, outro_seg)
        segments = [intro_seg, mid_seg, outro_seg]
    else:
        clips_dir = VIDEO_DIR / "clips"
        for idx, item in enumerate(timeline):
            seg_dur = item["duration_sec"] + (0.6 if idx < len(timeline) - 1 else 0.0)
            seg_out = tmp_dir / f"seg_{item['id']}.mp4"
            clip_candidate = clips_dir / f"{item['id']}.mp4"
            if clip_candidate.exists():
                normalize_video_segment(clip_candidate, seg_dur, seg_out)
            else:
                # Guaranteed to be non-live intro/outro only due to fail-closed preflight above
                render_image_segment(COVER_IMG, seg_dur, seg_out)
            segments.append(seg_out)

    vconcat = tmp_dir / "video_concat.txt"
    vconcat.write_text("\n".join(f"file '{s.resolve().as_posix()}'" for s in segments), encoding="utf-8")

    stitched_silent = tmp_dir / "stitched_silent.mp4"
    run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(vconcat),
            "-c",
            "copy",
            str(stitched_silent),
        ]
    )

    srt_path = NARR_DIR / "subtitles.srt"
    if args.burn_subtitles and srt_path.exists():
        # Run FFmpeg with cwd=NARR_DIR and relative 'subtitles.srt' so Windows drive colons & CJK paths never break libass
        style = "FontName=Arial,FontSize=12,PrimaryColour=&H00FFFFFF,OutlineColour=&H00081426,BackColour=&H88081426,BorderStyle=4,Outline=1,Shadow=0,MarginV=18,MarginL=80,MarginR=80"
        cmd = [
            "ffmpeg",
            "-y",
            "-i",
            str(stitched_silent.resolve()),
            "-i",
            str(audio_m4a.resolve()),
            "-vf",
            f"subtitles='subtitles.srt':force_style='{style}'",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "18",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-shortest",
            str(OUTPUT_MP4.resolve()),
        ]
        print("+", " ".join(str(c) for c in cmd))
        subprocess.check_call(cmd, cwd=str(NARR_DIR))
    else:
        run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(stitched_silent),
                "-i",
                str(audio_m4a),
                "-c:v",
                "copy",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-shortest",
                str(OUTPUT_MP4),
            ]
        )

    print(f"\nDONE! Final YouTube-ready demo video saved to:\n  {OUTPUT_MP4}")


if __name__ == "__main__":
    main()
