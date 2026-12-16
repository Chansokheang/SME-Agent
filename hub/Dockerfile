# Stackee's hub (see docs/DEPLOY-HUB.md): accounts, the relay to each user's PC, and the shared Telegram bot.
# Small on purpose: no Node, no Claude Code. Users' projects and keys never live here.
FROM python:3.12-slim

# The server user's id, so the files in hub/data belong to that user.
ARG UID=1000

ENV UV_PYTHON_DOWNLOADS=never UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/opt/venv PYTHONUNBUFFERED=1
RUN pip install --no-cache-dir uv \
 && useradd --create-home --uid "$UID" hub \
 && mkdir /data && chown hub /data

WORKDIR /hub
# The exact versions in uv.lock, not the newest ones.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY app ./app

USER hub
# Where it listens (compose.hub.yml): 127.0.0.1 on the server itself; Caddy or the tunnel bring people in.
# One process only: the PCs' live links (relay.py) and the Telegram queue's wake-ups live in its memory.
ENV HUB_DATA_DIR=/data HUB_BIND=127.0.0.1 HUB_PORT=8090
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD python -c "import os,urllib.request;urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"HUB_PORT\"]}/hub/health',timeout=4)" || exit 1
# The visitor's address and https come from Caddy or the tunnel, on this same machine (127.0.0.1).
CMD ["sh", "-c", "exec /opt/venv/bin/uvicorn app.main:app --host \"$HUB_BIND\" --port \"$HUB_PORT\" --proxy-headers --forwarded-allow-ips \"${HUB_TRUSTED_PROXIES:-127.0.0.1}\""]
