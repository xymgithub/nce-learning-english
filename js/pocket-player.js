(function () {
  "use strict";

  const nonnegative = (n) => Number.isFinite(n) && n >= 0;
  const trackId = (id) => typeof id === "string" && /^L[1-9]\d*$/.test(id);
  const trackFile = (file, id) => typeof file === "string" &&
    /^pocket-l[1-9]\d*-[a-f0-9]{20}\.mp3$/.test(file) && file.startsWith(`pocket-${id.toLowerCase()}-`);

  function tracksFor(course) {
    if (!Array.isArray(course?.pocketTracks)) return [];
    const ids = new Set(course.sentences.map((s) => s.id));
    const seen = new Set();
    return course.pocketTracks.filter((track) => {
      if (!trackId(track?.id) || seen.has(track.id)) return false;
      const valid = ["us", "uk"].every((accent) => {
        const a = track.audio?.[accent];
        return trackFile(a?.file, track.id) && Number.isSafeInteger(a.durationMs) && a.durationMs > 0 &&
          Array.isArray(a.cues) && a.cues.length > 0 && a.cues[0]?.startMs === 0 &&
          a.cues.every((cue, i) => ids.has(cue?.sentenceId) && Number.isSafeInteger(cue.startMs) &&
            cue.startMs < a.durationMs && (!i || cue.startMs > a.cues[i - 1].startMs)) &&
          new Set(a.cues.map((cue) => cue.sentenceId)).size === a.cues.length;
      });
      if (valid && track.audio.us.cues.map((cue) => cue.sentenceId).join("|") ===
        track.audio.uk.cues.map((cue) => cue.sentenceId).join("|")) {
        seen.add(track.id);
        return true;
      }
      return false;
    });
  }

  function validResume(value) {
    return !!value && trackId(value.trackId) && trackFile(value.file, value.trackId) &&
      typeof value.sentenceId === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value.sentenceId) &&
      nonnegative(value.time) && typeof value.finished === "boolean";
  }

  function cueAt(cues, time) {
    let lo = 0, hi = cues.length;
    const ms = time * 1000;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].startMs <= ms + 0.000001) lo = mid;
      else hi = mid;
    }
    return cues[lo];
  }

  function resumeAt(track, saved) {
    const start = { time: 0, finished: false };
    if (!validResume(saved) || saved.trackId !== track.id) return start;
    const same = saved.file === track.file;
    if (saved.finished) return same ? { time: track.durationMs / 1000, finished: true } : start;
    const cue = track.cues.find((cue) => cue.sentenceId === saved.sentenceId);
    if (!cue) return start;
    if (same && saved.time < track.durationMs / 1000 && cueAt(track.cues, saved.time) === cue) {
      return { time: saved.time, finished: false };
    }
    return { time: cue.startMs / 1000, finished: false };
  }

  function reviewSentences(course, track, errors) {
    const ids = new Set(track.cues.map((cue) => cue.sentenceId));
    return course.sentences.filter((sentence) => {
      if (!ids.has(sentence.id)) return false;
      const item = errors?.[`recite:${course.id}:${sentence.id}`];
      return item?.kind === "recite" && item.courseId === course.id && item.wrongCount > 0 &&
        item.answer === sentence.en;
    });
  }

  // The host lends its existing Audio element. One source stays loaded from
  // beginning to end; media events only report position, never drive playback.
  function createPlayer({ claim, canPlay, save, update }) {
    let track = null, media = null, listeners, pending = null, attempt = 0;
    let time = 0, finished = false, status = "ready", lastSaved = null;
    const view = () => track && ({
      track, time, finished, status, cue: cueAt(track.cues, time),
      active: status === "starting" || status === "playing", ownsAudio: !!media
    });
    const notify = () => update(view());
    const syncTime = () => {
      if (media && pending === null && media.readyState >= 1 && !media.error) {
        time = Math.max(0, Math.min(media.currentTime, track.durationMs / 1000));
        if (media.ended) {
          time = track.durationMs / 1000;
          finished = true;
          status = "finished";
        }
      }
    };
    function checkpoint(force = true) {
      if (!track) return;
      syncTime();
      const next = { trackId: track.id, file: track.file, sentenceId: cueAt(track.cues, time).sentenceId, time, finished };
      if (lastSaved?.file === next.file && lastSaved.sentenceId === next.sentenceId &&
          lastSaved.finished === finished && Math.abs(lastSaved.time - time) < (force ? 0.001 : 2)) return;
      if (save(track.courseId, next) !== false) lastSaved = next;
    }
    function applySeek() {
      if (!media || pending === null || media.readyState < 1) return;
      const target = Math.min(pending, Number.isFinite(media.duration) ? media.duration : pending);
      if (target > 0 && media.seekable &&
          !Array.from({ length: media.seekable.length }, (_, i) => i)
            .some((i) => target >= media.seekable.start(i) && target <= media.seekable.end(i))) return;
      try {
        media.currentTime = target;
        pending = null;
      } catch (_) { /* Retry when the source becomes seekable. */ }
    }
    function applyRate() {
      media.defaultPlaybackRate = media.playbackRate = track.rate;
      if ("preservesPitch" in media) media.preservesPitch = true;
      if ("webkitPreservesPitch" in media) media.webkitPreservesPitch = true;
    }
    function fail() {
      status = "error";
      notify();
    }
    function attach() {
      const element = claim();
      media = element;
      pending = time;
      listeners = {
        loadedmetadata: () => { applyRate(); applySeek(); notify(); },
        canplay: applySeek,
        progress: applySeek,
        playing: () => { applySeek(); status = "playing"; checkpoint(); notify(); },
        timeupdate: () => { applySeek(); checkpoint(false); notify(); },
        seeked: () => { checkpoint(); notify(); },
        pause: () => {
          if (!element.paused || status === "error") return;
          status = "paused";
          checkpoint();
          notify();
        },
        ended: () => { status = "finished"; finished = true; time = track.durationMs / 1000; checkpoint(); notify(); },
        error: () => { if (element.error && element.error.code !== 1) fail(); }
      };
      for (const [event, listener] of Object.entries(listeners)) element.addEventListener(event, listener);
      element.loop = false;
      if (element.getAttribute("src") !== track.url) element.src = track.url;
      else if (element.error || !element.readyState) element.load();
      applyRate();
      applySeek();
    }
    function play() {
      if (!track || !canPlay() || view().active) return;
      if (finished) {
        finished = false;
        time = 0;
        pending = 0;
      }
      if (!media) attach();
      else if (media.error) {
        pending = time;
        media.load();
      }
      applySeek();
      status = "starting";
      notify();
      const token = ++attempt;
      try {
        Promise.resolve(media.play()).catch((error) => {
          if (token !== attempt) return;
          if (error?.name === "NotAllowedError" || error?.name === "AbortError") {
            status = "paused";
            notify();
          } else fail();
        });
      } catch (_) { fail(); }
    }
    function pause() {
      if (!media || !view().active) return;
      ++attempt;
      media.pause();
      status = "paused";
      checkpoint();
      notify();
    }
    function seek(timeSeconds) {
      if (!track || !Number.isFinite(timeSeconds)) return;
      time = Math.max(0, Math.min(timeSeconds, track.durationMs / 1000 - 0.05));
      pending = time;
      finished = false;
      if (status === "finished") status = "paused";
      applySeek();
      checkpoint();
      notify();
    }
    function release({ savePosition = true } = {}) {
      if (!media) return;
      if (savePosition) checkpoint();
      ++attempt;
      for (const [event, listener] of Object.entries(listeners)) media.removeEventListener(event, listener);
      media.pause();
      media = null;
      pending = null;
      status = finished ? "finished" : "paused";
      notify();
    }
    function select(selection, saved) {
      release();
      track = selection;
      ({ time, finished } = resumeAt(track, saved));
      pending = null;
      lastSaved = validResume(saved) ? saved : null;
      status = finished ? "finished" : "ready";
      notify();
    }
    return { select, view, play, pause, seek, release, checkpoint };
  }

  const api = { tracksFor, validResume, cueAt, resumeAt, reviewSentences, createPlayer };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.NcePocket = api;
})();
