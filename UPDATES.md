# Updates Summary

## Monetization Rework & Dead-Code Cleanup (August 7, 2026)

### Overview
An analytics review found the Actor had lost money every month since April. The cause
was not the price — it was who paid for compute. Also removed a feature that could never
have worked, and made `npm run lint` run for the first time.

### The finding

Apify's monthly analytics separate paying users from all users. Only the first number
was visible in the summary view, which made the losses look smaller than they were:

| Month | Paying: cost / revenue | All users: cost / revenue / profit |
|---|---|---|
| 2026-04 | $2.74 / $0.05 | $12.38 / $3.95 / **−$8.43** |
| 2026-05 | $1.59 / $0.08 | $12.73 / $7.35 / **−$5.38** |
| 2026-06 | $8.74 / $0.89 | $10.64 / $6.33 / **−$4.30** |
| 2026-07 | $0.95 / $0.62 | $1.50 / $3.37 / **+$1.88** |

Free users outnumbered paying users 2–7× and the Actor absorbed their platform usage.
In May, **$11.14 of $12.73 total cost was compute for users who would never pay**.

Per-result economics were never the problem: at $5.00/1,000 against a measured $1.78/1,000
usage cost, margin was ~44%.

### Changes Made

#### 1. Platform usage transferred to users
- ✅ `isPPEPlatformUsagePaidByUser: true`

Both competitors already charge usage on top of a $20/month rental, so this matches the
category rather than undercutting it.

#### 2. Per-result price reduced to offset it
- ✅ `$0.005` → `$0.003` per result

Transferring usage without a price cut would have been a ~36% increase to users
($5.00 → $6.78 per 1,000). At $0.003 most users pay slightly **less** than before while
the Actor nets more, because it no longer funds free-tier compute.

Because the headline price went *down*, the change applied immediately — no 14-day
notification period.

#### 3. Store pricing discounts enabled
- ✅ `0.003 / 0.0028 / 0.0026 / 0.0024` (Free / Bronze / Silver / Gold)

⚠️ The "Prefill prices" helper in the Console produced `0.1 / 0.09 / 0.08 / 0.07` — a
**20× overprice**, since these fields are per *result*, not per 1,000. Type these values
manually and check them.

#### 4. Charge event made legible
- ✅ Title: `Result` → **`Account Followed`**
- ✅ Description now states that already-followed accounts and failed attempts are not
  charged — which is true: only `followed` / `requested` reach the dataset
- ✅ `minimalMaxTotalChargeUsd: 0.05`

#### 5. `useCleanedInput` removed — it could never work
The feature promised to carry not-yet-followed accounts into the next run. It wrote
`CLEANED_INPUT` to `Actor.openKeyValueStore()` with **no name**, which is the run's own
default store — Apify creates a fresh one per run and discards it. The next run read from
its own empty store and silently fell back to the provided list.

Confirmed at the storage layer — consecutive runs have different store IDs:

```
run mhmBsJGEf5gONNzJm  defaultKVS=dNtLzLf2Ye80XMdFR
run BG8POw9aHeRgQuR7c  defaultKVS=bJEBQyOEkJZs8ViDK
```

Persisting across runs needs a **named** store, which requires `FULL_PERMISSIONS` — the
exact trade the sibling `instagram-auto-unfollow` makes. Keeping this Actor on limited
permissions was worth more: observed runs average 5.7–22 results against a
`maxFollowsPerRun` cap of 100, so no user fills even one run.

#### 6. Lint runs for the first time
- ✅ Added `.eslintrc.json` (eslintrc format — flat config is v9+, and 8.x is pinned)

`npm run lint` had never executed: no config existed, so it exited 2. First run reported
8 `no-undef` errors for `document` and `navigator` — correct from Node's view, but the
code is fine: both appear only inside `page.evaluate()` / `waitForFunction()` /
`addInitScript()` callbacks, which Playwright runs **in the browser**.

Fixed with one documented `/* global document, navigator */` rather than disabling the
rule. Verified not to weaken it — a `documnet` typo still fails with `no-undef`.

Note `/* global */` is **file-wide**, not block-scoped; per-callback declarations fail
with `no-redeclare`.

#### 7. Small correctness fixes
- ✅ `engines.node` `>=18.0.0` → `>=24.0.0`, matching the pinned base image and the
  end-of-life policy in `UPGRADING.md`
- ✅ Removed `scrapFromProfile`, `scrapFromPost`, `maxScrapesToFollow` from
  `.actor/INPUT.json` — in no schema, read by no code, and the origin of the "advanced
  scraping capabilities" claim the Store description carried until today

### What this does not fix

Real usage is very small: **26–191 results per user per month**, heaviest user ever 1,774
(≈$8.48/month). Even at the best month on record with a perfect paying user base, the
ceiling is roughly **$10–15/month**.

The constraint is ~13 monthly users, not the price. No pricing change addresses that, and
**runs fell 99% between May and July** (1,011 → 50) for reasons nothing in the analytics
explains.

### Notes for next time

- ⚠️ **Pricing IS editable via the API** — `PUT /v2/acts/<id>` with `pricingInfos`. You may
  only **append** an entry, never edit an existing one (what the Console wizard does
  internally). Send the full existing array plus exactly one new object, stripping
  `startedAt` / `createdAt` / `apifyMarginPercentage` from the new one. Fewer entries →
  `cannot-remove-pricing-info`; an edited existing entry → `incorrect-pricing-modifier-prefix`.
- ⚠️ Setting a permission level via `actorPermissionLevel` on the Actor record is what
  governs, not `.actor/actor.json`. See `instagram-auto-unfollow`, where this caused two
  outages.
- ⚠️ Console AI suggestions were wrong every time they appeared — event titles, event
  descriptions, and all three task SEO fields. Always overwrite them.

---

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
