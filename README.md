<div align="center">

<!-- Color-matched to the INFI-DOWNLOADER UI palette: Violet #7c5cff · Orchid #b45cff · Cyan #22d3ee · Emerald #3ddc97 · Rose #ff6b8a -->

<h1>∞ INFI-DOWNLOADER</h1>

<p>
  <strong>A self-hosted YouTube video &amp; audio downloader with a sleek, app-like interface.</strong><br>
  Paste a link, pick a format, and save straight to your device — <em>no accounts, no ads, no redirects.</em>
</p>

<p>
  <img src="https://img.shields.io/badge/version-1.0.0-7c5cff?style=for-the-badge" alt="Version 1.0.0">
  <img src="https://img.shields.io/badge/Python-3.10%2B-22d3ee?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.10+">
  <img src="https://img.shields.io/badge/Flask-3.x-b45cff?style=for-the-badge&logo=flask&logoColor=white" alt="Flask 3.x">
  <img src="https://img.shields.io/badge/yt--dlp-powered-ff6b8a?style=for-the-badge&logo=youtube&logoColor=white" alt="Powered by yt-dlp">
  <img src="https://img.shields.io/badge/ffmpeg-mux%20%26%20audio-3ddc97?style=for-the-badge&logo=ffmpeg&logoColor=white" alt="ffmpeg">
  <img src="https://img.shields.io/badge/Docker-ready-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Ready">
</p>

<p>
  <a href="#-highlights">Highlights</a> •
  <a href="#-quick-start">Quick Start</a> •
  <a href="#-docker">Docker</a> •
  <a href="#-usage">Usage</a> •
  <a href="#-how-it-works">Architecture</a> •
  <a href="#-configuration">Configuration</a> •
  <a href="#-api-reference">API</a> •
  <a href="#-troubleshooting">Troubleshooting</a>
</p>

</div>

---

## ✨ Highlights

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎬 High-Resolution Video</h3>
      <ul>
        <li>Fetch video up to <strong>4K / 8K</strong> (<code>144p</code> – <code>4320p</code>) when available.</li>
        <li>Automatically merged with <code>ffmpeg</code> into clean <strong>MP4</strong> (or <strong>MKV</strong> when codecs require it).</li>
        <li>Selectable resolution chips displaying <strong>estimated file sizes</strong> before downloading.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🎵 Crisp Audio Extraction</h3>
      <ul>
        <li>Extract audio as <strong>MP3</strong> (<code>192 kbps</code>) or untouched original <strong>M4A</strong>.</li>
        <li>Embeds metadata automatically during post-processing.</li>
        <li>Remembers your preferred mode, resolution, and audio format locally.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>⚡ Live Queue &amp; Direct Transfer</h3>
      <ul>
        <li>Separate <strong>In progress</strong> and <strong>History</strong> groups with live progress, speed, ETA, and phase labels.</li>
        <li>Streams straight to your browser with <strong>HTTP Range</strong> support and proper filenames.</li>
        <li>Deletes temporary staging files <strong>immediately</strong> after transfer completes.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🎨 Polished, Private &amp; Offline-Ready</h3>
      <ul>
        <li><strong>Dark &amp; Light themes</strong> with bundled <code>Inter</code> and <code>Sora</code> fonts (no external font CDNs).</li>
        <li>Skeleton loaders, toast notifications, clipboard Paste button, and <code>/</code> shortcut to focus URL input.</li>
        <li>Zero database, zero telemetry — auto-detects <code>deno</code>, <code>node</code>, or <code>bun</code> for signature challenges.</li>
      </ul>
    </td>
  </tr>
</table>

> [!TIP]
> You can paste full `youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtu.be`, `youtube-nocookie.com` links, Shorts URLs, or even a bare **11-character video ID** directly into the input box!

---

## 🧰 Requirements

