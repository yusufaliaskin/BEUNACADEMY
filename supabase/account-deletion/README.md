# Account deletion contract

This folder is a **prepared, non-executed** contract. The in-app privacy request is not deletion.

Use only from a trusted server/operator environment with:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side only; never bundle, commit, log or include in evidence)

The example script defaults to dry-run. It refuses to run against a non-QA target unless `--confirm-delete` is passed, and even then requires an explicit target user id. It removes `avatars/<userId>/` objects before calling the Admin API `deleteUser`, relying on the verified `auth.users → profiles → personal tables` cascade.

Before enabling in production: approved legal retention policy, public deletion-request URL, identity verification, audit logging and an isolated fixture test. See `docs/v14/V14_ACCOUNT_DELETION_CONTRACT.md`.
