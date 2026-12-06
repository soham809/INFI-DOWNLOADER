#!/usr/bin/env python3
"""INFI-DOWNLOADER - a self-hosted YouTube video/audio downloader.

The Flask app serves a single-page UI and exposes a tiny JSON API. Real work is
done by yt-dlp (plus ffmpeg for merging/converting) in a worker thread using an
OS temporary staging folder, and the finished file streams straight to the
user's browser and is deleted immediately once transferred.
"""

from __future__ import annotations

import argparse
import mimetypes
import os
import re
import shutil
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlparse

import yt_dlp
from flask import Flask, abort, jsonify, render_template, request, send_file

# --------------------------------------------------------------------------- #
# Configuration
# --------------------------------------------------------------------------- #

APP_VERSION = "1.0.0"

BASE_DIR = Path(__file__).resolve().parent
TEMP_DIR = Path(
    os.environ.get("INFI_TEMP_DIR")
    or os.environ.get("INFI_DOWNLOAD_DIR")
    or (Path(tempfile.gettempdir()) / "infi-downloader")
).resolve()
TEMP_DIR.mkdir(parents=True, exist_ok=True)
try:
    os.chmod(TEMP_DIR, 0o700)
except OSError:
    pass

CACHE_DIR = Path(
    os.environ.get("INFI_CACHE_DIR")
    or (Path(tempfile.gettempdir()) / "infi-downloader-cache")
).resolve()


def _resolve_cookies_file() -> Path:
    """Resolve cookies path from INFI_COOKIES or inline INFI_COOKIES_TEXT secret."""
    explicit_path = os.environ.get("INFI_COOKIES", "").strip()
    if explicit_path:
        return Path(explicit_path)

    cookies_text = os.environ.get("INFI_COOKIES_TEXT", "").strip()
    if cookies_text:
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(CACHE_DIR, 0o700)
        except OSError:
            pass
        secret_path = CACHE_DIR / "cookies.txt"
        secret_path.write_text(
            cookies_text.replace("\r\n", "\n") + "\n", encoding="utf-8"
        )
        try:
            os.chmod(secret_path, 0o600)
        except OSError:
            pass
        return secret_path

    return BASE_DIR / "cookies.txt"


COOKIES_FILE = _resolve_cookies_file()


def _resolve_ttl_seconds() -> int:
    minutes = os.environ.get("INFI_FILE_TTL_MINUTES", "").strip()
    if minutes:
        return max(60, int(float(minutes) * 60))
    hours = os.environ.get("INFI_FILE_TTL_HOURS", "").strip()
    if hours:
        return max(60, int(float(hours) * 3600))
    return 1800


FILE_TTL_SECONDS = _resolve_ttl_seconds()
JOB_HISTORY_TTL_SECONDS = 12 * 3600
MAX_WORKERS = max(1, int(os.environ.get("INFI_MAX_WORKERS", "2")))
MAX_QUEUE = max(1, int(os.environ.get("INFI_MAX_QUEUE", "30")))
FRAME_ANCESTORS = (
    os.environ.get(
        "INFI_FRAME_ANCESTORS",
        "'self' https://huggingface.co https://hf.co"
        if os.environ.get("SPACE_ID", "")
        else "'none'",
    ).strip()
    or "'none'"
)

ALLOWED_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "www.youtu.be",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
}
THUMBNAIL_HOST_SUFFIXES = ("ytimg.com", "ggpht.com", "googleusercontent.com")
VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
ANSI_RE = re.compile(r"\x1b\[[0-9;]*m")

app = Flask(__name__)
app.config["JSON_SORT_KEYS"] = False
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024

# --------------------------------------------------------------------------- #
# yt-dlp plumbing
# --------------------------------------------------------------------------- #


class _QuietLogger:
    """Silence yt-dlp's console output; keep warnings in the Flask log."""

    def debug(self, msg: str) -> None:
        pass

    def info(self, msg: str) -> None:
        pass

    def warning(self, msg: str) -> None:
        app.logger.debug("yt-dlp: %s", msg)

    def error(self, msg: str) -> None:
        app.logger.warning("yt-dlp: %s", msg)


