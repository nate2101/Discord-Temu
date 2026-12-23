# Lyra

**Your server. Your rules. Every perk unlocked.**

Lyra is a self-hosted, Discord-style messenger that runs entirely on your own machine. Servers, channels, roles, threads, DMs, friends, custom emoji, HD screen share, 4 GB uploads, animated profiles, and every other premium-style feature are included for everyone — there is no subscription, no store, and no connection to Discord.

Built with Node.js and vanilla JavaScript. The web app has no npm dependencies, no build step, and no external services. Native Windows and Android clients live in `clients/`.

![Lyra](public/logo.svg)

## Quick start

1. Install **Node.js 22.5 or newer** (for the built-in `node:sqlite` module).
2. Double-click **`start-lyra.bat`**, or run:

   ```powershell
   cd C:\Users\Administrator\Desktop\Lyra
   npm start
   ```

3. Open **http://localhost:4322**.

On first launch Lyra creates `data/lyra.db` and seeds a demo workspace. The browser usually opens automatically from the batch launcher.

### Demo accounts

All demo accounts use the password **`lyra1234`**.

| Username | Role in the demo |
| --- | --- |
| `nova` | Owner of Aurora Labs, friends with most of the cast |
| `alex` | Owner of Night Shift, tinkerer |
| `mia` | Aurora Labs designer |
| `sam` | Night Shift moderator |
| `june` | Aurora Labs engineer |
| `kai` | Night Shift regular |

Open two browsers (or one normal and one private window) and sign in as different users to see realtime messages, typing indicators, presence, reactions, and voice signaling.

### A short tour

- **Aurora Labs** (`AURORA`) is the main demo server. `#general` holds the seeded “YAML trust issues” thread; `#engineering` holds “TURN server notes.” Open either channel and use the thread button in the header.
- **Night Shift** (`NIGHT`) is the second server, owned by `alex`. It runs the same feature set with a different cast and theme.
- Try the theme switch in **Settings → Appearance**, the role editor in **Server Settings → Roles**, and the voice stage in **Lounge** (use two windows to see the WebRTC mesh).
- Screenshots of the seeded workspace, mobile layout, and voice stage are in `evidence/screenshots/`.

## Public access

Lyra can be exposed through an HTTPS tunnel so people outside your LAN can sign in and chat through the Windows or Android client.

1. Install the **OpenSSH Client** optional feature if `ssh` is not already available. The bundled `tools/cloudflared.exe` handles the tunnel when present; OpenSSH is the fallback.
2. Double-click **`start-lyra-public.bat`**.
3. Wait for the public URL to appear. It is also written to `data/public-url.txt`.
4. Share that URL, paste it into the client setup screen, or rebuild the clients so it becomes their default.

The launcher starts the server with `LYRA_PUBLIC=1`, opens a Cloudflare quick tunnel through `tools/cloudflared.exe` (falling back to Serveo over SSH), reconnects the tunnel if it drops, and keeps running until you press Ctrl+C.

Public mode changes:

- The one-click demo login and the demo password hint are removed from the sign-in screen.
- Seeded demo accounts (`nova`, `alex`, `mia`, `sam`, `june`, `kai`, `lyra`) are blocked while their password is still `lyra1234`. Change their passwords on the host machine, or create real accounts for remote people.
- The server reports `"public": true` from `/api/health`.
- Demo accounts still work locally when you start Lyra with `start-lyra.bat`.

Quick-tunnel addresses (Cloudflare `trycloudflare.com` or Serveo) are **ephemeral**. If the tunnel or your computer restarts, the public URL changes; the data in `data/` does not. For a permanent address, use a domain with a named Cloudflare Tunnel, an ngrok reserved domain, or a VPS reverse proxy. Point the tunnel or proxy at `http://127.0.0.1:4322` and keep `LYRA_PUBLIC=1`. A reverse proxy must forward Server-Sent Events without buffering.

## Clients

### Windows

`dist/Lyra-Windows/Lyra.exe` is a native WinForms shell around the Edge WebView2 runtime. Share `dist/Lyra-Windows-x64.zip`; the current server address is in `default-server.txt` beside the exe.

Build it with the in-box .NET Framework compiler (the WebView2 SDK is already extracted in `clients/windows/webview2`):

```powershell
powershell -ExecutionPolicy Bypass -File clients\windows\build.ps1 -ServerUrl https://your-lyra-host
```

If `-ServerUrl` is omitted, the build reads `data/public-url.txt`.

Shortcuts: `Ctrl+Shift+U` change server, `F5` reload, `F11` fullscreen, `Ctrl +/-/0` zoom. Right-click inside Lyra also has **Change Lyra server**.

### Android

`dist/Lyra.apk` is a signed WebView client for Android 8.0+ (minSdk 26, targetSdk 34). It is a sideload build, not a Play Store release. Enable "Install unknown apps" for your browser or file manager, then open the APK.

Build it with JDK 21 and Android SDK build-tools 35 (both are under `tools/`):

