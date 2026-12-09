# The bots' computer (backend/app/sandbox.py): a Linux box per project where a bot runs its commands
# (installs, builds, tests) instead of on the owner's computer. It sees only the project folder, at /work.
# The same image also runs the filtering proxy, the box's only way to the internet (proxy.py).
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      python3 python3-venv python3-pip git ca-certificates curl build-essential procps \
 && rm -rf /var/lib/apt/lists/*

# uv: Python packages and Python versions (3.12 and newer come through it, on demand).
COPY --from=ghcr.io/astral-sh/uv:0.8 /uv /uvx /usr/local/bin/

RUN corepack enable \
 && userdel -r node \
 && useradd --create-home --uid 1000 --shell /bin/bash bot \
 && mkdir -p /work /opt/stackee \
 && chown bot:bot /work

COPY proxy.py /opt/stackee/proxy.py

ENV HOME=/home/bot \
    UV_PYTHON_PREFERENCE=only-managed \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONUNBUFFERED=1

USER bot
WORKDIR /work
LABEL stackee.sandbox.version="1"
CMD ["sleep", "infinity"]
