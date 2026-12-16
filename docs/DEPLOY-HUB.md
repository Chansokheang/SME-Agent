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
| `hub` | sign-in, accounts, the relay, the shared Telegram bot | 8090 (`HUB_PORT`) |
| `web` | the Stackee web app everyone sees after signing in | 3090 (`HUB_WEB_PORT`) |
| `https` or `tunnel` | how people reach it from the internet (pick one) | 80 and 443, or none |

You need: a Linux server with Docker and Docker Compose, and a domain or subdomain for the hub
(e.g. `stackee.example.com`).

## 1. Put the code on the server
```bash
git clone <your repo> ~/stackee
cd ~/stackee
```
Only `hub/`, `web/`, `deploy/hub/` and `compose.hub.yml` are used.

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
**`https`: the server can be reached from the internet on ports 80 and 443.**
1. At your domain's DNS, add an `A` record: `HUB_DOMAIN` -> the server's public IP address.
2. In `hub/.env`: `COMPOSE_PROFILES=https`.

Caddy gets a free certificate (Let's Encrypt) the first time it starts and renews it by itself. If ports
80 and 443 are closed, ask the server's admin to open them.

**`tunnel`: the server is on a network the internet can't reach (a university or an office).**
1. In Cloudflare (free account, the domain added to it): Zero Trust, Networks, Tunnels, Create a tunnel
   (Cloudflared). Copy its token.
2. In the tunnel's Public Hostname, add `HUB_DOMAIN` with the service `http://127.0.0.1:8090`.
3. In `hub/.env`: `COMPOSE_PROFILES=tunnel` and `CLOUDFLARE_TUNNEL_TOKEN=<the token>`.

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
their projects are safe on their own PCs.
