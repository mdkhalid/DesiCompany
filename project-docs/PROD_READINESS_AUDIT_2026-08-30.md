# Production Readiness Audit — DesiCompany

**Audit date:** 2026-08-30
**Scope:** `backendapi` (NestJS 11 / TypeORM / Postgres / Redis), `adminweb` (React 18 + Vite), `frontendapp` (Flutter)
**Method:** Full source audit across all three apps. Every finding below was verified against the actual file.

---

## Verdict

# ❌ NOT READY FOR PRODUCTION

**8 P0 blockers.** Four of them are in money-handling code, one means the production deploy cannot even create a database, and one means the mobile app cannot be published at all.

That said, the foundation is genuinely solid — this is **not** a rewrite situation. Auth, input validation, global error handling, encryption of gateway credentials, Docker hardening, and the Razorpay HMAC implementation are all correctly done. The gap is a concentrated set of high-severity issues in payments, migrations, and release config.

**Realistic path to prod: 2–3 focused weeks** (P0s are all well-scoped, ~1–3 days each).

---

## Remediation log

Applied 2026-08-30. Verification (all green):

| Gate | Result |
|------|--------|
| Backend tests | **695 / 695** pass, 68 suites |
| Backend typecheck | `tsc --noEmit` clean |
| Admin web tests | **133 / 133** pass, 23 files |
| Admin web build | clean, largest chunk 267 kB (gzip 67 kB) |
| Flutter analyze | clean (2 pre-existing infos, 0 errors) |