def detect_js_runtimes() -> dict:
    """Find a JS runtime for YouTube's signature challenges (2026+ yt-dlp).

    yt-dlp only enables Deno by default; Node/Bun work just as well. Missing
    runtimes are not fatal, but some high-resolution formats may be unavailable.
    """
    runtimes = {}
    for name in ("deno", "node", "bun"):
        path = shutil.which(name)
        if path:
            runtimes[name] = {"path": path}
    return runtimes


def base_options() -> dict:
    options = {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "noplaylist": True,
        "socket_timeout": 20,
        "retries": 3,
        "fragment_retries": 3,
        "extractor_retries": 2,
        "concurrent_fragment_downloads": 4,
        "trim_file_name": 180,
        "cachedir": str(CACHE_DIR),
        "logger": _QuietLogger(),
    }
    # Never force Windows filename rules here: yt-dlp sanitises the *whole*
    # output path, which can silently relocate files out of the job directory
    # (e.g. a parent folder ending in a space). Let yt-dlp decide per platform.
    js_runtimes = detect_js_runtimes()
    if js_runtimes:
        options["js_runtimes"] = js_runtimes
    if COOKIES_FILE.is_file():
        options["cookiefile"] = str(COOKIES_FILE)
    return options


def clean_error(exc: Exception) -> str:
    message = ANSI_RE.sub("", str(exc)).replace("ERROR: ", "")
    message = re.sub(r"\s+", " ", message).strip()
    lowered = message.lower()

    if "private video" in lowered:
        return "This video is private, so it can't be downloaded."
    if "video unavailable" in lowered or "this video is not available" in lowered:
        return "This video is unavailable."
    if "not available in your country" in lowered:
        return "This video is blocked in this region."
    if "sign in" in lowered or "not a bot" in lowered:
        return (
            "YouTube is asking this network to sign in (bot check). Export browser "
            "cookies to cookies.txt next to app.py, then retry. See the README."
        )
    if "ffmpeg" in lowered and ("not found" in lowered or "install" in lowered):
        return "ffmpeg is required to merge video and audio or convert to MP3."

    message = re.sub(r"\s*See https?://\S+.*$", "", message)
    return message[:500]


def normalize_url(raw: str) -> tuple[str | None, str | None]:
    """Return (url, error). Only YouTube hosts are accepted."""
    value = (raw or "").strip()
    if not value:
        return None, "Paste a YouTube link to get started."
    if len(value) > 2048:
        return None, "That link is too long."

    if VIDEO_ID_RE.match(value):
        value = f"https://www.youtube.com/watch?v={value}"
    elif not re.match(r"^https?://", value, re.IGNORECASE):
        # Be forgiving: "youtu.be/xyz" and "www.youtube.com/..." both work.
        value = f"https://{value}"

    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https"):
        return None, "Only http(s) YouTube links are supported."
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_HOSTS:
        return None, "Only YouTube links are supported."

    path = (parsed.path or "").rstrip("/").lower()
    if path in ("/playlist", "/results", "/feed/trending", "/feed/explore", "/hashtag"):
        return None, "That's a playlist or channel link. Paste a single video link instead."
    if path.startswith(("/channel/", "/user/", "/c/", "/@", "/feed/")):
        return None, "That's a channel link. Paste a single video link instead."

    return value, None


def og_image_host_ok(url: str) -> bool:
    try:
        parsed = urlparse(url)
    except ValueError:
        return False
    host = (parsed.hostname or "").lower()
    return parsed.scheme == "https" and any(
        host == suffix or host.endswith("." + suffix)
        for suffix in THUMBNAIL_HOST_SUFFIXES
    )


# --------------------------------------------------------------------------- #
# Job registry
# --------------------------------------------------------------------------- #

ACTIVE_STATES = {"queued", "downloading", "processing", "cancelling"}
FINAL_STATES = {"finished", "error", "cancelled"}

JOBS: dict[str, dict] = {}
JOBS_LOCK = threading.Lock()
EXECUTOR = ThreadPoolExecutor(max_workers=MAX_WORKERS, thread_name_prefix="infi-downloader")

