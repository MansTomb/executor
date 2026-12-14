# Self-host reliability patches

This fork starts from `executor@2.0.0-beta.4`. The upstream remote is
`https://github.com/usefulsoftwareco/executor.git`; v2 development is on `v2`.
Upstream `main` currently contains the older 1.x architecture.

The maintained branch is `selfhost`. Local patches:

- Compact MCP results on delivery. Revisions from 2025-06-18 return structured
  content with an empty content array. Older revisions retain one JSON text
  result. Clients that read only content blocks, currently `antigravity-client`
  (the Antigravity CLI), also receive that JSON text next to the structured
  content; the direct-calls scenario covers search, call and media. Embedded MCP envelopes lose only text blocks that repeat their
  structured payload. Distinct text, media, errors and metadata remain, and
  execute programs still receive the original app results. Direct calls remove
  duplicates before applying the existing output budget.
- Search defaults to five matches, input previews keep 600 characters, and
  pages retain the existing quarter-output byte budget, 16,384 bytes by default. Describe returns at most 2,000 Unicode
  characters across descriptions and signatures. Follow its `next` as the
  whole input and concatenate each path's fields to recover the complete
  description and signature. No result store or schema migration is added.
  Measurements, verification and the production rollback record are in
  [compact tool results](patches/compact-tool-results.md).
  The direct-call and concise-search scenarios cover single representation,
  original in-program values, distinct content, byte bounds and full recovery.

- Self-host logs `auth.oauth.refresh.rejected` at warning level through the existing
  `onRefreshRejected` observer. Each event contains only the provider's reason code,
  the requesting client ID, and an ISO UTC timestamp. The provider patch supplies
  the extracted client ID for both body and HTTP Basic credentials, including
  `unknown_token` and `rotation_lost`. Reasons are `unknown_token`, `other_client`,
  `expired`, `replay_unavailable`, `superseded`, `reused`, and `rotation_lost`.
  Token values, token hashes, client secrets and request bodies are never included.
  Refresh policy and grant lifetimes are unchanged. The `mcpRefreshRejectionLog`
  E2E scenario checks unknown-token refusals through body and Basic credentials;
  the existing stale and late-refresh scenarios guard rotation and revocation.

- The default Executor management app is an immutable deployment inside Executor.
  Replacing the Dokploy image does not rebuild its saved bundle or update its
  bundled framework; legacy deployments can retain obsolete behavior. The release
  command redeploys it from the current `defaultExecutorAppSource` whenever that
  source differs from the active deployment (see Releasing).
- `433ab7f6f`, `c77c0baec`: retain up to 16 idle app workers for five minutes.
  The October upstream merge ports this policy to `app-worker-residency.ts`;
  upstream capacity eviction is retained, with the fork limit and idle expiry.
  Evict idle workers under capacity pressure, preserve active calls, and dispose
  forwarded RPC results. Named dynamic workers in workerd 1.20260901.1 otherwise
  survive indefinitely. Declaration checks use uncached workers. Since the
  2026-10-14 merge upstream unloads idle Workers itself after
  `EXECUTOR_APP_WORKER_IDLE_SECONDS` (300 by default), so the fork's own expiry
  timer is gone; the fork keeps `defaultAppWorkerLimit` at 16, which now also
  counts data Workers.
- `37facaf6c`: discover only statically referenced app namespaces. Dynamic
  programs and unscoped tool searches retain full discovery and live authorization.
  Since 2026-10-14 upstream's on-demand discovery (`programReach`) provides it:
  only apps a program names or reaches load, each on first use; see below.
- `6565a3749`: drain admitted HTTP requests before stopping workerd. Close the
  listener during shutdown and allow 40 seconds for a 35-second drain deadline.
- `e23b30dfd`: use `--gc-global` in the packaged self-host runtime. Default GC
  allowed collectible worker and buffer memory to exceed a 4 GiB container even
  after worker eviction was fixed. More frequent major collections passed the
  same workload without reducing the per-isolate heap ceiling. This trades CPU
  and occasional collection pauses for lower memory use.
- `f70d35bcc`: load authorized tool summaries first, then batch schemas for
  selected search results. Discovery previously transported and rendered every
  schema twice. Live authorization, deployment and profile checks remain on each
  read; no cross-request catalog cache is added. Older builds retain full-list
  fallback. Warm ten-result search improved from 3.067/3.737 to 0.955/1.030 seconds
  p50/p95 with 4,090 synthetic tools. Full export is slower because it also reads
  summaries. The discovery and grant-restriction E2Es cover freshness and access.
  Ported on 2026-10-14 onto upstream's search; see below.
- `5e21403ca`: describe native MCP result envelopes instead of advertising their
  inner structured payload as the whole return value. Preserve upstream output
  validation and returned values. Ordinary references and statically bound
  recursion retain their schemas; unsupported relocation exposes generic
  structured content in discovery. Declared successful outputs still require
  structured content. Existing MCP apps must be rebuilt to pick up this helper.
  Result-contract and account-template E2Es cover projection and validation.
- `d616eaf1b`: retain SDK semantic tool failures in MCP per-call outcomes,
  including approved resumptions. A program that handles an error can still
  succeed and receives the original result. Ordinary data containing `isError`
  remains successful. Observability E2E covers handled, discarded, parallel and
  resumed results on self-host and Cloud.
- `69a64ab74`, `613ce0b00`: discover only the app named by a literal
  `tools.search` or `search` namespace, unioned with every app the program
  references statically. Unscoped searches, computed, spread or duplicated
  namespaces, tool-expression namespaces such as `tools.app`, and any other use
  of `search` keep full discovery. Live account, deployment, profile and grant
  checks are unchanged. The execute descriptions tell agents to use the scoped
  form. A scoped production search after five idle minutes fell from 27.5 to
  1.1 seconds end to end, and its warm repeat from 10.0 to 0.6 seconds. Selection, schema and grant-restriction E2Es
  cover scoped, unscoped, dynamic, repeated, mixed-app and narrowed searches.
  Since 2026-10-14 upstream's search reads only the apps a literal namespace names;
  the scoped-search guidance in the execute descriptions is kept.
- `163e32725`: report truncated execute output before the cut value. Agent
  harnesses keep only a prefix of a tool result (Pi and OptChat clip at 30,000
  characters), and CodeMode appends its notice after the value while
  `execution.ok` stays true, so agents lost both the notice and
  `execution.truncated`. A completed result whose output was cut now carries
  `truncation: { outputLimitBytes, notice }` ahead of `execution`, in
  structured content and in the text JSON. The 65,536-byte limit and the
  existing fields are unchanged. The output-truncation E2E covers the byte
  boundary, multibyte text, objects, logs sharing the budget, a 30,000-character
  prefix and a narrowed read.

Keep these patches separate when merging upstream changes. Remove a patch when
upstream provides the same behavior and its regression checks pass.

## Error boundary

The error-boundary patch preserves bounded, redacted thrown cause text through the
app host and SDK. MCP failures include the attempted callable operation and a
next step, including caught errors. Timeouts name each call's confirmed completion,
failure or unknown outcome and require a safe read before repeating mutations.
Expired accounts retain their trusted label and ID and name `accounts_reconnect`.
The initial execute search example uses the `executor` namespace.

