const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { createLibrary, parseCatalog, scopeOf, validateCourse } = require("../js/course-library");
const { createStore } = require("../js/progress-store");

const dir = join(__dirname, "../courses");
const publishedDir = join(__dirname, "../published");
const first = require("../courses/nce1_l29_30.json");
const second = require("../courses/nce1_l31_32.json");
const clone = (value) => JSON.parse(JSON.stringify(value));
const fakeStorage = () => {
  const contents = new Map();
  return {
    contents,
    fail: () => false,
    get length() { return contents.size; },
    key: (i) => [...contents.keys()][i] ?? null,
    getItem: (key) => contents.get(key) ?? null,
    setItem(key, value) {
      if (this.fail(key)) throw Object.assign(new Error("Storage quota"), { name: "QuotaExceededError" });
      contents.set(key, String(value));
    },
    removeItem: (key) => contents.delete(key)
  };
};
const buildDir = process.env.NCE_PAGES_DIR;
const sourceIds = readdirSync(dir).filter((name) => name.endsWith(".json") && name !== "catalog.json").map((name) => name.slice(0, -5));

test("published JSON obeys the application contract", () => {
  assert.ok(sourceIds.includes(first.id) && sourceIds.includes(second.id));
  for (const id of sourceIds) {
    const data = JSON.parse(readFileSync(join(dir, `${id}.json`), "utf8"));
    assert.equal(validateCourse(data, id), "", id);
  }
  assert.match(validateCourse({ ...second, sentences: [second.sentences[0], second.sentences[0]] }, second.id), /重复/);
  const broken = clone(second);
  broken.quiz[0].answer = 99;
  assert.match(validateCourse(broken, second.id), /答案无效/);
});

test("Pages lists complete releases but never lists source-only courses", { skip: !buildDir }, () => {
  const catalog = JSON.parse(readFileSync(join(buildDir, "courses/catalog.json"), "utf8"));
  const releasedIds = readdirSync(publishedDir).filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -5));
  assert.deepEqual([...parseCatalog(catalog)].sort(), releasedIds.sort());
  for (const id of catalog.ids) {
    assert.equal(validateCourse(JSON.parse(readFileSync(join(buildDir, "published", `${id}.json`), "utf8")), id), "");
  }
});

test("catalog is sorted numerically, loads only selected courses and accepts single-lesson titles", async () => {
  const storage = fakeStorage();
  const seen = [];
  const long = { ...second, id: "nce2_l1", book: 2, lesson: "1" };
  const library = createLibrary({
    storage,
    fetchJson: async (url) => {
      seen.push(url);
      return url.endsWith("catalog.json") ? { version: 1, ids: ["nce1_l100_101", long.id, second.id, first.id, "nce1_l9_10"] } : long;
    },
    readCustom: () => null
  });
  assert.equal(await library.refresh(), true);
  assert.deepEqual(library.list().map((entry) => entry.id), ["nce1_l9_10", first.id, second.id, "nce1_l100_101", long.id]);
  assert.deepEqual(seen, ["./courses/catalog.json"]);
  assert.equal((await library.open(long.id)).course, long);
  assert.deepEqual(seen, ["./courses/catalog.json", "./published/nce2_l1.json"]);
  assert.equal(scopeOf({ group: "L310 核心句" }), "L310");
  assert.deepEqual([...new Set(second.sentences.map(scopeOf))], ["L31", "L32"]);
});

test("official course updates do not overwrite progress or remove legacy custom courses", async () => {
  const storage = fakeStorage();
  const store = createStore(storage);
  const legacy = { ...second, subtitle: "old local copy" };
  const custom = { ...first, id: "my-custom" };
  store.writeCourses([legacy, custom]);
  store.writeProgress(second.id, { recited: { s1: true } });
  let fetchDown = false;
  const build = () => createLibrary({
    storage, readCustom: store.readCourses, writeCustom: store.writeCourses,
    fetchJson: async (url) => {
      if (fetchDown) throw new Error("offline");
      return url.endsWith("catalog.json") ? { version: 1, ids: [first.id, second.id] } : second;
    }
  });
  const online = build();
  await online.refresh();
  assert.equal((await online.open(second.id)).course.subtitle, second.subtitle);
  assert.deepEqual(store.readProgress(second.id), { recited: { s1: true } });
  assert.equal((await online.open(custom.id)).course.id, custom.id);
  assert.throws(() => online.importCustom(legacy), /正式目录/);

  fetchDown = true;
  const offline = build();
  assert.equal(await offline.refresh(), false);
  assert.equal((await offline.open(second.id)).cached, true);
  assert.equal((await offline.open(second.id)).course.subtitle, second.subtitle);
  await assert.rejects(offline.open(first.id), /offline/);
});