| Dependency | Purpose | Required |
| :--- | :--- | :---: |
| 🐍 **Python 3.10+** | Runs the Flask backend and worker queue | **Yes** |
| 🎞️ **[ffmpeg](https://ffmpeg.org/)** | Merges video/audio streams &amp; converts MP3 | **Yes** |
| ⚙️ **[Deno](https://deno.com/) / [Node.js](https://nodejs.org/) / [Bun](https://bun.sh/)** | Solves YouTube JS signature challenges for full format availability | Recommended |

<details>
<summary><strong>📦 Install system packages on Debian / Ubuntu</strong></summary>

```bash
sudo apt update
sudo apt install python3 python3-venv ffmpeg

# Recommended for widest format support:
sudo apt install nodejs
```

</details>

---

## 🚀 Quick Start

Run the one-command launcher — it creates `.venv`, installs dependencies on first run, and starts the server:

```bash
./run.sh
```

Then open **[http://127.0.0.1:5000](http://127.0.0.1:5000)** in your browser.

<details>
<summary><strong>🛠️ Manual setup &amp; CLI flags</strong></summary>

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

CLI options:

```bash
python app.py --host 127.0.0.1 --port 5000   # defaults
python app.py --port 5055                     # custom port
python app.py --debug                         # Flask debug mode
```

</details>

---

## 🐳 Docker

A production-ready [`Dockerfile`](Dockerfile) is included with Python 3.12, `ffmpeg`, `deno`, and `gunicorn` pre-configured (default port `7860`):

```bash
# Build the image
docker build -t infi-downloader .

# Run locally (mapped to port 7860)
docker run -d --name infi-downloader -p 7860:7860 infi-downloader
```

Then open **[http://127.0.0.1:7860](http://127.0.0.1:7860)**.

> [!NOTE]
> The container automatically reads `PORT` or `INFI_PORT` (default `7860`), runs as non-root user `user`, and supports inline cookies via `-e INFI_COOKIES_TEXT="..."` for environments without mounted cookie files.

---

## 🎯 Usage

1. **Paste** a YouTube URL (standard video, Shorts, `youtu.be`, or 11-char ID) — or click the **Paste** button (`/` focuses the field).
2. Click **Fetch** (or press `Enter`) to load the thumbnail, title, channel, duration, views, and available qualities.
3. Choose **Video** (`Best available` or a specific resolution chip) or **Audio** (`MP3 · 192 kbps` or `M4A · Original`).
4. Click **Download**. Watch real-time progress, speed, ETA, and processing stages (`Downloading video` → `Downloading audio` → `Merging video and audio`).
5. Once ready, your browser automatically saves the file and temporary staging is cleared immediately. A **Save** button remains available if your browser blocks automatic downloads.

> [!IMPORTANT]
> Only **single videos** are supported. Playlist, channel, and active live-stream links are rejected with a clear message. Unsaved temporary files expire automatically after **30 minutes** (`INFI_FILE_TTL_MINUTES`).

---

## 🍪 Cookies (Private, Age-Restricted &amp; Bot Checks)

YouTube occasionally challenges server networks with a sign-in / bot check. You can supply browser cookies cleanly without touching the code:

1. Install a browser extension such as **"Get cookies.txt LOCALLY"** while signed into YouTube.
2. Export `youtube.com` cookies in **Netscape** format.
3. Save the file as `cookies.txt` next to [`app.py`](app.py) — or set `INFI_COOKIES` / `INFI_COOKIES_TEXT`.
4. Restart the app and verify `/api/health` reports `"cookies": true`.

> [!CAUTION]
> Treat `cookies.txt` like a password. It is already listed in [`.gitignore`](.gitignore) and [`.dockerignore`](.dockerignore) — never commit or share it.

---

## 🧠 How It Works

```mermaid
flowchart LR
    A["🌐 Browser UI"] -->|"POST /api/info"| B["⚡ Flask Server"]
    B -->|"yt-dlp extract"| C["📺 YouTube Metadata"]
    A -->|"POST /api/download"| D["🧵 ThreadPool Queue (2 workers)"]
    D -->|"yt-dlp + ffmpeg"| E["📁 Temp Staging (/tmp/infi-downloader/{job})"]
    A -.->|"GET /api/jobs (poll)"| D
    E -->|"GET /api/jobs/{id}/file (Range stream)"| A
    A -->|"Transfer complete"| F["🧹 Instant Temp Cleanup"]
```

- **In-memory registry:** Active and recent jobs live in memory (up to 40 returned; history expires after 12 hours) — zero database required.
- **Isolated staging:** Each job gets its own folder in the OS temp directory (`0o700`), outside your project folder.
- **Background sweeper:** Every 2 minutes, expired unsaved temp files and orphaned folders are swept automatically.
- **Security headers:** Serves strict `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer` headers on all responses.

---

## ⚙️ Configuration

All settings can be configured via environment variables:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `INFI_HOST` | `127.0.0.1` | Server bind address (`0.0.0.0` in Docker) |
| `INFI_PORT` | `5000` | Server listening port (`7860` in Docker; `PORT` also supported in Docker) |
| `INFI_TEMP_DIR` | `<tmp>/infi-downloader` | Staging folder for in-progress &amp; completed files (`INFI_DOWNLOAD_DIR` alias supported) |
| `INFI_CACHE_DIR` | `<tmp>/infi-downloader-cache` | `yt-dlp` cache &amp; inline cookie storage |
| `INFI_COOKIES` | `./cookies.txt` | Path to Netscape-format cookies file |
| `INFI_COOKIES_TEXT` | *(unset)* | Inline Netscape cookies content (written securely with `0600` permissions) |
| `INFI_FILE_TTL_MINUTES` | `30` | Minutes before unsaved temporary files expire (`INFI_FILE_TTL_HOURS` also supported) |
| `INFI_MAX_WORKERS` | `2` | Maximum parallel download/merge workers |
| `INFI_MAX_QUEUE` | `30` | Maximum active + queued jobs allowed simultaneously |
| `INFI_FRAME_ANCESTORS` | `'none'` | CSP `frame-ancestors` policy (auto-allows Hugging Face Spaces when `SPACE_ID` is set) |

---

## 🔌 API Reference

| Method | Endpoint | Request / Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Returns app version, `yt_dlp` version, `ffmpeg`, `js_runtimes`, `cookies`, and queue stats |
| `POST` | `/api/info` | `{ "url": "..." }` → Video metadata, available `heights`, and estimated `sizes` |
| `POST` | `/api/download` | `{ "url", "mode", "quality", "audio_format" }` → Queues job (`202 Accepted`) |
| `GET` | `/api/jobs` | Lists up to 40 recent jobs (newest first) |
| `GET` | `/api/jobs/<id>` | Fetches live status, progress, speed, ETA, and file availability for one job |
| `POST` | `/api/jobs/<id>/cancel` | Cancels a queued or running job |
| `DELETE` | `/api/jobs/<id>` | Removes a finished/cancelled/failed job and its temp folder |
| `GET` | `/api/jobs/<id>/file` | Streams the finished file with HTTP Range support and cleans up immediately after transfer |

> [!NOTE]
> For `POST /api/download`: `mode` is `"video"` or `"audio"`; `quality` is `"best"` or a height integer string (`"144"`–`"4320"`); `audio_format` is `"mp3"` or `"m4a"`.

---

## 🩺 Troubleshooting

<details>
<summary><strong>❌ "Requested format is not available", missing qualities, or extraction errors</strong></summary>

YouTube updates its player frequently. Upgrade `yt-dlp` and restart:

```bash
.venv/bin/pip install -U yt-dlp
```

Also ensure **Node.js**, **Deno**, or **Bun** is installed — without a JS runtime, `yt-dlp` may omit higher-resolution streams. Check `/api/health` under `"js_runtimes"`.

</details>

<details>
<summary><strong>🤖 "YouTube is asking this network to sign in (bot check)"</strong></summary>

Follow the [Cookies](#-cookies-private-age-restricted--bot-checks) section above. This is a YouTube network check rather than an application bug.

</details>

<details>
<summary><strong>🔇 MP3 conversion or video merging fails</strong></summary>

Confirm `ffmpeg -version` works on your system `PATH`. `/api/health` will report `"ffmpeg": true` when detected.

</details>

<details>
<summary><strong>🔌 Port 5000 is already in use</strong></summary>

```bash
python app.py --port 5055
```

</details>

<details>
<summary><strong>🧹 Finished files disappear</strong></summary>

By design, temporary files are deleted **immediately** once your browser finishes saving them to disk, after `INFI_FILE_TTL_MINUTES` (`30` min default) if left unsaved, or when removed / cleared in the UI.

</details>

---

## 📁 Project Layout

```text
INFI-DOWNLOADER/
├── app.py                     # Flask app, job queue, yt-dlp & ffmpeg integration
├── run.sh                     # One-command virtualenv bootstrap & launcher
├── requirements.txt           # Flask>=3.0, yt-dlp>=2025.6.9
├── Dockerfile                 # Python 3.12 + ffmpeg + Deno + Gunicorn image
├── templates/
│   └── index.html             # Single-page responsive interface
└── static/
    ├── css/style.css          # Design tokens, dark/light themes, aurora UI
    ├── js/app.js              # Queue controller, polling, shortcuts & toasts
    ├── js/theme-init.js       # Pre-paint theme loader (prevents flash)
    └── fonts/                 # Bundled Inter & Sora variable fonts (offline)
```

---

## ⚠️ Notes &amp; Limitations

- **Single videos only** — playlists, channel URLs, and active live streams are not supported.
- **Localhost-first security** — if binding to `0.0.0.0`, anyone on that network can queue downloads and access files; place behind a reverse proxy with authentication for remote access.
- **Ephemeral state** — in-memory job history resets when the server restarts, and leftover temp folders are automatically swept.
- **Responsible use** — downloading copyrighted material without permission may violate applicable laws and YouTube's Terms of Service. Use only for content you have the right to download.
