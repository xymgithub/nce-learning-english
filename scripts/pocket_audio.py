"""Assemble original-text clips into a single seekable MP3 per lesson/accent."""

import hashlib
import json
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

RECIPE = "pocket-pcm-s16-mono-24000-mp3-cbr56-v1"
RATE = 24000
ORIGINAL = re.compile(r"(L[1-9]\d*)\s+课文原句")


def passages(course):
    """Source order within each passage; practice never becomes narration."""
    first, _, last = course["id"].partition("_l")[2].partition("_")
    groups = {}
    for sentence in course["sentences"]:
        match = ORIGINAL.fullmatch(sentence.get("group", "").strip())
        if match:
            label = match[1]
            if not int(first) <= int(label[1:]) <= int(last or first):
                raise ValueError(f"{course['id']}: passage {label} is outside the course")
            groups.setdefault(label, []).append(sentence["id"])
    if not groups:
        raise ValueError(f"{course['id']}: mark original sentences as 'L<number> 课文原句'")
    return groups


def track_inputs(course, audio, accent, label, ids):
    folder = audio / course["id"] / accent
    files = course["audioFiles"][accent]
    clips = [folder / files.get(sid, f"{sid}.mp3") for sid in ids]
    signature = [RECIPE, [[sid, p.name, hashlib.sha256(p.read_bytes()).hexdigest()] for sid, p in zip(ids, clips)]]
    fingerprint = hashlib.sha256(json.dumps(signature).encode()).hexdigest()[:20]
    return folder / f"pocket-{label.lower()}-{fingerprint}.mp3", clips


def render_track(path, clips, ids):
    cues = []
    frames = 0
    # Decode each clip to remove MP3 encoder padding, then encode once.
    # Keep the clips' existing short speech pauses; don't insert extra gaps.
    with TemporaryDirectory(dir=path.parent) as tmp:
        pcm = Path(tmp) / "track.pcm"
        mp3 = Path(tmp) / "track.mp3"
        with pcm.open("wb") as stream:
            for sid, clip in zip(ids, clips):
                data = subprocess.check_output([
                    "ffmpeg", "-v", "error", "-xerror", "-i", str(clip),
                    "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-"
                ])
                if len(data) < RATE // 5 or len(data) % 2:
                    raise ValueError(f"Invalid narration clip: {clip}")
                cues.append({"sentenceId": sid, "startMs": round(frames * 1000 / RATE)})
                stream.write(data)
                frames += len(data) // 2
        subprocess.check_call([
            "ffmpeg", "-v", "error", "-xerror", "-f", "s16le", "-ac", "1", "-ar", str(RATE),
            "-i", str(pcm), "-c:a", "libmp3lame", "-b:a", "56k", str(mp3)
        ])
        mp3.replace(path)
    return {"file": path.name, "durationMs": round(frames * 1000 / RATE), "cues": cues}


def prepare_tracks(course, previous, audio, accents):
    old = {track["id"]: track["audio"] for track in previous.get("pocketTracks", [])}
    tracks = []
    for label, ids in passages(course).items():
        variants = {}
        for accent in accents:
            path, clips = track_inputs(course, audio, accent, label, ids)
            cached = old.get(label, {}).get(accent, {})
            if cached.get("file") == path.name and path.is_file() and path.stat().st_size > 256:
                variants[accent] = cached
            else:
                variants[accent] = render_track(path, clips, ids)
                print(f"Generated {path}")
        tracks.append({"id": label, "audio": variants})
    return tracks


def verify_tracks(course, audio, accents):
    groups = passages(course)
    tracks = course.get("pocketTracks")
    if not isinstance(tracks, list) or [track["id"] for track in tracks] != list(groups):
        raise ValueError(f"{course['id']}: missing or misordered pocket tracks")
    for track in tracks:
        label = track["id"]
        ids = groups[label]
        if set(track["audio"]) != set(accents):
            raise ValueError(f"{course['id']}/{label}: missing pocket accent")
        for accent in accents:
            path, _ = track_inputs(course, audio, accent, label, ids)
            variant = track["audio"][accent]
            if variant["file"] != path.name or not path.is_file() or path.stat().st_size <= 256:
                raise ValueError(f"Missing or outdated pocket audio: {path}")
            cues = variant["cues"]
            duration = variant["durationMs"]
            times = [cue["startMs"] for cue in cues] + [duration]
            if ([cue["sentenceId"] for cue in cues] != ids or times[0] != 0
                    or any(type(t) is not int for t in times)
                    or any(a >= b for a, b in zip(times, times[1:]))):
                raise ValueError(f"{path}: invalid pocket timing")
            media = json.loads(subprocess.check_output([
                "ffprobe", "-v", "error", "-count_frames", "-show_entries",
                "stream=codec_name,sample_rate,nb_read_frames:format=duration",
                "-of", "json", str(path)
            ]))
            streams = media["streams"]
            if (len(streams) != 1 or streams[0].get("codec_name") != "mp3"
                    or streams[0].get("sample_rate") != str(RATE)
                    or abs(float(media["format"]["duration"]) * 1000 - duration) > 80
                    # MPEG-2 Layer III at 24 kHz has 576 samples per frame.
                    or abs(int(streams[0].get("nb_read_frames", 0)) * 24 - duration) > 80):
                raise ValueError(f"{path}: invalid pocket MP3 or duration")
