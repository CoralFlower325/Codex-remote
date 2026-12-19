# Maintainer Handoff

Last reconciled: 2026-12-19.

The stable runtime and desktop manager were restored to 0.3.2 on 2026-12-01. Both 0.3.3 release pages are withdrawn; keep the tags, attachments and recovery evidence. The old browser uses its existing **Update to 0.3.2** confirmation. A deployment can announce the rollback in the version response without changing the signed runtime or manager.

## Authority

Read [AGENTS.md](../AGENTS.md) before implementation and
[CONTRIBUTING.md](../CONTRIBUTING.md) before publication.
The package and lockfile define the source version. A deployment's own acceptance
record must identify its actual source revision, assets, processes and live checks;
a merge or successful CI alone does not establish deployment.
The [README overviews](../README.md) introduce the product; the
[English](guide.md) and [Chinese](guide.zh-CN.md) guides define supported behavior
and operating limits. The [documentation index](README.md) separates these from
historical evidence. Dated acceptance records retain
their original scope and do not establish current physical-device performance.

The current published release is Remote **0.3.8** / manager **0.3.4**.
See the [Remote release](https://github.com/CoralFlower325/Codex-remote/releases/tag/v0.3.8)
and the [independent manager release](https://github.com/CoralFlower325/Codex-remote/releases/tag/manager-v0.3.4).
Remote 0.3.8 tightens project spacing, prevents overlapping mobile drawer
and task-menu backdrops, and restores a single Stop/Send control.
Remote 0.3.7 separates reasoning effort from catalog-gated Fast, scopes draft
errors and uncertain operations, and revalidates approvals after reconnect.
Remote 0.3.6 keeps trusted browser sessions valid for 15 days by default and
allows 15 days of inactivity before asking for the password again. Explicit
session overrides remain bounded to 30 days.
Remote verifies Desktop session reads and supports the native app host transport.
Manager checks each origin and supports opt-in scoped recovery. macOS live acceptance
and physical-phone network tests remain separate from CI.

Remote 0.3.2 inherits Desktop model settings for new chats. The
[0.3.2 release acceptance](remote-0.3.2-release-acceptance.md) records source CI,
signed runtime packages and download distribution. Live Remote 0.3.2 host,
web-origin and device acceptance are separate from the published release.
The [manager acceptance](desktop-manager-acceptance.md#manager-032-fast-recovery)
records manager 0.3.2 on the previous Remote 0.3.1 host baseline.

Remote **0.3.0 was withdrawn** after its global `CODEX_CLI_PATH` adapter
broke Codex Desktop's `policy-read` handshake. The
[0.3.1 safety acceptance](remote-0.3.1-safety-acceptance.md) records the removal
of the adapter and restoration of the Desktop bridge, including the Windows host
and its public entries. Do not reintroduce global CLI, `PATH`, launcher or
environment mutation as a sharing mechanism.

The earlier [Remote 0.2.44 release acceptance](remote-0.2.44-release-acceptance.md)
records that version's publication, distribution and installation receipts.
Remote **0.2.44** returns a failed HTTP/SSE fallback to WebSocket, clears stale
route preferences after WebSocket synchronization and gives cloudflared 20
seconds to recover before rebuilding a tunnel whose edges are all unavailable.
Manager **0.3.2** separates fast local status and repair from background public
probes, caches repeated read-only service/tunnel observations, and adds an explicit
trusted Codex restart that supplies only the loopback debugging arguments. It never
terminates a directly launched Codex automatically; a Codex++ instance that already
exposes a debug port reconnects without a prompt.

The 2026-11-24 Windows closeout upgraded the live installation from 0.2.43 to
0.2.44 through the standard signed runtime transaction. Update task
`2d384c21-691e-4351-b973-e483ed16988e` completed with backup
`output/manager-backup-e16e1ffb-3f70-465e-8e4c-33a4bca34351`; local PID `42420`
reports 0.2.44, ready / desktop. The domestic Caddy current release and both
Windows public origins return 0.2.44 with
`assets/index-98koT1Ur.js`. Manager 0.2.10 is unchanged. Other-platform public
origins remain separate deployment states and are not part of this Windows
entry acceptance.

The [0.2.43 release acceptance](remote-0.2.43-release-acceptance.md) retains the
Office preview and composer add-menu fixes. Its Release is the preceding stable
Remote build; manager installers remain unchanged in `v0.2.41`.

The [0.2.42 release acceptance](remote-0.2.42-release-acceptance.md) retains the
turn-timing fix. Its final source and tag target were
`b1a49bbccca0d5140ec9766631f5a84c86a1289d`; main CI `44853893449`,
Runtime Packages `44854588388` and the manager plan `44854588412` passed.
That Release contained both signed runtime pairs, and download Worker
`e826ac9f-0550-4a12-95a2-6ff032bcf9dc` served `v0.2.42`. The local transaction
backup is `output\manager-backup-84933633-c777-4f84-93c7-daf8a02928cc`.
Domestic Caddy then served `releases/0.2.42` with `0.2.41` retained, and
the `codex-remote-static` Worker version
`2d4ef8c7-7456-4cb2-97a6-8485bdc852bb` served the matching edge assets.
Manager installers remain unchanged in `v0.2.41`.
The [0.2.41 release acceptance](remote-0.2.41-release-acceptance.md)
retains the preceding non-Cloudflare deployment and SSH supervisor evidence.
The [0.2.40 release acceptance](remote-0.2.40-release-acceptance.md) records the
non-Cloudflare multi-origin, Caddy/Brotli and direct-deployment batch.
The [0.2.39 release acceptance](remote-0.2.39-release-acceptance.md) records the
history cache, prewarm, prefetch, signed runtime, distribution, edge and Windows
installation. The [0.2.38 release acceptance](remote-0.2.38-release-acceptance.md)
retains the preceding history-layout and prepend evidence.
The [native queued-guide acceptance](native-queued-guide-0.2.27.md) records the
single primary action, immediate queued-submission strip and history-trigger
placement, plus the 0.2.28 follow-up record for optimistic send/Guide display,
terminal-state monotonicity and pending-dock priority. The [mobile composer acceptance](mobile-composer-single-action-0.2.25.md)
remains historical evidence for the single-row toolbar and removed browser dictation.
The preceding [Windows / macOS discovery acceptance](desktop-debug-discovery.md)
retains the trusted automatic port discovery work. The
[adversarial-review reconciliation](adversarial-review-0.2.22-fixes.md) retains
the 31-item 0.2.23 batch.
The 0.2.27 source batch restores the native queued/Guide strip without restoring
the old dual-button layout, moves the conversation-history trigger beside Send,
and fixes Windows task ownership of its Node runtime. Manager 0.2.6 stages
Node 22.19.x under `ProgramData`, migrates old task actions and lets the existing
manager Start/Stop and repair controls perform the change without a console window.
The 0.2.28 batch makes normal sends and Guide optimistic, keeps terminal turn
state monotonic against late snapshots, prioritizes approvals and folds pending
items under pressure.
Runtime packaging remains gated on the tested Node 22.19.x toolchain and signed assets.
The 0.2.30 batch adds a native-style add menu for files, folders, goal, plan mode,
drawing and enabled plugins; `/goal`; generic document/source uploads; compact
mobile command menus; and manager 0.2.8 recognition of versioned Node runtime
executables. An actual 0.2.29 to 0.2.30 upgrade then showed that the old selected
control could leave the versioned Node process alive; the transaction rolled back
safely, and 0.2.31 adds the manager-owned stop fallback before retrying.
The four `v0.2.40` runtime assets, refreshed download snapshot, domestic Caddy
release, `codexwin` static edge and local Remote 0.2.40 installation are verified.
Manager 0.2.9 is unchanged and remains on `v0.2.31`. Local, domestic and
Cloudflare `/version.json` identify `assets/index-nEP_tXGA.js`; `/health` is
ready / desktop. Publication, Remote installation and edge deployment remain
separate states. The release tag points to
`d939828213e99483b3a27494065d6c0a3f722e0b`; main CI `43432391478`, Runtime
Packages `43432431776` and the manager plan `43432428144` passed.
The live installation, manager selection and both Windows tasks use the
workspace's `codex-remote-main` directory; old version-named directories and
private experimental residue were removed after runtime data migration was
verified.
Keep source publication, download distribution, installation and physical-device
acceptance as separate states. Never start another App Server.

The 2026-11-12 documentation-only closeout keeps Remote at 0.2.39 and updates
the README overviews to describe the completed-history cache, background prewarm
and bounded upward prefetch. It does not rebuild or redeploy the application.

On 2026-11-13, the previously paused Hangzhou domestic entry was activated after
ICP registration completed. Caddy terminates public HTTPS and proxies same-origin
API and WebSocket traffic to a loopback reverse-SSH port; the hidden Windows task
`CodexRemoteDomesticTunnel` restores that tunnel after process or task restarts.
The domestic static copy serves Remote 0.2.39 asset
`assets/index-CBVSN1lU.js`, while the existing Cloudflare `codexwin` entry remains
live. Seven Windows-side samples measured a 222 ms median TTFB through the
domestic entry and 1785 ms through Cloudflare, but this is not physical-device or
long-duration network acceptance. External static hosting remains a separate
deployment state: every future release must generate Brotli sidecars, copy its
`dist/client` directory to a new server release directory and atomically update
`current`. Caddy serves those sidecars with zstd/gzip fallback. On a synthetic
390x844, 1.6 Mbps, 150 ms RTT and 4x CPU profile, Brotli reduced critical
transfer from 108,214 to 86,575 bytes, FCP from 2.06 to 1.95 seconds and LCP from
2.55 to 2.42 seconds. These are emulation results, not physical-device acceptance.

Remote **0.2.40** adds explicit support for non-Cloudflare public deployment:
multiple validated public origins can be declared, the connection menu exposes
canonical and backup entries, untrusted browser origins return 403, and a Caddy
example plus Brotli precompression command keep domestic static delivery fast.
Remote **0.2.39** adds a bounded host cache for completed history pages,
low-priority background prewarm with foreground priority, up to three prepared
pages during upward intent and server-attached turn timings. Cache invalidation
covers native history rewrites and compaction; prewarm and coverage state share
the 16-thread and 48 MiB bounds, and a lost walking page prevents a false
complete marker.
Remote **0.2.38** projects completed folded turns by turn semantics so steering
messages remain visible without creating empty virtual rows for folded process
slices. History prepends splice timeline checkpoints and reuse the untouched
window while a section-identity rebase keeps cached global indices current;
failed-turn errors therefore remain visible after older pages arrive.
Remote **0.2.37** adapts streaming flushes to the reader's position, incrementally
reuses Markdown blocks and timeline-chain checkpoints, and settles virtual anchor
restoration only after gestures and momentum go idle. A review follow-up makes
directed touch override any lingering history-size compensation window. Active
streaming traces retain only the newest 200 entries per page.
Remote **0.2.36** closes the Windows terminal Job shutdown race: once the helper
has exited, cleanup no longer writes `STOP` into a destroyed stdin, and late
stream errors are absorbed instead of surfacing as an unhandled `EPIPE`.
Windows test files now run sequentially because PTY, PowerShell Job and updater
transactions contend for native process and pipe resources. Remote **0.2.34**
caps whole-turn retreat so a giant turn crossing the retained
window boundary is cut by item anchor instead of unloading its loaded section
in one commit. Settled turn anchors are remembered for the viewing session,
and later paging additionally requires travel toward the window end or a
recent explicit downward gesture. Remote **0.2.35** replaces the retained
window's full DOM rendering with section virtualization, raises the history
window to 5,000 entries and restores paging anchors through a virtual-index plus
real-DOM measurement path; eight viewport checks measured `0px` drift with at
most 18 mounted user rows. Remote **0.2.33** fixes repeated later-page
loads dragging a long-history window
back toward the latest items while the reader is moving upward. Later paging now
requires the reader to be near the retained window end without upward intent,
and a turn truncated by the newer window boundary falls back to native timing
until its final answer is loaded. Remote **0.2.32** retains the earlier fix where
a silent latest-page tail
read could commit into a different history window, causing mixed windows,
flicker and reading-position jumps. It keeps the mobile composer toolbar on one
row without shrinking its 36px or 44px controls. Active turns keep one primary
action and show an optimistic queued row until the native queue returns the same
`clientUserMessageId`; Guide uses `turn/steer`, and disabling queue switches that
turn to direct steering. The add and slash menus stay compact overlays on phones.
Manager **0.2.10** adds non-Cloudflare multi-origin monitoring and explicit
Windows SSH reverse-tunnel management while retaining the 0.2.9 versioned-Node
stop fallback. It recognizes `node-22.19.0-127.exe` and other managed versioned
Node names in status, repair, service control and update ownership checks. If an
older installation's stop script leaves the versioned process alive during an
upgrade, the manager uses a bundled windowless stop helper scoped to the selected
root before retrying the normal transactional install.

Runtime updates now require Ed25519 publisher signatures against bundled public
keys, including signed commit identity for source fallback. The private key stays
outside the repository; the `RELEASE_SIGNING_KEY` GitHub secret and formal
two-platform signing workflow have been validated. Follow [release-signing.md](release-signing.md) before a
formal runtime release. Manager 0.2.10 requires its own installer; changing Remote
does not patch an already installed manager. AU self-update and macOS application
signing/notarization remain paused.

Native PTYs are isolated in owned processes with bounded IPC and session counts.
Windows workers attach to a kill-on-close Job Object before the shell starts;
POSIX workers use an owned process group. A worker crash is visible and does not
terminate Remote or replay input. The historical native access violation still
has no established upstream root cause, but the new helper, descendant cleanup
and real PTY lifecycle tests pass. Platform output uses bounded rotating logs;
macOS controls use the same-PID background wrapper and retain ownership checks.
Local synthetic checks do not establish signed-in macOS service behavior.

The current implementation through `v0.2.44` adds complete cursor-following
model/project catalogs, explicit reasoning inherit/default semantics, ordered
settings acknowledgements, isolated Office conversion workers, bounded SSE
backpressure, a supervisor-owned dynamic tunnel metrics port, explicit client
view/action contracts and split Home/Thread screens. It also requires prebuilt
runtime packages to match the tested Node 22.19.x ABI. These changes are not a
claim that every platform has physical-device acceptance. The released batch
includes catalog completion, terminal isolation, live previews, automations,
subagent history, signed runtime updates, Windows manager repair, folded-turn
layout projection and checkpoint-spliced history prepends. Physical-device acceptance is tracked in
[physical-device-acceptance.md](physical-device-acceptance.md).

The following paragraphs retain historical 0.2.23 and earlier observations:
Remote 0.2.22 pairs with unchanged manager 0.2.3; manager installers remain
in v0.2.17. Tag v0.2.22 identifies functional source
`139affce9c29517a36188db22e4fd228c86c2636`, merged through PR #12.
The [live-preview acceptance](live-preview-acceptance.md) records this batch;
the [PR #10 review](pr-10-review.md) retains the preceding functional checks.
The [download procedure](update-downloads.md#维护分发服务) records the current
release and distribution verification. Release publication, download distribution
and host installation are separate states.

The authorized Windows upgrade on 2026-11-07 installed formal Remote
0.2.22 and its matching public frontend. Local/public checks identify
`assets/index-CMnycR24.js` and ready Desktop transport. Private data and old chunks
remain preserved; the manager stays 0.2.3. Consult the installation's own current
acceptance record for deployment evidence.

Live file previews are published and installed. Main CI `42335330164` and runtime
CI `42335449436` passed; four official attachments, both archive file manifests,
and four complete distribution downloads were verified. The first Windows runtime
attempt hit two existing five-second test timeouts; the unchanged source passed
on rerun. This does not resolve the historical native-worker crash.
Installed compiled preview routes passed synthetic write and atomic-save checks.
Physical-device and sustained real Office conversion acceptance remain separate.
The 0.2.22 evidence is retained here. Source validation alone does not
establish publication or installation; retain the operator's approval boundary
for subsequent batches.

Remote 0.2.23 / manager 0.2.4 used tag `v0.2.23`, functional commit
`348e457899172a91d1c6936b045082096794e74f`, main CI `42482630537`,
runtime CI `42482760659` and manager CI `42482760660`. Seven official assets
were verified and installed before the Codex++ launcher changed its debug port.
That fixed-port limitation motivated 0.2.24; the historical manifests, rollback
files and deployment receipts remain separate.

Remote now uses only Desktop's existing App Server. Bridge loss stays offline
and reconnects; it must never start a standalone server or replay uncertain
actions. The legacy orphan was removed after ownership checks, without editing
native sessions or locks. Writer conflicts stop automatic resume attempts;
actual sends and the old user-visible error after Retry remain live-acceptance
items. Terminal roots/cwd and preview path fixes are covered in the
[follow-up acceptance and physical-device checklist](review-followup-acceptance.md).
The macOS zsh byte/offset issue and logical-path assertion are fixed.
Windows runtime attempt 1 had a native PTY worker access violation; attempt 2
passed. Its intermittent root cause remains open. Physical iPhone and signed-in
macOS acceptance, manager self-update and signing retain their prior boundaries.

Use the [development contracts](development-contracts.md) before changing
code or tests. Current behavior belongs in the bilingual guides; dated
batch results, exact historical revisions and CI belong in the
[acceptance index](README.md#acceptance-and-reviews--验收与审查),
matching Git tags and Releases. Do not reuse old deployment observations
as the current installation state.

## Next Work

Refresh pending pull requests before starting the next batch. Treat contributions
as proposed changes: compare desktop and mobile behavior against the deployed
baseline and prior optimizations before integrating them. Use synthetic fixtures;
do not create real model turns or notifications just to verify layout.

Mobile composer controls intentionally use 36px sizing on small screens.
Preserve desktop sizing and corners; mobile adaptation must not become a global
style change. Main and side-chat controls must have matching mobile geometry.
Only a confirmed frontend update or successful backend update refreshes the page:
main-chat text drafts and bounded, ready attachment/skill context persist in
tab-scoped storage. Context expires after 24 hours, at 2 MiB per draft and 4 MiB
total; omitted or unfinished content gets a recovery warning. Logout/expired
authentication clears private context. Temporary side chats remain memory-only.

Outstanding acceptance:

- Physical iPhone Safari and Home Screen use on separate Wi-Fi and 5G:
  authentication, first task/chat loading, long-history upward paging without
  flashing, foreground recovery and actual notification display.
- Signed-in macOS Desktop integration, login persistence and tunnel operation.
- Actual native asynchronous answers and physical mobile keyboard behavior.
  Forms cover observed unanswered questions across loaded main-chat turns and
  temporary side chats. Questions beyond the bounded loaded window or an evicted
  memory index are not claimed complete.
- Some approval forms and a fresh active subagent lifecycle.
- Sustained connection stability under real network/proxy changes. Earlier
  intermittent public failures are not proven eliminated by short live probes.

Model/project catalogs are read to completion and incomplete snapshots are
rejected. A thread without an explicit effort still inherits native/global
configuration rather than being silently rewritten to the catalog default.
Remote PTYs run as the host user outside model permission profiles.

## Release and Recovery

1. Inspect branch, status, worktrees, pending PRs and the deployment's current
   acceptance record. Preserve unrelated edits and machine-specific settings.
2. Develop in the public source checkout. Compare reviewed changes against the
   running installation before copying; never reset a private deployment to an
   old Git base or publish its local data.
3. Increment the patch once per completed functional change batch unless explicitly
   directed otherwise. Neat closeout, handoff and documentation-only updates do
   not increment it. Align package, lockfile, visible version, local build and edge.
4. Run appropriate checks. Application changes require typecheck, tests and build.
   Documentation-only changes need link/privacy checks; they do not require a
   release build or service restart. Record which functional tests were not repeated.
5. Back up the affected installation files and build. Preserve configuration,
   authentication, notification keys/subscriptions and retained attachments.
6. Publish only the reviewed public files, verify remote revision and CI, and
   install matching built assets. Upload assets before switching the shell.
   Keep older chunks for existing clients. Publish a matching GitHub Release
   with version tag, exact source commit and Chinese titles, headings and changes;
   align release-notes.ts.
7. For configured static-edge installations, use the existing authenticated
   `cf` workflow in the [operations guide](guide.md#optional-static-edge-hosting).
   Private API, socket and health routes stay on
   the origin. Restarting the origin does not update edge assets. After
   official release attachments are complete, refresh and deploy the
   separate [download snapshot](update-downloads.md#维护分发服务)
   and verify its version, attachment hashes and route boundaries.
8. Restart Remote after every application update, including frontend updates.
   Verify that its old listener and process exited before starting it once.
   Leave Desktop running; restart the tunnel only when needed.
9. Verify local and canonical public health, Desktop transport, shell/worker/asset
   agreement and authenticated read-only history. Verify anonymous private reads
   are rejected. Do not print cookies or conversation contents.
10. Update the single current deployment record with exact evidence and limits.
    Installed PWAs require every Remote window to close before a waiting update
    activates; version-check the reopened application.

If deployment fails, restore only that batch's backed-up files and matching
assets, restart Remote and verify both origins again. Preserve runtime data and
do not roll back native conversation state. Check the actual active edge version
before claiming that rollback is complete.

## Evidence and Cleanup

Documentation-only closeouts do not increment the application version, rebuild,
restart services or publish another Release.

Ignored QA artifacts, deployment backups and review branches can contain unique
or private evidence. Inventory them before proposing cleanup, distinguish
reproducible builds from unique diagnostics, and retain old deployed chunks for
open clients. Complete the report before requesting explicit cleanup approval.
Never upload ignored runtime evidence or use screenshots containing real chats
in public documentation.
