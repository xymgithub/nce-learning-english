const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const Logic = require("../js/learning-logic");
const { parseBackup } = require("../js/progress-store");

const root = join(__dirname, "..");
const courses = readdirSync(join(root, "courses"))
  .filter((name) => name.startsWith("nce") && name.endsWith(".json"))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(root, "courses", name), "utf8")));

test("local date uses local calendar fields, not UTC", () => {
  assert.equal(Logic.localDateKey(new Date(2026, 11, 28, 0, 30)), "2026-12-28");
  assert.equal(Logic.localDateKey(new Date(2027, 0, 2, 23, 59)), "2027-01-02");
});

test("shadow mode and repeat migrate independently from legacy prefs", () => {
  assert.deepEqual(Logic.migrateShadowPrefs({ shadowRepeatOne: true, shadowLoopTarget: 3 }), { mode: "single", repeat: 3 });
  assert.deepEqual(Logic.migrateShadowPrefs({ shadowRepeatOne: false, shadowLoopTarget: 0 }), { mode: "single", repeat: 1 });
  assert.deepEqual(Logic.migrateShadowPrefs({ shadowMode: "step", shadowRepeat: 5, shadowRepeatOne: true, shadowLoopTarget: 2 }), { mode: "step", repeat: 5 });
  assert.deepEqual(Logic.migrateShadowPrefs({ shadowMode: "bad", shadowRepeat: 4 }), { mode: "sequence", repeat: 1 });
});

test("review schedule cannot advance before due and reaches 1/3/7 before graduation", () => {
  const day = Logic.DAY_MS;
  let result = Logic.reviewSchedule({}, "wrong", 1000, { isNew: true });
  assert.equal(result.action, "schedule");
  assert.equal(result.item.nextReviewAt, 1000);

  result = Logic.reviewSchedule(result.item, "correct", 1000);
  assert.equal(result.days, 1);
  assert.equal(result.item.nextReviewAt, 1000 + day);

  const early = Logic.reviewSchedule(result.item, "correct", 1000 + day - 1);
  assert.equal(early.action, "unchanged");
  assert.deepEqual(early.item, result.item);

  result = Logic.reviewSchedule(result.item, "correct", 1000 + day);
  assert.equal(result.days, 3);
  result = Logic.reviewSchedule(result.item, "correct", 1000 + 4 * day);
  assert.equal(result.days, 7);
  result = Logic.reviewSchedule(result.item, "correct", 1000 + 11 * day);
  assert.equal(result.action, "graduate");

  const hinted = Logic.reviewSchedule({ stage: 2, streak: 2, nextReviewAt: 0 }, "hinted", 5000);
  assert.equal(hinted.days, 1);
  assert.equal(hinted.item.stage, 0);
});

test("MCQ shuffle is stable within a seed and preserves answer mapping", () => {
  const options = ["wrong A", "correct", "wrong C", "wrong D"];
  const first = Logic.shuffledIndices(options.length, "course:q1:round");
  const second = Logic.shuffledIndices(options.length, "course:q1:round");
  assert.deepEqual(first, second);
  assert.deepEqual([...first].sort(), [0, 1, 2, 3]);
  const displayed = first.map((index) => options[index]);
  assert.equal(displayed[first.indexOf(1)], "correct");
});

test("quick quiz filter includes unseen and wrong but not correct", () => {
  const quiz = [
    { id: "q1", tag: "A" },
    { id: "q2", tag: "A" },
    { id: "q3", tag: "B" },
    { id: "q4", tag: "B" }
  ];
  const results = {
    q2: { correct: false },
    q3: { correct: true },
    q4: { correct: false, quality: "hinted" }
  };
  assert.deepEqual(Logic.quizIdsForFilter(quiz, results, "NOT_CORRECT", "ALL"), ["q1", "q2", "q4"]);
  assert.deepEqual(Logic.quizIdsForFilter(quiz, results, "NOT_CORRECT", "A"), ["q1", "q2"]);
});

test("speech transcript merge keeps committed text across recognition restarts", () => {
  const committed = Logic.mergeSpeechTranscript("Hello world", "this is", "");
  assert.equal(committed, "Hello world this is");
  assert.equal(Logic.mergeSpeechTranscript(committed, "", "a test"), "Hello world this is a test");
  assert.equal(Logic.isFatalSpeechError("not-allowed"), true);
  assert.equal(Logic.isFatalSpeechError("no-speech"), false);
});

test("resume state is sanitized and clamped", () => {
  assert.deepEqual(Logic.sanitizeResume({
    lastTab: "quiz", shadowIdx: 99, reciteIdx: -2, reciteMode: "scramble",
    quizFilter: "NOT_CORRECT", quizTag: "some", quizIdx: 4,
    quizShuffleSeed: "seed", errorFilter: "DUE", errorSourceFilter: "quiz", updatedAt: 123
  }, { sentences: 10, quiz: 5 }), {
    lastTab: "quiz", shadowIdx: 9, reciteIdx: 0, reciteMode: "scramble",
    quizFilter: "NOT_CORRECT", quizTag: "some", quizIdx: 4,
    quizShuffleSeed: "seed", errorFilter: "DUE", errorSourceFilter: "quiz", updatedAt: 123
  });
  assert.equal(Logic.sanitizeResume({ lastTab: "bad" }).lastTab, "overview");
});

