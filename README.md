# INFI-DOWNLOADER

A self-hosted YouTube video & audio downloader with a polished, app-like
interface. Paste a link, pick a format, and the file is fetched locally and
saved to your device — no accounts, no ads, no third-party services.

![Python](https://img.shields.io/badge/python-3.10%2B-3776ab)
![Flask](https://img.shields.io/badge/flask-3.x-000000)
![yt-dlp](https://img.shields.io/badge/powered%20by-yt--dlp-ff3355)

## Highlights

- **Video** up to 4K/8K when available, merged to MP4 (or MKV when codecs require it)
- **Audio** extraction as MP3 (192 kbps) or original M4A
- Available resolutions with estimated file sizes, shown as selectable chips
- Live queue with separate **In progress** and **History** groups
- Per-job progress: percentage, downloaded size, speed, ETA, and processing phase
- Cancel running jobs, remove finished ones, or clear history in one click
- Automatic browser save plus a **Save** button that stays available
- Dark and light themes, remembered along with your format preferences
- Skeleton loading, toasts, and keyboard shortcuts (`/` focuses the URL field)
- Files served with HTTP range support and a proper download filename
- Auto-detects Node/Deno for YouTube's signature challenges (needed for some
  high-resolution formats in current yt-dlp releases)
- Optional `cookies.txt` support for age-restricted videos or bot checks
- Everything runs on your machine — no database, no telemetry

## Requirements

- Python 3.10+
- [ffmpeg](https://ffmpeg.org/) on your `PATH` (merging and audio conversion)
- Optional but recommended: [Node.js](https://nodejs.org/) or
  [Deno](https://deno.com/) for full format availability

On Debian/Ubuntu:

```bash
sudo apt install python3 python3-venv ffmpeg
# optional, for the widest format support:
sudo apt install nodejs
```

## Quick start

```bash
./run.sh
```

Then open <http://127.0.0.1:5000>.

`run.sh` creates a `.venv`, installs dependencies on first run, and starts the
server. Manual setup works too:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

### Options

```bash
python app.py --host 127.0.0.1 --port 5000   # defaults
python app.py --debug                       # Flask debug mode
```

Environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `INFI_HOST` | `127.0.0.1` | Bind address |
| `INFI_PORT` | `5000` | Port |
| `INFI_DOWNLOAD_DIR` | `./downloads` | Where finished files are stored |
| `INFI_COOKIES` | `./cookies.txt` | Netscape-format cookies file |
| `INFI_FILE_TTL_HOURS` | `12` | Hours before finished files are deleted |
| `INFI_MAX_WORKERS` | `2` | Parallel downloads |
| `INFI_MAX_QUEUE` | `30` | Maximum active + queued jobs |

## Usage

1. Paste a YouTube URL (video, Shorts, or `youtu.be` link).
2. Click **Fetch** — the title, channel, thumbnail, and available qualities load.
3. Choose **Video** or **Audio**, then pick a resolution or audio format.
4. Click **Download**. The file is fetched on the server with live progress.
5. When it is ready, the browser starts saving it (and a **Save** button stays
   available if your browser blocks automatic downloads).

Only single videos are supported. Playlist, channel, and live-stream links are
rejected with a clear message. Finished files are removed from the server after
12 hours by default.

## Cookies (private / age-restricted / bot check)

YouTube sometimes asks the server's network to prove it is not a bot. To pass
that check, export cookies from a browser where you are signed in:

1. Install a "Get cookies.txt LOCALLY"-style extension.
2. Export `youtube.com` cookies in **Netscape** format.
3. Save the file as `cookies.txt` next to `app.py` (or point `INFI_COOKIES` at it).
4. Restart the app. `/api/health` will report `"cookies": true`.

Treat that file like a password. It is already in `.gitignore`; never commit it
or share it.

## How it works

```
Browser ──POST /api/info──────► Flask ──yt-dlp extract──► metadata
        ──POST /api/download──► job queue (2 workers) ──yt-dlp + ffmpeg──► downloads/<job>/
        ──GET  /api/jobs──────► progress snapshots
        ──GET  /api/jobs/<id>/file──► streamed file
```

The backend keeps jobs in memory and writes each download into its own folder
under `downloads/`, which keeps filenames clean and cleanup safe. `yt-dlp`
performs extraction and downloading; `ffmpeg` merges streams and converts audio.

### API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Version, ffmpeg/cookies/JS-runtime status |
| `POST` | `/api/info` | `{ "url": "..." }` → metadata, heights, size estimates |
| `POST` | `/api/download` | `{ url, mode, quality, audio_format }` → job |
| `GET` | `/api/jobs` | Recent jobs (newest first) |
| `GET` | `/api/jobs/<id>` | One job |
| `POST` | `/api/jobs/<id>/cancel` | Cancel a queued/running job |
| `DELETE` | `/api/jobs/<id>` | Remove a finished job and its file |
| `GET` | `/api/jobs/<id>/file` | Download the finished file |

`mode` is `video` or `audio`; `quality` is `"best"` or a height such as
`"1080"`; `audio_format` is `"mp3"` or `"m4a"`.

## Troubleshooting

**"Requested format is not available", missing qualities, or extraction errors**

YouTube changes frequently. Update the downloader:

```bash
.venv/bin/pip install -U yt-dlp
```

Then restart. Also install Node.js or Deno; without a JS runtime, yt-dlp may
report that some formats are missing.

**"YouTube is asking this network to sign in"**

Use the cookies steps above. This is a YouTube bot check, not an app bug.

**MP3 fails or video merges fail**

Install ffmpeg and confirm `ffmpeg -version` works. `/api/health` reports
`"ffmpeg": true` when it is detected.

**Port already in use**

```bash
python app.py --port 5055
```

**Files disappear**

Finished files expire after `INFI_FILE_TTL_HOURS` (12 by default) and when you
click the trash icon / **Clear finished**. Completed downloads live in
`downloads/` until then.

## Notes and limitations

- Single video downloads only (no playlists or live streams).
- The app is designed for localhost. If you bind it to `0.0.0.0`, anyone on the
  network can queue downloads and fetch finished files; put it behind a reverse
  proxy with auth if you need remote access.
- In-memory job state resets when the server restarts; files already finished
  remain on disk until cleanup.
- Downloading content you do not own may violate copyright law and YouTube's
  Terms of Service. Use this for content you have the right to download.

## Project layout

```
app.py                  Flask app, job queue, yt-dlp integration
templates/index.html    Single-page UI
static/css/style.css    Design system, themes, components
static/js/app.js        UI controller, polling, toasts
static/js/theme-init.js Pre-paint theme selection
static/fonts/           Bundled Inter & Sora (works offline)
requirements.txt        Flask + yt-dlp
run.sh                  One-command launcher
downloads/              Created at runtime; finished files
```
