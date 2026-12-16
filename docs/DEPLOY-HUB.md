# Putting the hub online (Docker Compose)

The hub is the one address where people sign in and use their own Stackee from any device: a phone's
browser, another computer, and later a phone app. Each person's Stackee keeps running on their own PC; a
small connector on that PC dials out to the hub, so the PC needs no open ports. The server keeps accounts,
paired PCs and Telegram chats only: never anyone's projects, keys or files.

```
phone / laptop --https--> hub (this server) --relay--> connector on your PC --> your Stackee
```

Three containers (`compose.hub.yml`), all on the server's own network, listening on `127.0.0.1` only:

| Container | What it is | Port on the server |
|---|---|---|
| `hub` | sign-in, accounts, the relay, the shared Telegram bot | 9024 (`HUB_PORT`) |
| `web` | the Stackee web app everyone sees after signing in | 3090 (`HUB_WEB_PORT`) |
| `https` or `tunnel` (optional) | how people reach it, when the server has no nginx of its own | 443, or none |
| `backend` (optional, step 6) | your own Stackee on the server, always on | 8001 |

You need: a Linux server with Docker and Docker Compose, and a domain or subdomain for the hub
(e.g. `stackee.example.com`).

## 1. Put the code on the server
```bash
git clone <your repo> ~/stackee
cd ~/stackee
```
Only `hub/`, `web/`, `deploy/hub/` and `compose.hub.yml` are used (plus `backend/` and `pipeline/` with
step 6).

## 2. Settings
```bash
cp hub/.env.example hub/.env
mkdir -p hub/data           # the hub's database lives here (made by you, so the hub can write to it)
id -u                      # -> HUB_UID
nano hub/.env
```
Set at least `HUB_DOMAIN` and `COMPOSE_PROFILES` (next step). `hub/.env` holds secrets: it is never in
git, and only you should be able to read it (`chmod 600 hub/.env`).

## 3. How people reach it: pick one
**Your server already runs nginx on ports 80 and 443 (most common).** nginx answers for `HUB_DOMAIN` with
https and passes everything on to the hub on `HUB_PORT` (9024). Nothing else is opened.
1. At your domain's DNS, an `A` record: `HUB_DOMAIN` -> the server's public IP address.
2. In `hub/.env`: `COMPOSE_PROFILES=` (empty), `HUB_PUBLIC_PORT=443`, `HUB_PORT=9024`.
3. For whoever runs nginx: [`deploy/hub/nginx.conf`](../deploy/hub/nginx.conf), with the domain and port
   filled in, then `sudo certbot --nginx -d <HUB_DOMAIN>` for the certificate and `sudo nginx -s reload`.
   It needs the WebSocket and no-buffering lines in it: without them PCs can't stay connected and live
   updates arrive late.
4. If nginx runs on another machine or in its own container, it can't reach `127.0.0.1`: set
   `HUB_BIND=0.0.0.0` and `HUB_TRUSTED_PROXIES=<nginx's address>`, point nginx at `http://<server>:9024`,
   and have the admin close port 9024 to the internet.

Telegram sends its messages to `https://<HUB_DOMAIN>` (port 443): nothing to set.

**`https`: no web server on the server yet; Caddy (in this compose file) does it.**
1. At your domain's DNS, an `A` record: `HUB_DOMAIN` -> the server's public IP address.
2. In `hub/.env`: `COMPOSE_PROFILES=https`, and `HUB_PUBLIC_PORT=443` (or another port people will type,
   like `9024`, with `HUB_PORT` set to a different one, like `8090`).
