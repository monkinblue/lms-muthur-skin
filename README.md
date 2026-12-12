# MU-TH-UR 6000 Skin (`lms-muthur-skin`)

A standalone, drop-in **Lyrion Music Server (LMS 8.x / 9.x)** 3rd-party web skin plugin styled after a 1979 *Alien* MU-TH-UR 6000 CRT mainframe terminal.

![MU-TH-UR 6000 Skin Command Deck running live on Lyrion Music Server](docs/screenshot-command-deck.jpg)

Once installed on LMS, open **`http://<lms-host>:9000/muthur/`** from any desktop, tablet, or mobile browser on your LAN — or choose **MU-TH-UR 6000** in **LMS Server Settings → Interface → Web Interface** as your default skin without disrupting LMS's stock `Default`, `Classic`, or `Material` skins.

---

## Architecture

- **100% Standalone Browser SPA**: Built with React 19, TypeScript, Vite 6, and Tailwind CSS v4 — zero Electron dependencies and zero external CDN requests (all monospace fonts are bundled offline).
- **Same-Origin LMS JSON-RPC**: Communicates exclusively with `/jsonrpc.js` (`credentials: 'same-origin'`) and loads album artwork via relative paths (`/music/...`, `/imageproxy/...`), so HTTP Basic Auth, reverse proxies, and LAN devices work without CORS issues.
- **LMS 3rd-Party Plugin Shell (`plugin/MuthurSkin/`)**:
  - `install.xml` — Standard LMS plugin manifest (`Plugins::MuthurSkin::Plugin`, `SlimServer` `8.0.0`–`*`).
  - `Plugin.pm` — Lightweight `Slim::Plugin::Base` plugin registering artwork precache specs, query-preserving `/muthur` → `/muthur/` redirects, and binary-safe static asset fallbacks.
  - `strings.txt` — Tab-separated LMS localization tokens (`PLUGIN_MUTHURSKIN`, `PLUGIN_MUTHURSKIN_DESC`, and `MUTHUR_SKIN` for the LMS skin dropdown).
  - `custom-types.conf` — Registers modern MIME types (`.woff2`, `.woff`, `.ttf`, `.svg`, `.json`, `.webmanifest`) auto-loaded by `Slim::Music::Info`.
  - `HTML/muthur/skinconfig.yml` — Inherits `Classic` for LMS Server Settings pages if **MU-TH-UR 6000** is selected as the default LMS skin.

---

## Development Mode (Against Local LMS)

```powershell
cd lms-muthur-skin

# Install dependencies
npm.cmd install

# Start Vite dev server on http://localhost:5174
# Proxies /jsonrpc.js, /music, /imageproxy, /html, /plugins, /status to LMS
npm.cmd run dev
```

To point the Vite dev proxy at a remote or non-default LMS server:

```powershell
$env:LMS_URL = "http://192.168.1.50:9000"
npm.cmd run dev
```

### Offline Simulation / Demo Mode

If LMS is not running locally, open `http://localhost:5174/?demo=1` (or click **Enter Simulation Mode** on the disconnect banner) to preview the full interface with simulated Nostromo rooms, tracks, queues, and CLI console responses. Live same-origin `/jsonrpc.js` is always the default.

---

## Building, Testing & Packaging

```powershell
# TypeScript type-check
npm.cmd run typecheck

# Unit tests (Vitest)
npm.cmd test

# Production SPA build -> dist/
npm.cmd run build

# Package LMS plugin ZIP + repo.xml with SHA-1 -> dist-plugin/
npm.cmd run package:plugin
```

### Custom Release URL for `repo.xml`

`scripts/package-plugin.mjs` is a zero-dependency Node ESM script that writes a deterministic, POSIX-path PKZIP archive verified against LMS's `Archive::Zip` extractor and computes its SHA-1 checksum:

```powershell
node scripts/package-plugin.mjs --base-url "https://github.com/<owner>/<repo>/releases/download/v1.0.0"
```

Generated artifacts in `dist-plugin/`:

| Artifact | Description |
| --- | --- |
| `dist-plugin/MuthurSkin/` | Staged unpacked plugin directory ready to drop into an LMS `Plugins/` folder |
| `dist-plugin/MuthurSkin-<version>.zip` | Deterministic ZIP archive rooted at `MuthurSkin/` with POSIX `/` paths |
| `dist-plugin/repo.xml` | LMS Additional Repositories manifest containing the download `<url>` and `<sha>` (SHA-1) |

---

## Local Windows LMS Installation

Run the included Windows PowerShell 5.1 helper script from `lms-muthur-skin/`:

```powershell
# Build, package, and install into auto-detected local LMS Plugins folder
.\scripts\install-local-lms.ps1

# Install from an already-built dist-plugin/MuthurSkin/ and restart the squeezesvc Windows service (elevated shell)
.\scripts\install-local-lms.ps1 -SkipBuild -RestartService

# Install into a custom LMS Plugins directory
.\scripts\install-local-lms.ps1 -PluginsDir "C:\ProgramData\Lyrion\Cache\InstalledPlugins\Plugins"
```

Auto-detected Windows LMS third-party plugin directories:

- **Lyrion Music Server 9.x**: `C:\ProgramData\Lyrion\Cache\InstalledPlugins\Plugins\MuthurSkin`
- **Logitech Media Server 8.x**: `C:\ProgramData\Squeezebox\Cache\InstalledPlugins\Plugins\MuthurSkin`

After restarting LMS, open **`http://localhost:9000/muthur/`** in your browser.

### Manual Installation (Linux / Raspberry Pi / macOS)

Extract `MuthurSkin-<version>.zip` into your LMS `InstalledPlugins/Plugins/` directory (so `install.xml` lives at `.../Plugins/MuthurSkin/install.xml`) and restart LMS:

- **Debian / Ubuntu / Raspberry Pi (LMS 9.x)**: `/var/lib/squeezeboxserver/cache/InstalledPlugins/Plugins/` (or `/var/lib/lyrion/cache/InstalledPlugins/Plugins/`)
- **macOS**: `~/Library/Caches/Squeezebox/InstalledPlugins/Plugins/` (or `~/Library/Caches/Lyrion/InstalledPlugins/Plugins/`)

---

## Installing via LMS Additional Repositories (`repo.xml`)

1. In Lyrion Music Server, open **Server Settings → Manage Plugins** (LMS 9.x) or **Settings → Plugins** (LMS 8.x).
2. Scroll to **Additional Repositories**, paste the raw repository URL below, and click **Apply**:
   ```text
   https://raw.githubusercontent.com/monkinblue/lms-muthur-skin/main/repo.xml
   ```
3. Enable **MU-TH-UR 6000 Skin** in the plugin list, click **Apply**, and restart LMS when prompted.
4. Visit **`http://<lms-host>:9000/muthur/`**.

To cut a new release yourself:
```powershell
npm.cmd run build
node scripts/package-plugin.mjs --base-url "https://github.com/monkinblue/lms-muthur-skin/releases/download/v1.0.0"
Copy-Item dist-plugin/repo.xml repo.xml -Force
```
