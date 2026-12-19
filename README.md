<div align="center">

# Codex Remote

**Your Codex Desktop workspace, in a browser.**

Continue chats, review changes and answer native questions from your phone or another computer.

[English](README.md) · [简体中文](README.zh-CN.md)

[![CI](https://github.com/CoralFlower325/Codex-remote/actions/workflows/ci.yml/badge.svg)](https://github.com/CoralFlower325/Codex-remote/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/CoralFlower325/Codex-remote?color=24292f)](https://github.com/CoralFlower325/Codex-remote/releases) ![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.19-43853d) [![MIT](https://img.shields.io/badge/license-MIT-0969da)](LICENSE)

[Downloads](#downloads) · [Quick start](#quick-start) · [User guide](docs/guide.md) · [Documentation](docs/README.md) · [Releases](https://github.com/CoralFlower325/Codex-remote/releases)

</div>

![Codex Remote desktop workspace with a conversation and its PR, output and source summary](docs/images/workspace.png)

<p align="center"><sub>Actual frontend with synthetic demo data. Desktop capture: 1440 × 900; phone: 390 × 844 CSS pixels.</sub></p>

## One Workspace, Across Screens

Remote connects to **Codex Desktop's own App Server**, so your browser and Desktop share chats and live activity. A responsive phone layout, resizable desktop panels and on-demand history keep the workspace usable on both screens.

| Continue the work | Inspect the result | Stay in control |
| --- | --- | --- |
| Shared chats, projects, native models, reasoning levels, speed and skills | Folded execution records, unified/split diffs and file/web previews | Per-chat permissions, supported approvals and native question forms |
| Main-chat queues, steering, temporary side chats and subagent viewers | Conversation outline and a summary panel for PRs, outputs and sources | Reconnection without replaying uncertain actions, opt-in Web Push and version checks |

**New chats follow Desktop by default.** Remote uses the model and reasoning effort
for the selected project, or the host's default working directory when no project
is selected. Open the composer's model settings to see the inherited values.
Overrides apply to the new chat you are starting; existing chats keep their own
settings. See [models, permissions, and state](docs/guide.md#models-permissions-and-state).

Replies render inline and display LaTeX formulas, with horizontal scrolling for
long equations. The formula renderer and fonts load only when needed.
The active file preview follows host file saves while preserving reading position;
PDF and Office updates retain page and zoom. Hidden previews stop watching.

<details>
<summary><strong>Phone workspace and change review</strong></summary>

<p align="center">
  <img src="docs/images/phone.png" alt="Phone workspace with a compact composer" width="240">
  <img src="docs/images/review.png" alt="Changed files with line numbers and a unified diff" width="300">
</p>

Mobile attachment and conversation-index controls use 24px sizing; model controls remain 36px. The composer keeps one primary action: stop while a running turn has an empty input, then send once text, files or skills are present. A separate Stop control remains above a nonempty draft. Active-turn sends appear immediately in the native queued/Guide strip above the composer, where they can be edited, steered or disabled. The conversation-history trigger sits immediately left of the primary action. Desktop attachment/index controls also use compact sizes. See the [layout guide](docs/guide.md#responsive-layout) for viewport rules and device acceptance limits.

</details>

Scrolling up prepares earlier messages without moving the conversation under your finger. Short transitions on chat, page and menu changes respect the system’s reduced motion setting.

## Downloads

| Component | Stable release | Use |
| --- | --- | --- |
| Remote | [Remote **0.3.7**](https://github.com/CoralFlower325/Codex-remote/releases/tag/v0.3.7) | Signed Windows x64 and macOS Apple Silicon runtime packages for updating an existing Remote installation |
| Desktop Manager (optional) | [Desktop manager **0.3.4**](https://github.com/CoralFlower325/Codex-remote/releases/tag/manager-v0.3.4) | Windows x64 installer and macOS Apple Silicon DMG and ZIP |

The manager checks each public origin separately. Enable automatic repair for the selected installation to recheck repeated failures and recover managed services while the manager is running. A single timeout does not trigger a restart. An explicit stop is respected.

For a first-time source installation, follow the steps below. For an existing installation,
see [downloads and updates](docs/update-downloads.md). The two components update
separately; updating Remote does not replace the installed manager.
Version 0.3.0 was withdrawn because it could break Desktop startup. Do not install it.

## Quick Start

Use **Windows 10/11 or macOS**, **Node.js 22.19+ with npm**, and an installed, signed-in Codex Desktop.

### 1. Enable Desktop Sync

Save your work and fully quit Codex Desktop once, then launch it with its debug endpoint bound to loopback.

<details open>
<summary><strong>Windows · PowerShell</strong></summary>

For a Windows Store installation:

```powershell
$package = Get-AppxPackage -Name "*Codex*" | Select-Object -First 1
& (Join-Path $package.InstallLocation "app\Codex.exe") --remote-debugging-port=9229 --remote-debugging-address=127.0.0.1
```

For another installation, pass the same arguments to its actual `Codex.exe`. Package paths can vary.

</details>

<details>
<summary><strong>macOS · Terminal</strong></summary>

```bash
open -a Codex --args --remote-debugging-port=9229 --remote-debugging-address=127.0.0.1
```

</details>

Keep port **9229 private**. The [setup guide](docs/guide.md#2-enable-desktop-synchronization) includes debug-target verification.

Ordinary Codex launches do not necessarily enable this endpoint. Launch with the
arguments above, or use an existing launcher configured to supply them.
On Windows and macOS, Remote also discovers the loopback debug port supplied to
the current installed Codex/ChatGPT process, so a wrapper that chooses another
port does not require matching it in `.env`.

### 2. Install And Run

```bash
git clone https://github.com/CoralFlower325/Codex-remote.git
cd Codex-remote
```

Run the setup command for your host, then start Remote:

| Windows | macOS |
| --- | --- |
| `npm run setup:windows` | `npm run setup:macos` |
| `npm start` | `npm start` |

Setup installs locked dependencies, builds the app and asks for an access password. Initial password setup is accepted only on the host.

Open **http://127.0.0.1:4545** and sign in. `/health` must report `codex: ready` and `transport: desktop`. Remote uses only Desktop's existing App Server. If its bridge is unavailable, Remote stays offline and reconnects; it never starts a separate App Server or replays failed sends.

### 3. Use It From Another Device

Publish the protected web origin through an **HTTPS tunnel or reverse proxy**. Besides the Windows Cloudflare helper, a direct Caddy-style HTTPS proxy can be used with multiple public origins; macOS tunnel setup has separate requirements.

[Public access setup](docs/guide.md#public-access) · [Windows start/stop](docs/guide.md#windows-start--stop) · [macOS start/stop](docs/guide.md#macos-start--stop)

After setup, the host's `Start Remote.cmd` / `Stop Remote.cmd` or `.command` files manage background operation. Windows needs no persistent console window. Stopping Remote leaves Codex Desktop open. Windows controls also manage the configured Tunnel task; macOS manages an independent tunnel separately.

The optional [Desktop Manager](docs/desktop-manager.md) starts, stops and diagnoses
an existing installation, manages passwords and devices, and reports update
progress. Standard installations prefer verified runtimes; customized installs
use isolated source builds. The manager can supervise an explicitly configured
Windows SSH reverse tunnel and reconnect in the background to an available Codex++
debug endpoint. A normally launched Codex only restarts when the user chooses
**Restart Codex and recover**.

## Built For Ongoing Sessions

Native Codex runtime errors remain visible in their turns, including available
HTTP status codes and Codex retry state. See [runtime errors](docs/native-runtime-errors.md).

- **Read long conversations.** Bounded host caching and low-priority prewarm make older history reusable without competing with foreground reads; up to three pages are prepared while moving upward, and execution bodies load only when expanded.
- **Add files and reopen tasks.** Use the composer **+** menu for images, PDF, Office, text or code files, folders and enabled plugins. Task URLs support refresh, sharing and browser history; see [file attachments and limits](docs/guide.md#file-attachments).
- **Edit after stopping.** Edit the original message of the latest stopped turn, then confirm resending with its attachments and skills. Conversation history is replaced; existing file changes remain.
- **Handle native questions.** Explicit answers work in main and temporary chats. Pending badges reflect observed questions; they are not a complete search of unread history.
- **Keep context close.** Preview unsent images above the input; images and skills stay with their draft when switching chats. Inspect files, PR attachments, outputs and sources beside the conversation. Summary coverage depends on the native resource metadata provided.
- **Review document outputs.** Preview Word, Excel and PowerPoint files as pages when LibreOffice is installed on the host; download the unchanged original from the same panel. See [formats and limits](docs/guide.md#file-and-web-previews).
- **Choose when to update.** An already current check leaves the page intact. Frontend updates show release notes before confirmation. Main-chat drafts retain text, ready document references, skills and bounded image data; unrecoverable attachments show a notice. Temporary chats remain in memory.
- **Update the connected host.** Settings can check and update the Windows x64 or Apple Silicon Remote backend, show its version and live progress, then refresh the matching web client. See [remote updates](docs/web-backend-update.md).
- **Keep native conversation context.** A skill can be sent on its own and remains visible in both clients. Steering keeps the work timer at the first response and preserves the native turn start.
- **Receive device notifications.** Opt into completed-task, question and approval Web Push. Payloads include titles and bounded reply/question previews; they may appear on a lock screen.
- **Automations.** Manage Desktop's native scheduled tasks from the sidebar, with shared definitions, schedules, projects and run links. Desktop owns persistence and execution; manually running an existing-chat heartbeat still requires Desktop.
- **Open a host terminal.** Remote-owned interactive shells run as the host user, separately from Desktop terminals and outside model permission profiles.

[Full user guide](docs/guide.md) · [Notifications](docs/guide.md#device-notifications) · [Updates and recovery](docs/manual-version-update.md) · [Summary panel](docs/native-summary-panel.md)

## Support And Boundaries

Platform coverage is listed below.

| Surface | Verification status |
| --- | --- |
| Windows | Signed-in Desktop live acceptance |
| macOS | Build, tests, shell syntax and LaunchAgent CI; signed-in integration, login persistence and legacy tunnel acceptance pending |
| Phone browsers | Responsive Chromium/Windows WebKit checks; physical iPhone Safari/Home Screen, keyboard and Wi-Fi/5G acceptance pending |
| Linux | CI build and tests; Desktop integration unvalidated |

The interface currently uses **Simplified Chinese**. Internal Desktop interfaces can change between releases. Some approval forms, real native question submission and physical OS notification display still need dedicated live acceptance.

Remote is for **one trusted operator controlling their own machine**. Use a strong password and HTTPS. Keep `.env`, `data/`, credentials, logs and debug ports private. Public app caches exclude conversations and APIs; the separate authenticated device snapshot has bounded retention. Review [Security](SECURITY.md) and the [complete limits](docs/guide.md#known-limits) before exposing a host.

## Documentation And Contributing

| Looking for | Start here |
| --- | --- |
| Installation, configuration and everyday controls | [User guide](docs/guide.md) / [中文指南](docs/guide.zh-CN.md) |
| Hosting, mobile networks and recovery | [Operations chapters](docs/guide.md#loading-and-mobile-networks) |
| Acceptance evidence and implementation notes | [Documentation index](docs/README.md) |
| Development and pull requests | [Contributing](CONTRIBUTING.md) |
| Current work and release procedure | [Maintainer handoff](docs/maintainer-handoff.md) |
| Version history | [GitHub Releases](https://github.com/CoralFlower325/Codex-remote/releases) |

Each validated functional batch publishes a versioned GitHub Release. Documentation-only changes keep the application version.

## Credits And License

[MIT](LICENSE). Based on [Bones-star588/codex-remote](https://github.com/Bones-star588/codex-remote), with workspace and review UI references from [Bones-star588/codex-webui](https://github.com/Bones-star588/codex-webui), copyright 2026 lezi-fun. Windows port and this distribution by [CoralFlower325](https://github.com/CoralFlower325).

Built with React, TypeScript, Vite, Express, WebSocket and Lucide. See [Third-party notices](THIRD_PARTY_NOTICES.md).

Community project, not affiliated with or endorsed by OpenAI. Codex and related branding belong to OpenAI; the software license grants no trademark rights.
