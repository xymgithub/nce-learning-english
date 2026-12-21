const assert = require("node:assert/strict");
const { test } = require("node:test");
const Study = require("../js/study-flow");
const first = require("../published/nce1_l29_30.json");
const second = require("../published/nce1_l31_32.json");
const now = new Date(2026, 11, 21, 22, 40).getTime();

test("legacy reviews preserve favorites, cannot advance early, and finish only after spaced successes", () => {
  const old = { key: "word:tree", starred: true, stage: 0, nextReviewAt: 0 };
  assert.equal(Study.isDue(old, now), true);
  let step = Study.schedule(old, true, now);
  assert.equal(step.days, 1);
  assert.equal(Study.localDay(new Date(step.item.nextReviewAt)), "2026-12-22");
  assert.equal(Study.schedule(step.item, true, now).kind, "early");
  for (const days of [3, 7]) {
    step = Study.schedule(step.item, true, step.item.nextReviewAt);
    assert.equal(step.days, days);
  }
  const completed = Study.schedule(step.item, true, step.item.nextReviewAt);
  assert.equal(completed.kind, "complete");
  assert.equal(Study.isScheduled(completed.item), false);
  assert.equal(completed.item.starred, true);

  const retry = Study.schedule(step.item, false, step.item.nextReviewAt);
  assert.equal(retry.item.stage, 0);
  assert.equal(retry.days, 1);
  assert.equal(Study.isDue(retry.item, step.item.nextReviewAt), false);
  assert.equal(Study.isDue({ key: "word:new", starred: true, reviewActive: false }, now), false);
});

test("daily review is capped, prioritizes carried tasks and marked sentences, and reopens the exact task", () => {
  const reviews = Array.from({ length: 60 }, (_, i) => ({
    key: `quiz:${second.id}:q${i}`, nextReviewAt: now - 60 + i, courseId: second.id
  }));
  const inputs = { course: first, progress: { hardSentences: { s5: true } }, reviews,
    tracks: first.pocketTracks, day: Study.localDay(new Date(now)), now, minutes: 45 };
  let plan = Study.makePlan(inputs);
  assert.equal(Study.validPlan(plan), true);
  assert.equal(plan.tasks.filter((t) => t.kind === "review").length, 8);
  assert.equal(plan.tasks.find((t) => t.kind === "listen").id, "L29");
  assert.equal(plan.tasks.find((t) => t.kind === "recall").id, "s5");
  const firstReview = Study.nextTask(plan);
  assert.equal(Study.finishTask(plan, { ...firstReview }, "done"), plan);
  plan = Study.finishTask(plan, firstReview, "done");
  const deferred = Study.nextTask(plan);
  plan = Study.finishTask(plan, deferred, "deferred");
  const restored = JSON.parse(JSON.stringify(plan));
  assert.equal(Study.nextTask(restored).id, reviews[2].key);
  const tomorrow = Study.makePlan({ ...inputs, day: "2026-12-22", previous: restored, minutes: 15,
    reviews: reviews.slice(1) });
  assert.equal(Study.nextTask(tomorrow).id, deferred.id);
  assert.equal(tomorrow.tasks.filter((t) => t.kind === "review").length, 2);
  assert.equal(tomorrow.seconds, 0);
  assert.ok(tomorrow.tasks.some((t) => t.kind === "reflect"));
});

test("single-lesson Book 2 and older custom courses can both plan listening without invented tracks", () => {
  const course = { ...first, id: "nce2_l1", sentences: first.sentences.map((s) => ({ ...s, group: "L1 课文原句" })) };
  const long = { id: "L1", audio: { us: { durationMs: 480000 }, uk: { durationMs: 490000 } } };
  const inputs = { course, progress: {}, reviews: [], day: "2026-12-22", minutes: 15 };
  const plan = Study.makePlan({ ...inputs, tracks: [long] });
  assert.deepEqual(Study.nextTask(plan), { kind: "listen", id: "L1", status: "pending" });
  const legacy = Study.makePlan({ ...inputs, tracks: [long], progress: { pocket: { trackId: "L1", finished: true } } });
  assert.equal(legacy.tasks.some((task) => task.kind === "listen"), false);
  const next = Study.makePlan({ ...inputs, day: "2026-12-23", tracks: [long], progress: { listened: { L1: true } },
    previous: { ...plan, listenReady: "L1" } });
  assert.equal(next.listenReady, "L1");
  assert.equal(Study.validPlan({ ...next, listenReady: "L2" }), false);
  assert.equal(Study.nextTask(next).id, "L1");
  assert.deepEqual(Study.nextTask(Study.makePlan({ ...inputs, tracks: [] })), { kind: "listen", id: "s1", status: "pending" });
});

test("review reconstructs the original question across courses and grades all quiz formats", () => {
  for (const type of ["mcq", "fill", "transform", "match"]) {
    const quiz = second.quiz.find((item) => item.type === type);
    const error = { key: `quiz:${second.id}:${quiz.id}`, kind: "quiz", courseId: second.id };
    assert.equal(Study.reviewCard(error, first), null);
    const card = Study.reviewCard(error, second);
    const right = type === "mcq" ? quiz.answer : type === "match" ? quiz.pairs.map((_, i) => i) : quiz.answer[0];
    assert.equal(Study.evaluate(card, right), true);
    assert.equal(Study.evaluate(card, null), false);
    if (type === "match") assert.equal(Study.evaluate(card, quiz.pairs.map(() => 0)), false);
  }
  const recite = Study.reviewCard({ key: `recite:${first.id}:s1`, kind: "recite", courseId: first.id }, first);
  assert.equal(Study.evaluate(recite, "COME IN, Amy"), true);
  assert.equal(Study.evaluate(recite, "Amy come in"), false);
  assert.equal(Study.reviewCard({ kind: "word", title: "tree", sub: "树" }, second).type, "recall");
  assert.equal(Study.reviewCard({ kind: "word", title: "outofcourse" }, first), null);
});