```powershell
powershell -ExecutionPolicy Bypass -File clients\android\build.ps1 -ServerUrl https://your-lyra-host
```

The first screen asks for a server address. A three-finger tap anywhere, or **Settings → Advanced → Android app → Change**, reopens it later. Camera and microphone permissions are requested only when a call uses them.

The signing key is `clients/android/lyra.keystore` (alias `lyra`, password `lyraclient`). Keep it: Android only installs updates signed with the same key.

## Features

### Servers and channels
- Multiple servers with custom names, icons, banners, and descriptions.
- Categories, text channels, voice channels, announcement channels, and threads.
- Categories with per-category collapse state.
- Permanent invite codes, vanity invite codes, and server preview cards.
- Invite lookup with a server preview before joining, plus a member list grouped by hoisted roles.

### Roles and permissions
- Colored roles with hoisting, position ordering, and an admin permission.
- Owner, admin, moderator, and member role presets you can rename, recolor, and reorder.
- Role assignment from the member editor and per-channel slow mode.
- Server settings for overview, roles, emoji, invites, members, and deletion.

### Messaging
- Markdown, mentions, channel links, custom emoji, Unicode emoji, and spoilers.
- Replies, edits, deletions, pins, reactions, and quick reactions.
- Attachments with inline previews, upload progress, drag-and-drop, and 4 GB file support.
- Message grouping, date dividers, unread markers, jump-to-message, and message search.
- Typing indicators, drafts per channel, and keyboard-first composing.

### Threads
- Create a thread from any message or from the channel header.
- Side panel with parent message, reply composer, participant list, and unread tracking.
- Thread index per channel with reply counts and last activity.

### Friends and DMs
- Friend requests with accept, decline, cancel, and remove.
- Direct messages and group DMs with combined avatars.
- Presence (online, idle, do not disturb, invisible), custom status text and emoji.
- Profiles with banners, accent colors, bios, pronouns, and mutual server counts.

### Voice and video
- WebRTC peer-to-peer mesh audio with mute, deafen, and speaking detection.
- Push-to-talk, input sensitivity, input/output device selection, and mic testing.
- Camera preview and HD screen share (up to 1080p60, configurable).
- Voice dock in the sidebar and a full call stage inside voice channels.
- Server-side voice membership plus SSE/HTTP signaling; no media relay.

### Personalization
- Six themes: Midnight, Carbon, Daylight, Frost, Sakura, Ember.
- Accent color, compact/cozy density, font scale, member list visibility.
- Notification and sound preferences, and reduced motion support.
- PWA manifest, responsive layout, and mobile navigation.

### Everything premium is free
- 4 GB uploads for every account.
- HD screen share and high-bitrate stereo voice for every call.
- Custom emoji, profile banners, and all themes unlocked.
- No paywalls, no trials, no locked badges. The Perks panel is a feature list, not a checkout.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4322` | HTTP port |
| `HOST` | `0.0.0.0` | Bind address (LAN access enabled) |
| `LYRA_DATA_DIR` | `./data` | Database and upload directory |
| `LYRA_PUBLIC` | unset | `1` enables public mode: hides the demo login and blocks seeded demo passwords |
| `LYRA_ICE_SERVERS` | `[]` | JSON array of WebRTC ICE servers, including TURN credentials |

Example:

```powershell
$env:PORT = 5000
$env:LYRA_PUBLIC = '1'
npm start
```

### Data and backups

Everything lives in `data/`:

- `data/lyra.db` — SQLite database (users, servers, messages, settings, sessions).
- `data/uploads/` — uploaded files and seeded artwork/emoji.

Stop the server and copy the whole `data/` folder to back up. To reset to a clean demo workspace, stop the server, delete `data/`, and start again.

### LAN access and voice

Lyra prints the LAN URL at startup (for example `http://192.168.1.20:4322`). Chat works over plain HTTP on the LAN. Microphone, camera, and screen capture require a **secure context**, which browsers grant to `localhost` but not to plain-HTTP LAN addresses. The public HTTPS tunnel solves that for remote users. On the LAN, put Lyra behind an HTTPS reverse proxy (Caddy, nginx, Tailscale Serve, or similar) if voice is needed between machines. Screen sharing additionally requires a browser that supports `getDisplayMedia`.

Voice and video are a peer-to-peer WebRTC mesh; the server only carries signaling. Two peers behind symmetric NATs or in different countries may fail to connect without a TURN relay. Lyra ships with an empty ICE server list. Set `LYRA_ICE_SERVERS` to a JSON array to add one:

```powershell
$env:LYRA_ICE_SERVERS = '[{"urls":"turn:turn.example.com:3478","username":"lyra","credential":"secret"}]'
npm start
```

