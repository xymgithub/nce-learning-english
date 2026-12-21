#!/usr/bin/env python3
"""Prepare complete static course releases for branch-based GitHub Pages."""

import argparse
import hashlib
import json
import os
import re
from pathlib import Path

from generate_nce_audio import VOICES, collect_courses, collect_items, ensure_model, synth_one
from pocket_audio import passages, prepare_tracks, verify_tracks

# Change when the model, voices, synthesis dependencies or encoding recipe changes.
RECIPE = "kokoro-model-v1.1-kokoro-onnx0.6.1-mp3q4-v1"
ID = re.compile(r"nce[1-9]\d*_l[1-9]\d*(?:_[1-9]\d*)?")
KEY = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]*")


def published_courses(directory):
    return {c["id"]: c for c in collect_courses(str(directory / "*.json"))}


def audio_items(course):
    items = dict(collect_items(course))
    for sentence in course["sentences"]:
        key = sentence["id"]
        if not KEY.fullmatch(key) or key.startswith(("w_", "p_", "pocket-")):
            raise ValueError(f"{course['id']}: invalid sentence audio key {key}")
    return items


def mp3_exists(path):
    return path.is_file() and path.stat().st_size > 256


def valid_audio_name(key, name):
    return isinstance(name, str) and re.fullmatch(rf"{re.escape(key)}(?:-[a-f0-9]{{20}})?\.mp3", name)


def verify(released, audio):
    courses = published_courses(released)
    verify_courses(courses, audio)
    return courses


def verify_courses(courses, audio):
    if not courses:
        raise ValueError("No complete course releases")
    for cid, course in courses.items():
        if not ID.fullmatch(cid) or not isinstance(course.get("audioRecipe"), str):
            raise ValueError(f"{cid}: invalid release metadata")
        for accent in VOICES:
            links = course["audioFiles"][accent]
            for key in audio_items(course):
                name = links.get(key, f"{key}.mp3")
                if not valid_audio_name(key, name):
                    raise ValueError(f"{cid}/{accent}/{key}: invalid audio path")
                if not mp3_exists(audio / cid / accent / name):
                    raise ValueError(f"Missing audio: {cid}/{accent}/{name}")
        verify_tracks(course, audio, VOICES)


def release(sources, released, audio, synthesize, *, bootstrap=False):
    old = published_courses(released)
    if bootstrap and old:
        raise ValueError("Bootstrapping is only for the initial migration of the existing MP3s")
    if not sources:
        raise ValueError("No source courses")
    results = {}
    for course in sources:
        cid = course["id"]
        if not ID.fullmatch(cid):
            raise ValueError(f"Invalid course id: {cid}")
        passages(course)
        previous = old.get(cid, {})
        same_recipe = previous.get("audioRecipe") == RECIPE
        prior_items = audio_items(previous) if same_recipe else {}
        items = audio_items(course)
        audio_files = {}
        for accent, voice in VOICES.items():
            links = {}
            for key, text in items.items():
                default_name = f"{key}.mp3"
                folder = audio / cid / accent
                former_name = previous.get("audioFiles", {}).get(accent, {}).get(key, default_name)
                if bootstrap:
                    name = default_name
                    if not mp3_exists(folder / name):
                        raise ValueError(f"Missing original MP3: {folder / name}")
                elif prior_items.get(key) == text and valid_audio_name(key, former_name) and mp3_exists(folder / former_name):
                    name = former_name
                else:
                    fingerprint = hashlib.sha256(
                        json.dumps([RECIPE, voice["voice"], voice["lang"], text], ensure_ascii=False).encode("utf-8")
                    ).hexdigest()[:20]
                    name = f"{key}-{fingerprint}.mp3"
                    if not mp3_exists(folder / name):
                        synthesize(text, voice, folder / name)
                    if not mp3_exists(folder / name):
                        raise ValueError(f"Audio generation did not produce: {folder / name}")
                if name != default_name:
                    links[key] = name
            audio_files[accent] = links
        results[cid] = {**course, "audioRecipe": RECIPE, "audioFiles": audio_files}
        results[cid]["pocketTracks"] = prepare_tracks(results[cid], previous, audio, VOICES)

    # Do not replace any previous course JSON until all media has been checked.
    verify_courses(results, audio)
    released.mkdir(parents=True, exist_ok=True)
    for cid, data in results.items():
        path = released / f"{cid}.json"
        payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"
        if not path.exists() or path.read_text(encoding="utf-8") != payload:
            path.write_text(payload, encoding="utf-8")
    for cid in old.keys() - results.keys():
        (released / f"{cid}.json").unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, default=Path("courses"))
    parser.add_argument("--published", type=Path, default=Path("published"))
    parser.add_argument("--audio", type=Path, default=Path("audio"))
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--bootstrap", action="store_true", help="Only for the initial migration of trusted audio")
    args = parser.parse_args()
    if args.verify:
        verify(args.published, args.audio)
        return
    kokoro = None

    def synthesize(text, voice, path):
        nonlocal kokoro
        if kokoro is None:
            from kokoro_onnx import Kokoro

            model, voices = ensure_model(Path(os.environ.get("KOKORO_MODEL_DIR", ".cache/kokoro")))
            kokoro = Kokoro(str(model), str(voices))
        synth_one(kokoro, text, voice["voice"], voice["lang"], path, force=True)
        print(f"Generated {path}")

    release(
        collect_courses(str(args.sources / "*.json")),
        args.published,
        args.audio,
        synthesize,
        bootstrap=args.bootstrap,
    )


if __name__ == "__main__":
    main()
