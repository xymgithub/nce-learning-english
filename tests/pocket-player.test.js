const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createPlayer, resumeAt, reviewSentences, tracksFor } = require("../js/pocket-player");

const first = require("../published/nce1_l29_30.json");
const second = require("../published/nce1_l31_32.json");
const variant = (course, accent) => {
  const track = tracksFor(course)[0];
  return { ...track.audio[accent], id: track.id, courseId: course.id, url: `./${track.audio[accent].file}`, rate: 0.8 };
};
const us = variant(first, "us");
const uk = variant(first, "uk");
const mark = (overrides = {}) => ({ trackId: us.id, file: us.file, sentenceId: "s2", time: us.cues[1].startMs / 1000 + 0.4,
  finished: false, ...overrides });

test("releases contain both accents and only the ordered original dialogue", () => {
  for (const [course, lesson, count] of [[first, "L29", 9], [second, "L31", 13]]) {
    const [track] = tracksFor(course);
    assert.equal(tracksFor(course).length, 1);
    assert.equal(track.id, lesson);
    const ids = Array.from({ length: count }, (_, i) => `s${i + 1}`);
    for (const accent of ["us", "uk"]) assert.deepEqual(track.audio[accent].cues.map((cue) => cue.sentenceId), ids);
    assert.notEqual(track.audio.us.durationMs, track.audio.uk.durationMs);
    const broken = structuredClone(course);
    broken.pocketTracks[0].audio.uk.cues[1].startMs = 0;
    assert.deepEqual(tracksFor(broken), []);
  }
});

test("resume uses exact time only for the same audio; changes use stable sentence IDs", () => {
  const saved = mark();
  const updated = { ...us, file: us.file.replace(/[0-9a-f]{20}/, "0".repeat(20)), cues: [us.cues[0], ...us.cues.slice(2)] };
  assert.deepEqual(resumeAt(us, saved), { time: saved.time, finished: false });
  assert.deepEqual(resumeAt(uk, saved), { time: uk.cues[1].startMs / 1000, finished: false });
  assert.deepEqual(resumeAt(updated, saved), { time: 0, finished: false });
  assert.deepEqual(resumeAt(us, mark({ time: 10000 })), { time: us.cues[1].startMs / 1000, finished: false });
  assert.deepEqual(resumeAt(us, mark({ finished: true })), { time: us.durationMs / 1000, finished: true });
  assert.deepEqual(resumeAt(uk, mark({ finished: true })), { time: 0, finished: false });
  assert.deepEqual(resumeAt(us, undefined), { time: 0, finished: false });
});

test("only real, applicable sentence-level mistakes are offered for replay", () => {
  const error = (sid, answer, courseId = first.id) => [`recite:${first.id}:${sid}`, { answer, kind: "recite", courseId, wrongCount: 1 }];
  const errors = Object.fromEntries([
    error("s1", first.sentences[0].en), error("s2", "An outdated sentence."),
    error("s3", first.sentences[2].en, second.id), error("s10", first.sentences[9].en)
  ]);
  assert.deepEqual(reviewSentences(first, us, errors).map((s) => s.id), ["s1"]);
  assert.deepEqual(reviewSentences(first, us, {}), []);
});

class AudioStub extends EventTarget {
  src = "";
  currentTime = 0;
  readyState = 0;
  duration = NaN;
  paused = true;
  ended = false;
  starts = 0;
  getAttribute() { return this.src; }
  event(type) { this.dispatchEvent(new Event(type)); }
  load() { this.readyState = 0; this.currentTime = 0; this.error = null; }
  play() { this.paused = false; this.ended = false; this.starts++; return Promise.resolve(); }
  pause() { this.paused = true; this.event("pause"); }
  ready(duration) { this.duration = duration; this.readyState = 1; this.event("loadedmetadata"); }
}

test("one media load resumes after metadata, continues on native pause, and stops at the end", () => {
  const audio = new AudioStub();
  const saves = [];
  const controller = createPlayer({ claim: () => audio, canPlay: () => true,
    save: (id, value) => saves.push([id, value]), update: () => {} });
  const saved = mark();
  controller.select(us, saved);
  controller.play();
  assert.equal(audio.starts, 1); // play() called in the gesture, before metadata
  assert.equal(audio.src, us.url);
  controller.checkpoint();
  assert.equal(saves.length, 0); // Keep the stored position while loading.
  audio.seekable = { length: 0 };
  audio.ready(us.durationMs / 1000);
  audio.event("timeupdate");
  assert.equal(audio.currentTime, 0);
  assert.equal(saves.length, 0);
  audio.seekable = { length: 1, start: () => 0, end: () => audio.duration };
  audio.event("progress");
  audio.event("playing");
  assert.equal(audio.currentTime, saved.time);
  assert.equal(audio.playbackRate, us.rate);
  assert.equal(audio.loop, false);

  audio.currentTime = us.cues[2].startMs / 1000 + 0.2;
  audio.event("timeupdate");
  audio.pause(); // Native interruption, not the in-page button.
  assert.equal(controller.view().status, "paused");
  assert.equal(saves.at(-1)[1].sentenceId, "s3");
  controller.play();
  audio.event("playing");
  assert.equal(audio.currentTime, saves.at(-1)[1].time);
  audio.ended = audio.paused = true;
  audio.event("ended");
  assert.equal(controller.view().finished, true);
  assert.equal(saves.at(-1)[1].finished, true);
  assert.equal(audio.starts, 2);

  controller.release();
  audio.event("playing");
  assert.equal(controller.view().status, "finished");
  assert.equal(controller.view().ownsAudio, false);
});

test("a stale play rejection and release after restore cannot rewrite the new progress", async () => {
  const audio = new AudioStub();
  const saves = [];
  let rejectPlay;
  audio.play = () => new Promise((resolve, reject) => { rejectPlay = reject; });
  const controller = createPlayer({ claim: () => audio, canPlay: () => true,
    save: (id, value) => saves.push(value), update: () => {} });
  controller.select(us, mark());
  controller.play();
  audio.ready(us.durationMs / 1000);
  audio.currentTime = 5;
  controller.release({ savePosition: false });
  rejectPlay(new Error("old play attempt failed"));
  await Promise.resolve();
  assert.equal(controller.view().status, "paused");
  assert.deepEqual(saves, []);
});