PP_LABELS = {
    "Merger": "Merging video and audio",
    "FFmpegExtractAudio": "Converting audio",
    "FFmpegMetadata": "Writing metadata",
    "MoveFiles": "Finalizing file",
    "ModifyChapters": "Applying chapters",
}


def public_job(job: dict) -> dict:
    file_available = job["status"] == "finished" and bool(job.get("filepath"))
    return {
        "id": job["id"],
        "url": job["url"],
        "title": job.get("title") or "Preparing download...",
        "thumbnail": job.get("thumbnail"),
        "status": job["status"],
        "progress": round(float(job.get("progress") or 0.0), 1),
        "downloaded": int(job.get("downloaded") or 0),
        "total": int(job.get("total") or 0),
        "speed": float(job.get("speed") or 0.0),
        "eta": job.get("eta"),
        "phase": job.get("phase_label"),
        "error": job.get("error"),
        "filename": job.get("filename"),
        "filesize": job.get("filesize"),
        "mode": job["mode"],
        "quality": job["quality"],
        "raw_quality": job.get("raw_quality", job["quality"]),
        "audio_format": job.get("audio_format", "mp3"),
        "created": job["created"],
        "file_available": file_available,
        "download_started": bool(job.get("download_started")),
        "saved": bool(job.get("saved")),
        "active_streams": int(job.get("active_streams") or 0),
        "download_url": (
            f"/api/jobs/{job['id']}/file" if file_available else None
        ),
    }


def _progress_hook(job_id: str, data: dict) -> None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is None:
            return
        if job.get("cancel"):
            raise yt_dlp.utils.DownloadCancelled("Cancelled by user")
        if data.get("status") != "downloading":
            return

        name = data.get("filename") or "stream"
        part = job["parts"].setdefault(name, {"downloaded": 0, "total": 0})
        part["downloaded"] = int(data.get("downloaded_bytes") or 0)
        total = data.get("total_bytes") or data.get("total_bytes_estimate")
        if total:
            part["total"] = int(total)

        info = data.get("info_dict") or {}
        vcodec = info.get("vcodec")
        is_audio = vcodec in (None, "none")
        job["phase_label"] = "Downloading audio" if is_audio else "Downloading video"

        downloaded = sum(p["downloaded"] for p in job["parts"].values())
        known_total = sum(p["total"] or p["downloaded"] for p in job["parts"].values())
        job["downloaded"] = downloaded
        job["total"] = known_total
        job["progress"] = min(99.0, downloaded / known_total * 100) if known_total else 0.0
        job["speed"] = float(data.get("speed") or 0.0)
        job["eta"] = data.get("eta")
        job["status"] = "downloading"


def _postprocessor_hook(job_id: str, data: dict) -> None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is None:
            return
        if job.get("cancel"):
            raise yt_dlp.utils.DownloadCancelled("Cancelled by user")
        if data.get("status") != "started":
            return
        processor = data.get("postprocessor") or ""
        job["status"] = "processing"
        job["phase_label"] = PP_LABELS.get(processor, "Processing file")
        job["progress"] = max(job["progress"], 99.0)
        job["speed"] = 0.0
        job["eta"] = None


def _largest_file(directory: Path) -> Path | None:
    try:
        files = [
            p
            for p in directory.iterdir()
            if p.is_file()
            and not p.name.endswith((".part", ".ytdl", ".temp", ".tmp"))
        ]
    except OSError:
        return None
    if not files:
        return None
    return max(files, key=lambda p: p.stat().st_size)


def _remove_job_dir(directory: str) -> None:
    shutil.rmtree(directory, ignore_errors=True)


def _finish_job(job_id: str, title: str | None, file_path: Path) -> None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is None:
            return
        if job.get("cancel"):
            cancelled = True
        else:
            cancelled = False
            job.update(
                status="finished",
                progress=100.0,
                phase_label="Ready",
                title=title or job.get("title"),
                filename=file_path.name,
                filesize=file_path.stat().st_size,
                filepath=str(file_path),
                speed=0.0,
                eta=0,
                finished_at=time.time(),
                downloaded=file_path.stat().st_size,
                total=file_path.stat().st_size,
            )
    if cancelled:
        _remove_job_dir(str(file_path.parent))
        with JOBS_LOCK:
            job = JOBS.get(job_id)
            if job:
                job.update(status="cancelled", progress=0.0, phase_label="Cancelled")


