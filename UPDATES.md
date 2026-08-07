# Updates Summary

## Store Discoverability & Task Publication (August 7, 2026)

### Overview
A discoverability pass on top of the same day's maintenance work. Usage had gone quiet
— 6,381 lifetime runs but **0 users in 7 days, 2 in 30** — so this focused on why
people weren't finding or converting, not on the Actor's behaviour.

### Changes Made

#### 1. Limited permissions (PR #27)
- ✅ `.actor/actor.json`: added `"limitedPermissions": true`

Apify ranks full-permission Actors lower in the Store **and** forces a user-approval
prompt before every run. This Actor was on full permissions while the sibling
`instagram-auto-unfollow` had been on limited since launch.

Nothing here needs full access — the whole platform surface is run-scoped
(`Actor.init`, `getInput`, `openKeyValueStore`, `openDataset`,
`createProxyConfiguration`, `exit`, `fail`). Verified after deploy: a smoke run
exercised both write paths, `Pushed 0 follow(s) to dataset` and
`Saved 0 users to CLEANED_INPUT`, with no permission or 403 errors.

**Not proven:** billing at >0 dataset items. The smoke cookie is invalid so nothing is
ever pushed. If a real run ever fails to bill, check this first — the revert is one line.

#### 2. Input editor prefills (PR #26)
- ✅ `prefill` added to `maxFollowsPerRun` (20), `delayBetweenFollows` (15),
  `randomDelayVariation` (5), `accountType` ("mature"), `useCleanedInput` (false)

`default` only applies when a field is **omitted**; `prefill` is what populates the
Console editor a new visitor sees. These had defaults but no prefill, so the form
rendered empty and every visitor faced five blanks before the Actor looked runnable.
Each prefill matches the existing default, so behaviour is unchanged for every caller —
`prefill` is UI-only and ignored by the API, tasks and existing integrations.

**Deliberately not prefilled:** `usersToFollow` (prefilling real usernames means a new
user who clicks Run immediately follows those accounts — an unwanted real-world action,
not a convenience), `sessionCookie` (a credential), and `proxyConfiguration` (residential
proxies are billable; opting new users in is a pricing decision, not a usability tweak).

#### 3. Store metadata (platform config, no code)
- ✅ `seoTitle` and `seoDescription` were both **null** — now set
- ✅ `description` no longer claims "advanced scraping capabilities for profiles and
  posts", which this Actor does not do
- ✅ Categories: `SOCIAL_MEDIA, AUTOMATION, AGENTS` (categories are capped at 3)
- ✅ Copy now leads with the pricing contrast: pay-per-result vs competitors' monthly rental

#### 4. Three published Store tasks
Live at `https://apify.com/synk/instagram-auto-follow/examples/<slug>`:

| Slug | SEO title |
|------|-----------|
| `follow-instagram-accounts-new-account` | Safe Instagram Auto Follow for New Accounts |
| `bulk-follow-instagram-usernames` | Bulk Follow Instagram Accounts in Minutes |
| `follow-instagram-without-action-block` | Instagram Auto Follow With Action-Block Protection |

All three verified unauthenticated: `sessionCookie` renders `***`, all 8 input fields
displayed, `datasetView: overview`.

Two tasks were created and then deleted: a resume-across-runs one (its `useCleanedInput`
needs a prior run, so it could never work as a first-click example) and a "slow drip"
one (that phrase was invented with no evidence behind it).

### Competitive context

Direct Apify competitors, all requiring the same Instagram session cookie:

| Actor | Users | Rating | Pricing |
|-------|-------|--------|---------|
| `clothefobia/instagram-auto-follow` | 387 | 1.0 stars | $20/mo rental |
| `bhansalisoft/instagram-bulk-auto-follow` | 161 | none | $20/mo rental |
| `dead00/instagram-follow-unfollow-bot` | 59 | — | — |
| **this Actor** | 31 | 5.0 stars | $0.005/successful follow |

**The session-cookie requirement is not the conversion ceiling.** 387 people cleared the
identical credential wall for a 1-star product at 4x the price. Discoverability and
positioning are the constraint.

### Store search ranking (baseline)

Measured via `GET /v2/store?search=` — the authoritative endpoint. Do **not** scrape
`apify.com/store?search=`, which filters client-side and returns the unfiltered Top-100
page regardless of query.

| Query | Rank |
|-------|------|
| `auto follow` | **#1 of 2,208** |
| `instagram auto follow` | **#1** |
| `bulk follow instagram` | absent |
| `mass follow instagram` | absent |

**Store search weights the Actor name/title, not the description.** "bulk" is already in
both this Actor's `description` and `seoDescription` and it ranks nowhere for bulk
queries; "auto follow" is in the name and title and ranks #1. Adding keywords to
descriptions is wasted effort.

Ranking also appears to weight **build freshness** — the 387- and 161-user competitors
are live and non-deprecated but last built 2025-12-31, and rank nowhere.

### Open / deferred

- ⏸ **Title change deliberately deferred.** Adding "Bulk" to the Actor title is the lever
  for the `bulk follow instagram` gap, but ~8 things changed on 2026-08-07, so any
  movement now would be unattributable. Re-measure first, then change one variable.
  Do **not** rename the Actor slug — it breaks the public URL, user integrations, and all
  three published task URLs.
- ⏸ **Task titles are unvalidated.** They are reasoned from competitor naming and ranking
  data, not keyword volume. Validate before treating them as final; the slug derives from
  the task name and is awkward to change after publishing.
- ⚠️ **Apify's AI pre-fills the task SEO fields and reliably corrupts them** — it injected
  example usernames into public copy, inverted one task's meaning, and escalated a claim
  to "Without Risk of Action Block". Paste over its suggestion every time.
- ⚠️ **Autonomous agent use has no supported path.** Apify's MCP connectors cover only
  Notion, Slack, GitHub, Sentry and Supabase, and explicitly cannot carry arbitrary
  credentials like a session cookie. Human-in-the-loop chat works fine; unattended agents
  do not. Don't invest in Standby/MCP expecting otherwise.
- ⚠️ **Publishing and editing published task SEO copy are Console-only.** The task
  record's `publicConfig` is read-only over the API — writes return HTTP 200 and silently
  change nothing, verified twice.

---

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
