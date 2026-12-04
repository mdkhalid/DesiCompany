# Development Status Log

> Living document. Newest entry at the top. Facts here were verified against the working tree, not carried over from older audit docs.

---

## 2026-12-04 — Snapshot

### Verdict

**Functionally complete, not yet deployable.** All eight P0 blockers from
`PROD_READINESS_AUDIT_2026-08-30.md` are fixed in code, except **P0-1 (baseline DB
migration)**, which is still open. Until that migration exists, a production boot
fails by design at the startup schema guard instead of serving traffic against an
empty database.

| Area | State | Evidence |
|------|-------|----------|
| Backend P0 money paths (webhook fallback, refunds, wallet locking) | Fixed | Committed in `bc8aa2d`, regression tests added |
| Backend P0 CORS | Fixed | `ecs-task-definition.json:46` has explicit origins (no `*`) |
| Mobile P0-8 admin screens removed | Fixed | No `admin_*_screen.dart` in `frontendapp/lib/screens/`, admin login shows localized error |
| Mobile P0-6 Android release signing | Fixed | `frontendapp/android/key.properties` present (git-ignored), Gradle throws if absent |
| Mobile P0-7 iOS project | Fixed | `ios/` regenerated with project, AppDelegate, storyboards, Podfile |
| **P0-1 baseline migration** | **Open** | `backendapi/src/database/migrations/` still has only `CreatePlatformFees` + incremental `ALTER` migrations — no `InitialSchema` creating `users`/`bookings`/`payments`/`wallets` |
| Flutter widget test (`test/widget_test.dart`) | Fixed this round | Was importing `main.dart` (route table changed in P0-8). Now pumps `LoginScreen` inside `LocalizationProviderScope`; `flutter test` 1/1 pass, `flutter analyze` clean |
| E2E against clean DB in CI | Added | `2ad7285` |

### Remaining work, in priority order

1. **P0-1** — generate the baseline migration (`npm run migration:generate -- -n InitialSchema`),
   order it before `1712345678900`, verify with drop → `npm run migration:run` on a clean DB.
   Blocked locally on the `DB_PASSWORD` mismatch noted in `ISSUES.md`.
2. P1 auth hardening — refresh-token rotation, trusted-proxy IP for the throttler,
   Redis-required OTP, DB TLS verification.
3. P1 mobile release polish — real app icon, Sentry DSN, request timeouts,
   cleartext dev-IP removal.
4. Flutter test coverage — still model-only; screen/service/provider tests are the gap.

### Notes

- `PRODUCTION_READINESS.md` (2026-06-24) is stale and should be treated as historical.
  Use `PROD_READINESS_AUDIT_2026-08-30.md` for the detailed findings and this log for current state.