def _fail_job(job_id: str, exc: Exception) -> None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is None:
            return
        if job.get("cancel"):
            job.update(
                status="cancelled",
                progress=0.0,
                phase_label="Cancelled",
                error=None,
                finished_at=time.time(),
            )
            remove_dir = job["dir"]
        else:
            job.update(
                status="error",
                phase_label="Failed",
                error=clean_error(exc),
                speed=0.0,
                eta=None,
                finished_at=time.time(),
            )
            remove_dir = job["dir"]
    _remove_job_dir(remove_dir)


def _run_job(job_id: str, url: str, mode: str, quality: str, audio_format: str) -> None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is None:
            return
        job_dir = Path(job["dir"])
        if job.get("cancel"):
            job.update(
                status="cancelled",
                phase_label="Cancelled",
                progress=0.0,
                finished_at=time.time(),
            )
            remove_dir = True
        else:
            job["status"] = "downloading"
            job["phase_label"] = "Contacting YouTube"
            remove_dir = False
    if remove_dir:
        _remove_job_dir(str(job_dir))
        return

    try:
        options = base_options()
        options.update(
            {
                "outtmpl": {"default": str(job_dir / "%(title).130B [%(id)s].%(ext)s")},
                "progress_hooks": [lambda d: _progress_hook(job_id, d)],
                "postprocessor_hooks": [lambda d: _postprocessor_hook(job_id, d)],
                "format_sort": ["res", "vcodec:h264", "acodec:aac"],
            }
        )

        if mode == "video":
            options["format"] = (
                "bv*+ba/b"
                if quality == "best"
                else f"bv*[height<={quality}]+ba/b[height<={quality}]/bv*+ba/b"
            )
            options["merge_output_format"] = "mp4/mkv"
            options["postprocessors"] = [{"key": "FFmpegMetadata"}]
        else:
            options["format"] = "ba[ext=m4a]/ba/b"
            options["postprocessors"] = [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": audio_format,
                    "preferredquality": "0" if audio_format == "m4a" else "192",
                },
                {"key": "FFmpegMetadata"},
            ]

        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=True)
        if not info:
            raise RuntimeError("yt-dlp returned no media information.")
        if info.get("_type") == "playlist":
            raise RuntimeError("This link points to a playlist. Paste a single video link.")

        final_file = None
        for entry in info.get("requested_downloads") or []:
            candidate = entry.get("filepath")
            if candidate and Path(candidate).is_file() and Path(candidate).stat().st_size > 0:
                final_file = Path(candidate)
                break
        if final_file is None:
            # Fallback: yt-dlp's reported path can lag behind post-processors.
            final_file = _largest_file(job_dir)
        if final_file is None or final_file.stat().st_size == 0:
            raise RuntimeError("The download finished but no media file was produced.")

        _finish_job(job_id, info.get("title"), final_file)
    except yt_dlp.utils.DownloadCancelled:
        _fail_job(job_id, yt_dlp.utils.DownloadCancelled("Cancelled by user"))
    except Exception as exc:  # noqa: BLE001 - surface any yt-dlp failure to the UI
        app.logger.warning("Job %s failed: %s", job_id, exc)
        _fail_job(job_id, exc)


# --------------------------------------------------------------------------- #
# Housekeeping
# --------------------------------------------------------------------------- #


def _finish_stream(job_id: str, delete_file: bool) -> None:
    """Decrement active stream count and delete temp media once transferred."""
    remove_dir = None
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is None:
            return
        job["active_streams"] = max(0, int(job.get("active_streams") or 1) - 1)
        if delete_file:
            job["saved"] = True
            job["saved_at"] = time.time()
            job["phase_label"] = "Saved to your PC"
            job["cleanup_pending"] = True
        if job.get("cleanup_pending") and job["active_streams"] == 0 and job.get("filepath"):
            remove_dir = job["dir"]
            job["filepath"] = None
    if remove_dir:
        _remove_job_dir(remove_dir)


