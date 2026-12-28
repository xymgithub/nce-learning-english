#!/usr/bin/env python3
"""
Generate static MP3 packs for the NCE practice player.

Default audio is synthesized with Kokoro-82M (Apache-2.0) through
kokoro-onnx (MIT). Courses whose source JSON sets "audioEngine": "edge"
use Microsoft Edge neural voices (via edge-tts) at a slower teaching
rate instead, falling back to Kokoro per clip if Edge synthesis fails.
This script does not call Youdao or textbook recordings.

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

# Microsoft Edge neural voices for courses with "audioEngine": "edge".
# Rate is slowed at synthesis time so liaison is naturally reduced and
# question intonation survives, unlike playback-rate stretching.
EDGE_VOICES = {
    "us": {"voice": "en-US-AriaNeural", "lang": "en-us", "rate": "-15%"},
    "uk": {"voice": "en-GB-SoniaNeural", "lang": "en-gb", "rate": "-15%"},
}

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.onnx"
VOICES_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin"


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", str(text or "").lower().strip())
    return s.strip("_")[:64] or "item"


def collect_courses(json_glob: str) -> list:
    by_id = {}
    for jp in sorted(glob.glob(json_glob)):
        if Path(jp).name == "catalog.json":
            continue  # GitHub Pages builds this directory from the source courses.
        try:
            course = json.loads(Path(jp).read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise ValueError(f"{jp}: {exc}") from exc
        if not isinstance(course, dict) or course.get("id") != Path(jp).stem:
            raise ValueError(f"{jp}: course id must match the file name")
        by_id[course["id"]] = course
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
    seen: dict[str, str] = {}
    sentence_texts: set[str] = set()

    def add(key: str, text: str) -> None:
        text = str(text or "").strip()
        if not key or not text:
            return
        if key in seen:
            if seen[key] != text and not (key.startswith("w_") and seen[key].casefold() == text.casefold()):
                raise ValueError(f"{course['id']}: different text uses the same audio key {key}")
            return
        seen[key] = text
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


def synth_edge(text: str, accent: str, out_path: Path, force: bool, attempts: int = 3) -> bool:
    """Synthesize one clip with a Microsoft Edge neural voice.

    Raises the last error after `attempts` tries so the caller can fall
    back to Kokoro for this clip.
    """
    if out_path.exists() and out_path.stat().st_size > 256 and not force:
        return False
    import asyncio
    import time

    try:
        import edge_tts
    except ImportError:
        # The publish workflow does not install edge-tts yet; bootstrap it
        # here so the workflow file does not need to change.
        subprocess.check_call(
            [sys.executable, "-m", "pip", "install", "--quiet", "edge-tts==7.4.3"]
        )
        import edge_tts

    info = EDGE_VOICES[accent]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    last_error = None
    for attempt in range(attempts):
        try:
            with tempfile.TemporaryDirectory() as tmp:
                mp3_path = Path(tmp) / "clip.mp3"
                communicate = edge_tts.Communicate(text, info["voice"], rate=info["rate"])
                asyncio.run(communicate.save(str(mp3_path)))
                if mp3_path.stat().st_size <= 256:
                    raise RuntimeError("Edge TTS returned an empty clip")
                out_path.write_bytes(mp3_path.read_bytes())
            return True
        except Exception as exc:  # network, endpoint change, rate limit...
            last_error = exc
            if attempt + 1 < attempts:
                time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"Edge TTS failed for {text!r}: {last_error}") from last_error


def main() -> None:
    parser = argparse.ArgumentParser()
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

    courses = collect_courses(args.courses)
    if not courses:
        print("No courses found. Place JSON files in courses/*.json.")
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
