#!/usr/bin/env bash
# Start INFI-DOWNLOADER, creating a local virtualenv on first run.
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -x .venv/bin/python ]; then
  echo "Creating virtualenv (.venv)…"
  python3 -m venv .venv
fi

if [ ! -f .venv/.deps-installed ] || [ requirements.txt -nt .venv/.deps-installed ]; then
  echo "Installing dependencies…"
  .venv/bin/python -m pip install --quiet --upgrade pip
  .venv/bin/python -m pip install --quiet -r requirements.txt
  touch .venv/.deps-installed
fi

echo "Starting INFI-DOWNLOADER…"
exec .venv/bin/python app.py "$@"
