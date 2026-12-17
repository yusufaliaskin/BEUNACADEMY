'use strict';

// SINGLE source of truth for personal DEVICE-screen filename markers (A02 W6, fixes W5-1 P1).
//
// The V25 review ZIP must NEVER contain the owner's phone lock screen / AOD / notification
// shade. The old code inlined a regex in BOTH the contact-sheet producer and the packager that
// required a delimiter AFTER the marker, so 'lockscreen', 'screenlock', 'system-lockscreen' and
// 'grid-lockscreen' all slipped through the filter (W5-1 P1). A naive substring fix would then
// over-block two REAL product screens that legitimately ship for visual review:
//   - /settings/app-lock  (the app's own biometric/PIN "app lock" settings screen)
//   - /notifications and /settings/notifications  (the in-app notification list / prefs)
// So 'lock' and 'notif' are matched only as DEVICE forms: compound substrings always block,
// a bare 'lock' segment blocks EXCEPT when it is the product 'app-lock' surface, and a bare
// 'notif' segment (not 'notifications') blocks. Both tools import this one function so they
// cannot drift.

// Substrings that are unambiguously device/system UI and never occur in a product screen id.
const SUBSTR = [
  'lockscreen', 'screenlock', 'lock-screen', 'screen-lock', 'system-lock', 'systemlock',
  'aod', 'always-on-display', 'always_on_display', 'always on display',
  'selftest', 'self-test', 'helper-proof', 'helperproof', 'pull-down',
  'notif-shade', 'notification-shade', 'status-bar-shade',
];
// Whole filename segments (split on . _ / - space) that mark a device/probe frame.
const SEG = ['lock', 'aod', 'selftest', 'helper', 'proof', 'notif', 'shade', 'statusbar'];
// A bare 'lock'/'shade' segment is allowed when it belongs to one of these product screens.
const SEG_ALLOW_PREV = new Set(['app']); // 'app-lock' is the product security-settings surface

function isPersonalFilename(name) {
  const s = String(name).toLowerCase();
  for (const t of SUBSTR) if (s.includes(t)) return true;
  const segs = s.split(/[._/\-\s]+/).filter(Boolean);
  for (let i = 0; i < segs.length; i += 1) {
    if (!SEG.includes(segs[i])) continue;
    if (SEG_ALLOW_PREV.has(segs[i - 1])) continue; // product app-lock -> allow
    return true;
  }
  return false;
}

module.exports = { isPersonalFilename, PERSONAL_SUBSTRINGS: SUBSTR, PERSONAL_SEGMENTS: SEG };
