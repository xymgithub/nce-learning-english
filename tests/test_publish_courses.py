import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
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
            "sentences": [{"id": "s1", "en": "All ready.", "zh": "都准备好了。"}],
            "vocab": [{"word": "ready"}],
        }

    def synth(self, text, voice, file):
        self.generated.append((text, voice["lang"], file))
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(b"mp3" * 100)

    def publish(self, synth=None):
        release([self.course], self.released, self.audio, synth or self.synth)
        return verify(self.released, self.audio)[self.course["id"]]

    def test_release_uses_both_accents_and_only_regenerates_changed_english(self):
        original = self.publish()
        self.assertEqual(len(self.generated), 4)
        self.course["sentences"][0]["zh"] = "准备妥当了。"
        translation = self.publish()
        self.assertEqual(translation["audioFiles"], original["audioFiles"])
        self.assertEqual(len(self.generated), 4)

        self.course["sentences"][0]["en"] = "We are ready."
        changed = self.publish()
        self.assertEqual(len(self.generated), 6)
        for accent in ("us", "uk"):
            self.assertNotEqual(changed["audioFiles"][accent]["s1"], original["audioFiles"][accent]["s1"])
            self.assertEqual(changed["audioFiles"][accent]["w_ready"], original["audioFiles"][accent]["w_ready"])
            self.assertTrue((self.audio / self.course["id"] / accent / original["audioFiles"][accent]["s1"]).exists())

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
        self.assertEqual(len(self.generated), 5)
        self.publish()
        self.assertEqual(len(self.generated), 6)  # Reuse the US file already completed.

    def test_edge_engine_regenerates_only_that_course(self):
        other = {
            "id": "nce2_l2",
            "dataVersion": 1,
            "sentences": [{"id": "s1", "en": "All ready.", "zh": "都准备好了。"}],
            "vocab": [{"word": "ready"}],
        }
        release([self.course, other], self.released, self.audio, self.synth)
        self.assertEqual(len(self.generated), 8)
        before = verify(self.released, self.audio)

        self.course["audioEngine"] = "edge"
        self.course["dataVersion"] = 2
        release([self.course, other], self.released, self.audio, self.synth)
        after = verify(self.released, self.audio)
        # Only the edge course regenerated (2 items x 2 accents).
        self.assertEqual(len(self.generated), 12)
        self.assertEqual(after["nce2_l2"]["audioFiles"], before["nce2_l2"]["audioFiles"])
        self.assertNotEqual(after["nce2_l1"]["audioFiles"], before["nce2_l1"]["audioFiles"])
        self.assertIn("edge", after["nce2_l1"]["audioRecipe"])

        # Republishing unchanged edge course reuses its audio.
        release([self.course, other], self.released, self.audio, self.synth)
        self.assertEqual(len(self.generated), 12)

    def test_release_verification_detects_a_missing_mp3(self):
        published = self.publish()
        (self.audio / self.course["id"] / "uk" / published["audioFiles"]["uk"]["s1"]).unlink()
        with self.assertRaisesRegex(ValueError, "Missing audio"):
            verify(self.released, self.audio)


if __name__ == "__main__":
    unittest.main()
