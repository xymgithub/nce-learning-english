(function () {
  "use strict";

  const MINUTES = [15, 30, 45];
  const INTERVALS = [1, 3, 7];
  const LABELS = { review: "到期复习", listen: "盲听与对照", quiz: "语法练习", recall: "核心句回想", reflect: "结尾回想" };
  const COST = { review: 75, listen: 180, quiz: 60, recall: 90, reflect: 120 };
  const GROUPS = [["review"], ["listen"], ["quiz", "recall"], ["reflect"]];
  const ALLOWANCES = { 15: [3, 5, 5, 2], 30: [7, 10, 10, 3], 45: [10, 15, 15, 5] };
  const text = (v) => typeof v === "string" && v.length > 0;
  const object = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const id = (v) => text(v) && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(v) && !owns(Object.prototype, v);

  function localDay(date = new Date()) {
    return [String(date.getFullYear()).padStart(4, "0"), String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")].join("-");
  }
  function nextDay(now, days) {
    const date = new Date(now);
    date.setDate(date.getDate() + days);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  }
  const isScheduled = (item) => !!item && item.reviewActive !== false;
  const isDue = (item, now = Date.now()) => isScheduled(item) && (Number(item.nextReviewAt) || 0) <= now;

  function schedule(item, correct, now = Date.now()) {
    if (!isDue(item, now)) return { item, kind: "early" };
    const stage = Math.min(INTERVALS.length, Math.max(0, Math.floor(Number(item.stage) || 0)));
    if (!correct) return { item: { ...item, reviewActive: true, stage: 0, streak: 0,
      wrongCount: (Number(item.wrongCount) || 0) + 1, nextReviewAt: nextDay(now, 1) }, kind: "retry", days: 1 };
    if (stage === INTERVALS.length) return {
      item: { ...item, reviewActive: false, stage, streak: INTERVALS.length + 1 }, kind: "complete"
    };
    const days = INTERVALS[stage];
    return { item: { ...item, reviewActive: true, stage: stage + 1, streak: stage + 1,
      nextReviewAt: nextDay(now, days) }, kind: "scheduled", days };
  }

  function validPlan(plan) {
    return object(plan) && typeof plan.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(plan.day) &&
      id(plan.courseId) && MINUTES.includes(plan.minutes) && Number.isFinite(plan.seconds) &&
      plan.seconds >= 0 && plan.seconds <= plan.minutes * 60 &&
      typeof plan.closed === "boolean" && (plan.listenReady === null || text(plan.listenReady)) &&
      Array.isArray(plan.tasks) && plan.tasks.length <= 60 &&
      plan.tasks.every((t) => object(t) && owns(LABELS, t.kind) && (t.kind === "review" ? text(t.id) : id(t.id)) &&
        ["pending", "done", "deferred"].includes(t.status)) &&
      (plan.listenReady === null || plan.tasks.some((t) => t.kind === "listen" && t.id === plan.listenReady && t.status === "pending")) &&
      new Set(plan.tasks.map((t) => `${t.kind}:${t.id}`)).size === plan.tasks.length;
  }
  const nextTask = (plan) => plan?.tasks.find((task) => task.status === "pending") || null;
  const unfinished = (plan) => plan?.tasks.some((task) => task.status !== "done");
  function finishTask(plan, task, status) {
    if (nextTask(plan) !== task || !["done", "deferred"].includes(status)) return plan;
    return { ...plan, listenReady: null, tasks: plan.tasks.map((item) => item === task ? { ...item, status } : item) };
  }

  function makePlan({ course, progress, reviews, tracks, day, minutes, previous, now = Date.now() }) {
    const compatible = previous?.courseId === course.id ? previous : null;
    const carry = compatible?.tasks.filter((task) => task.status !== "done") || [];
    const recent = compatible?.tasks.filter((task) => task.status === "done") || [];
    const original = course.sentences.filter((s) => /课文原句\s*$/.test(s.group || ""));
    const sentences = original.length ? original : course.sentences;
    const marked = new Set(Object.keys(progress.hardSentences || {}).filter((key) => progress.hardSentences[key]));
    const ordered = [...sentences.filter((s) => marked.has(s.id)), ...sentences.filter((s) => !marked.has(s.id))];
    // Include marked drills for active review, without mixing them into narration.
    ordered.push(...course.sentences.filter((s) => marked.has(s.id) && !ordered.includes(s)));
    const reviewQueue = reviews.filter((item) => isDue(item, now)).sort((a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0));
    const candidates = {
      review: reviewQueue.map((e) => e.key),
      listen: tracks.filter((t) => !progress.listened?.[t.id] &&
        !(progress.pocket?.trackId === t.id && progress.pocket.finished)).map((t) => t.id),
      quiz: course.quiz.filter((q) => !progress.quizResults?.[q.id]).map((q) => q.id),
      recall: ordered.filter((s) => !progress.recited?.[s.id] || marked.has(s.id)).map((s) => s.id),
      reflect: ordered.map((s) => s.id)
    };
    if (!tracks.length && ordered.length) candidates.listen = [ordered[0].id];
    for (const kind of Object.keys(candidates)) {
      const current = new Set(candidates[kind]);
      const carried = carry.filter((t) => t.kind === kind && (current.has(t.id) ||
        (kind === "listen" && tracks.some((track) => track.id === t.id)))).map((t) => t.id);
      const alreadyDone = new Set(recent.filter((t) => t.kind === kind).map((t) => t.id));
      const fresh = candidates[kind].filter((id) => !alreadyDone.has(id));
      candidates[kind] = [...new Set([...carried, ...fresh, ...candidates[kind]])];
    }

    const caps = ALLOWANCES[minutes];
    const tasks = [];
    for (const [index, group] of GROUPS.entries()) {
      let seconds = caps[index] * 60;
      const positions = Object.fromEntries(group.map((kind) => [kind, 0]));
      let added;
      do {
        added = false;
        for (const kind of group) {
          const id = candidates[kind][positions[kind]++];
          const listenTrack = kind === "listen" && tracks.find((t) => t.id === id);
          const cost = listenTrack ? Math.min(caps[index] * 60, Math.max(COST.listen, Math.ceil(Math.max(
            listenTrack.audio.us.durationMs, listenTrack.audio.uk.durationMs) / 600) + 90)) : COST[kind];
          if (!id || cost > seconds) continue;
          tasks.push({ kind, id, status: "pending" });
          seconds -= cost;
          added = true;
          if (kind === "listen" || kind === "reflect") break;
        }
      } while (added && !group.includes("listen") && !group.includes("reflect"));
    }
    const listenReady = tasks.some((task) => task.kind === "listen" && task.id === compatible?.listenReady) ?
      compatible.listenReady : null;
    return { day, courseId: course.id, minutes, seconds: 0, closed: false, listenReady, tasks };
  }

  const normalize = (value) => String(value ?? "").normalize("NFKC").toLowerCase()
    .replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}']/gu, " ").trim().replace(/\s+/g, " ");
  function matches(expected, input) {
    const actual = normalize(input);
    return !!actual && expected.some((answer) => normalize(answer) === actual);
  }
  function quizCard(quiz) {
    if (!quiz) return null;
    const prompt = quiz.q || quiz.question || quiz.prompt;
    const explain = quiz.explain || "";
    if (quiz.type === "mcq") return { type: "choice", prompt, explain, choices: quiz.options, correctIndex: quiz.answer };
    if (quiz.type === "match") return { type: "pairs", prompt, explain, pairs: quiz.pairs };
    if (["fill", "transform"].includes(quiz.type)) return { type: "text", prompt, explain,
      answers: Array.isArray(quiz.answer) ? quiz.answer : [quiz.answer] };
    return null;
  }
  const sentenceCard = (sentence) => sentence && ({
    type: "text", prompt: sentence.zh || "回想这句英文。", answers: [sentence.en], sentence
  });
  function wordMeaning(item, course) {
    const saved = typeof item.sub === "string" ? item.sub.trim() : "";
    if (saved && saved !== "来自点词查词收藏") return saved;
    return course?.wordDict?.[item.title]?.zh || course?.vocab?.find((word) => word.word === item.title)?.zh || "";
  }
  function reviewCard(item, course) {
    if (!item) return null;
    if (item.kind === "word") {
      const meaning = wordMeaning(item, course);
      return meaning ? { type: "recall", prompt: item.title, answers: [meaning] } : null;
    }
    const prefix = `${item.kind || "quiz"}:${item.courseId}:`;
    if (!course || course.id !== item.courseId || !item.key.startsWith(prefix)) return null;
    const id = item.key.slice(prefix.length);
    if (item.kind === "recite") return sentenceCard(course.sentences.find((s) => s.id === id));
    const card = quizCard(course.quiz.find((q) => q.id === id));
    return card ? { ...card, quizId: id } : null;
  }
  function evaluate(card, answer) {
    if (card.type === "choice") return answer === card.correctIndex;
    if (card.type === "pairs") return Array.isArray(answer) && answer.length === card.pairs.length &&
      new Set(answer).size === answer.length && card.pairs.every((pair, i) => pair[1] === card.pairs[answer[i]]?.[1]);
    return card.type === "text" && matches(card.answers, answer);
  }

  const api = { MINUTES, LABELS, ALLOWANCES, localDay, isScheduled, isDue, schedule, validPlan, nextTask,
    unfinished, finishTask, makePlan, quizCard, sentenceCard, wordMeaning, reviewCard, evaluate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.NceStudy = api;
})();
