import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pocket_audio import passages
from publish_courses import release, verify


class PublishTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.released, self.audio = root / "published", root / "audio"
        self.generated = []
        self.course = {
            "id": "nce2_l1",
            "dataVersion": 1,
            "sentences": [
                {"id": "s1", "en": "All ready.", "zh": "都准备好了。", "group": "L1 课文原句"},
                {"id": "s2", "en": "Let's go.", "group": "L1 课文原句"},
                {"id": "s3", "en": "A drill.", "group": "L1 操练"},
            ],
            "vocab": [{"word": "ready"}],
        }

    def synth(self, text, voice, file):
        self.generated.append((text, voice["lang"], file))
        file.parent.mkdir(parents=True, exist_ok=True)
        accent = "uk" if voice["lang"] == "en-gb" else "us"
        shutil.copyfile(ROOT / "audio" / "nce1_l29_30" / accent / "s1.mp3", file)

    def publish(self, synth=None):
        release([self.course], self.released, self.audio, synth or self.synth)
        return verify(self.released, self.audio)[self.course["id"]]

    def test_release_uses_both_accents_and_only_regenerates_changed_english(self):
        original = self.publish()
        self.assertEqual(len(self.generated), 8)
        self.assertEqual([track["id"] for track in original["pocketTracks"]], ["L1"])
        original_audio = original["pocketTracks"][0]["audio"]
        for variant in original_audio.values():
            self.assertEqual([cue["sentenceId"] for cue in variant["cues"]], ["s1", "s2"])
            self.assertEqual(variant["cues"][0]["startMs"], 0)
            self.assertAlmostEqual(variant["durationMs"], 2 * variant["cues"][1]["startMs"], delta=1)
        self.assertNotEqual(original_audio["us"]["cues"], original_audio["uk"]["cues"])

        self.course["sentences"][0]["zh"] = "准备妥当了。"
        translation = self.publish()
        self.assertEqual(translation["audioFiles"], original["audioFiles"])
        self.assertEqual(translation["pocketTracks"], original["pocketTracks"])
        self.assertEqual(len(self.generated), 8)
        self.course["sentences"][2]["en"] = "A revised drill."
        practice_only = self.publish()
        self.assertEqual(practice_only["pocketTracks"], original["pocketTracks"])
        self.assertEqual(len(self.generated), 10)

        self.course["sentences"][0]["en"] = "We are ready."
        changed = self.publish()
        self.assertEqual(len(self.generated), 12)
        for accent in ("us", "uk"):
            self.assertNotEqual(changed["audioFiles"][accent]["s1"], original["audioFiles"][accent]["s1"])
            self.assertEqual(changed["audioFiles"][accent]["w_ready"], original["audioFiles"][accent]["w_ready"])
            self.assertTrue((self.audio / self.course["id"] / accent / original["audioFiles"][accent]["s1"]).exists())
            self.assertNotEqual(changed["pocketTracks"][0]["audio"][accent]["file"], original_audio[accent]["file"])
            self.assertTrue((self.audio / self.course["id"] / accent / original_audio[accent]["file"]).exists())

    def test_failed_synthesis_does_not_replace_the_previous_course(self):
        self.publish()
        path = self.released / "nce2_l1.json"
        self.course["sentences"][0]["en"] = "We are ready."

        def fail_uk(text, voice, file):
            if voice["lang"] == "en-gb":
                raise RuntimeError("synthesis failed")
            self.synth(text, voice, file)

        with self.assertRaisesRegex(RuntimeError, "synthesis failed"):
            self.publish(fail_uk)
        self.assertEqual(json.loads(path.read_text())["sentences"][0]["en"], "All ready.")
        self.assertEqual(len(self.generated), 9)
        self.publish()
        self.assertEqual(len(self.generated), 10)  # Reuse the US file already completed.

    def test_release_verification_detects_a_missing_mp3(self):
        published = self.publish()
        (self.audio / self.course["id"] / "uk" / published["audioFiles"]["uk"]["s1"]).unlink()
        with self.assertRaisesRegex(ValueError, "Missing audio"):
            verify(self.released, self.audio)

    def test_verify_detects_a_missing_pocket_track_and_bad_timing(self):
        published = self.publish()
        variant = published["pocketTracks"][0]["audio"]["uk"]
        file = self.audio / self.course["id"] / "uk" / variant["file"]
        original = file.read_bytes()
        file.unlink()
        with self.assertRaisesRegex(ValueError, "Missing or outdated pocket audio"):
            verify(self.released, self.audio)
        file.write_bytes(original)
        variant["cues"][1]["startMs"] = 0
        (self.released / "nce2_l1.json").write_text(json.dumps(published))
        with self.assertRaisesRegex(ValueError, "invalid pocket timing"):
            verify(self.released, self.audio)

    def test_groups_multiple_original_passages_in_span_but_requires_explicit_marking(self):
        self.course["id"] = "nce1_l10_11"
        first, second, drill = self.course["sentences"]
        first["group"] = "L10 课文原句"
        second["group"] = "L11 课文原句"
        self.assertEqual(passages(self.course), {"L10": ["s1"], "L11": ["s2"]})
        second["group"] = "L12 课文原句"
        with self.assertRaisesRegex(ValueError, "outside the course"):
            passages(self.course)
        self.course["sentences"] = [drill]
        with self.assertRaisesRegex(ValueError, "mark original sentences"):
            passages(self.course)

    def test_long_single_lesson_produces_one_continuous_track_per_accent(self):
        # Exercise a representative long release without adding any real course or downloading Kokoro.
        fixture_dir = self.audio.parent
        self.course["sentences"] = [
            {"id": f"s{i}", "en": f"Sample sentence {i}.", "group": "L1 课文原句"}
            for i in range(1, 49)
        ] + [{"id": "s49", "en": "Excluded practice.", "group": "L1 操练"}]
        for accent, length in (("us", 10), ("uk", 10.25)):
            subprocess.check_call([
                "ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"sine=frequency=440:duration={length}",
                "-ar", "24000", str(fixture_dir / f"{accent}.mp3")
            ])

        def synth(_text, voice, file):
            file.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(fixture_dir / ("uk.mp3" if voice["lang"] == "en-gb" else "us.mp3"), file)

        published = self.publish(synth)
        self.assertEqual([track["id"] for track in published["pocketTracks"]], ["L1"])
        for accent, length in (("us", 10000), ("uk", 10250)):
            variant = published["pocketTracks"][0]["audio"][accent]
            self.assertEqual(variant["durationMs"], 48 * length)
            self.assertEqual(variant["cues"][-1], {"sentenceId": "s48", "startMs": 47 * length})


if __name__ == "__main__":
    unittest.main()
