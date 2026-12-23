# Discord desktop — REA evidence

Date: 2026-11-03
Scope: the installed Discord Desktop client on this machine, examined with REA as a reference for what a chat client ships. Lyra is an original implementation and shares no code, assets, fonts, or branding with Discord.

## Artifacts examined

| Artifact | SHA-256 | Evidence ID | Finding |
| --- | --- | --- | --- |
| `app.asar` | `0025c02c7241045a12464309604ec4d5b8ec7ed2ce43cce05d5dacb8f253f672` | `ev_6d2afadce4fa5a5891ad28ad116c27ffc0692456358274f46a2b2db93a5bbe4a` | Electron shell only. Contains the bootstrap, window lifecycle, updater glue, and native module loading. No application UI, no feature strings. |
| `core.asar` | `922c22e53eceb3a62fdfa51240ebbbb55e8e75cbc03ca6b711f6193448fa48e` | `ev_bbc19228e437451a18bc4b17270bfea41f84c0b97d4e5c9f2abe0e7db6a93483` | Bootstrap shell with 501 modules. Module loader, asset manifest, crash handling, and renderer bootstrap. No channel, guild, Nitro, or storefront implementation. |

The two summaries are also stored at:

- `C:\Users\Administrator\Desktop\discord-rea-summary.json`
- `C:\Users\Administrator\Desktop\discord-core-summary.json`

## What this means for a client-side "Nitro unlock"

Discord's premium features are not computed in the desktop client. Entitlements, upload ceilings, streaming quality, emoji availability, and profile customization are issued by Discord's servers and enforced server-side. The installed Electron bundles contain no local entitlement decision to patch. A patched client can alter what the UI displays, but it cannot make Discord's servers accept a 4 GB upload or grant an account a subscription it does not hold.

That is the reason Lyra exists as a separate product rather than a modified Discord install: every perk is implemented in Lyra's own server and UI, so all of them can be free and on by default without deceiving a remote service.

## What was used as reference

Only the observable shape of a modern desktop messenger: the multi-column shell, guild rail, channel sidebar, message groups, member list, composer, thread panel, and voice overlay. Lyra's visual design, copy, icon set, theme system, schema, API, and feature implementation are original.

No Discord assets, fonts, sounds, icons, copy, or source code were copied into Lyra. The shipped `app.asar` and `core.asar` were read-only reference material; nothing was patched or redistributed.