def sweep_expired(max_age: int | None = None) -> None:
    now = time.time()
    file_ttl = FILE_TTL_SECONDS if max_age is None else max_age
    dirs_to_remove: list[str] = []

    with JOBS_LOCK:
        for job_id, job in list(JOBS.items()):
            if job["status"] not in FINAL_STATES or not job.get("finished_at"):
                continue

            age = now - job["finished_at"]
            if (
                job.get("filepath")
                and int(job.get("active_streams") or 0) == 0
                and age > file_ttl
            ):
                dirs_to_remove.append(job["dir"])
                job["filepath"] = None
                if not job.get("saved"):
                    job["phase_label"] = "Temporary file expired"

            if int(job.get("active_streams") or 0) == 0 and age > JOB_HISTORY_TTL_SECONDS:
                if job.get("filepath"):
                    dirs_to_remove.append(job["dir"])
                JOBS.pop(job_id, None)

        live_dirs = {
            job["dir"]
            for job in JOBS.values()
            if job["status"] in ACTIVE_STATES
            or job.get("filepath")
            or int(job.get("active_streams") or 0) > 0
        }

    for directory in dirs_to_remove:
        _remove_job_dir(directory)

    try:
        entries = list(TEMP_DIR.iterdir())
    except OSError:
        return
    for entry in entries:
        if not entry.is_dir() or str(entry) in live_dirs:
            continue
        try:
            if now - entry.stat().st_mtime > file_ttl:
                shutil.rmtree(entry, ignore_errors=True)
        except OSError:
            pass


def _sweeper() -> None:
    while True:
        time.sleep(120)
        try:
            sweep_expired()
        except Exception:  # noqa: BLE001 - never let the sweeper die
            app.logger.exception("Sweeper failed")


sweep_expired(max_age=30)
threading.Thread(target=_sweeper, name="infi-downloader-sweeper", daemon=True).start()

# --------------------------------------------------------------------------- #
# Routes
# --------------------------------------------------------------------------- #


@app.after_request
def security_headers(response):
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' https: data:; "
        "style-src 'self'; script-src 'self'; connect-src 'self'; "
        f"frame-ancestors {FRAME_ANCESTORS}; base-uri 'none'; form-action 'self'",
    )
    return response


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/health")
def health():
    with JOBS_LOCK:
        active = sum(1 for job in JOBS.values() if job["status"] in ACTIVE_STATES)
    return jsonify(
        {
            "ok": True,
            "app": "INFI-DOWNLOADER",
            "version": APP_VERSION,
            "yt_dlp": yt_dlp.version.__version__,
            "ffmpeg": shutil.which("ffmpeg") is not None,
            "js_runtimes": sorted(detect_js_runtimes()),
            "cookies": COOKIES_FILE.is_file(),
            "active": active,
            "max_workers": MAX_WORKERS,
        }
    )