The thrown-error handler is bundled into each app build. Existing builds need
recompilation against a compatible framework to receive that handler; upgrading
the server alone updates timeout, authentication and operation attribution. No
database migration is required. The production rollout rebuilt all 17 apps from
unchanged source. Fifteen retained their new deployments. Executor and Figma API
restored their previous deployments after the rebuilt bundles failed tool discovery;
their thrown-error handling remains on the previous framework pending a separate
compatibility fix. The error-boundary E2Es exercise thrown
causes, a timeout after an external mutation and refused account renewal. Existing
OpenAPI, provider, discovery, worker-lifetime and timeout scenarios cover the
shared contracts.

## Production interceptors and analytics

The maintained branch also includes the already-deployed
`feat/mcp-operation-interceptor-release` work through `fa2031490`:

- `8cd2985c0`: Promise MCP operation interceptors preserve native validation,
  selected-account isolation, fallback and transport failure classification.
  `redirect: "error"` remains supported through manual redirect handling,
  preserving existing app code and preventing redirects from being followed.
  The ClickUp app routes supported task reads through REST without caching tasks
  and retains MCP fallback for other operations.
- `b8d1ffb3e`: durable, best-effort app analytics with authorized summaries,
  bounded emissions and groups, and 30-day retention. Native MCP requests and
  intercepted host operations contribute transport and outcome measurements.

## Upstream integration on 2026-10-07

Upstream `v2` at `8853b9db4` contains 312 exported commits since the identical
`4c9392fed` baseline. That baseline has the same tree as fork `fab44e5a3`, but
upstream exported a separate Git history. An unchanged-tree merge connects the
histories before the production patches and upstream changes are merged.

Upstream replaces the pinned Effect build with Effect 4.0.1. This fork follows
that upstream version. The merge also adopts the router and account APIs, the
search/describe split, account credential generations and checks, legacy app
protocol metadata, and upstream lifecycle and discovery fixes. Fork discovery
uses authorized summaries with schemas loaded for selected tools. Search returns
input detail; `tools.search.describe({ paths })` returns complete signatures.
Newly built management apps use the nested `analytics.summary` and
`accounts.reconnect` paths. Existing builds retain their original callable paths.

Read-only authorization reads selected metadata live and binds execution to the
approved query kind. A dynamic query that becomes a mutation before execution is
refused. Complete bulk schema reads also stay live, and SDK catalog responses use
one deployment snapshot for both schemas and identity.

No fork patch is retired in this merge. The error-boundary assertions retain
redaction, callable operation attribution and reconnect identity while accepting
upstream's failure presentation. The timeout check uses upstream's five-minute
budget and still requires unknown mutation outcomes and a safe read before retry.
The worker-lifetime check also verifies expiry after five idle minutes.

The shipped fork schema 4.0.2 contains analytics. Its immutable baseline is kept.
The next migration, 4.0.3, adds upstream credential generations and account
checks, followed by additive upgrades through 4.0.6. Actual old-image upgrade
verification covers retained encrypted accounts, keys, sessions, legacy app
builds, active deployments and analytics across two candidate starts. Artificial
migration downgrades are unsupported because upstream's down steps retain added
columns. Rollback uses a stopped-volume backup and the previous immutable image.
It discards writes made after that backup.

A release requires no OOM or restart in the soak, the focused fork scenarios,
native upgrade and backup restoration, and a 15-minute production watch with one
read per connected app.

## Slack read recovery

Bounded MCP discovery now joins an index evaluation already running instead of
starting a new one after each ten-second discovery timeout. Fast completed indexes
remain live on the next read. Slow completed indexes are kept only in process
memory for at most 30 seconds after completion, without background refresh or
extending the window on access. This is a bounded-staleness exception to the
summary patch's original no-cross-request-cache policy. Deployment, profile,
account, credential and app-cache invalidation checks still apply.

The app framework includes schemas when factory evaluation or catalog discovery
is slow, using the same evaluated factory. The first dynamic catalog read is kept.
Routers with summaries and named descriptions keep the selective path; full
schemas supplied with summaries survive parsing. Slow sparse summaries obtain
schemas by name without listing the catalog again. Routers without named
schema reads are listed once with schemas. Static operations render schemas only
when the completed read requires them. Bounded search can describe selected tools
from that retained result. Existing summary-only app builds need
recompilation to provide those schemas. Ordinary SDK and HTTP index reads and
explicit live descriptions still evaluate live. Read-only grants force live
metadata; the shared grant wrapper also rechecks when its final policy newly
requires metadata.

A sparse summary response does not contain schemas to retain. Its named schema
reads still consume the 45-second evaluation lifetime; separate 25-second summary
and description reads can exhaust it. This patch avoids catalog rereads, but does
not guarantee one upstream request for sources that return only summaries.

Custom SDK declaration-cache implementations must now provide `delete` so a
fast successful retry can clear an obsolete remembered failure.

Executor's execute output budget is 65,536 bytes. A truncated result now includes
`outputRecovery` with the configured limit and instructions for upstream paging
or returning smaller slices from read-only calls. Mutation results must be
recovered through a safe read, not by repeating the mutation.

The slow-listing, dynamic-router, failure-recovery and output-recovery regressions
are in the focused fork gate.
Immediate remote-catalog freshness assertions remain unchanged. The inherited
`mcpListingInputs` scenario expects fast completed factories to be reused, which
conflicts with the live-index behavior already on `selfhost`; it fails the same
evaluation-ID assertion with the original SDK and is not added to the gate.

## Upstream integration on 2026-10-14

Upstream `v2` at `2868b6e5b` adds 241 exported commits to `8853b9db4`. The merge
keeps Effect 4.0.1 and adopts upstream's structure where it overlaps fork patches.

Upstream changes that matter here:

- Profiles are removed. Members link accounts to app requirements, and calls use
  the caller's links. App authoring moves to `user: { accounts }` and
  `app: { accounts }` (apps protocol 13). Bundles built for earlier protocols keep
  running; their requirements become user requirements.
- Storage runs 4.0.7 through 4.0.15: app events, targeted connections (4.0.8
  deletes connections without a target), tool search rows, stored OAuth clients,
  the profile conversion (4.0.13: a member's profile accounts become links, and a
  member whose profiles used different accounts for one plain requirement gets an
  "App (Profile)" copy with an empty database), app-scope schedules and webhook
  retry counts.