test("vocab progress and recording keys are real and sentence-bound", () => {
  assert.deepEqual(
    Logic.vocabProgress([{ word: "put on" }, { word: "tree" }], { put_on: true }),
    { done: 1, total: 2, pct: 50 }
  );
  assert.notEqual(
    Logic.recordingKey("shadow", "course-a", "s1"),
    Logic.recordingKey("shadow", "course-a", "s2")
  );
  assert.notEqual(
    Logic.recordingKey("shadow", "course-a", "s1"),
    Logic.recordingKey("recite", "course-a", "s1")
  );
});

test("course dose keeps core text plus at most 12 representative practice sentences", () => {
  for (const course of courses) {
    const dose = Logic.courseDose(course);
    const again = Logic.courseDose(course);
    assert.deepEqual(dose, again, course.id);
    assert.equal(dose.coreTotal, course.sentences.filter(Logic.isCoreSentence).length, course.id);
    assert.ok(dose.practiceTotal <= 12, course.id);
    assert.equal(dose.requiredTotal, dose.coreTotal + dose.practiceTotal, course.id);
    assert.equal(dose.requiredTotal + dose.extensionTotal, course.sentences.length, course.id);
    assert.ok(dose.coreIds.every((id) => dose.requiredIds.includes(id)), course.id);
  }

  const l43 = courses.find((course) => course.id === "nce1_l43_44");
  const dose43 = Logic.courseDose(l43);
  const numberIds = l43.sentences.filter((sentence) => sentence.group.includes("数字")).map((sentence) => sentence.id);
  assert.ok(dose43.practiceIds.filter((id) => numberIds.includes(id)).length <= 2);
  assert.equal(dose43.requiredTotal, 29);
  assert.equal(dose43.extensionTotal, 37);
});

test("dose selection keeps Yes/No groups together and excludes known contradictory drills", () => {
  const l33 = courses.find((course) => course.id === "nce1_l33_34");
  const dose33 = Logic.courseDose(l33);
  for (const id of ["s41", "s42", "s43"]) assert.ok(!dose33.requiredIds.includes(id));
  assert.ok(["s51", "s52", "s53", "s54"].every((id) => dose33.practiceIds.includes(id)));

  const l41 = courses.find((course) => course.id === "nce1_l41_42");
  const dose41 = Logic.courseDose(l41);
  for (const id of ["s60", "s61", "s62"]) assert.ok(!dose41.requiredIds.includes(id));

  for (const course of courses) {
    const dose = Logic.courseDose(course);
    const required = new Set(dose.requiredIds);
    for (const sentence of course.sentences) {
      if (!required.has(sentence.id) || Logic.isCoreSentence(sentence)) continue;
      assert.ok(!/^(yes|no)\b/i.test(sentence.en) || course.sentences.some((candidate) =>
        required.has(candidate.id) && candidate.group === sentence.group && candidate.en.trim().endsWith("?")
      ), `${course.id} ${sentence.id} is an isolated answer`);
    }
  }
});

test("new backup fields round-trip and old backups still parse", () => {
  const parsed = parseBackup({
    format: "nce-learning-progress",
    version: 1,
    meta: {
      shadowMode: "step",
      shadowRepeat: 3,
      globalErrors: {
        "quiz:c:q1": { key: "quiz:c:q1", title: "Q", stage: 1, nextReviewAt: 123 }
      }
    },
    progress: {
      nce1_l43_44: {
        shadowDone: { s1: true },
        vocabSeen: { tree: true },
        quizResults: { q1: { correct: false, quality: "hinted" } },
        resume: { lastTab: "shadow", shadowIdx: 4, quizShuffleSeed: "seed" }
      }
    }
  });
  assert.equal(parsed.meta.shadowMode, "step");
  assert.equal(parsed.progress.nce1_l43_44.resume.shadowIdx, 4);
  assert.equal(parsed.progress.nce1_l43_44.vocabSeen.tree, true);

  const old = parseBackup({
    format: "nce-learning-progress",
    version: 1,
    meta: { accent: "uk", shadowRepeatOne: true, shadowLoopTarget: 3 },
    progress: { nce1_l29_30: { recited: { s1: true } } }
  });
  assert.deepEqual(old.progress.nce1_l29_30.vocabSeen, {});
  assert.deepEqual(old.progress.nce1_l29_30.resume, {});
});

test("index loads logic before the main script and inline script parses", () => {
  const html = readFileSync(join(root, "index.html"), "utf8");
  assert.ok(html.indexOf("./js/learning-logic.js") < html.indexOf("const Logic = window.NceLogic"));
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1])
    .filter((source) => source.trim());
  assert.ok(scripts.length > 0);
  for (const source of scripts) assert.doesNotThrow(() => new Function(source));
});
