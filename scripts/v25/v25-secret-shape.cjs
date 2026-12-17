'use strict';

// SINGLE source of truth for the device-serial SHAPE rule (A02 W8).
//
// W6 (closes W5-3) added a shape test so a serial embedded in a bare `device` field, or in plain
// prose, is refused rather than only a labelled `serial="..."`. W7 (closes W6-4) narrowed it to
// require letter/digit INTERLEAVING so benign build tokens (BEUNACADEMY25, TP1A.220624.014.B1,
// arm64-v8a, ISO timestamps, 14-digit epoch millis) stop locking the pipeline out.
//
// W8 moves it here because the local scrubber now discovers the operator's serial at RUNTIME and
// masks it by shape, and a masking tool that re-declares the regex is a second copy of the rule
// that can drift. Both the packager's leak scanner and the scrubber import these functions.
//
// DOCUMENTED RESIDUAL (A04 W7-5 widened by W8-4, P4): because the discriminator is character ORDER — the
// predicate needs a letter AFTER a digit and a digit AFTER a letter — the missed class is wider than
// "all-letter/all-digit".
// Any single-boundary run of 10-14 [A-Z0-9] chars misses it too: suffix-digit (`FAKEDEVICE123`, measured
// by A04 shipping at exit 0) and prefix-digit (`123456ABCDEF`) forms, plus lowercase runs. The
// scrub-by-explicit-value path (the scrubber's mask table) remains the PRIMARY control; the shape rule is
// defense-in-depth. See artifacts/visual-review/V25/00-index/EXPORT-SCRUB-LIST.md §1b (residual list).

const SERIAL_SHAPE_ALLOW = new Set(['NOTAREALSERIAL', 'PLACEHOLDER0000']);

/** Android/Samsung-style serial shape: 10-14 chars of [A-Z0-9] with digits and letters interleaved. */
function isSerialShape(v) {
  const s = String(v);
  if (SERIAL_SHAPE_ALLOW.has(s)) return false;
  if (!/^[A-Z0-9]{10,14}$/.test(s)) return false;
  return /[A-Z][A-Z0-9]*[0-9]/.test(s) && /[0-9][0-9A-Z]*[A-Z]/.test(s);
}

/** Mask so a tool's own stderr cannot become a second copy of a serial: first 2 chars + length. */
function maskSecret(v) {
  const s = String(v);
  return `${s.slice(0, 2)}…(${s.length})`;
}

module.exports = { isSerialShape, maskSecret, SERIAL_SHAPE_ALLOW };