3. Caddy gets a free certificate (Let's Encrypt) the first time it starts and renews it by itself. Let's
   Encrypt checks the domain on port 80 or 443, so one of them must be reachable and free.

On a port other than 443, 80, 88 or 8443, the hub fetches Telegram messages itself: nothing to set.

**`tunnel`: the server is on a network the internet can't reach (a university or an office).**
1. In Cloudflare (free account, the domain added to it): Zero Trust, Networks, Tunnels, Create a tunnel
   (Cloudflared). Copy its token.
2. In the tunnel's Public Hostname, add `HUB_DOMAIN` with the service `http://127.0.0.1:<HUB_PORT>`.
3. In `hub/.env`: `COMPOSE_PROFILES=tunnel`, `HUB_PUBLIC_PORT=443` and `CLOUDFLARE_TUNNEL_TOKEN=<the token>`.

Nothing is opened in the firewall: the tunnel dials out to Cloudflare. The address stays the same, so
Telegram, Google sign-in and paired PCs keep working after restarts.

## 4. Start it
```bash
docker compose --env-file hub/.env -f compose.hub.yml up -d --build
docker compose --env-file hub/.env -f compose.hub.yml ps
```
The first build takes a few minutes (the web app). Then open `https://<HUB_DOMAIN>` and **sign up: the
first account is the owner's.** To keep strangers out after that, set `HUB_SIGNUP_OPEN=false` and run the
`up -d` command again.

## 5. Connect your PC
On the PC where your Stackee runs: **Settings, Use from anywhere**. Open `https://<HUB_DOMAIN>`, sign in,
go to **Your PC** and copy the code, then enter the hub address and that code in Stackee. Now open
`https://<HUB_DOMAIN>` on your phone: it is your Stackee, running on your PC. While the PC is off, the hub
says so.

## 6. Optional: your own Stackee on the server, always on
Without this, your Stackee (the Chief, the bots, your projects) runs on your PC, and is off when the PC is.
With it, your own Stackee runs on the server next to the hub: the AI assistant, schedules, the daily brief
and Telegram keep working with your PC off. Your projects and AI accounts then live on the server, in
`data/`, and projects can't use folders on your PC (they can still be saved to GitHub). Only the owner's
account (the first one) uses it; other people's Stackee stays on their own PCs.

It needs a bigger server than the hub alone: about 4 GB of memory and 20 GB of disk to start (Claude Code,
Chromium, the projects and their previews).

1. In `hub/.env`:
   ```bash
   COMPOSE_PROFILES=backend                # with Caddy or the tunnel: https,backend or tunnel,backend
   HUB_OWNER_INSTANCE=http://127.0.0.1:8001
   HUB_SECRET=<run: openssl rand -hex 32>
   DOCKER_GID=<run: getent group docker | cut -d: -f3>
   ```
   `HUB_SECRET` is shared by the hub and your Stackee: your Stackee takes only requests the hub signed with
   it for your account (or from the server itself). Keep it private.
2. Your Stackee's own settings: `cp .env.example .env` (in the repository's top folder). For Claude, paste a
   token from `claude setup-token` into `CLAUDE_CODE_OAUTH_TOKEN`, or add an account later in Stackee (top
   right, Claude account). To bring your projects from your PC, see "Your data" in `docs/DEPLOY.md`.
3. `mkdir -p data`, then start it with the same `up -d --build` command (the first build takes about ten
   minutes).

Open `https://<HUB_DOMAIN>` and sign in as the owner: it is your Stackee on the server. If your PC is also
connected (step 5), the PC wins while it's online, and the server's Stackee answers when it isn't: keep one
of them, so your projects don't end up split between the two. If `compose.yml` already runs a Stackee on
this server, don't add the `backend` profile: set `HUB_SECRET` in that Stackee's `.env` too, restart it, and
point `HUB_OWNER_INSTANCE` at it.

**Website previews** (a project's site while the team builds it) don't open through the hub yet, on the
server or from your PC: they show on the computer Stackee runs on.

## Optional
- **Continue with Google:** make a "Web application" OAuth client in Google Cloud with the redirect URI
  `https://<HUB_DOMAIN>/hub/google/callback`, and put its id and secret in `hub/.env`.
- **The shared Telegram bot:** put the token from @BotFather in `HUB_TELEGRAM_TOKEN`. On the server,
  Telegram sends messages to the hub (a webhook). **One hub per bot**: stop any other hub that uses the same
  token (for example one on your PC), or the two take turns and messages go missing.

## Everyday
```bash
cd ~/stackee
docker compose --env-file hub/.env -f compose.hub.yml logs -f hub             # what it's doing
git pull && docker compose --env-file hub/.env -f compose.hub.yml up -d --build   # update
docker compose --env-file hub/.env -f compose.hub.yml down                    # stop
```
**Back up `hub/data/`** (the hub's database). Losing it means everyone signs up and pairs their PC again;
their projects are safe on their own PCs. With step 6, **also back up `data/`**: your Stackee's projects,
settings and `secret.key` (which unlocks its saved connections).