| # | Blocker | Status | What was done |
|---|---------|--------|---------------|
| P0-2 | Webhook signature bypass | ✅ Fixed | `payment-gateway.factory.ts` throws instead of falling back to Cash (Cash still allowed when explicitly requested, since it legitimately needs no config row). `webhooks.service.ts` now asserts the resolved gateway matches the requested type and fails closed instead of 500-ing at Razorpay. Old spec test asserting the fallback was rewritten as a regression guard. |
| P0-3 | Refund credits on gateway failure | ✅ Fixed | `admin-refunds.service.ts` validates `booking` **before** any mutation, aborts with 502 when the gateway refund fails, and wraps everything in a `dataSource.transaction` with `pessimistic_write` on the payment + wallet and an idempotency check. Added 3 regression tests. |
| P0-4 | Wallet credit race / cron double-credit | ✅ Fixed | `creditProviderWallet` now runs in a transaction, locks the payment row, and re-checks idempotency **inside** the lock. `reconcileStuckPayments` takes a Postgres advisory lock held on a dedicated connection, so only one ECS task reconciles at a time. |
| P0-5 | CORS `"*"` blocks browsers | ✅ Fixed | `main.ts` now reflects the caller's origin when configured with `*` (a literal `*` is invalid alongside credentials) and warns in production. ECS task definition set to explicit origins. |
| P0-6 | Android release signed with debug key | ✅ Fixed | Generated `android/upload-keystore.jks` (RSA 2048, 10 000 days, alias `upload`) + `android/key.properties` (both git-ignored). `build.gradle.kts` now **throws** if key.properties is missing, and resolves `storeFile` against `android/` rather than `android/app/`. |
| P0-7 | iOS project unbuildable | ✅ Fixed | Regenerated `ios/` — `Runner.xcodeproj`, `Runner.xcworkspace`, `AppDelegate.swift`, `SceneDelegate.swift`, `Assets.xcassets`, and the `Main.storyboard` / `LaunchScreen.storyboard` that `Info.plist` referenced but which did not exist. Custom `Info.plist` (bundle name, permission strings) verified unchanged. Added `Podfile` (iOS 13.0). |
| P0-8 | Admin screens in customer app | ✅ Fixed | Deleted all 8 admin screens and their routes. `splash_screen.dart` sends admins to `/login`; `login_screen.dart` shows a localized error instead of entering admin home. New `admin_use_web_dashboard` string added to EN + HI. |
| P0-1 | No baseline DB migration | ⚠️ **Blocked** | Converted `1712345678900-CreatePlatformFees.sql` → `.ts` so it actually executes (the glob only matches `*.ts`/`*.js`). Added a production startup guard that exits if `users`/`bookings`/`payments`/`wallets` are missing. **The baseline migration still needs generating — see below.** |
| P1 | OTP replay | ✅ Fixed | `verifyOtp` now deletes the OTP after success (it previously didn't, unlike `login`). OTP generation switched from `Math.random()` to `crypto.randomInt()`. |
| P1 | Health 200 when DB down | ✅ Fixed | `/api/v1/health` returns 503 when any dependency check fails. `/health/live` (liveness) and `/health/ready` (readiness) unchanged. |
| P1 | No graceful shutdown | ✅ Fixed | `app.enableShutdownHooks()` in `main.ts`. |
| P1 | Refund has no confirmation | ✅ Fixed | `Refunds.tsx` prompts with amount + payment ID. Test added for the decline path. |
| P1 | Gateway input unvalidated | ✅ Fixed | `CreateGatewayInput`/`UpdateGatewayInput` interfaces → `CreateGatewayDto`/`UpdateGatewayDto` decorated classes, so the global ValidationPipe actually applies. Client also rejects non-object credentials JSON. |
| P1 | Gateway actions double-submit | ✅ Fixed | `PaymentGateways.tsx` adds `saving`/`busyId` in-flight guards and a confirmation when disabling the **default** gateway (a platform-wide payment outage). |

### ⚠️ P0-1 still needs you

The baseline migration cannot be generated from here: the local Postgres service rejects the
password in `backendapi/.env` (the known `ISSUES.md` #3 mismatch), and I won't brute-force it.
Docker Desktop is not running either — Postgres here is a native Windows service.

To finish it:
```bash
# Option A — fix the local password (from an admin psql / pgAdmin session):
ALTER USER desicompany WITH PASSWORD '<the password in backendapi/.env>';

# Option B — start Docker Desktop and use the compose stack instead.

# Then generate the baseline from the current entities:
cd backendapi
npm run migration:generate -- -n InitialSchema
# Confirm it lands BEFORE 1712345678900 in sort order, then verify on a clean DB:
npm run migration:run
```

Until that exists, the new startup guard makes production **fail loudly** instead of serving
traffic against an empty database.

---

## 🔴 P0 — BLOCKERS (must fix before any real user or real money)

### P0-1. Production deploy cannot create the database
**`backendapi/src/config/database.config.ts:11-13`**
```ts
migrations: [__dirname + '/../database/migrations/*{.ts,.js}'],
synchronize: process.env.NODE_ENV === 'development',
migrationsRun: process.env.NODE_ENV === 'production',
```
All 13 files in `src/database/migrations/` are **incremental** (`ALTER TABLE ... ADD COLUMN`). The only file containing `CREATE TABLE` is `1712345678900-CreatePlatformFees.sql` — and the migration glob is `*{.ts,.js}`, so **that `.sql` file never runs**.

Core tables (`users`, `bookings`, `payments`, `wallets`, `transactions`, `webhook_events`) have only ever existed via dev `synchronize`. Verified: no migration creates them.

**Impact:** With `NODE_ENV=production` → synchronize off, migrationsRun on → the first migration throws `relation "notifications" does not exist`. **The app boots with no schema.** Total outage on first deploy.

**Fix:**
1. Generate a baseline migration from current entities: `npm run migration:generate -- -n InitialSchema`
2. Convert `1712345678900-CreatePlatformFees.sql` into a real `.ts` migration (or execute it in the baseline)
3. Verify with a clean database: drop → `npm run migration:run` → compare schema to dev

---

### P0-2. Webhook signature verification can be bypassed → forged payments
**`backendapi/src/payments/gateways/payment-gateway.factory.ts:82-91`**
```ts
async getByType(type: PaymentGatewayType) {
  const config = await this.configRepo.findOne({ where: { type } });
  if (!config) {
    this.logger.warn(`No config for gateway type '${type}' — falling back to CashGateway`);
    return new GATEWAY_CLASSES[PaymentGatewayType.CASH]({});   // ← accepts anything
  }
```
`cash.gateway.ts:39-47` → `verifyWebhookSignature()` returns `true` unconditionally, and `:63` defaults `status: body.status ?? 'success'` while minting a random `eventId` (defeating the dedup unique key).

**Impact:** If the `payment_gateway_configs` row is ever missing/deleted, **anyone** can POST `{"gatewayOrderId":"<victim order>","status":"success"}` to `/api/v1/webhooks/razorpay` → `handleSuccessfulPayment` → `creditProviderWallet`. Free money, attackers paid out of your wallet.

**Fix:** Throw if config is missing — never fall back for signature/parsing. Assert the resolved gateway's `getName()` matches the requested type before trusting `parseWebhookEvent`.

---

### P0-3. Refund credits the customer even when the gateway refund fails
**`backendapi/src/admin/admin-refunds.service.ts:59-84`** (verified line-by-line)
```ts
} catch (err) {
  this.logger.warn(`Gateway refund failed, proceeding with wallet credit: ...`);
}
payment.status = PaymentStatus.REFUNDED;
await this.paymentRepository.save(payment);        // ← saved BEFORE the guard below
if (!payment.booking) {
  throw new BadRequestException('Refunds are only supported for booking payments');
}
wallet.balance = Number(wallet.balance) + refundAmount;
```

Two distinct bugs:
- **Swallowed failure** → gateway refund fails, customer still credited. **Company eats the loss.**
- **Ordering bug** → status is saved as `REFUNDED`, then the `!payment.booking` guard throws. Payment is now permanently `REFUNDED` with **zero money returned**. Unrecoverable via API.

**Fix:** Abort with 502 on gateway failure (or queue for retry). Validate `booking` **before** any mutation. Wrap the whole thing in a transaction.

---

### P0-4. No transaction / no row lock anywhere money moves
**`backendapi/src/payments/payments.service.ts:690-734`** (`creditProviderWallet`)
```ts
const existingPayout = await this.transactionRepository.findOne({ where: { reference } }); // TOCTOU
let wallet = await this.walletRepository.findOne(...);
wallet.balance = Number(wallet.balance) + providerAmount;   // read-modify-write in JS
await this.walletRepository.save(wallet);
```
Reached from **three concurrent paths**: `getPaymentStatus:610`, `markCashReceived:685`, and `reconcileStuckPayments:487` — the last is a `@Cron('0 */15 * * * *')` at `:425` that runs **on every ECS task with no distributed lock**. With N tasks → N× double-credit of the same payment.

**Fix:** `dataSource.transaction()` + `setLock('pessimistic_write')` on the wallet row (or atomic `UPDATE wallets SET balance = balance + $1`). Add a unique index on `transactions.reference`. Guard the cron with a Redis/Postgres advisory lock.

---

### P0-5. `CORS_ALLOWED_ORIGINS="*"` breaks every browser request in production
**`backendapi/ecs-task-definition.json:45`** ← verified
```json
{ "name": "CORS_ALLOWED_ORIGINS", "value": "*" }
```
**`backendapi/src/main.ts:162-196`** ← verified
```ts
if (allowedOrigins.includes(origin)) return callback(null, true);   // "*" is compared LITERALLY
...
callback(new Error(`Origin ${origin} not allowed by CORS`));
```
`isDev` is false in production, so the localhost/LAN escape hatch never runs. `'*'` is treated as a literal origin string, not a wildcard.

**Impact:** The admin dashboard and mobile web client are **completely broken** — every request rejected. You'd catch this in the first smoke test, but it's a guaranteed outage as configured.

**Fix:** Set explicit origins (`https://admin.desicompany.com,...`), or add `if (allowedOrigins.includes('*')) return callback(null, true);`

---

### P0-6. Android release build silently signs with the debug key
**`frontendapp/android/app/build.gradle.kts:49-53`**
```kotlin
signingConfig = if (rootProject.file("key.properties").exists()) {
    signingConfigs.getByName("release")
} else {
    signingConfigs.getByName("debug")     // ← silent fallback
}
```
Verified: **no `key.properties` and no `.jks` exists anywhere** in `frontendapp/`.

**Impact:** Play Store **rejects** debug-signed APK/AAB outright. Even sideloaded, the app is forgeable (debug keystore is public).

**Fix:** Generate a keystore, add `android/key.properties` (gitignored), and change the `else` branch to `throw GradleException("key.properties missing for release build")` so it **fails loudly** rather than shipping an unsigned app.

---

### P0-7. iOS project cannot build at all
`frontendapp/ios/` contains only **8 Flutter-generated files** — no `Runner.xcodeproj`, no `.xcworkspace`, no `Podfile`, no `AppDelegate.swift`, no `Main.storyboard`, no `LaunchScreen.storyboard`.

Yet `ios/Runner/Info.plist:28-30` references both missing storyboards:
```xml
<key>UILaunchStoryboardName</key>  <string>LaunchScreen</string>
<key>UIMainStoryboardFile</key>    <string>Main</string>
```

**Impact:** `flutter build ios` cannot succeed. No iOS release is possible.

**Fix:** `flutter create . --platforms=ios` into a scratch copy and merge, or drop the iOS target and remove the claim from the README.

---

### P0-8. Admin screens (including payment gateway credentials) ship in the customer mobile app
**`frontendapp/lib/main.dart:112-119`** ← verified — 8 admin routes registered, including:
```dart
'/admin-gateways': (_) => const AdminGatewaysScreen(),
```
**`frontendapp/lib/screens/splash_screen.dart:104-107`** ← verified — actively routes admins in:
```dart
case 'admin': route = '/admin-home'; break;
```
`admin_gateways_screen.dart:164,255` edits payment gateway `key_id`/`key_secret`.

This directly contradicts `README.md`, which states the mobile app does not allow admin login.

**Impact:** Eight admin screens — KYC approval, user management, revenue, **gateway credentials** — reachable on a stolen/lost phone.

**Fix:** Remove all admin routes and screens from the mobile app. Separately, confirm the backend rejects admin-role tokens from the mobile client.

---

## 🟠 P1 — HIGH (fix before real users)

| # | Issue | Location | Why it matters |
|---|-------|----------|----------------|
| 9 | **OTP never consumed** — `verifyOtp` reads and compares but never `otpStore.delete()` (unlike `register:127` / `login:205`) | `auth.service.ts:242-262` | OTP replayable for full 300s TTL |
| 10 | **OTP store silently degrades to in-process memory** — `redis.on('error')` sets `this.redis = null` with no reconnect; `REDIS_REQUIRED` unset in ECS | `common/redis-otp.service.ts:9-12,40-49` | With >1 Fargate task, OTP written on task A is invisible to task B → login randomly broken |
| 11 | **Rate limiting defeated by spoofable header** — throttler takes the **leftmost** `x-forwarded-for` (client-controlled; ALB appends real IP after) | `guards/throttler-behind-proxy.guard.ts:9-13` | OTP brute force is trivial. Compounded by `Math.random()` OTP (`auth.service.ts:519-521`, not `crypto.randomInt`) and **zero** per-phone attempt counter |
| 12 | **No refresh-token rotation**; expiry hardcoded `Date.now() + 7d` instead of decoding `exp`; `revoked_tokens` never purged | `auth.service.ts:445-474, 482-488` | Stolen tokens valid for life |
| 13 | **Payout double-spend** — idempotency wrapper opens a tx but `wallets.service.ts:95-122` uses the outer connection, not the tx manager | `common/idempotency.service.ts:21-40` | Two concurrent instant-payouts both read the same balance |
| 14 | **DB TLS does not verify the certificate** | `config/database.config.ts:22-25` → `ssl: { rejectUnauthorized: false }` | MITM on the RDS connection |
| 15 | **No graceful shutdown** — `enableShutdownHooks` has 0 hits in `src/` | `main.ts` | ECS SIGTERM (30s drain) kills in-flight requests, can abort `creditProviderWallet` mid-write |
| 16 | **`/api/v1/health` returns 200 when Postgres/Redis are down** — only flips a JSON field, never the status code | `health/health.controller.ts:133-137` | ALB keeps a dead task in rotation. (Dockerfile HEALTHCHECK correctly uses `/health/live`) |
| 17 | **Refund page has no confirmation** on an irreversible money movement | `adminweb/src/pages/Refunds.tsx:52` | One misclick refunds real money. Every other destructive page *does* guard (`Users.tsx:54`, `Fees.tsx:452`, etc.) |
| 18 | **Gateway credential input has no server-side validation** — `CreateGatewayInput` is a TS *interface*, so Nest's ValidationPipe **silently skips** it (metatype isn't a decorated class) | `admin-payment-gateways.service.ts:14-20`, controller `:45-48` | Any arbitrary JSON accepted from the raw textarea at `PaymentGateways.tsx:92`. (Mitigating: creds *are* AES-GCM encrypted at rest) |
| 19 | **Zero HTTP timeouts** on all six verbs; splash polls 20×200ms then silently falls through to `/login` | `lib/services/api_service.dart:126-184` | On a dead connection the Future hangs forever; users get silently logged out instead of an error |
| 20 | **`SENTRY_DSN` defaults to empty** → crash reporting is a silent no-op in prod; `tracesSampleRate = 1.0` | `lib/services/error_handler.dart:8-9` | You ship blind. 100% tracing will burn quota once a DSN is set. Also `appRunner: () {}` (line 12) closes Sentry's zone immediately — async errors escape |
| 21 | **Cleartext permitted to hardcoded dev LAN IP** in a shipped network config | `android/.../res/xml/network_security_config.xml:8` → `192.168.1.5` | Leaks internal topology; live cleartext hole if that DHCP lease is taken |
| 22 | **Default Flutter app icon** — `mipmap-xxxhdpi/ic_launcher.png` md5 `57838d52…` is **byte-identical** to the Flutter template | `android/app/src/main/res/` | Play Store rejects as placeholder icon. Also no adaptive icon for Android 8+ |

---

## 🟡 P2 — MEDIUM

- **`_razorpaySignature` accepted and discarded**; payments looked up by `gatewayOrderId` with **no ownership check** against `userId` (`payments.service.ts:155-160, 363-366`) — verify HMAC and assert ownership.
- **Float money arithmetic** throughout (`payments.service.ts:722`, `:542`, `wallets.service.ts:121`). Columns are `decimal(10,2)` but all math is IEEE-754. Use integer paise.
- **`recordPaymentTransaction`** writes a negative transaction but never debits `wallet.balance`, and swallows all errors (`payments.service.ts:239-251`) → wallet/ledger divergence.
- **`/metrics` is unauthenticated** (`monitoring/metrics.controller.ts:5-16`) — bind to internal ALB rule or require auth.
- **`npm audit --omit=dev` → 3 high**: `js-yaml` (via `@nestjs/swagger`), `socket.io-parser` (memory exhaustion). Plus the known **multer** DoS pair (GHSA-72gw-mp4g-v24j, GHSA-3p4h-7m6x-2hcm) currently blocked on a NestJS peer-dep update.
- **Admin role check is client-side only** (`ProtectedRoute.tsx:7` reads `sessionStorage`). Backend *does* enforce it on the two controllers checked (`@UseGuards(JwtAuthGuard, RolesGuard) @Roles(ADMIN)`) — **but confirm that decorator on all ~40 admin controllers.**
- **No refresh mutex** (`api.ts:41-44`) — parallel 401s fire N concurrent `/auth/refresh`; last-write-wins on a rotated token.
- **ErrorBoundary is inside `Layout`** (`App.tsx:61` vs `:43`) — a `lazy()` chunk rejection bypasses it and white-screens the app.
- **Token persisted before role check** (`auth.service.ts:28-30`) — a non-admin's valid token sits in sessionStorage.
- **Flutter test coverage is model-only** — 6 test files (chat_message, user, id_helpers…) vs 73 lib files. **Zero tests for any screen, service, or provider.**
- **`analysis_options.yaml` is 3 lines** — no `flutter_lints`. Code is currently clean (2 infos) but nothing prevents regressions.
- **197 hardcoded `Text('...')` literals** in `lib/screens/` bypass `AppStrings`. EN/HI is correctly wired (393 keys each, zero missing) but ~half the UI is English-only.
- **Catch-all returns `status:'pending'`** on gateway errors (`payments.service.ts:215-220, 417-422`) — masks outages from the client.
- `READ_EXTERNAL_STORAGE` needs `android:maxSdkVersion="32"`.

---

## 🟢 P3 — NICE TO HAVE

- `JWT_EXPIRATION_MINUTES=1440` (`.env.example:22`) — a 24h access token; use ≤15m.
- No request timeout middleware (`req.setTimeout` → 0 hits) — slowloris exposure.
- `X-Trace-Id` (`main.ts:74-88`) is trusted blindly from the client; only accept from a trusted proxy.
- No `unhandledRejection` / `uncaughtException` handlers.
- `version: 1.0.0+1` in `pubspec.yaml` — must bump the build number for every upload.
- Splash is slow: 2.2s animation + up to 4s auth poll = 6.2s to first route.
- React 18.3.1 (19.x available); no `esbuild.drop: ['console']` in prod.
- Circular chunk warning: `vendor-other → vendor-react → vendor-other`.
- 284 `dynamic`/`as` casts in Flutter (all currently guarded by `catch`, but fragile).
- `Observability.tsx:14-17` bypasses the api client with raw `fetch` — no 401 refresh.

---

## ✅ Verified FINE — do not waste time here

These were checked and are genuinely correct:

- **`OTP_MOCK` is properly guarded** — `auth.service.ts:88-89` requires `OTP_MOCK==='true' && NODE_ENV!=='production'`, and ECS sets `OTP_MOCK=false`. **Not** a bypass. (The old `PRODUCTION_READINESS.md` flagged this; it has since been fixed.)
- **Swagger disabled in prod** — `main.ts:229-232`, gated on `NODE_ENV !== 'production'`.
- **ValidationPipe correct** — `main.ts:154-160`: `whitelist: true, forbidNonWhitelisted: true, transform: true`.
- **Global exception filter is solid** — `common/filters/http-exception.filter.ts` is `@Catch()` (all exceptions), redacts request bodies (`:153`), hashes IPs (`:174`), sends 5xx to Sentry (`:116-127`), withholds stack traces for non-5xx in prod (`:177`).
- **No hardcoded secrets in any of the three apps.** Every `rzp_`/`sk_`/`whsec_`/`AIza` match is a test fixture under `*.spec.ts`. Razorpay keys are correctly **fetched server-side** in Flutter (`customer_membership_screen.dart:80`).
- **Razorpay webhook HMAC is implemented correctly** — `razorpay.gateway.ts:51-62` uses `timingSafeEqual` with a length check.
- **Webhook dedup design is sound** — `@Unique(['gateway','eventId'])` + `23505` handling (`webhooks.service.ts:55-81`). Only defeated by P0-2.
- **Gateway credentials encrypted at rest** (AES-GCM, key from Secrets Manager).
- **Dockerfile is good** — multi-stage `node:22-alpine`, non-root `USER appuser`, `npm ci --omit=dev`, `HEALTHCHECK` on `/api/v1/health/live`. (The old doc's "Node 18 is EOL" item is **already fixed** — it's on 22.)
- **Flutter token storage is secure** — `flutter_secure_storage` for access + refresh; only non-secret profile JSON in SharedPreferences.
- **Zero `print()`, zero `TODO`/`FIXME`** in Flutter `lib/`. All logging goes through a `kDebugMode`-gated `AppLogger`.
- **Flutter SDK levels correct** — `minSdk` 24, `targetSdk` 36, both clear Play's requirements. `applicationId` final (`com.desicompany.app`). Real app label. R8/minify + ProGuard enabled. `usesCleartextTraffic` and `android:debuggable` **not** set.
- **HTTPS enforced by default** — `network_security_config.xml` base-config `cleartextTrafficPermitted="false"`.
- **WS reconnect bounded** — max 10 attempts, linear backoff, `http://`→`ws://` / `https://`→`wss://` upgrade correct.
- **Release guard on base URL exists** — `api_service.dart:50-54` throws `StateError` in `kReleaseMode` when `API_BASE_URL` is unset.
- **Admin web build succeeds** — 39.6s, largest chunk `vendor-charts` 267 kB (gzip 67 kB). **No chunk exceeds 500 kB — zero size warnings.** No sourcemaps in prod.
- **All 17 admin routes** wrapped in `ProtectedRoute`, including `path="*"`. No open redirect, no redirect loop.
- **Prod build doesn't rely on the dev proxy** — `deploy-admin.sh` sets an absolute `VITE_API_BASE`.
- **DB indexes present** — `users.phone` unique; FK/status indexes via `AddPerfIndexes` + `AddMissingPerfIndexes`.
- **`lucide-react: ^1.22.0` is legitimate** — verified against the npm registry: `latest` is `1.37.0`, 689 versions published, `1.x` is a real line. **Not** a typosquat. (Flagged by an initial pass; cleared on verification.)

---

## Test coverage reality check

| App | Test files | Source files | Assessment |
|-----|-----------|--------------|------------|
| Backend | 68 `*.spec.ts` | ~337 non-spec | ~20% file coverage, concentrated in `payments/`, `admin/`, `commissions/` |
| E2E | 2 (`app`, `flow`) | — | **No e2e coverage of the webhook signature path, refund path, or concurrent wallet credit** |
| Flutter | 6 | 73 lib | Model-only. **Zero** screen/service/provider tests |
| Admin web | 23 | — | Reasonable, but no test asserts a refund confirmation |

**The critical gap:** **none of the eight P0s would be caught by CI.** Add e2e tests that (a) invoke `processWebhook` with a missing gateway config, (b) fire two concurrent `creditProviderWallet` calls, (c) force a gateway refund failure and assert the wallet is **not** credited.

---

## Recommended sequence

**Week 1 — make prod deployable and stop the money leaks**
1. P0-1 baseline migration *(do this first — nothing else can be tested without it)*
2. P0-3 + P0-4 refunds & wallet transactions *(pair them — same code area)*
3. P0-2 webhook gateway fallback
4. P0-5 CORS origins
5. Add the three P0 e2e tests from the gap above

**Week 2 — auth hardening**
6. P0-8 strip admin from the mobile app
7. P1-9/10/11 OTP consumption, Redis durability, rate-limit trust
8. P1-15 graceful shutdown, P1-16 health status codes
9. P1-17/18 admin web confirmations & input validation

**Week 3 — release the app**
10. P0-6 signing key, P0-7 iOS project, P1-22 app icon
11. P1-19/20/21 timeouts, Sentry DSN, cleartext config
12. Final pass: `npm audit fix`, load test the payment path, smoke test on a clean DB

---

## Note on existing docs

Two tracked docs are now **stale** and should not be trusted as the current state:

- `project-docs/PRODUCTION_READINESS.md` (2026-06-24) — items #11 (Swagger), #13 (Node 18), and several "Must Fix" secrets items are **already resolved**. But it **misses all eight P0s in this audit**.
- `project-docs/ISSUES.md` (2026-06-30) — still lists the multer CVE as "BLOCKED" (accurate) and DB_PASSWORD mismatch (may be resolved; verify).

Recommend archiving both and treating this document as the source of truth.