test("a fresh browser restores settings, reviews and progress even for unopened lessons", () => {
  const old = createStore(fakeStorage());
  const daily = { day: "2026-12-21", courseId: second.id, minutes: 30, seconds: 123.5, closed: false,
    listenReady: "L31", tasks: [{ kind: "review", id: "word:tree", status: "done" }, { kind: "listen", id: "L31", status: "pending" }] };
  const meta = { currentCourseId: second.id, accent: "uk", studyMinutes: 30, daily,
    globalErrors: { "word:tree": { key: "word:tree", title: "tree", starred: true, reviewActive: false } } };
  const unseen = "nce2_l10";
  old.writeMeta(meta);
  const pocket = { trackId: "L10", file: "pocket-l10-0123456789abcdef0123.mp3", sentenceId: "s4", time: 12.52, finished: false };
  old.writeProgress(unseen, { shadowDone: { s4: true }, quizResults: { q3: { correct: false } }, pocket,
    hardSentences: { s4: true }, listened: { L10: true } });
  old.writeCourses([first, second]);
  const file = clone(old.backup(old.readMeta()));
  assert.equal(file.format, "nce-learning-progress");
  assert.equal(file.courses, undefined);
  const storage = fakeStorage();
  const fresh = createStore(storage);
  fresh.writeProgress(first.id, { recited: { s1: true } });
  fresh.restore(file, validateCourse);
  const afterReload = createStore(storage);
  assert.deepEqual(afterReload.readMeta(), meta);
  assert.equal(afterReload.readProgress(first.id), null);
  assert.deepEqual(afterReload.readProgress(unseen).quizResults, { q3: { correct: false } });
  assert.deepEqual(afterReload.readProgress(unseen).pocket, pocket);
  assert.deepEqual(afterReload.readProgress(unseen).hardSentences, { s4: true });
  assert.deepEqual(afterReload.readProgress(unseen).listened, { L10: true });
  assert.deepEqual(clone(afterReload.backup(meta)).progress[unseen].shadowDone, { s4: true });
  const invalid = clone(file);
  invalid.progress[unseen].pocket.time = -1;
  assert.throws(() => afterReload.restore(invalid, validateCourse), /口袋听进度无效/);
  invalid.progress[unseen].pocket.time = 10;
  invalid.meta.daily.tasks[1].status = "unknown";
  assert.throws(() => afterReload.restore(invalid, validateCourse), /daily 无效/);
  assert.deepEqual(afterReload.readProgress(unseen).pocket, pocket);
});

test("old clipboard backup can bring an imported course along; invalid and interrupted restores keep local progress", () => {
  const storage = fakeStorage();
  const store = createStore(storage);
  const custom = { ...first, id: "my-custom" };
  const oldFormat = {
    exportedAt: "2026-01-01T00:00:00.000Z",
    meta: { currentCourseId: custom.id, accent: "uk" },
    courses: [custom],
    progress: { [custom.id]: { recited: { s1: true } } }
  };
  store.writeProgress(first.id, { recited: { s2: true } });
  const before = [...storage.contents.entries()];
  assert.throws(() => store.restore({ ...oldFormat, progress: { [custom.id]: { quizResults: { q1: null } } } }, validateCourse), /进度无效/);
  storage.fail = (key) => key === "nce_progress_namespace_v1";
  assert.throws(() => store.restore(oldFormat, validateCourse), { name: "QuotaExceededError" });
  assert.deepEqual([...storage.contents.entries()], before);
  storage.fail = () => false;
  store.restore(oldFormat, validateCourse);
  assert.equal(store.readCourses()[0].id, custom.id);
  assert.equal(store.readProgress(custom.id).recited.s1, true);
  assert.equal(store.readProgress(custom.id).pocket, undefined);
  assert.equal(store.readMeta().daily, undefined);
  assert.equal(store.readProgress(first.id), null);
});
