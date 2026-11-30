# Desktop Manager Acceptance

The manager 0.3.2 evidence below was recorded against Remote 0.3.1 on
2026-11-26. Remote 0.3.2 left the manager version and source unchanged; see the
[Remote 0.3.2 publication record](remote-0.3.2-release-acceptance.md) for that
release's scope and artifacts. Signed-in macOS GUI and LaunchAgent acceptance
remain separate. Self-update work remains paused as
[0.2.0AU](manager-self-update-checkpoints.md). Historical records below retain
their original scope and counts.

## Manager 0.3.2 Fast Recovery

Manager 0.3.2 returns local health before public-origin probes complete. Public
entries refresh independently in the background; explicit refresh and diagnosis
remain fresh reads. Repeated read-only Remote and SSH status observations share a
four-second cache only, while mutations still perform fresh ownership checks.
On the live Windows installation, the first uncached local observation took
3.2 seconds and the next observations took 6–9 ms. The manager source suite and
Electron smoke checks cover the split status, background public update, explicit
Codex recovery confirmation and Codex++ no-restart path.

The explicit Desktop recovery validates a top-level executable beneath a trusted
Codex installation root, closes only that process, and relaunches it with loopback
debugging arguments. A process that already has any debug port is never restarted.
There is no automatic termination of a normally launched Codex. A live restart of
the currently running acceptance thread was intentionally not performed. The
Windows x64 0.3.2 package (121,804,843 bytes) passed the packaged Electron smoke
suite and was installed into the current user's Programs directory. The installed
executable reports file/product version 0.3.2, and the user-level login entry was
repointed to that installation. The next actual user-triggered restart remains
separate evidence.

## Manager 0.3.1 Safety Alignment

Manager 0.3.1 returns to the accepted Desktop health diagnostics and installer
behavior after the withdrawn 0.3.0 global CLI adapter. It never writes
`CODEX_CLI_PATH`, user `PATH` or Codex Desktop launch configuration. The Windows
package was installed over 0.3.0 and passed automatic discovery, health,
diagnostic recovery, tray, viewport, update, authentication and error-state
smoke checks. The matching Apple Silicon DMG/ZIP are produced by the 0.3.1 CI
release workflow.

## Manager 0.2.10 Non-Cloudflare And SSH Tunnel

The manager reads `PUBLIC_ORIGIN` and `PUBLIC_ORIGINS`, probes every `/health`
route independently, and distinguishes an HTTP 502 static-shell/API split from
DNS, timeout and unexpected-origin failures. A Windows SSH tunnel is adopted or
created only with explicit `SSH_TUNNEL_MANAGED=1` and matching host/user/key/port
configuration. Repair validates the existing task before replacing it, stores
only the private-key path, and runs a hidden supervisor that restarts SSH after
any exit. Start, Stop, Restart, repair and update paths include the managed tunnel.
Unit and Electron smoke checks cover parsing, rejected settings, multiple entries,
the 502 diagnosis, repair confirmation and log redaction. Live deployment and the
controlled SSH-process restart drill are recorded in the 0.2.41 acceptance.

## Manager 0.2.9 Upgrade Stop Fallback

An actual 0.2.29 to 0.2.30 upgrade showed that the old installation's stop script
could see the versioned Node child as stopped while its listener and process
remained live. The transaction rolled back safely, but retrying required
replacing that old control first. Manager 0.2.9 adds a bundled, windowless
Windows stop helper used only when the selected installation's stop path does not
reach a stopped state. It validates task ownership, disables and stops the
selected Remote/Tunnel tasks, terminates only matching versioned Node,
cloudflared, watcher and hidden-wrapper processes under the selected root, and
then reuses the normal transaction and start verification.
Manager 0.2.9 was installed in `C:\Program Files\Codex Remote Manager`; the
packaged stop helper is present under `app.asar.unpacked`. Its UI subsequently
installed Remote 0.2.31 through the signed prebuilt runtime, displayed
**更新完成** and reported `Remote v0.2.31` with local service, Desktop, tunnel
and public entry healthy.

