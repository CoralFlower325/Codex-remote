# Workspace continuity checks

The comparison baseline was the Windows host's **installed 0.3.2 web bundle**, not another local build with the same version. All chat data, network responses and write targets used by the browser fixtures are synthetic.

| Scenario | How to check | What must hold |
| --- | --- | --- |
| Page older history while replies arrive | `node scripts/check-audit-ui.mjs` | Same visible message and offset, bounded DOM, working return to latest |
| Compose, change chat and recover | `node scripts/check-composer-layout.mjs` | Keep the draft on ordinary disconnect or failed send; do not submit twice; forget private drafts after sign-out or expiry |
| Change project during a settings read | Small-phone case in the composer suite | No previous-project permission on create; plan and first turn agree on explicit choices |
| Keyboard and touch outline | `node --import tsx scripts/check-thread-navigation.mjs` | Home/End, arrow keys, preserved focus, and access to the selected mark; no mounted rows in a closed mobile directory |
| Recover latest after reviewing older history | `node scripts/check-device-chat-window.mjs` | A paged or stale window cannot overwrite the latest authoritative IndexedDB snapshot |
| Host update and rollback | `npm run check:windows-worker` and updater tests | Preserve private data, check ownership, stage signed dependencies before shutdown, and verify the running build before reporting success |

The installed baseline and candidate each passed the same eight Chromium viewports. Each paged through 25 older history windows. The maximum measured change in the reading anchor, including when a new reply arrived, was zero CSS pixels on both builds. Desktop and 320px fixtures also exercised Chinese composition: both forms of confirmation Enter left the draft unsent, and a read-only reconciliation preserved the focused editor and its backward selection. These tests do not send a real message.

On this Windows host, the 5,000-record synthetic outline benchmark changed only the final reply, with five warm-up iterations and 40 samples. The observed P95 fell from 10.72 ms to 0.189 ms. This measures JavaScript projection, not end-to-end interaction latency. With 1,000 turns Chromium mounted 55 desktop markers and zero desktop markers in the touch viewport. The open mobile list still exposes every turn.

The attachment quota check still counts real files on disk before admitting an upload. On this host, scanning 384 synthetic attachment folders took a median 645 ms on 0.3.2 and 163 ms with four concurrent directory reads (13 paired measurements after warm-up). This measures quota scanning, not network upload time. Expiry cleanup and admission remain serialized; malformed and unexpected files still count toward the quota.

The signed updater still uses the existing transactional installation layout. A full two-slot installation and per-device capability roles would change recovery or access for existing users. Before switching either, first rehearse power loss and rollback with a populated installation on both platforms, or verify that existing devices keep their permitted operations and that local recovery remains available. The current release does not enable either change.

Chromium viewport checks do not establish physical iPhone keyboard or VoiceOver behavior, real mobile handoff, signed-in macOS Desktop behavior, or live model execution. A native write with an unknown result must never be replayed as a test.
