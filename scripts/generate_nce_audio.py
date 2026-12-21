#!/usr/bin/env python3
"""
Generate static MP3 packs for the NCE practice player.

Audio is synthesized with Kokoro-82M (Apache-2.0) through kokoro-onnx (MIT).
This script does not call edge-tts, Youdao, or textbook recordings.

Output layout expected by index.html:
  ./audio/<course_id>/<us|uk>/<sentence_id>.mp3
  ./audio/<course_id>/<us|uk>/w_<slug>.mp3
  ./audio/<course_id>/<us|uk>/p_<slug>.mp3

Usage:
  python3 scripts/generate_nce_audio.py --accent both
  python3 scripts/generate_nce_audio.py --accent both --force
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

VOICES = {
    "us": {"voice": "af_heart", "lang": "en-us"},
    "uk": {"voice": "bf_emma", "lang": "en-gb"},
}

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.onnx"
VOICES_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin"


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", str(text or "").lower().strip())
    return s.strip("_")[:64] or "item"


def load_courses_from_html(html_path: str) -> list:
    text = Path(html_path).read_text(encoding="utf-8")
    m = re.search(r"const\s+BUILTIN_COURSES\s*=\s*(\[[\s\S]*?\n\s*\]);", text)
    if not m:
        return []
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
            for course in load_courses_from_html(hp):
                if isinstance(course, dict) and course.get("id"):
                    by_id[course["id"]] = course
    for jp in sorted(glob.glob(json_glob)):
        try:
            course = json.loads(Path(jp).read_text(encoding="utf-8"))
            if isinstance(course, dict) and course.get("id"):
                by_id[course["id"]] = course
        except Exception as exc:
            print(f"[WARN] Failed to load {jp}: {exc}")
    return list(by_id.values())


def grammar_examples(course: dict) -> list[str]:
    texts = []
    grammar = course.get("grammar") or course.get("grammarNotes") or []
    for item in grammar:
        examples = item.get("examples") if isinstance(item, dict) else None
        if not examples and isinstance(item, dict) and item.get("example"):
            examples = [item.get("example")]
        for example in examples or []:
            if isinstance(example, str):
                text = example.strip()
            elif isinstance(example, dict):
                text = str(example.get("en") or "").strip()
            else:
                text = ""
            if text:
                texts.append(text)
    return texts


def collect_items(course: dict) -> list[tuple[str, str]]:
    items: list[tuple[str, str]] = []
    seen: set[str] = set()
    sentence_texts: set[str] = set()

    def add(key: str, text: str) -> None:
        text = str(text or "").strip()
        if not key or not text or key in seen:
            return
        seen.add(key)
        items.append((key, text))

    for sentence in course.get("sentences") or []:
        sid = str(sentence.get("id") or "").strip()
        en = str(sentence.get("en") or "").strip()
        if sid and en:
            add(sid, en)
            sentence_texts.add(en)

    def add_word(word: str) -> None:
        word = str(word or "").strip()
        if word:
            add(f"w_{slugify(word)}", word)

    for vocab in course.get("vocab") or []:
        add_word(vocab.get("word"))
        example = str(vocab.get("example") or "").strip()
        if example and example not in sentence_texts:
            add(f"p_{slugify(example)}", example)

    word_dict = course.get("wordDict") or {}
    if isinstance(word_dict, dict):
        for key, entry in word_dict.items():
            add_word(key)
            if isinstance(entry, dict) and entry.get("base"):
                add_word(entry.get("base"))

    for example in grammar_examples(course):
        if example not in sentence_texts:
            add(f"p_{slugify(example)}", example)

    return items


def ensure_model(model_dir: Path) -> tuple[Path, Path]:
    model_dir.mkdir(parents=True, exist_ok=True)
    model_path = model_dir / "kokoro-v1.0.onnx"
    voices_path = model_dir / "voices-v1.0.bin"
    for url, dest in ((MODEL_URL, model_path), (VOICES_URL, voices_path)):
        if dest.exists() and dest.stat().st_size > 1024:
            continue
        print(f"Downloading {dest.name} ...")
        subprocess.check_call(["curl", "-fsSL", "-o", str(dest), url])
    return model_path, voices_path


def synth_one(kokoro, text: str, voice: str, lang: str, out_path: Path, force: bool) -> bool:
    if out_path.exists() and out_path.stat().st_size > 256 and not force:
        return False
    out_path.parent.mkdir(parents=True, exist_ok=True)
    samples, sample_rate = kokoro.create(text, voice=voice, speed=1.0, lang=lang)
    with tempfile.TemporaryDirectory() as tmp:
        wav_path = Path(tmp) / "clip.wav"
        mp3_path = Path(tmp) / "clip.mp3"
        import soundfile as sf

        sf.write(str(wav_path), samples, sample_rate)
        subprocess.check_call(
            [
                "ffmpeg", "-y", "-i", str(wav_path),
                "-codec:a", "libmp3lame", "-q:a", "4",
                str(mp3_path),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        out_path.write_bytes(mp3_path.read_bytes())
    return True


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--html", default="", help="HTML file containing BUILTIN_COURSES")
    parser.add_argument("--courses", default="courses/*.json", help="Glob for course JSON files")
    parser.add_argument("--out", default="audio", help="Output audio directory")
    parser.add_argument("--accent", choices=["us", "uk", "both"], default="both")
    parser.add_argument("--voice-us", default=VOICES["us"]["voice"])
    parser.add_argument("--voice-uk", default=VOICES["uk"]["voice"])
    parser.add_argument("--model-dir", default=os.environ.get("KOKORO_MODEL_DIR", ".cache/kokoro"))
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    try:
        from kokoro_onnx import Kokoro
    except ImportError:
        print("Missing kokoro-onnx. Run: pip install kokoro-onnx soundfile", file=sys.stderr)
        sys.exit(1)

    html_candidates = [args.html] if args.html else ["index.html"]
    courses = collect_courses(args.courses, html_candidates)
    if not courses:
        print("No courses found. Pass --html index.html or place JSON files in courses/*.json.")
        sys.exit(1)

    model_path, voices_path = ensure_model(Path(args.model_dir))
    kokoro = Kokoro(str(model_path), str(voices_path))
    accents = ["us", "uk"] if args.accent == "both" else [args.accent]
    generated = 0
    skipped = 0

    for course in courses:
        cid = course["id"]
        items = collect_items(course)
        print(f"\n==> Course: {cid} ({len(items)} clips)")
        for acc in accents:
            voice = args.voice_us if acc == "us" else args.voice_uk
            lang = VOICES[acc]["lang"]
            out_dir = Path(args.out) / cid / acc
            for key, text in items:
                out_path = out_dir / f"{key}.mp3"
                if synth_one(kokoro, text, voice, lang, out_path, args.force):
                    generated += 1
                    print(f"  [NEW] {cid}/{acc}/{key}.mp3")
                else:
                    skipped += 1

    print(f"\nDone! Generated: {generated} MP3 files, Skipped existing: {skipped}")


if __name__ == "__main__":
    main()
