# Development Status Log

> Living document. Newest entry at the top. Facts here were verified against the working tree, not carried over from older audit docs.

---

## 2026-12-05 — Feature completion pass

Working through the features that existed only as APIs or as stubs.

### 1. Admin UI for API-only features — done

Disputes, Support Tickets and Verification Videos had working backend endpoints but no
screen, so nothing could actually be actioned.

| Page | Route | What it does |
|------|-------|--------------|
| `Disputes.tsx` | `/disputes` | Lists disputes, filters by status, resolves/dismisses with mandatory 10-char notes; shows open-case count and existing resolutions |
| `SupportTickets.tsx` | `/support-tickets` | Ticket list (defaults to open), detail drawer with message thread, admin reply, status changes and resolution notes |
| `VerificationVideos.tsx` | `/verification-videos` | Pending videos with inline playback, approve/reject with required rejection reason |

Each page has loading / error+retry / empty states, `role="dialog"` modals for accessibility,
and a test file. **18 new tests** (6 per page); admin web suite is now **151 tests**.

Still API-only and not in scope of this pass: Activity Logs, Loyalty, Referral views.

### 2. Subscription renewals — fixed a revenue leak

`subscription-cron.service.ts` was extending every plan whose `autoRenew` flag was set
(the default) and writing `amountPaid = 0` — providers and members were renewing free,
forever, with no charge attempted. There is no stored mandate, so automatic charging
cannot be done yet.

Now:

- `processSubscriptionRenewals` / `processMembershipRenewals` became
  `sendSubscriptionRenewalReminders` / `sendMembershipRenewalReminders`. They notify the
  user with the plan name and price and **do not extend the plan**.
- `expireSubscriptions` / `expireMemberships` load the rows before updating, so the user
  gets an "expired" notification instead of silently losing benefits.
- Notification failures are logged and never block the expiry update.

True auto-charging needs Razorpay Subscriptions (mandates) or a saved-card flow, plus
plan IDs created in the Razorpay dashboard — that is deferred until account access.

### 3. FAST_RESPONDER badge — real response-time logic

The badge was awarded for `rating >= 4.0 && totalBookings >= 10`, which had nothing
to do with response speed.

- `bookings.accepted_at` added (entity + migration `1784000000000-AddBookingAcceptedAt`),
  set once on the first transition to `accepted`.
- Badge now requires the **average acceptance time ≤ 15 minutes** across the 20 most
  recent accepted-and-later bookings, with at least 5 measured samples.
- Bookings never accepted are ignored; the migration was verified on a clean database
  (all 15 migrations, column present).

### 4. Chat history — newest messages first

Both socket join handlers queried with `order: ASC` and a `take` cap, so a long
conversation opened showing its **oldest** messages (100 for booking chat, 50 for direct)
and recent messages could not be reached until the user paged backwards blind. They now
fetch the newest page (`DESC` + cap) and reverse it for display; the existing REST paging
(`page`/`limit`, `DESC` + skip) and the Flutter scroll-to-top loader already handle older
messages, so no client change was needed.

### 5. Socket error events on the conversation list

The chat screen and notification socket service already surfaced server `error` events;
`conversation_list_screen.dart` did not, so rate-limit and permission errors were dropped
silently. Added a listener showing the server message in a SnackBar.

### 6. S3-compatible storage endpoints

`S3StorageProvider` only ever talked to AWS, despite claiming R2/Spaces support. It now
honours `S3_ENDPOINT` (optional) and `S3_FORCE_PATH_STYLE`, and `.env.example` documents
`S3_BUCKET`, both variables, and the public/CDN URL. Also fixed the missing `S3_BUCKET`
entry in the template.

### Gate results after this pass

| Gate | Result |
|------|--------|
| Backend `tsc --noEmit` | clean |
| Backend tests | **702 / 702** (68 suites) |
| Backend e2e (fresh Postgres + Redis) | **15 / 15** |
| Backend migrations on a clean DB | 15 migrations, `bookings.accepted_at` present |
| Admin web tests | **151 / 151** (26 files) |
| Admin web build | clean |
| Flutter analyze | 2 pre-existing `info` lints, 0 errors |
| Flutter tests | **65 / 65** |

### Still open (needs accounts, business input, or is deliberately deferred)

| Item | Why it is not done |
|------|--------------------|
| Instant payout | Debits the wallet but never moves money: no payout gateway, bank-account capture, or approval queue. Needs RazorpayX (or similar) and bank KYC. |
| GST-compliant invoices | `invoices.service.ts` still writes `GSTIN-PLACEHOLDER`. Needs the real GSTIN, invoice series and SAC codes. |
| Real translation | `translation.service.ts` is a ~15-phrase lookup table. Needs a translation provider key. |
| Auto-charging subscriptions | Requires Razorpay Subscriptions mandates and plan IDs in the dashboard; current behaviour is reminder + expiry. |
| Stripe / cash gateways | Stub implementations; Razorpay is the only real gateway. Keep the others disabled. |
| Activity Logs / Loyalty / Referral admin screens | APIs exist, no UI. Lower priority than disputes/tickets/videos. |
| Mobile release | Default app icon, no adaptive icon, `1.0.0+1`, iOS signing needs an Apple account. |

---

## 2026-12-04 — Gate measurement

Re-run from a clean tree on this commit (`107a8be`). Every number below is from an actual run.

| Gate | Result |
|------|--------|
| Backend typecheck (`npx tsc --noEmit`) | clean |
| Backend tests | **695 / 695** pass, 68 suites, 12.6s |
| Admin web tests (vitest) | **133 / 133** pass, 23 files |
| Admin web build (`tsc -b && vite build`) | clean, 13.7s, largest chunk 267 kB (gzip 67 kB) |
| Flutter tests | **65 / 65** pass, 6 files |
| Flutter analyze | 2 `info`-level lints only (`prefer_const_constructors`, deprecated `value` in `provider_services_screen.dart`), 0 errors/warnings |
| Backend e2e | **not run** — needs a clean Postgres + Redis, which the local `DB_PASSWORD` mismatch blocks |

Code size (excluding tests): backend 339 files / 30,931 LOC, Flutter 65 files / 24,708 LOC,
admin web 32 files / 6,283 LOC — **~62k LOC total**.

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
4. Flutter test coverage — thin. 6 test files / 1,017 test LOC against 65 lib files; only
   `profile_selection_test.dart` and `widget_test.dart` touch a screen. No service or provider tests.

### Notes

- `PRODUCTION_READINESS.md` (2026-06-24) is stale and should be treated as historical.
  Use `PROD_READINESS_AUDIT_2026-08-30.md` for the detailed findings and this log for current state.
