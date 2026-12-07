# V16 Design System

The existing token system remains the single source: brand `#0032A0`, red `#E30A17`, semantic
canvas/surface/border/text/success/warning/error, spacing 4–48, radii, typography, icon sizes,
elevation and motion presets under `src/design-system/`.

Changes in this pass:

- New permission and widget screens use `Screen`, `Header`, `Card`, `ListRow`, `Button`, `Text`,
  `Icon` and tokens only; no raw hex values except the widget RemoteViews XML (Android resource
  colors mirror the brand palette).
- Tab bar keeps equal flex slots, 44/48 dp touch targets, pill lens, safe-area bottom padding and
  haptic selection feedback.
- Light/dark values come from the theme provider; the new screens use semantic tones
  (`secondary`, `primary`) and `surfaceMuted`/`successSubtle` rather than one-off colors.
- Widget surfaces use the navy brand canvas, white/muted text and the red progress accent with a
  24 dp corner radius; layouts are resizable and degrade to compact text.

No parallel UI system was introduced. Full light/dark device verification remains
`NOT_RUN_DEVICE`.