- MCP discovery loads apps on demand from the program's static reach, `tools.search`
  ranks stored search rows in the backend (a literal namespace reads only that
  app's rows), and listings are kept across executions. New `call`, `search` and
  `describe` MCP tools sit beside `execute`.
- Read-only grants force calls to run as queries and refuse a call that names a
  mutation, including resumed approvals.
- Self-host unloads idle app Workers after five minutes, collects each isolate's
  garbage after a call and keeps WebAssembly Liftoff code.
- Removed: stdio MCP connections.

Fork patches after this merge:

- Retained unchanged in policy: `6565a3749` drain, `e23b30dfd` `--gc-global`
  (now beside upstream's `--expose-gc` and `--no-flush-liftoff-code`), `5e21403ca`
  result envelopes, `d616eaf1b` semantic failures (also for upstream's direct `call`
  tool), `163e32725` truncation notice with the 65,536-byte limit, the error
  boundary (operation attribution now precedes upstream's `Retryable (unchanged
call)` suffix; reconnect errors name the account's label and ID, and add the
  agent reconnect step only for an account the caller linked), interceptors and
  analytics, the worker limit of 16 and `outputRecovery`. The app framework keeps
  its slow-catalog schema inclusion, and the host still accepts a full catalog in
  reply to a summary read, so bundles built by the fork framework keep working.
- MCP interceptors run as the app's code in upstream's tool-call timing.
- The 65,536-byte execute output budget is kept; upstream raised its default to
  100,000. Approval requests are bounded by the same budget, so upstream's
  approval-size and concise-search scenarios use the fork's limit.
- Local serves the analytics route again: upstream now lists the SDK groups local
  serves, which dropped it.
- `mcpDiscoverySelection` keeps every returned value and access check. Its eager
  discovery counts now assert upstream's lazy loading instead: reaching the fast
  app dynamically, listing app names, a run-time search namespace and programs
  that never run leave the unrelated app unevaluated, while searching or calling
  it, or searching every app, evaluates it.
- Live, summary-first discovery is ported onto upstream's lazy discovery and
  backend ranking. Upstream keeps listings fresh for 30 seconds, then serves them
  stale for up to a day, and its MCP search read stored rows without evaluating
  the app; that would leave remote catalog changes, removed tools and read-only
  flags stale. MCP discovery instead reads each app's index (names and
  descriptions, `ToolListOptions.live`) on every execution: a catalog that
  evaluates within discovery's wait is evaluated again every time, a slower one is
  shared while it runs and served from process memory for at most 30 seconds after
  it finishes, measured from completion, never stored or refreshed in the
  background. Remembered failures, invalidation and access checks apply as before,
  and a fast success replaces a remembered failure. Search rows are rewritten from
  that live index (an unchanged index rewrites none) before the backend ranks
  them, so stored rows never answer for a catalog that was not read. Program
  namespaces take no schemas; the app validates each call's input. Schemas are
  read live by name only for a search page, a describe, or a call that passes
  `$accounts`, at most once per tool per execution. A page that names every tool
  of a listing larger than 64 reads it whole, and falls back to names when that
  read fails. A slow index whose build answered with schemas is kept with them, so
  describing its tools within the retention reads that index instead of evaluating
  the catalog again. HTTP `tools/index` evaluates live, so upstream's
  `toolsIndexCache` scenario, which expects browsing to reuse a kept listing, fails
  by design; it is not in the focused gate. `tools.get` keeps upstream's kept
  listing, as the fork's base did.
- Read-only grants keep upstream's query binding, and both the hosted and MCP
  grant checks describe the tool live instead of reading a kept listing. MCP
  catalog reads check the grant again after the catalog returns and narrow the
  result with it, including catalogs merged across grant entries. A grant that
  decides from tool metadata, such as a read-only rule, reads every catalog it
  narrows live (`index`, list, search rows and each entry of a merged catalog),
  never from a retained slow evaluation; grants that decide from names keep the
  slow reuse. When the grant read after a catalog newly decides from metadata,
  the catalog is read again live and the grant once more. Local reads the grant
  live on each check; hosted MCP resolves it once per request, so a narrowing
  applies from the next request. The `readOnlyGrantRetainedMetadata` scenario
  covers a retained slow catalog whose tool became a mutation.
- `scopedConnectionProfiles` became upstream's `scopedConnectionAccounts`, and the
  output-truncation scenario joined the focused gate.

Storage keeps the shipped fork 4.0.2 to 4.0.6 steps byte for byte. Every later
layout carries the analytics table through `version406Tables`, and a fresh
database also builds the analytics indexes. Generated migration operations from
4.0.6 to 4.0.15 never touch `executor_analytics_events`. The previous server
refuses a database at 4.0.15, and 4.0.8 and 4.0.13 change data, so rollback is a
stopped-volume restore plus the previous image. The upgrade check seeds the
previous image through two profiles of one member with distinct accounts and
app data, and calls the candidate without a profile. It proves that the app keeps
the oldest profile's account and its data, and that the second account set
becomes the "App (Profile)" copy linking only its account. The copy starts with
an empty database and is rebuilt from source, so with the registry unreachable it
is not deployed; the report records which. Profile-targeted grants and
`.many()` unions are not covered.

## Merging upstream

Upstream's exported history and `selfhost` are now connected through the merge of
the identical `4c9392fed` baseline. Fetch `upstream/v2` and merge it into `selfhost`.
Never rebase or re-export `selfhost` after a merge, and never force-push it. Fetch,
merge anything new on `origin/selfhost`, and push as a fast-forward.

Effect follows upstream only: take the `effect` version and APIs upstream ships, and
do not pin a different build here. Keep every patch listed above. Drop one only when
upstream provides the same behavior and the scenario that guards it passes on
upstream's implementation. Resolve conflicts by keeping upstream's structure and
reapplying the patch's policy, as the October merge did for `app-worker-residency.ts`.

Do not use a pre-deploy hosted migration as the release trigger: the old Cloud worker
can complete its queued job before the replacement server is active. Pushing selfhost does not deploy it.

## Upstream integration on 2026-12-14

Upstream v2 at 39fbe4c1b replaces the old e2e harness. Use upstream's Vitest
suites for affected paths after building apps, not the removed selfhost runner.
The fork keeps the analytics migration, MCP search and result compaction, grant
handling, and app-host version checks. Media responses keep the leading text block
because upstream indexes media from one. Generic search defaults to five results;
an app router listing keeps upstream's ten.

Deployment is separate. The old release scripts still import removed e2e modules.
Do not run them against this tree. Before rollout, verify a backup and rehearse
the 4.0.17 to 4.0.20 migration on a copy of the production volume.

## Historical release procedure (through 2026-12-02, not runnable on current v2)

Production is a Dokploy raw Compose service with no Git trigger that runs one pinned
image digest, so the tested image is exactly the deployed one and rollback is a digest.
Release a commit on `origin/selfhost` from `server-1` with Node 24.22 (host Node 26
breaks the E2E driver):

```sh
cd ~/.cache/executor-release
mise exec node@24.22.0 -- bun run selfhost:release [--commit <ref>] [--full] [--dry-run]
```

`--commit` defaults to `origin/selfhost`. `--dry-run` runs everything up to and
including the gate and the image push, makes only read-only production calls, and
accepts commits that are not on `origin/selfhost`. `--workers` overrides the E2E
workers (4 in the light lane, 2 in the full lane).

`~/.cache/executor-release` is the persistent release worktree of the `server-1`
checkout. The command creates it when missing, refuses to touch it when it has
uncommitted changes, checks out the candidate detached, runs `bun install
--frozen-lockfile`, and then runs the candidate's own copy of the command. Its
`.local/selfhost-release.lock` allows one release or watch at a time. Installation
facts (the Dokploy service name, the organization, one read per connected app, the
analytics app, the backup remote, the funnel and the availability record) are in
`~/Work/Agents/projects/executor/release.json`; `--config` names another file.

The command:

1. Reads the production image digest from the Dokploy compose and the production
   source commit from that image: the `org.opencontainers.image.revision` label, or
   `EXECUTOR_BUILD_VERSION` for images built before the label. No digest is stored.
2. Chooses the lane from the diff between that source and the candidate and prints
   each path's classification. `e2e/selfhost/release-scenarios.ts` holds the path
   rules, the smoke set and the full focused list; the first matching rule wins.
   - The full lane runs `prepare`, `check`, the full focused list plus the change's
     own scenarios, `go`, `upgrade` and `soak`. Comment-only spec changes select no
     scenarios. Scenarios that assert behavior this fork deliberately changes stay
     outside automatic release selection. The full lane applies to executable storage
     schema or migration changes, a changed storage version, `bun.lock`, `patches/`, package
     manifest changes other than `scripts`, the Dockerfile, the entrypoint, the
     native host, the packaging scripts, workerd configuration, the collector, the
     management app source or a management app that differs from its active
     deployment, merge commits (upstream merges), a candidate that does not contain
     the production source, any path no rule maps, and `--full`.
   - Otherwise the light lane runs `check`, the scenarios mapped to the changed
     paths, the scenarios of changed spec files and changed `e2e/test-plan.ts`
     entries, the smoke set, and `upgrade` against the production digest. A diff of
     only documentation, release tooling, package scripts and code outside the
     self-host image tests nothing beyond `check` and `upgrade`.
3. Builds the image from `git archive` of the candidate with the dedicated BuildKit
   builder `executor-release` (docker-container driver, cache in the volume
   `buildx_buildkit_executor-release0_state`), labels it with the source revision,
   pushes `<repository>:selfhost-<date>-<sha9>` (`candidate-...` for a commit that is
   not on `origin/selfhost`), and pulls the pushed digest into the daemon. The build
   runs while the source steps of the gate run. Dokploy's nightly Docker cleanup
   prunes the default builder's cache and unused images; it does not reach this
   builder. The Dockerfile is unchanged: `ARG EXECUTOR_BUILD_VERSION` heads the
   build stage and the sources are copied before `bun install`, so each new commit
   rebuilds that stage (about two minutes) and reuses the collector, native and
   system stages.
4. Runs the image steps of the gate against the pushed digest.
5. Unless `--dry-run`: requires a passing connected-app sweep and records the
   analytics window, runs the enabled stopped-volume backup and verifies its readback
   (size, SHA-256, database, `encryption.key`, `auth-secret.key`), switches only the
   image through `compose.update` and `compose.deploy` with `freshVolumes: false`,
   waits for health, and repeats the sweep and the analytics comparison. In the full
   lane with a changed management app it backs up again, deploys the app from the
   generated source with its existing ID, and checks the files, workspace, account
   links, MCP catalog and both Executor skills.
6. Prints "Released" with the digest, the backup and the rollback command, and starts
   the 15-minute watch as the user unit `executor-release-watch-*`
   (`journalctl --user -u <unit>`). The watch samples the container identity, Docker
   health, restarts, OOM kills, `/` and cgroup memory every 15 seconds and repeats the
   sweep and analytics comparison.

A failure after the switch, including in the watch, rolls back by image only when the
release changed no storage schema. When the schema changed the previous image refuses
the database, so the command alerts and prints
`release.ts rollback --evidence <dir> --restore`, which stops Executor, moves the
volume contents aside, restores the pre-deploy archive and deploys the previous digest,
discarding writes made after the backup. Every outcome, success included, is emitted
to the funnel (`executor.release.passed` or `executor.release.failed`, urgent on
failure). After a passing watch the command appends a "Production rollout on <date>"
section to this file and pushes it as a fast-forward, and appends a section to the
Agents availability record, committing only that file. Evidence, the state file and
the local backup copy are in `~/Work/Research/executor-release-<date>-<sha9>/`,
retained 14 days.

`release.ts rehearse-watch --image <candidate> --previous <image>` runs the watch,
the rollback decision and the funnel notification against a disposable
`agent-test-executor-watch-*` container; `--schema-changed` rehearses the alert path
and `--notify-scope background` keeps the notification from waking anyone.

### The gate

`bun run selfhost:verify` is the gate the release command runs in two parts. Run one
gate at a time on this host: the test containers use host networking, and concurrent
gates can collide on workerd's internal ports. Use the Node version above and the Rust
toolchain pinned in `packages/telemetry/collector/rust-toolchain.toml`, which builds
the bundled collector.

```sh
bun run selfhost:verify --evidence <new directory> \
  --previous <registry>/<repository>@sha256:<digest of the image now in production>
```

The command runs, in order: `e2e:prepare`, `check`, the focused scenarios, a
candidate image build from the checkout (or `--image <reference>` to reuse one), the
native Go tests in the Dockerfile's Go image, the persisted upgrade and drain, and
the soak. `--steps prepare,check,...` selects a subset, `--scenarios <key,...>`
replaces the focused list, and `--workers` bounds the E2E workers. `--evidence` must
not exist yet; logs, `summary.json` and the upgrade and soak reports are written there
with private permissions.

`summary.json` carries a top-level `status`: `incomplete` while steps run, `passed`
only after every selected step passed its validation, and `failed` on any failure,
deadline or interruption. A step is recorded after its validation, with the failure
`message` or a `note` for what it verified, so a summary that stops early is never green.
Each step has a deadline (15 minutes for `prepare` and `check`, 45 for `focused`, 30 for
`image`, 10 for `go` and `upgrade`, 25 for `soak`); `--deadline-seconds` replaces them all
for a rehearsal. A step that overruns is stopped with SIGTERM, and a helper that ignores
it is killed after 90 seconds, which covers its 60-second cleanup budget.
Removing the image the gate built and the Go container are finalizers with their own
60-second limit each; a stalled `docker` is killed with SIGKILL. A finalizer that fails or
stalls, other than a resource that is already gone, turns `status` into `failed` with
`Cleanup failed: ...` (also in `cleanup.log`) and makes the command exit non-zero even when
every step passed. `status` stays `incomplete`, and "Verified" is not printed, until the
finalizers have finished.

- The focused scenarios are listed by key in `e2e/selfhost/release-scenarios.ts`, so a
  renamed or deleted scenario fails the typecheck. Add a patch's regression there and
  map the paths it guards. A scenario runs on self-host when it is scheduled there,
  otherwise on local, and must be registered in `e2e/test-plan.ts`. The step fails
  and records the count unless every selected scenario ran and passed.
- The upgrade seeds the immutable previous image with an app, an encrypted account,
  analytics and generated keys, then starts the candidate twice on that volume,
  drains an admitted 16-second write across SIGTERM, and restores a stopped-volume
  backup into the previous image. The previous image builds its app against the
  `apps` release it names from the public registry, never the checkout's staged
  archive, so the candidate runs a build made by the previous framework. The candidate
  and the restored previous image run with an unreachable registry, so they can only
  execute the stored build. `--previous-api router` (the default) seeds an app written
  with `router` and the account APIs, pinned to the `apps` version the previous host
  names (`previousAppsVersion` in the report). `--previous-api legacy` seeds the older
  `defineApp` factory with `queries` and `mutations`, for images that predate the router,
  and must seed analytics. The helper discovers whether the previous image uses
  profiles or account links, seeds that model, and checks profile conversion only
  when the previous image still has profiles. A router seed records `analyticsSeeded: false`, asserts no
  analytics were retained, and reports "analytics retention not verified" in its checks
  and in the step note when the published `apps` release exposes no authored analytics;
  the gate never claims analytics retention it did not exercise. Containers use host
  networking.
- The soak runs 60 deployments, 200 MCP sessions and 500 searches in a 4 GiB
  container, with no inspector or manual GC, against the checkout's staged `apps`
  package served by `e2e/support/npm-registry.ts` on host loopback. It fails on a stop,
  restart or OOM, and on any wrong answer: every `initialize` must succeed and negotiate
  the requested protocol and a new session ID; every arithmetic `execute` must return
  its sum; the deployed app's tool must answer through `execute` with the last deployed
  version; every search must include exactly one `tools.soak.version` result with its
  description and one `tools.soak` namespace; every session `DELETE` must answer 200, 202, 204 or 405
  within 30 seconds. The self-host server is stateless and answers `DELETE /mcp` with 405,
  and the session stays usable; the report records the statuses in `sessionDelete`.
- Helpers decide every container and volume name before creating it (`agent-test-executor-*`
  only; any other name is refused), and remove what they own on success, failure, SIGINT,
  SIGTERM, SIGHUP and their own deadline, including a container that `docker run` created
  and then failed to start. A helper never blocks its event loop while it works: every
  docker call, including the volume backup and restore streams, is asynchronous with its own
  timeout, so the helper's deadline timer and signal handlers fire during a stalled `docker`
  and kill the call in flight. Synchronous `docker` is allowed only for cleanup, which runs
  under one 60-second budget; a call that finds the budget spent fails, the failure is
  recorded as `cleanupError` in the helper's report, and the helper still exits.
  `--deadline-seconds` on a helper overrides its 8-minute (upgrade) or 20-minute (soak)
  default. An image the command built is removed again. A helper killed with SIGKILL cannot
  clean up; the daily `agent-test-*` cleanup removes what it leaves.

The helpers are in `scripts/selfhost-verify/` and the release command in
`scripts/selfhost-release/` because `e2e/check-boundary.ts` forbids Node I/O and async
code under `e2e/`.

## Upstream integration on 2026-10-21

Upstream `v2` at `fe5728414` adds 34 commits to the previous merge. Effect stays
on upstream's 4.0.1 pin. The SDK and dashboard now call immutable app deployments
versions, while legacy deployment routes remain available. Other changes include
shared catalog definitions, bounded HTTP tool pages, exact private HTTPS origins,
self-host SSO discovery and claims, MCP guidance, and provider icon fallbacks.

Every fork policy remains. Live discovery and authorization now pin `version`
where upstream renamed `deployment`. Listing retention keeps upstream's per-tool
JSON sizes, and in-process full catalog reads use upstream's unbounded pages.
Selecting retained tools preserves catalog order and recomputes page sizes for
the selected tools. The router keeps schemas included with slow summary responses and uses upstream's
shared schema validation for full reads. Generated skill digests are rebuilt from
the merged skill files. The focused gate uses the renamed active-version scenarios.

The execute output limit remains 65,536 bytes, including the prefix truncation
notice and recovery guidance. The worker cap, drain, GC flags, error boundary,
interceptors, analytics and shipped 4.0.2 migration remain in place. No patch is
retired. The SDK storage version remains 4.0.15.

## Upstream integration on 2026-10-28

Upstream `v2` at `9edd4a510` adds 117 commits to `fe5728414`. Effect stays on
upstream's 4.0.1 pin and the SDK storage version stays 4.0.15; upstream changed no
storage schema or migration, so the shipped 4.0.2 analytics baseline is untouched.

Upstream changes that matter here:

- `execute` and `call` no longer limit result size, approval requests and app
  questions are no longer refused for size, and `McpLimits.maxOutputBytes`,
  `EXECUTOR_MCP_MAX_OUTPUT_BYTES` and `ApprovalTooLarge` are removed. A failure
  that matches the runtime's 32 MiB Workers RPC limit now names that limit.
- A remote MCP result with `isError: true` is listed as a `failure` in
  `toolCalls` (`toolError` on the call's progress), for direct, program and
  resumed calls.
- MCP failures carry `phase` (`evaluate`, `discover`, `call`) and `reference`
  (the request's trace ID) in the response and at the end of the summary line.
  Resume reports `lost` and `malformed` requests and lists the caller's open
  requests in `pending`.
- Search rows older than `renewMillis` are served at once and renewed in the
  background; a failed renewal is reported beside them as `ToolSearchStale`.
  A router that lists only some accounts' tools (`PartialListing`) keeps their
  tools and reports the others; such a listing is never kept.
- Retry advice for a failed query requires a confirmed kind (`kindConfirmed`
  from declared operations, `kinds`, OpenAPI methods or GraphQL operation
  types), read only from a listing already kept.
- `hostApi` keys a version's app cache and kept listings by the host API
  document's SHA-256, so Executor's own management app reads a changed API.
- Idle scheduler, provisioning and event-delivery polls no longer write traces,
  so an idle self-host no longer fills the bundled Motel store. Failed polls are
  traced as their own root spans.
- Requests that fail schema validation get a declared `400 RequestInvalid`.
  Workflow controls work again for apps built on `apps` 0.0.1-beta.91 or earlier.
  OpenAPI and GraphQL failures quote the service's stated errors; secrets are
  also redacted in their URL-encoded spelling. `mcpRouter` tolerates a refused
  optional GET event stream. OAuth usable checks read all grants in one query.
- Local runs one background Executor per data directory shared by the CLI and the
  desktop app. Cloud adds the v1 import and deploy events. The `@effect/sql-pg`
  patch grows and a `cloudflare-runtime` patch is added.

Fork patches after this merge:

- The 65,536-byte execute output budget (`163e32725`, `outputRecovery`) is kept
  against upstream's removal. `McpLimits.maxOutputBytes`, its local
  `EXECUTOR_MCP_MAX_OUTPUT_BYTES` setting, CodeMode's truncation, the prefix
  truncation notice, `call`'s refusal of results over the budget, search pages
  bounded to a quarter of it, the elicitation size check and `ApprovalTooLarge`
  are restored. The code-mode skill and MCP docs keep the budget and add the
  32 MiB RPC note. The upstream scenarios that assert unlimited results
  (`mcpLargeResult`, `mcpLargeResultHosted`, `mcpLargeResultMemoryLimit`) fail by
  design and stay outside the focused gate; `mcpRpcLimitForged` still applies.
  `mcpDirectCalls` and `mcpExecuteApprovalSize` keep the fork's assertions and
  join the focused gate.
- The error boundary keeps operation attribution: `diagnostic(error, site,
operation)` prefixes the callable path and appends upstream's phase and
  reference. Assertions that named the operation now strip the phase and
  reference with upstream's `siteless`. Reconnect errors keep the account label
  in upstream's batched OAuth usable check.
- `d616eaf1b` semantic failures stay beside upstream's equivalent `toolError`
  marking. Upstream now covers direct, program and resumed calls; the patch can
  be retired once `observabilityOutcomes` and `mcpExecuteToolReportedError`
  (added to the focused gate) pass without it.
- Live, summary-first discovery is unchanged. The live MCP search path returns
  before upstream's aged-row renewal, so MCP search never serves aged rows or
  reports `ToolSearchStale`; HTTP and SDK searches get upstream's renewal. The
  upstream scenarios `mcpAgedSearchRows` and `mcpAgedRowsFailedRenewal` fail by
  design, like `toolsIndexCache`, and are not in the focused gate. Listing kinds
  are threaded through the renewal and the cold fill, and partial listings are
  never stored. Upstream's confirmed-kind lookup (`listings.kept`) also reads the
  live index MCP discovery keeps, so confirmed queries keep their retry advice.
- The router's slow-catalog schema inclusion (`parts`) also carries upstream's
  partial-account errors, including at the root.
- The scoped-search guidance stays in all three execute descriptions beside
  upstream's exact `skills({app:'executor',name:'executor'})` call.

No patch is retired. Generated skill digests are rebuilt from the merged skills.

## Upstream integration on 2026-11-04

Upstream `v2` at `04f358c97` adds 34 commits to `9edd4a510`. Effect stays
at 4.0.1. Storage advances from 4.0.15 to 4.0.16 by adding three indexes for
webhook and account-check queues. The shipped fork 4.0.2 analytics baseline
and every earlier migration remain unchanged.

Upstream changes that matter here:

- Dynamic sibling routers load concurrently in router order; account routers
  load up to eight accounts together, and catalog-cache writes keep up to four
  independent parts in flight. Durable change markers invalidate kept catalogs
  after their upstream data changes. An unknown tool triggers a bounded recheck.
- Dashboard batches share session and membership reads within one request.
  Each read retains its own caller, organization, and role.
- App files are served before page preparation. The version watcher is inlined.
  Telemetry exports traces and logs concurrently, and the bundled collector
  reduces its store to a low-water mark at capacity.
- OAuth refresh repeats the original redirect URI when present, while legacy
  grants without one keep working. Better Auth and its plugins move to 1.7.16.
  Self-host adds SSO connection controls. No production login or account is
  changed by preparing this merge.
- OpenAPI names remain stable when a refined sibling has the same name.
  Credential hostnames accept underscores. App names reject control characters
  and invisible-only values. Failed migrations report safe version and SQLSTATE
  diagnostics. Cloud also updates its v1 import and query authentication.

Every fork policy remains. Conflict resolution combines parallel router reads
with deferred schema selection, preserves live grant checks after catalog reads,
and retains callable error attribution, timeout outcomes, analytics storage, and
refresh rejection client IDs in the rebased Better Auth patch. No patch is retired.
The compact delivery and continuation contract, 65,536-byte budget, worker cap,
drain, and GC flags are unchanged.

The refresh-log scenario registers its clients before presenting an unknown
refresh token, matching upstream's client-first validation. Migration diagnostics
exercise the fork's credential-generation step at 4.0.3 rather than upstream's
different 4.0.2 baseline.

The focused gate now includes compact-search reconstruction, protocol versions,
management contracts, batch authentication and isolation, migration diagnostics,
collector retention, and OAuth refresh redirect compatibility.

This image upgrades an existing 4.0.15 database to 4.0.16. The previous image
rejects that version, so rollback requires a stopped-volume restore and the
previous immutable image.

## Production rollout on 2026-11-04

The November 4 upstream merge is deployed from source
`285a173d0fa7f86d6e8688a0c1b0edf594cbfd4c`, using immutable image
`sha256:6100bdd30305d43a2ed6b4dc71351167107d06ebbc84c43057ed07dc4d5c4b7b`.
Production storage reports 4.0.16 and all three queue indexes are present.
The management app was explicitly rebuilt from this revision's
`defaultExecutorAppSource`. Its active deployment is
`dpl_4cdc77c0-919e-4451-96e6-478e1a998a4d`; its deployed files and saved workspace
match the generator, and its selected account link is unchanged. The fresh MCP
catalog exposes 105 current operations with no obsolete profile paths, and both
Executor skills load from the new deployment.

Sixteen connected apps passed reads. Slack Files exposes only a mutation and
passed catalog discovery. Stake Engine has no active deployment.
The 15-minute watch passed 61 of 61 HTTP and container-health samples over 900.111 seconds. There were no restarts, container replacements or OOM events. Cgroup memory ranged from 615.4 to 1410.1 MiB and ended at 1408.7 MiB. Working memory peaked at 1357.0 MiB and ended at 1354.6 MiB, within the 4 GiB limit.
Upgrade analytics retention remains unverified by the merge's previous-image
scenario because its published framework cannot seed authored analytics.

The previous image is
`sha256:9002bd113dc9ad6a36d1604f4e13f1ae2d531014d0c72d68d5a8e0bfb1f045a2`.
It rejects the upgraded schema, so rollback requires the verified stopped-volume
backup and that image together. The deployment record, retained backups and exact
recovery commands live in the Agents Executor operations record, linked by the
weekly merge runbook. No Docker, Traefik or Dokploy daemon was restarted.

## Upstream integration on 2026-11-11

Upstream `v2` at `dff3b77ca` adds 13 commits to `04f358c97`. Effect stays
at 4.0.1 and the storage schema stays at 4.0.16. The shipped fork 4.0.2
analytics migration and all subsequent migrations remain unchanged.

- OAuth registration infers native clients from loopback and private-use
  callback URLs when `application_type` is absent, preserving native validation.
- Remote MCP calls discard JSON text that duplicates their structured result.
  The fork's interceptor, per-call analytics and semantic error handling remain
  around this path. Distinct text, metadata and media remain intact. The
  interceptor regression expects the upstream MCP path to omit the redundant
  copy while retaining authored interceptor results unchanged.
- App fetches supply `User-Agent: Executor` when the app supplies none.
  Credential forms show redacted app-check advice. Failed app evaluation stays
  confined to that app's previews and workflow catalog.
- Hosted request and credential-resolution spans record opaque caller and
  account IDs and refusal reasons. Security actions emit audit records. Cloud
  adds user deletion with organization ownership checks. Release tooling and
  public development documentation also change.

The README keeps upstream's new structure and the fork analytics reference.
The MCP call conflict combines upstream's duplicate removal with the fork's
interceptor and analytics. Every fork patch is kept; none is retired. The
focused gate also covers registration inference, outbound User-Agent, app-load
failure containment, credential-check advice and security observability.

## Production rollout on 2026-11-11

The November 11 upstream merge is deployed from source
`8990d83e6db83b7248fc849c602507ab64881d28`, using immutable image
`sha256:a06234fc8156d210f66ad90a04dd2cad83e6c5222defbcf0d01c6205ee3a7d6b`.
Every fork patch is kept. Effect remains 4.0.1 and production storage remains
4.0.16. The production snapshot passed SQLite integrity checking and contains
all three queue indexes.

Format, lint, typecheck, static checks, all 49 focused scenarios, image build
and native Go tests passed. The exact previous-image upgrade, two starts,
18.504-second admitted-write drain and stopped-volume restore passed. The
4 GiB soak completed 60 deployments, 200 sessions and 500 searches in
129.729 seconds, with a 1.620 GiB cgroup peak and no restarts or OOMs.
The previous published framework cannot seed authored analytics, so analytics
retention across the upgrade remains unverified.

The management app advanced to `dpl_e3b7452b-9cca-42e7-9372-a13383a27df2`
from `dpl_4cdc77c0-919e-4451-96e6-478e1a998a4d`. All four deployed files
and saved workspace commit `f0b522b6729920e67ca38420e953dbbfddd0af2e` match
the current generator. The selected account link is unchanged. A fresh MCP
session loaded all 105 management operations and both Executor skills.
Sixteen connected apps passed reads. Slack Files has only a mutation and passed
complete catalog discovery. Stake Engine still has no active deployment.

The 15-minute watch passed 61 of 61 samples over 900.074 seconds,
with no restarts, replacements or OOMs. Cgroup memory ranged from
687.1 to 1347.9 MiB and ended at 693.8 MiB.
Working memory peaked at 1330.5 MiB and ended at 661.4 MiB.
No Docker, Dokploy or Traefik daemon was restarted.

The previous image is
`sha256:6100bdd30305d43a2ed6b4dc71351167107d06ebbc84c43057ed07dc4d5c4b7b`.
Storage migrations are unchanged. Image-only rollback preserves subsequent data;
the release gate rehearsed the stopped-volume restore path with synthetic data.
The verified pre-server and pre-app backups, exact rollback helper and full
rollout report are retained under
`~/Work/Research/executor-weekly-20261111/` through November 25.

Deep review found no self-host merge issue. Its Cloud-only user-deletion finding
can unlink app accounts before an active workflow refuses account deletion;
that endpoint is absent from self-host and remains outside this rollout.

## Upstream integration on 2026-11-18

Upstream `v2` at `48162199b` adds 313 commits since `dff3b77ca`. Effect moves
to 4.1.4 and workerd to 1.20261117.1. Upstream replaces the bundled Motel
collector with a Rust process, updates the native host's proxy and stall
handling, adds MCP revisions and a hosted tool call log, and converts shared
accounts to personal ownership. Storage 4.0.17 adds event subscription
selections. The fork's shipped 4.0.2 analytics migration is unchanged.

All fork policies stay in place. The merge keeps live summary-first MCP
discovery, callable error attribution and safe timeout guidance alongside the
new call log. Modern MCP clients receive tool media in its own content blocks
plus structured JSON with matching content indices. Ordinary JSON results keep
the compact delivery contract. Legacy clients still receive one JSON text block.
The fork's output budget, OAuth refresh rejection logging, worker capacity, GC
flags and HTTP drain remain in force. The focused gate covers media delivery,
call log references and shared account migration.

## Production rollout on 2026-11-18

Dokploy deployment `Fnd_3uiHsr0PrtL-YvL6U` runs source `eac9df9cc7aeff93e23a3fe307996c603b7f3c0d` at immutable image
`sha256:aa3f1fc3d1a2c15a883ed275dd4088fa473c76505b5a5f762bafbe265ed7a5aa`. Production storage reports 4.0.17, with the analytics table and
the new subscription index present. Both stopped-volume backups passed
readback. An old-image rollback requires the verified pre-server volume and
the previous digest, `sha256:a06234fc8156d210f66ad90a04dd2cad83e6c5222defbcf0d01c6205ee3a7d6b`, together.

Format, lint, typecheck, all 53 focused scenarios, image build and native Go
tests passed. The exact previous-image upgrade and standalone volume restore
passed. The admitted 16-second write drained in 29.270 seconds and completed once.
The 4 GiB soak completed 60 deployments, 200 MCP sessions and 500 searches in
254.263 seconds. Cgroup memory peaked at 1.099 GiB with zero
restarts or OOM events.

The management app advanced from `dpl_e3b7452b-9cca-42e7-9372-a13383a27df2` to
`dpl_8662ceeb-b1b1-4ea0-8e51-34eb927400e1`. The saved workspace and active deployment each match
all 4 generated files. The selected account links
are the same. A fresh MCP session found all 106 management
operations and loaded both skills. Sixteen connected apps passed a read. Slack
Files passed catalog discovery and only exposes a write tool. Stake Engine
has no active deployment.

ClickUp analytics returned 808 MCP attempts, 805 successes
and 3 errors in the same seven-day window, both before and after
the upgrade. The retained event count was 1616
for each of the upstream-request and tool-invocation queries. Retention is
30 days, and coverage is best effort.

The 15-minute watch passed all 61 samples over
900.136 seconds, with zero restarts, replacements, or OOM events.
Cgroup memory ranged from 646.7 to
1274.3 MiB and ended at
648.6 MiB. Working memory peaked at
1255.4 MiB.

The backups, rollout evidence and rollback command are retained in
`~/Work/Research/executor-weekly-20261118/` through December 2. The prior
rollback image and its evidence are retained through November 25.

## Production rollout on 2026-11-24

Dokploy deployment `jUOLziSoYkp0blverpLqz` runs source `722784b87` at immutable image
`sha256:80327c3e8398484e815c0e4854146d396ed201db79403c86ff35e4ea8f9d8787`. The change returns compact
results as JSON text as well to `antigravity-client`, which reads only content blocks. Storage
stays 4.0.17, so image-only rollback to the previous digest
`sha256:aa3f1fc3d1a2c15a883ed275dd4088fa473c76505b5a5f762bafbe265ed7a5aa` is valid.

Format, lint, typecheck, 50 self-host and 3 local focused scenarios, native Go tests, the
exact previous-image upgrade and volume restore, and the soak passed. The admitted
16-second write drained in 20.396 seconds and completed once. The soak completed 60
deployments, 200 sessions and 500 searches. Without the patch the direct-calls scenario
fails with empty content for `antigravity-client`.

The pre-deploy stopped-volume backup
`rustfs:backups/compose-parse-online-port-xjtnok_executor/compose-parse-online-port-xjtnok_executor-v2-data-2026-11-24T17-23-46-570Z.tar`
read back 1,013,422,080 bytes with SHA-256
`f8d034d66b7551439f6e6651f7ffce36d03f81f49bd2b54e22e111b006fdbf7f`. Sixteen connected apps passed
a read before and after the deploy and after the watch, and the ClickUp analytics window
matched. The management app was not redeployed because its source did not change.

The 15-minute watch passed all 61 samples over 900.104 seconds with no restarts,
replacements or OOM events. Cgroup memory ranged from 1055.9 to 1233.6 MiB and ended at
1080.2 MiB. Antigravity CLI on `main` and `server-1` receives Executor search results.
Evidence and the rollback helper are in `~/Work/Research/executor-antigravity-20261124/`,
retained through December 8.

## Production rollout on 2026-11-24 (offline grants)

Dokploy deployment `2mDV8Dgw6vf3PRAvYff8c` runs source `970ac9098` at immutable image
`sha256:ef53d092f594147a86058ef662b01dcab78730348db0a479d89c37055176a762`. It carries upstream `d3bbe6820`: offline MCP grants keep refreshing after
the browser session that approved them expires. Storage stays 4.0.17, so image-only
rollback to `sha256:80327c3e8398484e815c0e4854146d396ed201db79403c86ff35e4ea8f9d8787` is valid.

The gate passed check, 50 self-host and 5 local focused scenarios (including
`localMcpOfflineGrantLifetime` and `localMcpExpiredSessionGrant`), native Go tests, the
exact previous-image upgrade and volume restore, and the soak. The pre-deploy
stopped-volume backup `rustfs:backups/compose-parse-online-port-xjtnok_executor/compose-parse-online-port-xjtnok_executor-v2-data-2026-11-24T19-25-56-985Z.tar` read back 965,509,120 bytes with SHA-256
`7e613b1cfb5ffc1a22b4b2be8eb9381260e7cf8f88f2b32103d8e50aea009351`. Sixteen connected apps passed a read before and after the deploy and
after the watch. The 15-minute watch passed all 61 samples with no restarts,
replacements or OOM events; memory ranged from 1007.0 to 1097.5 MiB.
Evidence is in `~/Work/Research/executor-offline-grants-20261124/`, retained through December 8.

## Production rollout on 2026-11-24 (fc9b068b7)

Dokploy deployment `xuLxc5cqxra4usD9UNXPf` runs source `fc9b068b7` at immutable image `sha256:4dc9760389e4be4323ea47da62d3220acbb067b70b5a8779114faa09120db966`, released with `bun run selfhost:release` in the light lane. Storage is unchanged, so image-only rollback to `sha256:ef53d092f594147a86058ef662b01dcab78730348db0a479d89c37055176a762` is valid.

The light lane gate passed check (34 s), upgrade (40 s, analytics retention not verified: the previous framework exposes no authored analytics).

The pre-deploy stopped-volume backup `rustfs:backups/compose-parse-online-port-xjtnok_executor/compose-parse-online-port-xjtnok_executor-v2-data-2026-11-24T20-43-55-350Z.tar` read back 948,357,120 bytes with SHA-256 `a3ef9f3adf55592bdb00732e7ac8771e45fdcc56bce3b597c32dfddd5212713a`. All 17 connected apps passed a read or catalog check before and after the deploy and after the watch. The clickup analytics window matched before and after. The management app was not redeployed because its source did not change.

The 15-minute watch passed 61 samples over 900.2 seconds with no restarts, replacements or OOM events; cgroup memory ranged from 988.1 to 1041.8 MiB and ended at 1001.5 MiB. Evidence is in `~/Work/Research/executor-release-20261124-fc9b068b7`, retained through 2026-12-08.

## Upstream integration on 2026-11-25

Upstream `v2` at `e15cb2fda` adds 60 commits since `48162199b`. Effect
stays at 4.1.4 and storage stays at 4.0.17. The executable contents of the
fork's storage schema and migrations, including the shipped 4.0.2 analytics
baseline, are identical to the previous release.

Upstream adds the MCP Skills extension, automatic renewal of the Executor
management app's managed key, and asynchronous MCP session teardown after a
completed tool call. Interrupted calls still notify the remote server. Offline
MCP grants now follow upstream's refresh policy, including its session binding
for grants without `offline_access`. The provider patch retains the requesting
client ID in the fork's refresh rejection observer.

API keys on plain `/mcp` now use automatic approval. Existing clients that rely
on Executor pausing a call can choose their approval mode in the endpoint URL.
The observability fixture uses model mode to cover failure recording across a
paused and resumed call.

The merge keeps compact delivery including Antigravity's JSON text fallback,
the 65,536-byte output and approval limit, live summary-first discovery and
post-read grant checks, callable diagnostics and timeout outcomes, operation
interceptors and analytics, and the packaged worker cap, GC flags and shutdown
drain. The fork's offline refresh upgrade regression remains in the gate.

## Production rollout on 2026-11-25

Dokploy deployment `yOZ8B7hVBoMj4j5fSZuXL` runs source `f9ef7735a` at immutable image `sha256:b488c7cf8cba71f67646b0e9843d9555e805ff23e3615f3e83596123abf3ab66`, released with `bun run selfhost:release` in the full lane (merge commits 40cf44468, 3a3006b81; the default Executor management app source differs from its active deployment; .agents/skills/executor-e2e/SKILL.md: no rule maps this path). Storage is unchanged, so image-only rollback to `sha256:4dc9760389e4be4323ea47da62d3220acbb067b70b5a8779114faa09120db966` is valid.

The full lane gate passed prepare (1 s), check (28 s), focused-self-host (1091 s, 184 scenarios passed), focused-local (127 s, 20 scenarios passed), go (37 s), upgrade (37 s, analytics retention not verified: the previous framework exposes no authored analytics), soak (140 s, 60 deployments, 200 sessions, 500 searches; session DELETE answered {"405":200}).

The pre-deploy stopped-volume backup `rustfs:backups/compose-parse-online-port-xjtnok_executor/compose-parse-online-port-xjtnok_executor-v2-data-2026-11-25T11-35-36-793Z.tar` read back 974,376,960 bytes with SHA-256 `4046a6143dd708688a86693768a1e71d08596a45a6fcd7725677804e9b031757`. All 17 connected apps passed a read or catalog check before and after the deploy and after the watch. The clickup analytics window matched before and after. The management app advanced from `dpl_8662ceeb-b1b1-4ea0-8e51-34eb927400e1` to `dpl_99aeb248-aff4-4a5d-8f19-434b1833bfdf`; a fresh MCP session found 106 management operations and loaded both skills.

The 15-minute watch passed 61 samples over 900.1 seconds with no restarts, replacements or OOM events; cgroup memory ranged from 903.5 to 1182.9 MiB and ended at 1130.8 MiB. Evidence is in `~/Work/Research/executor-release-20261125-f9ef7735a-2`, retained through 2026-12-09.

## Upstream integration on 2026-12-02

Upstream `v2` at `dbebd7fea` adds 46 commits since `e15cb2fda`. Effect
stays at 4.1.4. Storage stays at 4.0.17, and the migration source, including
the shipped 4.0.2 analytics baseline, is byte-for-byte unchanged.

Upstream adds the opt-in app host for apps 2, account-linking and desktop-session
changes, and restart diagnostics for interrupted MCP calls. Self-host keeps
the new app host off by default. The merge preserves the fork's compact MCP
delivery, direct-call and execute output limits, live summary-first discovery,
bounded describe continuation, scoped read-only grants, OAuth refresh rejection
logs, tool diagnostics, analytics, worker limits, GC, and request drain. The
upstream per-tool descriptions remain available for new-format app catalogs.

The fork's summary index dispatches to the app host for new-format apps.
Per-tool descriptions use the current request inside programs as well as for
direct description. Catalog entries pin the new-format deployment so an active
program cannot switch implementations after it pauses. App-specific OAuth grants
bind the exact consent created for that request.

New-format app errors retain the callable operation and the app's declared
fields. Executor presents its own next step when the error carries an Executor
recovery instruction.