@app.post("/api/info")
def video_info():
    payload = request.get_json(silent=True) or {}
    url, error = normalize_url(payload.get("url", ""))
    if error:
        return jsonify({"error": error}), 400

    options = base_options()
    options.update({"skip_download": True, "extract_flat": False})
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=False)
    except Exception as exc:  # noqa: BLE001
        app.logger.info("Info lookup failed for %s: %s", url, exc)
        return jsonify({"error": clean_error(exc)}), 422

    if not info:
        return jsonify({"error": "Could not read that video."}), 422
    if info.get("_type") == "playlist" or info.get("entries"):
        return jsonify(
            {"error": "That link is a playlist. Paste a single video link instead."}
        ), 422
    if info.get("is_live"):
        return jsonify({"error": "Live streams can't be downloaded until they end."}), 422

    formats = info.get("formats") or []
    video_sizes: dict[int, int] = {}
    muxed_sizes: dict[int, int] = {}
    audio_size = 0
    for fmt in formats:
        size = fmt.get("filesize") or fmt.get("filesize_approx")
        height = fmt.get("height")
        if not size:
            continue
        has_video = fmt.get("vcodec") not in (None, "none")
        has_audio = fmt.get("acodec") not in (None, "none")
        if has_video and has_audio and height:
            muxed_sizes[height] = max(muxed_sizes.get(height, 0), int(size))
        elif has_video and height:
            video_sizes[height] = max(video_sizes.get(height, 0), int(size))
        elif has_audio:
            audio_size = max(audio_size, int(size))

    heights = sorted(
        {
            int(fmt["height"])
            for fmt in formats
            if fmt.get("height")
            and fmt.get("vcodec") not in (None, "none")
        },
        reverse=True,
    )
    estimates = {}
    for height in heights:
        if height in video_sizes:
            estimates[str(height)] = video_sizes[height] + audio_size
        elif height in muxed_sizes:
            estimates[str(height)] = muxed_sizes[height]

    thumbnail = info.get("thumbnail")
    if not thumbnail:
        thumbs = info.get("thumbnails") or []
        if thumbs:
            thumbnail = thumbs[-1].get("url")

    return jsonify(
        {
            "id": info.get("id"),
            "title": info.get("title") or "Untitled video",
            "channel": info.get("uploader") or info.get("channel") or "Unknown channel",
            "duration": info.get("duration"),
            "views": info.get("view_count"),
            "upload_date": info.get("upload_date"),
            "thumbnail": thumbnail,
            "webpage_url": info.get("webpage_url") or url,
            "heights": heights,
            "sizes": estimates,
        }
    )


@app.post("/api/download")
def start_download():
    payload = request.get_json(silent=True) or {}
    url, error = normalize_url(payload.get("url", ""))
    if error:
        return jsonify({"error": error}), 400

    mode = payload.get("mode", "video")
    if mode not in ("video", "audio"):
        return jsonify({"error": "Unknown download mode."}), 400

    quality = str(payload.get("quality", "best"))
    if quality != "best" and not (quality.isdigit() and 144 <= int(quality) <= 4320):
        return jsonify({"error": "Invalid video quality."}), 400

    audio_format = payload.get("audio_format", "mp3")
    if audio_format not in ("mp3", "m4a"):
        return jsonify({"error": "Unsupported audio format."}), 400

    with JOBS_LOCK:
        active = sum(1 for job in JOBS.values() if job["status"] in ACTIVE_STATES)
        if active >= MAX_QUEUE:
            return jsonify({"error": "Too many queued downloads. Wait a moment."}), 429

    job_id = uuid.uuid4().hex[:12]
    job_dir = TEMP_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)

    title = str(payload.get("title") or "").strip()[:200]
    thumbnail = payload.get("thumbnail")
    if not isinstance(thumbnail, str) or len(thumbnail) > 500 or not og_image_host_ok(thumbnail):
        thumbnail = None

    job = {
        "id": job_id,
        "url": url,
        "dir": str(job_dir),
        "title": title or "YouTube download",
        "thumbnail": thumbnail,
        "mode": mode,
        "quality": quality if mode == "video" else audio_format,
        "raw_quality": quality,
        "audio_format": audio_format,
        "status": "queued",
        "progress": 0.0,
        "downloaded": 0,
        "total": 0,
        "speed": 0.0,
        "eta": None,
        "phase_label": "Waiting in queue",
        "parts": {},
        "filepath": None,
        "filename": None,
        "filesize": None,
        "download_started": False,
        "saved": False,
        "saved_at": None,
        "active_streams": 0,
        "cleanup_pending": False,
        "error": None,
        "cancel": False,
        "created": time.time(),
        "finished_at": None,
    }
    with JOBS_LOCK:
        JOBS[job_id] = job
    EXECUTOR.submit(_run_job, job_id, url, mode, quality, audio_format)

    return jsonify(public_job(job)), 202


@app.get("/api/jobs")
def list_jobs():
    with JOBS_LOCK:
        jobs = sorted(JOBS.values(), key=lambda item: item["created"], reverse=True)
        payload = [public_job(job) for job in jobs[:40]]
    return jsonify({"jobs": payload})


