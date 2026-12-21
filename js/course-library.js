(function () {
  "use strict";

  const DEFAULT_ID = "nce1_l29_30";
  const CATALOG_KEY = "nce_catalog_v1";
  const CACHE_KEY = "nce_course_cache_v1";
  const COURSE_ID = /^nce([1-9]\d*)_l([1-9]\d*)(?:_([1-9]\d*))?$/;
  const record = (value) => !!value && typeof value === "object" && !Array.isArray(value);
  const text = (value) => typeof value === "string" && !!value.trim();
  const safeId = (id) => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id) &&
    !Object.prototype.hasOwnProperty.call(Object.prototype, id);

  function courseInfo(id) {
    const match = typeof id === "string" && COURSE_ID.exec(id);
    if (!match) return null;
    const [, book, first, last] = match;
    const numbers = [Number(book), Number(first), Number(last || first)];
    if (!numbers.every(Number.isSafeInteger) || (last && numbers[2] <= numbers[1])) return null;
    return { id, book: numbers[0], first: numbers[1], last: numbers[2], lesson: last ? `${first}-${last}` : first };
  }

  function parseCatalog(raw) {
    if (!record(raw) || raw.version !== 1 || !Array.isArray(raw.ids) || !raw.ids.length ||
        !raw.ids.every(courseInfo) || new Set(raw.ids).size !== raw.ids.length) {
      throw new Error("课程目录格式无效");
    }
    return raw.ids;
  }

  // Published courses use a single strict contract. Retain the old aliases and
  // default sentence IDs for courses previously imported on a phone.
  function validateCourse(course, publishedId) {
    if (!record(course) || course.schemaVersion !== 1) return "课程 schemaVersion 必须为 1";
    if (!safeId(course.id) || !text(course.title)) return "课程 id 或标题无效";
    const official = publishedId && courseInfo(publishedId);
    if (publishedId && (!official || course.id !== publishedId || course.book !== official.book ||
        course.lesson !== official.lesson || !text(course.subtitle) ||
        !Number.isSafeInteger(course.dataVersion) || course.dataVersion < 1)) return "课程 id、册数、课号、简介或版本不一致";

    const fields = ["vocab", "sentences", "quiz"];
    for (const field of fields) {
      if (!Array.isArray(course[field]) || !course[field].length || !course[field].every(record)) {
        return `${field} 必须是非空对象数组`;
      }
    }
    if (!course.vocab.every((v) => text(v.word))) return "词条缺少单词";
    if (!course.sentences.every((s) => text(s.en))) return "句子缺少英文";
    const checkIds = (items) => items.every(safeId) && new Set(items).size === items.length;
    if (!checkIds(course.sentences.map((s, i) => s.id || (!official && `s${i + 1}`)))) return "句子 id 缺失或重复";
    if (!checkIds(course.quiz.map((q) => q.id))) return "题目 id 缺失或重复";
    if (official && (!Array.isArray(course.grammar) || !record(course.wordDict))) return "缺少语法或词典";
    for (const q of course.quiz) {
      if (!text(official ? q.q : (q.q || q.question || q.prompt))) return `题目 ${q.id} 缺少题干`;
      const answer = q.answer ?? (!official && q.answerText);
      if (q.type === "mcq") {
        if (!Array.isArray(q.options) || (official && q.options.length !== 4) || !q.options.every(text) ||
            !Number.isInteger(answer) || answer < 0 || answer >= q.options.length) return `题目 ${q.id} 的选项或答案无效`;
      } else if (q.type === "fill" || q.type === "transform") {
        if (!(Array.isArray(answer) && answer.length && answer.every(text)) && !(!official && text(answer))) return `题目 ${q.id} 缺少有效答案`;
      } else if (q.type === "match") {
        if (!Array.isArray(q.pairs) || !q.pairs.length ||
            !q.pairs.every((p) => Array.isArray(p) && p.length === 2 && p.every(text))) return `题目 ${q.id} 的配对无效`;
      } else if (official) {
        return `题目 ${q.id} 的题型无效`;
      }
    }
    return "";
  }

  function scopeOf(sentence) {
    return /^\s*(L\d+)(?!\d)(?:\s|$|[：:·])/i.exec(sentence.group || "")?.[1].toUpperCase() || "";
  }

  function createLibrary({ storage, fetchJson, readCustom, writeCustom }) {
    const cachedValue = (key) => {
      try { return JSON.parse(storage.getItem(key)); } catch (_) { return null; }
    };
    const cacheValue = (key, value) => {
      try { storage.setItem(key, JSON.stringify(value)); } catch (_) { /* Published content is replaceable. */ }
    };
    let official = [DEFAULT_ID];
    try { official = parseCatalog(cachedValue(CATALOG_KEY)); } catch (_) {}
    let cache = (cachedValue(CACHE_KEY) || []);
    if (!Array.isArray(cache)) cache = [];
    cache = cache.filter((c) => courseInfo(c?.id) && !validateCourse(c, c.id)).slice(0, 4);
    let custom = new Map();
    let fresh = false;
    function reloadLocal() {
      const entries = readCustom();
      custom = new Map((Array.isArray(entries) ? entries : []).filter((c) => !validateCourse(c)).map((c) => [c.id, c]));
    }
    reloadLocal();

    function isOfficial(id) { return official.includes(id); }
    function available(id) {
      return cache.find((c) => c.id === id) || custom.get(id);
    }
    function list() {
      return [...new Set([...official, ...custom.keys()])].map((id) => {
        const content = available(id);
        const info = courseInfo(id) || { id, book: Number(content?.book) || 1, first: Infinity, last: Infinity,
          lesson: String(content?.lesson || id) };
        return { ...info, content, published: isOfficial(id) };
      }).sort((a, b) => Number(b.published) - Number(a.published) || a.book - b.book ||
        a.first - b.first || a.last - b.last || a.id.localeCompare(b.id));
    }
    async function refresh() {
      try {
        official = parseCatalog(await fetchJson("./courses/catalog.json"));
        fresh = true;
        cacheValue(CATALOG_KEY, { version: 1, ids: official });
      } catch (_) {
        fresh = false;
      }
      return fresh;
    }
    async function open(id) {
      if (!isOfficial(id)) {
        if (custom.has(id)) return { course: custom.get(id), cached: false };
        throw new Error("这门课不在课程目录中");
      }
      try {
        const course = await fetchJson(`./published/${id}.json`);
        const error = validateCourse(course, id);
        if (error) throw new Error(error);
        cache = [course, ...cache.filter((c) => c.id !== id)].slice(0, 4);
        cacheValue(CACHE_KEY, cache);
        return { course, cached: false };
      } catch (error) {
        const course = available(id);
        if (course) return { course, cached: true };
        throw error;
      }
    }
    function importCustom(course) {
      const error = validateCourse(course);
      if (error) throw new Error(error);
      if (isOfficial(course.id)) throw new Error("该课已在正式目录，请从课程列表打开；自定义课请用不同的 id");
      const next = new Map(custom).set(course.id, course);
      writeCustom([...next.values()]);
      custom = next;
    }

    return { refresh, list, isOfficial, open, importCustom, reloadLocal, get fresh() { return fresh; } };
  }

  const api = { DEFAULT_ID, courseInfo, safeId, validateCourse, parseCatalog, scopeOf, createLibrary };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.NceCourses = api;
})();