A coturn server, Metered, Twilio Network Traversal, or Cloudflare Calls all work. Without TURN, chat, uploads, and screen-share signaling still work over the tunnel; the media path is not guaranteed.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` | Quick switcher |
| `Ctrl+F` | Search messages |
| `Ctrl+Shift+M` | Mute / unmute in voice |
| `Ctrl+Shift+D` | Deafen / undeafen |
| `Space` (hold) | Push to talk, when enabled in Voice settings |
| `Enter` | Send message |
| `Shift+Enter` | New line |
| `Esc` | Close panel, picker, modal, or reply |

## Architecture

```
Lyra/
├─ server/
│  ├─ server.mjs     node:http API, static files, SSE, uploads, voice signaling
│  └─ db.mjs         node:sqlite schema, migrations, and demo seed
├─ public/
│  ├─ index.html     shell, icon sprite, script order
│  ├─ app.css        design system, themes, layout, responsive rules
│  ├─ core.js        state, API, markdown, routing, auth, SSE
│  ├─ views.js       rail, sidebar, home, members, settings, discovery
│  ├─ chat.js        messages, composer, threads, pins, emoji, lightbox
│  ├─ voice.js       WebRTC mesh, speaking detection, camera, screen share
│  ├─ app.js         delegated actions, shortcuts, mobile behavior, boot
│  ├─ logo.svg
│  └─ manifest.webmanifest
├─ clients/
│  ├─ windows/       C# WinForms + WebView2 client and build script
│  └─ android/       Native WebView client, manifest, resources, signing key
├─ scripts/
│  └─ public.mjs     public-mode launcher and tunnel supervisor
├─ tools/
│  ├─ cloudflared.exe  Cloudflare quick-tunnel client
│  ├─ jdk/             JDK 21 for Android builds
│  └─ android-sdk/     Android SDK for APK builds
├─ dist/
│  ├─ Lyra-Windows/  built Windows client and dependencies
│  ├─ Lyra-Windows-x64.zip
│  └─ Lyra.apk       signed Android client
├─ data/             SQLite database, uploads, logs, public URL
├─ evidence/
├─ start-lyra.bat
├─ start-lyra-public.bat
├─ package.json
└─ README.md
```

- **No dependencies.** `node:http`, `node:sqlite`, `node:crypto`, and browser APIs only.
- **No build step.** The frontend is classic scripts sharing one global scope, loaded in dependency order.
- **Realtime** uses Server-Sent Events for messages, typing, presence, guild/DM updates, and WebRTC signaling. Actions use JSON over HTTP.
- **Persistence** is SQLite in WAL mode with prepared statements throughout.
- **Auth** uses scrypt password hashes and 30-day HTTP-only session cookies.
- **Uploads** stream to disk with a 4 GB ceiling; inline serving is restricted to safe image, audio, and video types.

## Security notes

Lyra is built for a small, trusted community, not as a hardened multi-tenant platform. Public mode removes the known demo credentials and the tunnel provides TLS, but a few boundaries remain:

- Use the public tunnel or a TLS reverse proxy; never port-forward plain HTTP to the internet.
- Public mode blocks seeded demo accounts only while they use `lyra1234`. Change those passwords or delete the demo users before inviting people you do not trust.
- Login and registration are rate-limited per IP (40 attempts per 10 minutes). There is no CAPTCHA, email verification, or account recovery.
- Sessions are HTTP-only cookies with `SameSite=Lax`. There is no CSRF token layer, so do not embed Lyra in another site or expose it alongside untrusted origins.
- Uploads allow files up to 4 GB. Inline serving is restricted to safe image, audio, and video types, but treat uploaded content as untrusted.
- Voice and video travel directly between peers. Lyra signals the connection but does not record, relay, or store media. Add TURN if peers cannot connect.
- Back up `data/` and keep the Android signing key. Anyone with the server folder can read the database.

## Troubleshooting

**`node:sqlite` is not available** — use Node.js 22.5 or newer; `node --version` should report 22.5+.

**Port 4322 is already in use** — set `PORT` to another value, or stop the process holding the port.

**Microphone or camera is blocked** — grant permission in the browser's site settings. On non-localhost addresses, voice requires HTTPS as described above.

**The demo looks empty after experimenting** — stop the server, delete `data/`, and restart to reseed.

**Messages do not update live** — check the connection dot in the user bar. Lyra reconnects automatically; a refresh also re-establishes the event stream.

**The public URL stopped working** — quick tunnels get a new address after a tunnel or machine restart. Run `start-lyra-public.bat`, read the new URL from `data/public-url.txt`, and update the clients with `Ctrl+Shift+U` (Windows) or **Settings → Advanced → Android app → Change** (Android). For a permanent address, use a named tunnel with your own domain.

**The demo login button is missing** — that is public mode. The button is hidden and the seeded `lyra1234` passwords are rejected. Start locally with `start-lyra.bat` to use the demo accounts, or create a normal account through the public URL.

**Android says "App not installed"** — uninstall an older Lyra build signed with a different key, enable "Install unknown apps" for the file manager, and try again.

**Voice connects but there is no audio across networks** — the peers could not establish a direct WebRTC path. Configure `LYRA_ICE_SERVERS` with a TURN server as described above.

## License

Private project. Original code and design. Not affiliated with Discord.
