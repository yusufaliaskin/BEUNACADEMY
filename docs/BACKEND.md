# Backend

## Authority

Hosted Supabase project is the single durable authority for the mobile app and the shared web
project. No SQLite/PGlite/demo backend. Public client uses only the publishable key; privileged
keys stay server-side.

## Security contract

- RLS on every user table; ownership by `auth.uid()`.
- Writes through authorized RPCs (enrollment, lesson completion, quiz/final/practice grading,
  project progress, rate limiting, idempotency). Client never receives answer keys.
- SECURITY DEFINER functions pin `search_path`; invoker views for private aggregates.
- Atomic rate limiting and idempotent mutation receipts are preserved.

## Migrations

`supabase/migrations/` is the source of truth. Never delete history to "clean up"; additive
migrations only. Hosted changes require user approval.

Pending: `v16_push_devices.sql` (renamed conceptually to the push-device registry) creates
`push_devices` plus `register_push_device` / `revoke_push_device`. It is **not applied**.

## Shared web contract

Read-only contract and migration ownership details live in `docs/shared-backend/` and
`docs/web-handoff/`. Mobile changes must not break those agreements; any delta goes through those
documents.

## Push

Transport is Expo Push (FCM under Expo). Tokens live only in `push_devices` (no client policies).
Dispatch/cron is server-side and not yet deployed; delivery is blocked until Firebase/EAS
credentials exist.
