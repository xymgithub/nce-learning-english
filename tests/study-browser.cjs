// Opt-in: use Playwright and Chromium with a locally served Pages build (see README).
const assert = require("node:assert/strict");
const { chromium, devices } = require("playwright");
const first = require("../published/nce1_l29_30.json");
const second = require("../published/nce1_l31_32.json");

const url = process.env.NCE_PREVIEW_URL || "http://localhost:4000/nce-learning-english/";
const start = new Date("2026-03-10T02:00:00Z");
const reviewId = `quiz:${second.id}:q1`;
const carryId = `quiz:${second.id}:q2`;
const wordId = "word:tree";

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.NCE_CHROMIUM });
  try {
    const page = await browser.newPage({ ...devices["iPhone 13"], viewport: { width: 320, height: 720 },
      timezoneId: "Asia/Shanghai", acceptDownloads: true });
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.setFixedTime(start);
    await page.addInitScript(({ firstId, secondId, reviewId, carryId, wordId }) => {
      if (!localStorage.getItem("nce_shell_meta_v3")) {
        localStorage.setItem("nce_shell_meta_v3", JSON.stringify({
          currentCourseId: firstId, shadowRate: 1.5,
          globalErrors: {
            [reviewId]: { key: reviewId, courseId: secondId, kind: "quiz", title: "上次做错的第一题", wrongCount: 1 },
            [carryId]: { key: carryId, courseId: secondId, kind: "quiz", title: "上次做错的第二题", wrongCount: 1 },
            [wordId]: { key: wordId, courseId: secondId, kind: "word", title: "tree", sub: "树", starred: true, reviewActive: false }
          }
        }));
      }
      const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
      window.mediaActions = {};
      navigator.mediaSession.setActionHandler = (action, callback) => {
        set(action, callback);
        window.mediaActions[action] = callback;
      };
      window.SpeechRecognition = class {
        start() { window.recognition = this; }
        stop() { this.onend?.(); }
      };
    }, { firstId: first.id, secondId: second.id, reviewId, carryId, wordId });
    const click = (selector) => page.locator(selector).click();
    const action = (scope, name) => page.locator(scope).getByRole("button", { name, exact: true }).click();
    const meta = () => page.evaluate(() => JSON.parse(localStorage.getItem(
      (localStorage.getItem("nce_progress_namespace_v1") || "") + "nce_shell_meta_v3")));
    const progress = (course) => page.evaluate((id) => JSON.parse(localStorage.getItem(
      (localStorage.getItem("nce_progress_namespace_v1") || "") + "nce_shell_progress_" + id)), course);
    const nextTask = (plan) => plan.tasks.find((t) => t.status === "pending");
    const checkWidth = () => page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: innerWidth }))
      .then(({ document, viewport }) => assert.ok(document <= viewport, `page overflows ${document} > ${viewport}`));
    const pick = async (id) => {
      await click("#btnCourseSwitch");
      await click(`[data-switch-cid="${id}"]`);
      await page.locator("#courseModal").waitFor({ state: "hidden" });
    };

    await page.goto(url);
    await page.locator("#todayBudget").waitFor();
    assert.deepEqual(await page.locator("#todayBudget option").evaluateAll((opts) => opts.map((o) => Number(o.value))), [15, 30, 45]);
    assert.equal(await page.locator("#todayBudget").inputValue(), "45");
    await page.locator("#todayBudget").selectOption("15");
    await click("#btnStartToday");
    assert.equal((await meta()).daily.minutes, 15);
    await checkWidth();
    assert.equal(await page.locator("#todayTask .quiz-stem").textContent(), second.quiz[0].q);
    assert.equal(await page.locator("#todayTask .quiz-explain").isVisible(), false);
    const answer = second.quiz[0].answer;
    await page.locator(`#todayTask input[value="${answer}"]`).check();
    await action("#todayTask", "提交答案");
    assert.match(await page.locator("#todayTask .quiz-explain").innerText(), /答对了[\s\S]+1 天后/);
    assert.equal((await progress(second.id)).quizResults.q1.correct, true);
    const due = Date.parse("2026-03-10T16:00:00Z");
    assert.equal((await meta()).globalErrors[reviewId].nextReviewAt, due);
    await action("#todayTask", "下一项");
    assert.equal(nextTask((await meta()).daily).id, carryId);
    await click("#btnTodayDefer");
    assert.equal((await meta()).daily.tasks.find((t) => t.id === carryId).status, "deferred");
    assert.equal((await meta()).daily.tasks.some((t) => t.id === wordId), false);
    await click("#btnTodayClose");
    await page.reload();
    await click("#btnStartToday");
    await click("#btnTodayContinue");
    await click("#btnBeginTodayListen");
    assert.equal(await page.locator("#pocketSentence").isVisible(), false);
    assert.equal(await page.locator("#btnDailyListened").isDisabled(), true);
    await page.getByText("暂停", { exact: true }).waitFor();
    await click("#btnPocketMark");
    const marked = await page.locator("#pocketSentence").getAttribute("data-sid");
    assert.equal((await progress(first.id)).hardSentences[marked], true);
    const us = first.pocketTracks[0].audio.us;
    await page.waitForFunction(() => window.mediaActions.seekto);
    await page.evaluate((t) => window.mediaActions.seekto({ seekTime: t }), us.durationMs / 1000 - 0.4);
    await page.locator("#btnDailyListened:enabled").waitFor();
    assert.equal(await page.locator("#planTranscript").getAttribute("open"), "");
    assert.equal((await progress(first.id)).listened.L29, true);
    assert.equal((await meta()).daily.listenReady, "L29");
    await page.reload();
    await click("#btnStartToday");
    await action("#todayTask", "打开课文对照");
    assert.equal(await page.locator("#planTranscript").getAttribute("open"), "");
    await click("#btnDailyListened");
    assert.equal(nextTask((await meta()).daily).kind, "quiz");
    await click("#btnTodayHome");
    await click("#btnOpenHard");
    assert.match(await page.locator("#view-hard").innerText(), /重听这句/);
    await click(`[data-hard-practice="${marked}"]`);
    await page.locator("#view-recite.active").waitFor();

    await click('[data-tab="errors"]');
    await click(`[data-review-open="${reviewId}"]`);
    await action("#reviewExercise", "想不起来，看答案");
    assert.match(await page.locator("#reviewExercise .quiz-explain").innerText(), /不改变原复习日期/);
    assert.equal((await meta()).globalErrors[reviewId].nextReviewAt, due);
    await click("#btnReviewBack");
    await click(`[data-review-add="${wordId}"]`);
    await click(`[data-review-open="${wordId}"]`);
    assert.equal(await page.locator("#reviewExercise .quiz-explain").isVisible(), false);
    await action("#reviewExercise", "想好后看释义");
    assert.equal(await page.locator("#reviewExercise .quiz-explain").textContent(), "树");
    await action("#reviewExercise", "没想起来");
    assert.equal((await meta()).globalErrors[wordId].starred, true);
    assert.equal((await meta()).globalErrors[wordId].nextReviewAt, due);

    await pick(second.id);
    await click('[data-tab="recite"]');
    await click('[data-rmode="fulltext"]');
    assert.deepEqual(await page.locator("#ftScopeSelect option").evaluateAll((opts) => opts.map((o) => o.value)),
      ["ALL", "L31", "L32"]);
    await page.locator("#ftScopeSelect").selectOption("L31");
    await click("#btnFtKbToggle");
    await page.locator("#ftKbArea").fill(second.sentences[0].en);
    await click("#btnFtKbSubmit");
    assert.match(await page.locator("#view-recite .report-hero").innerText(), /输入文本对照[\s\S]+原文覆盖/);
    assert.match(await page.locator("#view-recite .card").innerText(), /不是发音或流利度评分/);
    assert.equal(await page.locator("#view-recite .rep-word-miss").count() > 0, true);
    await click('#view-recite [data-hard-sentence="s1"]');
    await click("#btnFtRetry");
    await click("#btnFtStartStop");
    await page.evaluate(() => {
      recognition.onresult({ results: [[{ transcript: "Where is Sally?" }]] });
      recognition.onend();
      recognition.onresult({ results: [[{ transcript: "She is in the garden." }]] });
      recognition.onerror({ error: "not-allowed" });
    });
    assert.equal(await page.locator("#ftKbArea").inputValue(), "Where is Sally? She is in the garden.");
    await click("#btnOpenImport");
    const downloading = page.waitForEvent("download");
    await click("#btnExportAllBackup");
    const backup = await downloading;
    assert.match(backup.suggestedFilename(), /^nce-progress-2026-03-10\.json$/);

    const fresh = await browser.newPage({ ...devices["iPhone 13"], timezoneId: "Asia/Shanghai" });
    fresh.on("pageerror", (e) => errors.push(e.message));
    await fresh.clock.setFixedTime(new Date("2026-03-11T03:00:00Z"));
    await fresh.goto(url);
    await fresh.locator("#btnOpenImport").click();
    fresh.once("dialog", (dialog) => dialog.accept());
    await fresh.locator("#backupFileInput").setInputFiles(await backup.path());
    await fresh.locator("#importModal").waitFor({ state: "hidden" });
    await fresh.locator("#btnStartToday").click();
    await fresh.locator("#todayTask .quiz-stem").waitFor();
    const restored = await fresh.evaluate(() => {
      const namespace = localStorage.getItem("nce_progress_namespace_v1");
      return {
        meta: JSON.parse(localStorage.getItem(namespace + "nce_shell_meta_v3")),
        second: JSON.parse(localStorage.getItem(namespace + "nce_shell_progress_nce1_l31_32"))
      };
    });
    assert.equal(restored.meta.daily.day, "2026-03-11");
    assert.equal(restored.meta.daily.courseId, first.id);
    assert.equal(nextTask(restored.meta.daily).id, carryId);
    assert.equal(restored.second.hardSentences.s1, true);
    assert.equal(await fresh.locator("#todayTask .quiz-stem").textContent(), second.quiz[1].q);
    await fresh.clock.setFixedTime(new Date("2026-03-11T03:00:12Z"));
    await fresh.waitForFunction(() => {
      const namespace = localStorage.getItem("nce_progress_namespace_v1");
      return JSON.parse(localStorage.getItem(namespace + "nce_shell_meta_v3")).daily.seconds >= 10;
    }, null, { timeout: 5000 });
    for (const task of restored.meta.daily.tasks) {
      assert.notEqual(task.kind, "listen"); // The sole track was already heard and compared.
      if (task.id === wordId) {
        await fresh.getByRole("button", { name: "想好后看释义" }).click();
        await fresh.getByRole("button", { name: "记得", exact: true }).click();
      } else {
        await fresh.getByRole("button", { name: "想不起来，看答案" }).click();
      }
      await fresh.getByRole("button", { name: "下一项", exact: true }).click();
    }
    await fresh.getByRole("heading", { name: "今日计划已完成" }).waitFor();
    await fresh.locator("#btnTodayHome").click();
    await fresh.clock.setFixedTime(new Date("2026-03-12T03:00:00Z"));
    await fresh.reload();
    await fresh.locator("#todayBudget").selectOption("30");
    await fresh.locator("#btnStartToday").click();
    assert.match(await fresh.locator("#todayClock").innerText(), /30 分钟/);

    await click("#btnCloseImport");
    await click('[data-tab="overview"]');
    await click("#btnOpenHard");
    await click('#view-hard [data-hard-sentence="s1"]');
    assert.equal((await progress(second.id)).hardSentences.s1, undefined);
    await checkWidth();
    assert.deepEqual(errors, []);
    console.log("Chromium: cross-course review, daily deferral/resume, blind listening, marks, text report, and fresh-session JSON restore passed.");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
