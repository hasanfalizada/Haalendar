# Haalendar — Security Baseline

+++===+++ 2026-10-15 — Hasan Alizada — HAAL-020. Verification target OWASP ASVS 5.0 Level 2 (SRS 4.3, D-19), plus OWASP Top 10:2025 and OWASP API Security Top 10:2023. Living document: update the status column with every security-relevant task.

+++===+++ 2026-11-15 22:12 +04 — Hasan Alizada — HAAL-180. Brought up to date with the backlog: the controls marked planned (⏳) under HAAL-040, 043, 095, 150, 154, 160..162 and 165 are done and checked against the code; the audit exceptions of A03 are the current ones; what has not been done is said in §8.

Legend: ✅ implemented and tested · 🟡 partially implemented · ⏳ planned (task) · — not applicable.

## 1. Controls implemented in HAAL-016 … HAAL-020

| Control | Where | Tests |
|---|---|---|
| RFC 9457 errors, no internal details or stack traces to clients | `errors.py`, `middleware.py` | `test_errors_and_headers.py` |
| Security headers: nosniff, Referrer-Policy no-referrer, COOP/CORP same-origin, Permissions-Policy, HSTS on https, no Server header, `Cache-Control: no-store` for API; `X-Robots-Tag: noindex, nofollow` on every response and the same in the page's robots meta tag, so no installation is listed by search engines (HAAL-176, D-105) | `middleware.py`, `frontend/index.html` | `test_errors_and_headers.py`, `test_web_app.py`, `index-html.test.ts`, `compose-check.sh` |
| CSP: API `default-src 'none'; frame-ancestors 'none'`; SPA strict same-origin (no inline script, no eval, no framing, no plugins; inline styles allowed, D-39) | `middleware.py` (`API_CSP`, `SPA_CSP`) | `test_security.py` |
| Host header allow-list (public host + loopback + configured extras) | `security/guards.py` `HostGuard` | `test_security.py` |
| Rate limiting: token bucket per client IP, 600/min sustained, burst 120, 429 + Retry-After + IETF RateLimit headers; only `/api/` and `/metrics` are counted (the web app's files are not), health probes exempt; bounded memory (LRU 10 000 clients) | `RateLimitGuard`, `TokenBucketLimiter` | `test_security.py` |
| Request body limit 1 MiB (declared and streamed) → 413; content-type allow-list for unsafe methods (`application/json`, `application/merge-patch+json`, `multipart/form-data`) → 415 | `BodyGuard` | `test_security.py` |
| CSRF layer 1: Fetch Metadata (`Sec-Fetch-Site: cross-site`) and `Origin` allow-list for unsafe methods → 403 `csrf_failed` | `CsrfOriginGuard` | `test_security.py` |
| Mass-assignment protection: API models reject unknown fields, immutable | `security/schemas.py` `ApiModel` | `test_security.py` |
| Image upload validation by signature (PNG/JPEG/GIF/WebP only, no SVG), 10 MB, safe file names | `security/uploads.py` | `test_security.py` |
| Secrets: never in repo; `*_FILE` Docker secrets; production refuses default secret key and plain http | `config.py` | `test_config_and_logging.py` |
| Logging: redaction of secrets (nested), correlation ids, slow SQL without parameters | `logging.py`, `observability.py` | `test_config_and_logging.py`, `test_observability.py` |
| `/metrics` disabled by default; bearer token ≥ 24 chars, constant-time compare | `observability.py` | `test_observability.py` |
| Supply chain: pnpm `minimumReleaseAge` 7 days, install scripts blocked, telemetry denied; exact pins + lockfiles (`uv.lock`, `pnpm-lock.yaml`) | `pnpm-workspace.yaml`, `pyproject.toml` | `pnpm install` enforces |
| Dependency vulnerability scan: `pnpm security:audit` = `pnpm audit` (all severities) + `pip-audit` on the hashed lockfile export | root `package.json` | every `check-all.sh` run and every CI run, again every Monday in CI |
| Containers non-root, read-only rootfs, no capabilities, `no-new-privileges`, internal DB network (HAAL-150) | `Dockerfile`, `compose.yaml`, ADR-0004 | `compose-check.sh` runs the stack with them |

Findings fixed during HAAL-020: 6 high / 4 moderate advisories in development tools only (js-yaml via @hey-api/openapi-ts → pnpm override 4.3.2; lodash, uuid, @faker-js/faker, braces via Prism → Prism removed from dependencies and run on demand with `pnpm dlx`). Nothing affected the shipped application.

## 2. OWASP ASVS 5.0 (Level 2) chapter status

| Chapter | Status | Notes / task |
|---|---|---|
| V1 Encoding and Sanitization | ✅ | ORM parameterised SQL only; React output encoding; Markdown rendered to React elements without innerHTML, raw HTML shown as text, only http(s)/mailto/tel links, no remote images, XSS payload tests (HAAL-047, D-51) |
| V2 Validation and Business Logic | 🟡 | `ApiModel` strict schemas; per-endpoint validation with each feature |
| V3 Web Frontend Security | 🟡 | CSP, headers, CSRF layer 1 ✅; SPA served with CSP ✅ (HAAL-150); per-session CSRF token ✅ (server HAAL-160, sent by the SPA from HAAL-163, memory only) |
| V4 API and Web Service | 🟡 | Content-type/body limits, RFC 9457, merge-patch, If-Match ✅/contract; per-endpoint enforcement with features |
| V5 File Handling | ✅ | Signature check, limits, names ✅; storage port with local adapter outside the web root, content-addressed (BLAKE3), never deleted, served only through the API with auth, nosniff and immutable versioned URLs ✅ (HAAL-166); avatars re-encoded (metadata stripped, pixel-bomb limit) ✅; attachments re-encoded the same way (still images; animations kept as sent after validation), with a thumbnail ✅ HAAL-040 |
| V6 Authentication | ✅ | Argon2id + rehash, 15-char policy atom with common-password list, invite-only registration, e-mail verification, generic responses, password reset (1 h single use), lockout 15 min doubling to 24 h (lifted by a password reset, D-106), auth rate limit 20/min, optional TOTP with replay protection and recovery codes, admin 2FA policy (HAAL-160..162) |
| V7 Session Management | ✅ | Server sessions, hashed tokens, `__Host-` cookie, idle 30 d / abs 90 d, revocation on password change/reset, re-auth window 15 min, CSRF token (HAAL-160..161); session list with revoke one / all others and admin 2FA policy UI (HAAL-171) |
| V8 Authorization | ✅ | Function level (admin role on every admin endpoint, re-auth for admin mutations, no self-changes, last active admin kept under an advisory lock — HAAL-164); data level: authz.check.v1 atom (default deny, admins without content access, 404 for unreadable / 403 for read-only), PostgreSQL RLS on every owner/share table, least-privilege app role without BYPASSRLS, permission-matrix and isolation tests (HAAL-165); every contract operation probed with another user's ids by a stranger and by an administrator, keyed by the contract so a new operation needs a rule (`test_isolation_api.py`, HAAL-144). Each content endpoint calls `authz.require` as it is built |
| V9 Self-contained Tokens | — | No JWT in v1.0 (ADR-0005); personal API tokens v1.1 are opaque |
| V10 OAuth and OIDC | ⏳ | HAAL-168 (Could): backend confidential client, PKCE, state/nonce |
| V11 Cryptography | 🟡 | Standard libraries only (argon2-cffi, BLAKE3, TLS by proxy); passwords Argon2id, session and reset tokens random and stored hashed (HAAL-160..161); the secret key from the environment or a `*_FILE` secret, a default refused in production. No review of the whole chapter recorded |
| V12 Secure Communication | ✅ | HTTPS required in production, HSTS ✅; TLS termination by the bundled Caddy (automatic certificates) or the operator's own proxy ✅ HAAL-150; old TLS refused and HTTP redirected, checked on the demo (`dast-demo.sh`, HAAL-154) |
| V13 Configuration | ✅ | Twelve-factor, secrets files, production guards, docs off outside dev ✅; image: non-root user, runs with a read-only root filesystem, no capabilities, `no-new-privileges`, pinned base images ✅ HAAL-150; the same enforced by the Compose file ✅ HAAL-150 |
| V14 Data Protection | 🟡 | No sensitive data in logs/URLs ✅; physical delete impossible for the app role (no DELETE privilege, HAAL-165) and for every role (no-delete triggers, ORM/SQL guards, source scan, contract `x-soft-delete` — HAAL-030) ✅; the user's data as a ZIP export ✅ HAAL-043; GDPR erasure open (O-01) |
| V15 Secure Coding and Architecture | ✅ | Dependency pinning, release-age policy, audit ✅; SAST (Ruff/Bandit rules, ESLint security rules), secret scan of history and working tree, licence gate, DAST of the API (ZAP) ✅ HAAL-144; full DAST of the web pages on the demo stand ✅ HAAL-154; SBOM per release image ✅ HAAL-151 |
| V16 Security Logging and Error Handling | ✅ | Structured logs, redaction, correlation, generic errors, security events logged (host/CSRF/rate-limit rejections); tamper-proof audit log of all changes written by database triggers, append-only, readable under RLS, linked by request id (HAAL-032) |
| V17 WebRTC | — | Not used |

## 3. OWASP Top 10:2025

| Risk | Mitigation |
|---|---|
| A01 Broken Access Control | ✅ authz atom + RLS + least-privilege DB role + permission/isolation tests (HAAL-165), per-operation isolation over the whole contract (HAAL-144); CSRF layers 1–2 ✅; SSRF: the only server-side fetch of user URLs is the ICS link of a subscribed calendar (HAAL-269, D-163) — public addresses only, checked after resolving and pinned for the connection, redirects checked again, size and time limits, off in demo mode (`security/fetch.py`, `tests/test_fetch.py`) |
| A02 Security Misconfiguration | ✅ secure defaults, production guards, headers, docs disabled outside dev, Host allow-list, first-run wizard closed once an admin exists and token-protected in production (HAAL-163) |
| A03 Software Supply Chain Failures | ✅ pins, lockfiles, 7-day release age, blocked install scripts, audits; temporary audit exceptions only with reason and expiry in `backend/audit-ignores.json`, enforced by a test for pip-audit and pnpm audit (open on 2026-11-17: deepmerge 4.3.1, build time only, no fix published, review due 2026-12-11; picomatch 4.0.7, build and development time only, no fix published, review due 2026-12-17, HAAL-184; the backlog lists them under Deadlines); licence gate ✅ HAAL-144; SBOM per release image and signed provenance ✅ HAAL-151 |
| A04 Cryptographic Failures | ✅ TLS + HSTS; Argon2id passwords, tokens stored hashed (HAAL-160..161) |
| A05 Injection | ✅ ORM parameters, no shell/eval; Markdown sanitising with XSS payload tests (HAAL-047) |
| A06 Insecure Design | ✅ threat-driven requirements, ADRs, contract-first, soft delete |
| A07 Authentication Failures | ✅ HAAL-160..162 (see V6/V7) |
| A08 Software or Data Integrity Failures | 🟡 lockfile hashes; optimistic concurrency (If-Match) in contract; release images with signed provenance (Sigstore, `gh attestation verify`) ✅ HAAL-151 |
| A09 Security Logging & Alerting Failures | ✅ security events logged with correlation; metrics for alerting; audit log of every change (HAAL-032) |
| A10 Mishandling of Exceptional Conditions | ✅ global handlers fail closed with generic 500, guards reject early, readiness reports not crashes |

## 4. OWASP API Security Top 10:2023

| Risk | Mitigation |
|---|---|
| API1 Broken Object Level Authorization | ✅ container-level authz (`authz.require`) + RLS in the same transaction (HAAL-165); UUIDv7 IDs; unreadable objects answer 404 |
| API2 Broken Authentication | ✅ HAAL-160..162 |
| API3 Broken Object Property Level Authorization | ✅ `ApiModel` forbids unknown fields; response schemas explicit in contract |
| API4 Unrestricted Resource Consumption | ✅ rate limit, body limits, pagination ≤ 200, upload ≤ 10 MB, DB pool/timeouts |
| API5 Broken Function Level Authorization | ✅ admin checks (HAAL-164, tested per endpoint incl. non-admin refusal); owner checks in the authz atom (HAAL-165) |
| API6 Unrestricted Access to Sensitive Business Flows | ✅ registration invite-only, auth rate limit 20/min, lockout, generic answers to reset and sign-in (HAAL-160..162) |
| API7 Server Side Request Forgery | ✅ no outbound requests driven by user input in v1.0 (link previews rejected, gap T-05 Later) |
| API8 Security Misconfiguration | ✅ as A02 |
| API9 Improper Inventory Management | ✅ single versioned contract (`/api/v1`), manifest, docs only in dev |
| API10 Unsafe Consumption of APIs | — no third-party APIs consumed in v1.0 (ICS import parses files with limits: 5 MB, 5 000 events ✅ HAAL-095) |

## 5. Baseline decisions
1. Rate limiter is in-process (per replica). Sufficient for the reference load (SRS 4.2); a shared limiter (PostgreSQL-based) is considered only if horizontal scaling is used.
2. CSRF is two-layered: Origin/Fetch-Metadata check now; per-session token with authentication (ADR-0005).
3. Prism mock is not a project dependency (vulnerable transitive packages, dev-only); it runs via `pnpm dlx` on demand.

## 6. Recurring checks
- Before every commit: `scripts/dev/check-all.sh` — besides the tests and the audit (`pnpm security:audit`):
  <!-- +++===+++ 2026-11-01 — Hasan Alizada — HAAL-144. -->
  - SAST: Ruff with the Bandit rules (`S`) on the backend; on the web app ESLint forbids code from strings (`eval`,
    `new Function`, `javascript:` URLs), raw HTML (`dangerouslySetInnerHTML`, `innerHTML`/`outerHTML`,
    `insertAdjacentHTML`, `document.write`) and new-tab links without `rel="noopener"` (`frontend/eslint.config.js`);
  - secret scan: `scripts/dev/secrets-scan.sh` (gitleaks 8.30.1, MIT, Docker image pinned by digest) over the whole
    git history and the working tree; test data that looks like a secret is marked `gitleaks:allow` on its line or
    listed in `.gitleaksignore` with the reason;
  - licences: `pnpm security:licences` (`scripts/dev/licences.py`, policy in §7).
- DAST of the API (`scripts/dev/dast.sh`, HAAL-144, not part of check-all: 10–30 minutes): OWASP ZAP 2.17.0
  (Apache-2.0, Docker image pinned by digest, silent — no add-on updates, in its own container network) runs its API
  scan with all passive and active rules over every operation of `api/openapi.yaml` on the throw-away stack, signed in
  as the first administrator; operations that would end its session or lock its account, the push subscription
  (development accepts any endpoint) and the live stream are left out with reasons in the script; alert decisions live
  in `scripts/dev/dast-rules.tsv`. First run 2026-11-01: 113 rules passed, nothing to decide, about 7 000 requests on 39
  routes without a server error. Run it before a release and after changes to the API's guards. The web pages and HTTPS
  are scanned on the demo stand (HAAL-154): here `vite preview` serves them without the app's own headers.
- In CI (HAAL-151, `.github/workflows/ci.yml`): the same through `check-all.sh --only …`, plus the workflow lint (actionlint, zizmor), the SBOM and signed provenance of each release image; the audit and the secret scan again every Monday.

## 7. Licence policy

<!-- +++===+++ 2026-11-01 — Hasan Alizada — HAAL-144. Maintainer decisions of 2026-11-01. -->
Machine-readable in `backend/licence-policy.json`, checked for every Python and npm dependency (runtime and tooling)
by `pnpm security:licences`; its rules are pinned by `backend/tests/test_licences.py`.

- **Allowed:** MIT, BSD (2- and 3-clause), Apache-2.0, PostgreSQL, and the permissive licences counted with them:
  ISC, 0BSD, MIT-0, MIT-CMU, BlueOak-1.0.0, Unlicense, CC0-1.0, PSF-2.0 / Python-2.0. A dual licence passes when one of
  its options is allowed; a combined one (`A AND B`) when all are.
- **Not allowed** as a dependency of the app: copyleft (GPL, AGPL) and weak copyleft (LGPL, MPL), except as listed:
  - psycopg (LGPL-3.0, server runtime): the PostgreSQL driver, required by the job queue (procrastinate); used
    unmodified as a separately installed library, which the LGPL permits;
  - MPL-2.0 only in tooling that never ships: lightningcss (Tailwind CSS 4 build), certifi (pip-audit), pathspec
    (mypy) — the gate fails if one of them reaches the app. A new MPL dependency of the app is still refused (as
    Hypothesis was, HAAL-140);
  - OFL-1.1 for fonts (Inter, shipped) and CC-BY-4.0 for data used at build time (caniuse-lite).
- A new exception needs the maintainer's decision; an exception no package needs any more fails the gate.

## 8. Not done

<!-- +++===+++ 2026-11-15 22:12 +04 — Hasan Alizada — HAAL-180. Said plainly, so the table above is not read as more. -->
- No independent penetration test: every check above is the project's own (tests, SAST, DAST with ZAP).
- No threat model of its own: the requirements and this baseline follow the OWASP lists, not a written analysis of
  threats and of the events that must never happen.
- The chapters still marked 🟡 (V2, V3, V4, V11, V14 and A08) have no recorded review of the whole chapter.
