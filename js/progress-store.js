(function () {
  "use strict";

  const FORMAT = "nce-learning-progress";
  const META = "nce_shell_meta_v3";
  const COURSES = "nce_shell_courses_v1";
  const PROGRESS = "nce_shell_progress_";
  const ACTIVE = "nce_progress_namespace_v1";
  const record = (value) => !!value && typeof value === "object" && !Array.isArray(value);
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const idOK = (id) => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id) &&
    !Object.prototype.hasOwnProperty.call(Object.prototype, id);
  const number = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  const validPocket = (v) => record(v) && typeof v.trackId === "string" && /^L[1-9]\d*$/.test(v.trackId) &&
    typeof v.file === "string" && new RegExp(`^pocket-${v.trackId.toLowerCase()}-[a-f0-9]{20}\\.mp3$`).test(v.file) &&
    idOK(v.sentenceId) && number(v.time) && typeof v.finished === "boolean";
  const progressFields = ["shadowDone", "recited", "mastered", "quizResults"];
  const metaChecks = {
    currentCourseId: idOK,
    accent: (v) => v === "us" || v === "uk",
    muted: (v) => typeof v === "boolean",
    shadowRate: (v) => number(v) && v > 0,
    shadowPause: (v) => v === "auto" || number(v),
    shadowLoopTarget: number,
    shadowRepeatOne: (v) => typeof v === "boolean",
    lastBackupAt: number,
    streakDays: number,
    lastStudyDate: (v) => typeof v === "string",
    todayCount: number,
    todayDate: (v) => typeof v === "string",
    studyMinutes: (v) => [15, 30, 45].includes(v),
    daily: (v) => (typeof module !== "undefined" && module.exports ? require("./study-flow") : window.NceStudy)?.validPlan(v),
    globalErrors: (v) => record(v) && Object.values(v).every((e) => record(e) && typeof e.key === "string" && typeof e.title === "string"),
    fulltextHistory: (v) => record(v) && Object.values(v).every(record)
  };

  function parseBackup(value) {
    if (!record(value)) throw new Error("备份必须是 JSON 对象");
    const legacy = !has(value, "format") && Array.isArray(value.courses) && typeof value.exportedAt === "string";
    if (!legacy && (value.format !== FORMAT || value.version !== 1)) throw new Error("无法识别备份格式或版本");
    if (!record(value.meta) || !record(value.progress)) throw new Error("备份缺少设置或进度数据");
    const meta = {};
    for (const [key, valid] of Object.entries(metaChecks)) {
      if (!has(value.meta, key)) continue;
      if (!valid(value.meta[key])) throw new Error(`备份设置 ${key} 无效`);
      meta[key] = value.meta[key];
    }
    const progress = Object.create(null);
    for (const [id, item] of Object.entries(value.progress)) {
      if (!idOK(id) || !record(item)) throw new Error(`备份中的课程进度无效：${id}`);
      progress[id] = Object.fromEntries(progressFields.map((field) => {
        const values = has(item, field) ? item[field] : {};
        if (!record(values) || !Object.keys(values).every(idOK) ||
            (field === "quizResults" && !Object.values(values).every((r) => record(r) && typeof r.correct === "boolean"))) {
          throw new Error(`备份中的进度无效：${id} / ${field}`);
        }
        return [field, values];
      }));
      if (has(item, "pocket")) {
        if (!validPocket(item.pocket)) throw new Error(`备份中的口袋听进度无效：${id}`);
        const { trackId, file, sentenceId, time, finished } = item.pocket;
        progress[id].pocket = { trackId, file, sentenceId, time, finished };
      }
      for (const field of ["hardSentences", "listened"]) {
        if (!has(item, field)) continue;
        const values = item[field];
        if (!record(values) || !Object.keys(values).every(idOK) || !Object.values(values).every((v) => v === true)) {
          throw new Error(`备份中的进度无效：${id} / ${field}`);
        }
        progress[id][field] = values;
      }
    }
    return { meta, progress, legacyCourses: legacy ? value.courses : [] };
  }

  function createStore(storage) {
    const active = () => storage.getItem(ACTIVE) || "";
    let namespace = "";
    try { namespace = active(); } catch (_) {}
    const readJSON = (key) => {
      try { return JSON.parse(storage.getItem(namespace + key)); } catch (_) { return null; }
    };
    const assertCurrent = () => {
      if (active() !== namespace) throw new Error("进度已在另一个页面恢复，请刷新后再练习");
    };
    const writeJSON = (key, value) => {
      assertCurrent();
      storage.setItem(namespace + key, JSON.stringify(value));
    };
    const keys = () => Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(Boolean);

    function backup(meta, now = new Date()) {
      assertCurrent();
      const progress = Object.create(null);
      const prefix = namespace + PROGRESS;
      for (const key of keys()) {
        if (!key.startsWith(prefix)) continue;
        const id = key.slice(prefix.length);
        if (!idOK(id)) throw new Error(`无法导出课程进度：${id}`);
        // Do not silently drop corrupt progress from an otherwise valid-looking backup.
        progress[id] = JSON.parse(storage.getItem(key));
      }
      const value = { format: FORMAT, version: 1, exportedAt: now.toISOString(), meta, progress };
      parseBackup(value);
      return value;
    }

    function restore(value, validateCourse) {
      const data = parseBackup(value);
      assertCurrent();
      const previous = namespace;
      const next = `nce_restored_${Date.now()}_${Math.random().toString(36).slice(2)}:`;
      const oldCourses = readJSON(COURSES);
      const courses = new Map((Array.isArray(oldCourses) ? oldCourses : []).map((c) => [c?.id, c]));
      for (const course of data.legacyCourses) {
        const error = validateCourse(course);
        if (error) throw new Error(`旧备份课程 ${course?.id || ""} 无效：${error}`);
        // Import missing custom definitions, without replacing an existing local course.
        if (!courses.has(course.id)) courses.set(course.id, course);
      }
      const oldKeys = previous ? keys().filter((key) => key.startsWith(previous)) : [];
      const entries = [
        [META, data.meta],
        [COURSES, [...courses.values()]],
        ...Object.entries(data.progress).map(([id, progress]) => [PROGRESS + id, progress])
      ];
      const stagedKeys = [];
      try {
        for (const [key, entry] of entries) {
          storage.setItem(next + key, JSON.stringify(entry));
          stagedKeys.push(next + key);
        }
        assertCurrent();
        // Nothing reads the staged data until the complete snapshot is written.
        storage.setItem(ACTIVE, next);
      } catch (error) {
        for (const key of stagedKeys) { try { storage.removeItem(key); } catch (_) {} }
        throw error;
      }
      namespace = next;
      for (const key of oldKeys) { try { storage.removeItem(key); } catch (_) {} }
      return data;
    }

    return {
      readMeta: () => readJSON(META),
      writeMeta: (value) => writeJSON(META, value),
      readProgress: (id) => readJSON(PROGRESS + id),
      writeProgress: (id, value) => writeJSON(PROGRESS + id, value),
      readCourses: () => readJSON(COURSES),
      writeCourses: (value) => writeJSON(COURSES, value),
      backup, restore
    };
  }

  const api = { parseBackup, createStore };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.NceProgress = api;
})();