## Manager 0.2.8 Versioned Node Ownership

Windows status, repair, service control and web-update ownership checks now
accept managed executable names such as `node-22.19.0-127.exe` instead of only
`node.exe`. The live 0.2.29 installation reported `running=true` and
`conflict=false` with the patched read-only probe, removing the false
“port occupied” result while the backend and managed tunnel continued running.
Windows status first accepts a selected script's running/conflict result, then
cross-checks the manager's bundled read-only probe only when that script reports
stopped. This preserves synthetic/external ownership while preventing stale
versioned-Node detection from overriding a healthy service.
Manager smoke and controller tests cover both paths. The installed 0.2.8 UI was
rechecked live and displayed **运行正常** with Desktop, tunnel and public entry
available.

## Manager 0.2.7 Update Lock Retry

Update-lock process identity reads now retry a transient Windows process-query
failure before treating the lock as unresolved. This keeps uncertain process
metadata from becoming a false update-occupancy failure.

## Manager 0.2.6 Windows Task Runtime

Windows scheduled tasks now resolve and stage the tested Node 22.19.x runtime
under `ProgramData`, then launch the background wrapper directly. Old task
actions are migrated through manager Start/Stop or repair; normal operation stays
windowless. The 0.2.28 Windows release was installed over manager 0.2.5, retained
its settings, selected the current Remote root and reported 0.2.6 after install.
See the [0.2.28 release acceptance](remote-0.2.28-release-acceptance.md).

## Manager 0.2.5 Password IPC

Manager 0.2.5 aligned local password IPC validation with the server's 12–256
character rule. It remains the preceding package baseline.

## Manager 0.2.3 Existing macOS Tunnel Repair

Adds repair controls beside external macOS tunnels and abnormal/unknown public
entries. Unit coverage includes official/Homebrew default jobs, selected-service
restart, unloaded bootstrap, changed definitions, duplicate labels, loaded-path
conflicts, native administrator authorization/cancellation and exited jobs.
Session checks cover cancellation, multiple-service selection, missing-service
instructions and failed public probes without claiming recovery.

`scripts/check-macos-tunnel.mjs` exercises a uniquely named temporary launchd
job on macOS, with real plist conversion, bootstrap and restart, then removes
only that job. The source and packaged Electron harness checks repair controls
at 400/480 widths. Local Windows validation passes 839 tests in 101 files,
typecheck, both builds and source Electron smoke. CI results are authoritative for macOS; these checks do not
establish recovery of the user's actual public domain, interactive administrator
authorization or signed-in Mac integration. External configuration and ordinary
Remote Start/Stop behavior remain unchanged.

Exact functional source `02d1a8c3e37251938f4f46ef311614aaff2468bd` is tagged
`v0.2.17`. Three-platform CI `41399876731`, runtime-package installation/recovery
`41400151332` and both source/packaged manager jobs `41400151329` all pass.
The macOS jobs pass the isolated native launchd check. All seven formal assets
match their public sizes and SHA-256 digests, and both runtime manifests match
the tagged commit. Five archives/installers were fully downloaded through the
project distribution using the existing system proxy; manifest downloads used
GitHub. A direct TLS attempt timed out, so this is not TUN-off acceptance.
The released Windows manager was installed over 0.2.2 with its settings/root
preserved; version 0.2.3, healthy state, current-version check, minimize/close
to tray and unchanged Remote/Desktop processes passed.

## Manager 0.2.2 Confirmation And Update Repairs

Windows source and packaged Electron smoke checks pass. The version page retains
the full summary; clicking update opens a native confirmation with only the target
version and a short interruption/data-preservation note. Cancelling performs no
installation. Existing discovery, security administration, progress and tray
checks remain in the smoke harness.

