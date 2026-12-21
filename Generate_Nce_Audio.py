#!/usr/bin/env python3
"""
Generate static MP3 audio packs for NCE Mobile Practice Player v4.7+ using edge-tts.
Matches the exact URL convention used by nce-mobile-player-v4-7.html:
  ./audio/<course_id>/<us|uk>/<sentence_id>.mp3
  ./audio/<course_id>/<us|uk>/w_<slug>.mp3

Install:
  pip install edge-tts

Usage:
  python3 generate_nce_audio.py                      # auto-reads courses/*.json and index.html / nce-mobile-player-v4-7.html
  python3 generate_nce_audio.py --accent us          # only generate US neural voice
  python3 generate_nce_audio.py --force              # overwrite existing MP3 files
"""
import argparse
import asyncio
import glob
import json
import os
import re
import subprocess
import sys
from pathlib import Path

VOICES = {
    "us": "en-US-AriaNeural",     # Clean, warm American neural voice (alt: en-US-AndrewNeural)
    "uk": "en-GB-SoniaNeural",    # Clean British neural voice (alt: en-GB-RyanNeural)
}


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", str(text or "").lower().strip())
    return s.strip("_")[:64] or "item"


def load_courses_from_html(html_path: str) -> list:
    text = Path(html_path).read_text(encoding="utf-8")
    m = re.search(r"const\s+BUILTIN_COURSES\s*=\s*(\[[\s\S]*?\n\s*\]);", text)
    if not m:
        return []
    # Use node if available so JS object literal syntax parses cleanly
    js_code = f"const c = {m.group(1)}; console.log(JSON.stringify(c));"
    try:
        out = subprocess.check_output(["node", "-e", js_code], text=True)
        return json.loads(out)
    except Exception as exc:
        print(f"[WARN] Could not parse BUILTIN_COURSES from {html_path}: {exc}")
        return []


def collect_courses(json_glob: str, html_candidates: list) -> list:
    by_id = {}
    for hp in html_candidates:
        if os.path.exists(hp):
            for c in load_courses_from_html(hp):
                if isinstance(c, dict) and c.get("id"):
                    by_id[c["id"]] = c
    for jp in sorted(glob.glob(json_glob)):
        try:
            c = json.loads(Path(jp).read_text(encoding="utf-8"))
            if isinstance(c, dict) and c.get("id"):
                by_id[c["id"]] = c
        except Exception as exc:
            print(f"[WARN] Failed to load {jp}: {exc}")
    return list(by_id.values())


async def synth_one(edge_tts, text: str, voice: str, out_path: Path, force: bool) -> bool:
    if out_path.exists() and out_path.stat().st_size > 256 and not force:
        return False
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".tmp.mp3")
    communicate = edge_tts.Communicate(text=text, voice=voice)
    await communicate.save(str(tmp))
    tmp.replace(out_path)
    return True


async def main_async(args):
    try:
        import edge_tts
    except ImportError:
        print("Missing edge-tts. Run: pip install edge-tts", file=sys.stderr)
        sys.exit(1)

    html_candidates = [args.html] if args.html else ["index.html", "nce-mobile-player-v4-7.html"]
    courses = collect_courses(args.courses, html_candidates)
    if not courses:
        print("No courses found. Pass --html <file.html> or place JSON files in courses/*.json.")
        sys.exit(1)

    accents = ["us", "uk"] if args.accent == "both" else [args.accent]
    generated = 0
    skipped = 0

    for course in courses:
        cid = course["id"]
        print(f"\n==> Course: {cid} ({len(course.get('sentences', []))} sentences, {len(course.get('vocab', []))} vocab)")
        for acc in accents:
            voice = args.voice_us if acc == "us" else args.voice_uk
            out_dir = Path(args.out) / cid / acc

            # Sentences
            for s in course.get("sentences", []):
                sid = s.get("id")
                en = str(s.get("en") or "").strip()
                if not sid or not en:
                    continue
                if await synth_one(edge_tts, en, voice, out_dir / f"{sid}.mp3", args.force):
                    generated += 1
                    print(f"  [NEW] {cid}/{acc}/{sid}.mp3")
                else:
                    skipped += 1

            # Vocab words
            for v in course.get("vocab", []):
                w = str(v.get("word") or "").strip()
                if not w:
                    continue
                key = f"w_{slugify(w)}"
                if await synth_one(edge_tts, w, voice, out_dir / f"{key}.mp3", args.force):
                    generated += 1
                    print(f"  [NEW] {cid}/{acc}/{key}.mp3")
                else:
                    skipped += 1

    print(f"\nDone! Generated: {generated} MP3 files, Skipped existing: {skipped}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--html", default="", help="Path to player HTML containing BUILTIN_COURSES")
    parser.add_argument("--courses", default="courses/*.json", help="Glob for extra course JSON files")
    parser.add_argument("--out", default="audio", help="Output audio directory")
    parser.add_argument("--accent", choices=["us", "uk", "both"], default="us", help="Accent(s) to generate")
    parser.add_argument("--voice-us", default=VOICES["us"])
    parser.add_argument("--voice-uk", default=VOICES["uk"])
    parser.add_argument("--force", action="store_true", help="Regenerate existing MP3 files")
    asyncio.run(main_async(parser.parse_args()))


if __name__ == "__main__":
    main()