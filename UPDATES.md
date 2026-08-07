# Updates Summary

## Dependency Pass, User-Agent Fix & Git Wiring (August 7, 2026)

### Overview
A routine maintenance pass that turned up two real problems: a user agent that
actively defeated the actor's own anti-detection code, and a deploy pipeline that
was silently shipping nothing. Deployed as build `1.1.3`.

### Changes Made

#### 1. Security patch — 5 high-severity CVEs (PR #23)
Lockfile-only, `npm audit fix --package-lock-only`, no `--force`. Every bump stayed
inside its existing major, so no pin moved.

| Package | Before | After | Notes |
|---------|--------|-------|-------|
| `axios` | 1.17.0 | 1.19.0 | prod, via `apify-client` — 10 advisories |
| `adm-zip` | 0.5.17 | 0.6.0 | prod, via `generative-bayesian-network` |
| `generative-bayesian-network` | 2.1.83 | 2.1.88 | prod, via crawlee |
| `js-yaml` | 4.2.0 | 4.3.1 | quadratic-CPU DoS |
| `brace-expansion` | 2.1.1 / 1.1.15 | 2.1.4 / 1.1.18 | mixed prod + eslint tree |

**`npm audit`: 5 high → 0.**

#### 2. Playwright 1.61.1 → 1.62.1 (PR #23)
Both halves in one commit, per the golden rule in `UPGRADING.md`.

- ✅ `package.json`: `playwright` `1.61.1` → `1.62.1` (exact pin, no caret)
- ✅ `.actor/Dockerfile`: `:24-1.61.1` → `:24-1.62.1`
- ✅ Confirmed `apify/actor-node-playwright-chrome:24-1.62.1` existed before changing anything
- ✅ Node stays on **24 (Active LTS)** — Node 26 exists and `26-1.62.1` is published,
  but 26 is still *Current*, not LTS, until ~October 2026
- ⚠️ This hop also moves **Chromium 149 → 151**

#### 3. User-agent fix (PR #24)
`src/main.js` launched Chromium but pinned the context to a **Firefox 121** user
agent. That contradicted the real browser on three axes at once:

| Signal | UA claimed | Reality |
|--------|-----------|---------|
| Engine | `Gecko/20100101 Firefox/121.0` | Blink — and `--disable-blink-features` only applies to Blink |
| Platform | `Windows NT 10.0; Win64; x64` | Linux container; `sec-ch-ua-platform` reports `"Linux"` |
| Version | Firefox 121 (Dec 2023) | Chromium 149, now 151 |

Client Hints are what made this fatal: Playwright populates `sec-ch-ua` from the real
browser and it **cannot** be overridden from `newContext()`. So the headers announced
Chromium-on-Linux while the UA string beside them claimed Firefox-on-Windows — a far
louder automation signal than the `navigator.webdriver` flag the `addInitScript` block
just below works to hide.

- ✅ Added `buildUserAgent()`, deriving the UA from `browser.version()`
- ✅ Added `CHROME_PLATFORM_TOKENS`, selecting the platform token from `process.platform`
  so local runs (documented in `LOCAL_TESTING.md`) stay coherent too
- ✅ Falls back to the Linux token for unrecognised platforms, since that is production
- ✅ Self-correcting: the UA no longer drifts when Playwright is bumped

#### 4. Deploy pipeline — the actor was not shipping from git
Version `1.1` carried the `latest` build tag but used `sourceType: SOURCE_FILES`, i.e.
Apify held its own copy of the code. The only `GIT_REPO` version was `1.0`, and it had
no build tag. Merges to `main` rebuilt `1.0` (35 builds' worth) and reached nobody.

- ✅ Switched version `1.1` to `sourceType: GIT_REPO`
- ✅ Rebuilt cache-free → `1.1.3`, and `latest` now points at it
- ✅ Pre-change source files backed up before the switch

### Verification

Smoke test per `UPGRADING.md` step 5, run against the deployed build with a
deliberately invalid `sessionCookie`:

```
INFO  System info {"apifyVersion":"3.7.2","crawleeVersion":"3.17.0","nodeVersion":"v24.19.0"}
[INFO] Launching Chromium browser...
[INFO] Instagram home page loaded successfully
[INFO] Current URL: https://www.instagram.com/
[INFO] Instagram Auto Follow Actor finished
```

Browser launched, navigation succeeded, no `Executable doesn't exist`, exit code 0,
0 billable results. `buildUserAgent()` executed without throwing, so the new UA path
is exercised.

`buildUserAgent` was additionally extracted from the shipped source and run against
`browser.version()` values `149.0.7827.55`, `151.0.7922.34` and
`151.0.7922.34-headless-shell`, plus `process.platform` values `linux`, `darwin`,
`win32` and an unknown platform. All produce a coherent UA with no Firefox, Gecko,
Headless or Windows remnant.

### Notes for next time

- ⚠️ **Version 1.1 has no GitHub webhook** (`githubWebhookId: None`) — the webhook still
  belongs to untagged v1.0. Merging to `main` may not rebuild. **Check `taggedBuilds`
  after every merge rather than assuming it shipped.**
- ⚠️ `npm run lint` has never worked — there is no `.eslintrc*`, no `eslint.config.js`
  and no `eslintConfig` key anywhere in the repo, so it exits 2. This makes the
  "eslint stays on 8.x to avoid flat-config churn" policy largely academic. Unfixed.
- ℹ️ `.env.local` is committed. It holds no secrets, but its
  `APIFY_INPUT_FILE_PATH` points at a directory that no longer exists.
- ℹ️ Sibling actor `instagram-auto-unfollow` received the same dependency treatment on
  the same day, but **not** the user-agent fix — it uses `PlaywrightCrawler` with
  `useFingerprints: false` and sets no UA, so there was nothing to correct.
