# Design System

## Brand

- Primary navy `#0032A0`; institutional red `#E30A17`; white surfaces.
- Official BEÜN crest only; never redraw, stretch or recolor. Launcher foreground is scaled inside
  the adaptive-icon safe zone; splash uses the same emblem on `#0B1530`.

## Tokens

`src/design-system/tokens` owns color (semantic canvas/surface/border/text/status), spacing
(4–48), radius, typography, icon sizes, elevation, z-index and motion. Primitives consume tokens;
screens must not define parallel palettes.

## Components

Screen, Header, BackButton, Button, IconButton, TextField/PasswordField/CodeInput, SearchField,
Card, ListRow, Segment, Switch, Radio, Checkbox, Chip, Badge, Divider, BottomSheet, Dialog,
Snackbar, Skeleton, EmptyState, ErrorState, OfflineBanner, Progress, BrandLogo, Avatar.

Each supports disabled/loading/pressed/focus/error where relevant and keeps ≥48 dp touch targets.

## Themes

System/light/dark; preference persists and is applied before first themed paint. Status bar and
navigation bar follow the resolved mode; modals, sheets, widgets and splash share the same tokens.

## Motion

Micro 100–160 ms, standard 180–280 ms, screen 250–360 ms, sheet 280–420 ms, modal 220–340 ms.
Prefer transform/opacity, interruptible springs, reduced-motion support; do not gate functional
cleanup on animation callbacks. Liquid Glass is limited to navigation/floating surfaces with an
opaque fallback on unsupported hardware.

## Layout

Content max widths and gutters come from `useWindowSizeClass`; 320–430 phone widths, 600/768/1024
tablet widths. No double safe-area padding; tab content uses `useTabBarInset`.