The bundled updater no longer classifies files already equal to the target as
custom build inputs. Input hashes still block edits made after preparation.
Explicit proxy failures on release GET/HEAD can try direct access once within
the same deadline. This does not establish TUN-off acceptance or remove genuine
custom-source conflicts. Use the exact tag's CI for macOS and final package
evidence; physical signed-in Mac acceptance remains separate.
See [the batch record](update-preview-activity-acceptance.md).

## Manager 0.2.1 Download Repairs

Local validation passes typecheck, builds and source Electron smoke acceptance
on Windows; the final batch's CI supplies the latest test totals.
The changes cover project-distribution
and official-source fallback, bounded downloads with unchanged checksums,
macOS metadata classification, retained `.env.example` files and updater
diagnostics. These source checks are separate from final packaged CI results.

Install manager 0.2.1 manually over 0.2.0 using the
[project download or official fallback](update-downloads.md), reopen it and select
the same Remote directory before retrying. Updating the host alone does not patch
the older manager's bundled updater. This batch does not resume AU self-update.

The 2026-11-01 public probe confirmed GitHub unauthenticated
API HTTP 403 / RateLimitRemaining=0 at the Cloudflare egress. The token-free public
metadata snapshot fallback is refreshed with
`node scripts/refresh-distribution-release.mjs`, then prepared and deployed only
after official assets and digests are complete. See
[the maintenance sequence](update-downloads.md#维护分发服务).
Worker deployment `aabf3799` subsequently returned HTTP 200 / `v0.2.9` with
source `release-snapshot` and the upstream-403 diagnostic, checked with an Agent
without an explicitly configured proxy. The verified snapshot is the previous
0.2.9 release; 0.2.10 needs a fresh snapshot and deployment after all release
assets are published. This establishes that public fallback observation, not
the user's actual Mac network. Signed-in Mac integration,
Gatekeeper behavior and signing/notarization remain unverified; packages remain
unsigned. The earlier cross-platform records below do not extend this batch's
Windows source smoke evidence to a new Mac release.

## Diagnostics And Device Administration

Local validation passes 537 tests across 75 files, typecheck, web and manager
builds. Synthetic Electron acceptance at 400/480/780 widths covers the simpler
layout, uncertainty-aware public diagnostics, external-tunnel repair refusal,
redacted log viewing, native cancellation, per-device revocation and password
changes. Secrets are absent from manager state and plaintext output.
Authentication tests cover legacy admission, logout revocation, corrupted storage,
cross-process revocation and immediate/idle live-connection checks.
Existing update/recovery, isolation and tray checks remain in the smoke harness.
Final packaged CI and installed Windows evidence are tracked against the exact
tagged source. Real user passwords and devices are never changed for acceptance.
Physical Mac integration remains pending.

## Prebuilt Runtimes And Interrupted Updates

The updater checks the release-provided manifest/archive pair and GitHub digests,
validates every archive path and file checksum, and runs a production-dependency
plus native-terminal probe before live changes. Source modifications select the
existing isolated build path. Release CI packs Windows x64 and Apple Silicon
runtimes from production dependencies, unpacks them and exercises a real
old-source upgrade, stopped-state preservation and an injected verification
failure with old-dependency restoration. Local Windows production-package
acceptance passed; use the final tagged CI jobs for cross-platform results.

Local validation passes 524 tests across 73 files. Source Electron acceptance
also checks native network requests, mutation blocking for a damaged journal and
the recovery retry control. Runtime pruning retains the reviewed lockfile while
removing development dependencies, including under CI's npm 10.

Child-process tests forcibly terminate installation before dependency moves,
after a move, before/after atomic source replacement and during verification.
They also terminate recovery itself and successfully retry it. Separate cases
preserve stopped state and later manual edits, reject damaged recovery evidence,
finalize committed transactions without rollback and resolve path aliases to
one canonical installation identity. These simulate abrupt process termination;
they do not claim physical power-loss testing.

## Update Progress And Recovery

The following 0.1.13 record retains its original scope and test counts.

Local validation passes 499 tests across 71 files, typecheck, web/manager builds
and source Electron checks at 400, 480 and 780 widths. Synthetic progress checks
verify the numeric progress element stays visible in the minimum window and
service controls remain disabled while updating. Statuses and error explanations
are Chinese; bounded raw npm/test output retains its original language.

An isolated real v0.1.12-to-v0.1.13 update fetched exact local Git source and used
real npm dependency installation, typecheck, tests and builds. An injected initial
ECONNRESET was retried. Staging completed an actual offline reinstall before the
install callback; final dependency installation succeeded offline with deliberately
unusable proxy settings. The original dependency directory remained in the backup,
private fixture files were unchanged and the stopped fixture stayed stopped.
Temporary cache/staging cleanup completed and progress reached 100 only at success.
This proves the local transaction boundary, not the user's macOS network.

Unit checks cover bounded/redacted output, percentages that remain stable during
logs, distinct recovery progress, one transient preparation retry, no retry for
validation failures, partial-stop recovery, failed recovery and restoration of old
dependencies without a second npm command. Final release packaging additionally
requires source and packaged Electron checks on Windows and Apple Silicon macOS.
Use the exact tagged workflow results and private deployment receipt for final
packaged/installed acceptance; signed-in Mac integration remains separate.

## Historical Baseline

The following 0.1.10 record retains its original scope; its counts are historical.

## Verified On Windows

- TypeScript checks, production web build and manager build pass.
- All 479 tests across 68 files pass, including changed-file conflicts, binary
  comparisons, symlink boundaries, preserved local build inputs, backups,
  rollback and explicitly stopped installations.
- A real Electron window passes 480x690, 400x550 and 780x800 layout checks.
  Healthy, stopped, degraded, conflict, busy and update states were inspected.
- The sandbox and context isolation are enabled; renderer Node integration is off.
  Minimize and close hide to the tray without destroying the window.
- A live already-current release check preserves the window. The cross-platform
  smoke check separately uses synthetic release metadata and verifies no reload.
- The packaged Windows application reads the selected installation and the
  bundled legacy status probe. Its real Stop/Start controls were exercised during
  the local 0.1.9 to 0.1.10 deployment. The old backend exited before replacement,
  the new backend reached ready Desktop transport, and Desktop kept its process.
  Quitting the manager left Remote running.
- The updater fetched the official 0.1.9/0.1.10 tags and completed real dependency
  installation, checks, tests, build and file installation in an isolated stopped
  fixture. A local source addition was compiled into the new backend, synthetic
  runtime data was preserved and the fixture remained stopped.
- The Windows x64 NSIS installer builds successfully. Packages are unsigned.

The live deployment used the maintainer's scoped copy procedure, preserving the
installation's customized package files. This is separate from the manager's
automated updater: that updater's transaction and failure paths are covered with
isolated fixtures, and overlapping private edits deliberately block installation.

## macOS And Release Gates

Only Apple Silicon (arm64) DMG and ZIP packages are produced. The packaging
workflow requires an arm64 runner and the same unit tests and manager build.
It opens a real Electron window against synthetic health data, checks three
window sizes, sandboxing, current-version behavior, minimize/close residency and
Dock hiding/restoration. Ordinary CI checks shell syntax and isolated LaunchAgent
start/stop ownership and structured status, including the legacy read-only probe.
See the repository's **Desktop Manager** and **CI** workflow results for the exact
source commit.

Synthetic runner checks do not establish signed-in macOS Desktop integration,
Gatekeeper behavior on a downloaded package, login-item persistence or independent
tunnel operation. Signing, notarization and physical Mac acceptance remain open.
No real model turn, answer or notification was submitted for these checks.

## Update Boundaries

Updates target the selected Remote host directory, require native confirmation,
validate a prebuilt runtime or build before service shutdown, preserve runtime
data and retain backups. Already
current checks do not restart the service. A running installation is verified
after an update; a stopped installation stays stopped. The manager executable
and independent edge/CDN assets update separately.
