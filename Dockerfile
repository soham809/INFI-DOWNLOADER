FROM python:3.12-slim

RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg ca-certificates && \
    rm -rf /var/lib/apt/lists/*

COPY --from=denoland/deno:bin /deno /usr/local/bin/deno

RUN useradd -m -u 1000 user
WORKDIR /app
RUN chown -R user:user /app

USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    INFI_HOST=0.0.0.0 \
    INFI_PORT=7860

COPY --chown=user:user requirements.txt .
RUN pip install --no-cache-dir --user -r requirements.txt gunicorn

COPY --chown=user:user . .
RUN mkdir -p /app/downloads /app/.cache

EXPOSE 7860

CMD ["sh", "-c", "exec gunicorn -w 1 --threads 8 --timeout 300 -b 0.0.0.0:${PORT:-${INFI_PORT}} app:app"]