@app.get("/api/jobs/<job_id>")
def get_job(job_id: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        payload = public_job(job) if job else None
    if payload is None:
        return jsonify({"error": "Unknown download."}), 404
    return jsonify(payload)


@app.post("/api/jobs/<job_id>/cancel")
def cancel_job(job_id: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is None:
            return jsonify({"error": "Unknown download."}), 404
        if job["status"] in FINAL_STATES:
            return jsonify({"error": "That download already finished."}), 409
        job["cancel"] = True
        job["status"] = "cancelling"
        job["phase_label"] = "Cancelling"
        payload = public_job(job)
    return jsonify(payload)


@app.delete("/api/jobs/<job_id>")
def delete_job(job_id: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is None:
            return jsonify({"error": "Unknown download."}), 404
        if job["status"] in ACTIVE_STATES or int(job.get("active_streams") or 0) > 0:
            return jsonify({"error": "Wait for the download to finish before removing it."}), 409
        job_copy = dict(job)
        JOBS.pop(job_id, None)
    _remove_job_dir(job_copy["dir"])
    return jsonify({"ok": True})


@app.get("/api/jobs/<job_id>/file")
def download_file(job_id: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is None:
            abort(404, description="Unknown download.")
        if job["status"] != "finished":
            abort(409, description="That download isn't ready yet.")
        filepath = job.get("filepath")
        if not filepath:
            if job.get("saved"):
                abort(410, description="This file was already downloaded to your PC.")
            abort(410, description="The temporary file expired.")
        path = Path(filepath)
        if not path.is_file():
            job["filepath"] = None
            abort(410, description="The temporary file was removed.")
        job["active_streams"] = int(job.get("active_streams") or 0) + 1
        if request.method == "GET":
            job["download_started"] = True

    try:
        filesize = path.stat().st_size
        mime, _ = mimetypes.guess_type(path.name)
        rv = send_file(
            path,
            as_attachment=True,
            download_name=path.name,
            mimetype=mime or "application/octet-stream",
            conditional=True,
            max_age=0,
        )
    except Exception:
        _finish_stream(job_id, False)
        raise

    if request.method != "GET" or rv.status_code not in (200, 206):
        rv.call_on_close(lambda: _finish_stream(job_id, False))
        return rv

    is_full_transfer = rv.status_code == 200 or (
        rv.headers.get("Content-Range") == f"bytes 0-{filesize - 1}/{filesize}"
    )
    inner = rv.response
    expected_len = rv.content_length
    cleaned = {"done": False}

    def finalize(completed: bool) -> None:
        if cleaned["done"]:
            return
        cleaned["done"] = True
        _finish_stream(job_id, completed and is_full_transfer)

    def stream_and_cleanup():
        bytes_yielded = 0
        completed = False
        try:
            for chunk in inner:
                bytes_yielded += len(chunk)
                yield chunk
            completed = expected_len is None or bytes_yielded >= expected_len
        finally:
            if hasattr(inner, "close"):
                inner.close()
            finalize(completed)

    rv.response = stream_and_cleanup()
    rv.direct_passthrough = True
    rv.call_on_close(lambda: finalize(False))
    return rv


@app.errorhandler(404)
def not_found(_error):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Not found."}), 404
    return render_template("index.html"), 404


@app.errorhandler(413)
def too_large(_error):
    return jsonify({"error": "Request body too large."}), 413


# --------------------------------------------------------------------------- #
# Entry point
# --------------------------------------------------------------------------- #


def main() -> None:
    parser = argparse.ArgumentParser(
        description="INFI-DOWNLOADER - YouTube video & audio downloader"
    )
    parser.add_argument(
        "--host", default=os.environ.get("INFI_HOST", "127.0.0.1")
    )
    parser.add_argument(
        "--port", type=int, default=int(os.environ.get("INFI_PORT", "5000"))
    )
    parser.add_argument("--debug", action="store_true")
    args = parser.parse_args()

    sweep_expired()
    print(
        f"\n  INFI-DOWNLOADER v{APP_VERSION} is running at "
        f"http://{args.host}:{args.port}\n"
    )
    app.run(host=args.host, port=args.port, debug=args.debug, threaded=True)


if __name__ == "__main__":
    main()
