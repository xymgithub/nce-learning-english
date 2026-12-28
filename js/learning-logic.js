(function () {
  "use strict";

  const DAY_MS = 86400000;
  const REVIEW_DAYS = [1, 3, 7];
  const TABS = ["overview", "quiz", "shadow", "recite", "errors"];
  const RECITE_MODES = ["speak", "fulltext", "scramble"];
  const QUIZ_FILTERS = ["ALL", "UNSEEN", "WRONG", "NOT_CORRECT"];
  const ERROR_FILTERS = ["ALL", "DUE", "STAR"];
  const ERROR_SOURCES = ["ALL", "quiz", "word", "recite"];
  const SHADOW_MODES = ["sequence", "single", "step"];
  const SHADOW_REPEATS = [1, 2, 3, 5];

  const record = (value) => !!value && typeof value === "object" && !Array.isArray(value);
  const clampIndex = (value, length) => {
    const max = Math.max(0, Number(length || 0) - 1);
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.floor(n))) : 0;
  };

  function localDateKey(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function migrateShadowPrefs(meta = {}) {
    const repeat = SHADOW_REPEATS.includes(Number(meta.shadowRepeat))
      ? Number(meta.shadowRepeat)
      : (SHADOW_REPEATS.includes(Number(meta.shadowLoopTarget)) ? Number(meta.shadowLoopTarget) : 1);
    const mode = SHADOW_MODES.includes(meta.shadowMode)
      ? meta.shadowMode
      : (meta.shadowRepeatOne || Number(meta.shadowLoopTarget) === 0 ? "single" : "sequence");
    return { mode, repeat };
  }

  // stage is the next interval to earn: 0 -> +1d, 1 -> +3d, 2 -> +7d,
  // 3 -> graduate on the next due correct review. Early correct answers do
  // not advance the schedule, so repeated taps cannot graduate an item.
  function reviewSchedule(item, outcome, now = Date.now(), options = {}) {
    const current = record(item) ? { ...item } : {};
    const stage = Math.min(3, Math.max(0, Math.floor(Number(current.stage) || 0)));
    current.stage = stage;
    current.streak = stage;
    if (outcome === "wrong" || outcome === "hinted") {
      current.stage = 0;
      current.streak = 0;
      current.nextReviewAt = options.isNew && outcome === "wrong" ? now : now + DAY_MS;
      current.lastOutcome = outcome;
      current.lastReviewedAt = now;
      return { action: "schedule", item: current, days: options.isNew && outcome === "wrong" ? 0 : 1 };
    }
    if (outcome !== "correct") return { action: "unchanged", item: current, days: null };
    if (Number(current.nextReviewAt || 0) > now) {
      return { action: "unchanged", item: current, days: null };
    }
    if (stage >= REVIEW_DAYS.length) {
      return { action: "graduate", item: current, days: null };
    }
    const days = REVIEW_DAYS[stage];
    current.stage = stage + 1;
    current.streak = current.stage;
    current.nextReviewAt = now + days * DAY_MS;
    current.lastOutcome = "correct";
    current.lastReviewedAt = now;
    return { action: "schedule", item: current, days };
  }

  function hashSeed(seed) {
    let h = 2166136261;
    for (const ch of String(seed || "")) {
      h ^= ch.codePointAt(0);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function shuffledIndices(length, seed) {
    const arr = Array.from({ length: Math.max(0, Number(length) || 0) }, (_, i) => i);
    let state = hashSeed(seed) || 1;
    const next = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function quizIdsForFilter(quiz, results, filterMode, tagMode) {
    return (quiz || []).filter((item) => {
      const res = (results || {})[item.id];
      if (filterMode === "UNSEEN" && res) return false;
      if (filterMode === "WRONG" && (!res || res.correct)) return false;
      if (filterMode === "NOT_CORRECT" && res?.correct) return false;
      if (tagMode && tagMode !== "ALL" && item.tag !== tagMode) return false;
      return true;
    }).map((item) => item.id);
  }

  function mergeSpeechTranscript(committed, finalText, interimText) {
    return [committed, finalText, interimText]
      .map((part) => String(part || "").trim())
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isFatalSpeechError(error) {
    return ["not-allowed", "service-not-allowed", "audio-capture", "language-not-supported", "network"].includes(String(error || ""));
  }

  function sanitizeResume(raw, limits = {}) {
    const value = record(raw) ? raw : {};
    return {
      lastTab: TABS.includes(value.lastTab) ? value.lastTab : "overview",
      shadowIdx: clampIndex(value.shadowIdx, limits.sentences || 1),
      reciteIdx: clampIndex(value.reciteIdx, limits.sentences || 1),
      reciteMode: RECITE_MODES.includes(value.reciteMode) ? value.reciteMode : "speak",
      quizFilter: QUIZ_FILTERS.includes(value.quizFilter) ? value.quizFilter : "ALL",
      quizTag: typeof value.quizTag === "string" && value.quizTag ? value.quizTag : "ALL",
      quizIdx: clampIndex(value.quizIdx, limits.quiz || 1),
      quizShuffleSeed: typeof value.quizShuffleSeed === "string" ? value.quizShuffleSeed.slice(0, 80) : "",
      errorFilter: ERROR_FILTERS.includes(value.errorFilter) ? value.errorFilter : "ALL",
      errorSourceFilter: ERROR_SOURCES.includes(value.errorSourceFilter) ? value.errorSourceFilter : "ALL",
      updatedAt: Number.isFinite(Number(value.updatedAt)) ? Number(value.updatedAt) : 0
    };
  }

  function vocabKey(word) {
    return String(word || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "item";
  }

  function vocabProgress(vocab, seen) {
    const list = Array.isArray(vocab) ? vocab : [];
    const done = list.filter((item) => !!(seen && seen[vocabKey(item.word)])).length;
    return { done, total: list.length, pct: list.length ? Math.round((done / list.length) * 100) : 0 };
  }

  function recordingKey(kind, courseId, sentenceId) {
    return `${kind}:${courseId}:${sentenceId}`;
  }

  // Known contradictory drills stay available as extension sentences, but are
  // excluded from the required dose until course JSON and audio are revised
  // together: L33-34 s41-s43 ("sitting on a tree" -> flying over the river)
  // and L41-42 s60-s62 (bird exists, then "No, there isn't").
  const KNOWN_DOSE_EXCLUSIONS = {
    nce1_l33_34: ["s41", "s42", "s43"],
    nce1_l41_42: ["s60", "s61", "s62"]
  };

  function isCoreSentence(sentence) {
    return String(sentence?.group || "").includes("课文原句");
  }

  function practiceUnits(sentences) {
    const isQuestion = (sentence) => String(sentence.en || "").trim().endsWith("?");
    const units = [];
    for (let i = 0; i < sentences.length;) {
      const first = sentences[i];
      const unit = [first];
      i += 1;
      if (isQuestion(first)) {
        let answersAfterLastQuestion = 0;
        while (i < sentences.length && unit.length < 4 && sentences[i].group === first.group) {
          const next = sentences[i];
          if (Number.isFinite(next._doseIndex) && Number.isFinite(unit[unit.length - 1]._doseIndex) &&
              next._doseIndex !== unit[unit.length - 1]._doseIndex + 1) break;
          if (isQuestion(next)) {
            if (answersAfterLastQuestion > 0 || unit.some((sentence) => isQuestion(sentence) && sentence !== first)) break;
            unit.push(next);
            i += 1;
            continue;
          }
          if (answersAfterLastQuestion >= 2) break;
          unit.push(next);
          answersAfterLastQuestion += 1;
          i += 1;
        }
      }
      units.push(unit);
    }
    return units;
  }

  function practiceUnitTier(unit) {
    const hasQuestion = unit.some((sentence) => String(sentence.en || "").trim().endsWith("?"));
    const hasAnswer = unit.some((sentence) => !String(sentence.en || "").trim().endsWith("?"));
    if (hasQuestion && hasAnswer) return 0;
    if (!hasQuestion && !/^(yes|no)\b/i.test(String(unit[0]?.en || "").trim())) return 1;
    if (hasQuestion) return 2;
    return 3;
  }

  function spreadOrder(length) {
    return Array.from({ length }, (_, index) => index)
      .map((index) => {
        let value = 0;
        let fraction = 0.5;
        let n = index + 1;
        while (n > 0) {
          if (n % 2) value += fraction;
          n = Math.floor(n / 2);
          fraction /= 2;
        }
        return { index, value };
      })
      .sort((a, b) => a.value - b.value || a.index - b.index)
      .map((item) => item.index);
  }

  function courseDose(course, maxPractice = 12) {
    const sentences = Array.isArray(course?.sentences) ? course.sentences : [];
    const core = sentences.filter(isCoreSentence);
    const practice = sentences.filter((sentence) => !isCoreSentence(sentence));
    const excluded = new Set(KNOWN_DOSE_EXCLUSIONS[course?.id] || []);
    const eligible = sentences
      .map((sentence, index) => ({ ...sentence, _doseIndex: index }))
      .filter((sentence) => !isCoreSentence(sentence) && !excluded.has(sentence.id));
    const selected = new Set();

    if (eligible.length <= maxPractice) {
      eligible.forEach((sentence) => selected.add(sentence.id));
    } else {
      const groups = [];
      const byGroup = new Map();
      for (const sentence of eligible) {
        const group = sentence.group || "操练";
        if (!byGroup.has(group)) {
          const entry = { name: group, sentences: [], units: [], cursor: 0, selectedSentences: 0 };
          byGroup.set(group, entry);
          groups.push(entry);
        }
        byGroup.get(group).sentences.push(sentence);
      }
      for (const group of groups) {
        const units = practiceUnits(group.sentences);
        const spread = spreadOrder(units.length);
        group.units = units
          .map((unit, index) => ({ unit, index, spread: spread.indexOf(index), tier: practiceUnitTier(unit) }))
          .filter((item) => item.tier < 2)
          .sort((a, b) => a.tier - b.tier || a.spread - b.spread || a.index - b.index)
          .map((item) => item.unit);
      }
      let selectedCount = 0;
      let progressed = true;
      while (selectedCount < maxPractice && progressed) {
        progressed = false;
        for (const group of groups) {
          if (selectedCount >= maxPractice) break;
          const isNumberGroup = group.name.includes("数字");
          if (isNumberGroup && group.selectedSentences >= 2) continue;
          while (group.cursor < group.units.length) {
            const unit = group.units[group.cursor++];
            if (selectedCount + unit.length > maxPractice) continue;
            if (isNumberGroup && group.selectedSentences + unit.length > 2) continue;
            unit.forEach((sentence) => selected.add(sentence.id));
            selectedCount += unit.length;
            group.selectedSentences += unit.length;
            progressed = true;
            break;
          }
        }
      }
    }

    const required = sentences.filter((sentence) => isCoreSentence(sentence) || selected.has(sentence.id));
    const extension = sentences.filter((sentence) => !isCoreSentence(sentence) && !selected.has(sentence.id));
    return {
      coreIds: core.map((sentence) => sentence.id),
      practiceIds: practice.filter((sentence) => selected.has(sentence.id)).map((sentence) => sentence.id),
      requiredIds: required.map((sentence) => sentence.id),
      extensionIds: extension.map((sentence) => sentence.id),
      excludedIds: practice.filter((sentence) => excluded.has(sentence.id)).map((sentence) => sentence.id),
      coreTotal: core.length,
      practiceTotal: selected.size,
      requiredTotal: required.length,
      extensionTotal: extension.length
    };
  }

  const api = {
    DAY_MS,
    REVIEW_DAYS,
    localDateKey,
    migrateShadowPrefs,
    reviewSchedule,
    shuffledIndices,
    quizIdsForFilter,
    mergeSpeechTranscript,
    isFatalSpeechError,
    sanitizeResume,
    vocabKey,
    vocabProgress,
    recordingKey,
    isCoreSentence,
    courseDose
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.NceLogic = api;
})();
