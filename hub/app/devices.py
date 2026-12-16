"""The Devices page: connect your PC to your account (a one-time code for its connector), see whether it's
online, and remove it. Also the page shown when your PC is off."""

import html
from datetime import datetime
from urllib.parse import urlsplit

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from sqlmodel import Session

from . import pages, relay, sessions
from .config import settings
from .db import Device, User, engine, instance_of, utcnow

router = APIRouter()

STYLE = """<style>
.pc{display:flex;align-items:center;gap:14px;padding:16px;border:1px solid #e7e5e4;border-radius:16px;background:#fff;
margin:0 0 18px}
.pc b{display:block;font-weight:600}.pc span{font-size:13px;color:#78716c}
.lamp{flex:none;width:10px;height:10px;border-radius:50%;background:#d6d3d1}
.lamp.on{background:#16a34a;box-shadow:0 0 0 4px rgba(22,163,74,.15)}
.code{font:600 30px/1 ui-monospace,"Cascadia Mono",Consolas,monospace;letter-spacing:.12em;text-align:center;
padding:18px;border-radius:16px;background:#fff;border:1px dashed #d6d3d1;margin:0 0 18px}
.steps{margin:0 0 18px;padding-left:0;color:#44403c;font-size:14px}.steps li{margin:0 0 10px}
.cmd{display:block;margin-top:6px;padding:10px 12px;border-radius:10px;background:#1c1917;color:#f5f5f4;
font:12.5px/1.5 ui-monospace,"Cascadia Mono",Consolas,monospace;overflow-wrap:anywhere;user-select:all}
.ghost{width:100%;height:42px;margin-top:10px;border:1px solid #e7e5e4;border-radius:12px;background:#fff;
color:#57534e;font:inherit;cursor:pointer}.ghost:hover{border-color:#d6d3d1;color:#171717}
.field{display:block;margin-top:6px;padding:9px 12px;border-radius:10px;background:#fff;border:1px solid #e7e5e4;
font:13px/1.4 ui-monospace,"Cascadia Mono",Consolas,monospace;overflow-wrap:anywhere;user-select:all}
.alt{margin:0 0 18px;font-size:13px;color:#78716c}.alt summary{cursor:pointer}.alt p{margin:8px 0 0}
.ok{background:#f0fdf4;color:#166534;border:1px solid #dcfce7;border-radius:12px;padding:10px 12px;font-size:14px;
margin:0 0 18px}
</style>"""

COMMAND = "uv run --project connector connector/connect.py"


# The right side of the Your PC pages: what connecting the PC gives you.
PC_STORY = """<h2>Your PC does the work.
Your phone keeps up.</h2><div class="stack"><div class="note" data-slot="0"><div class="dot">P</div>
<div><b>Your PC is connected</b><span>Online, ready from anywhere</span></div><div class="pill">Live</div></div>
<div class="note" data-slot="1"><div class="dot">C</div><div><b>The menu page is ready</b><span>Chief, on your
phone</span></div></div></div>"""


def _hub_address(request: Request) -> str:
    """This hub's address as the person opened it (what their PC should connect to): HUB_PUBLIC_URL when it is
    this same address, otherwise the address in the browser (so a wrong or example setting never shows)."""
    here = str(request.base_url).rstrip("/")
    public = settings.public_url.rstrip("/")
    if public and urlsplit(public).hostname == request.url.hostname:
        return public
    return here


def _ago(moment: datetime | None) -> str:
    if moment is None:
        return "not seen yet"
    seconds = int((utcnow() - sessions._aware(moment)).total_seconds())
    for size, unit in ((86400, "day"), (3600, "hour"), (60, "minute")):
        if seconds >= size:
            n = seconds // size
            return f"last seen {n} {unit}{'s' if n != 1 else ''} ago"
    return "last seen just now"


def _pc(device: Device) -> str:
    on = relay.online(device.id)
    return (f'<div class="pc"><i class="lamp{" on" if on else ""}"></i><div><b>{html.escape(device.name)}</b>'
            f'<span>{"Online" if on else "Offline, " + _ago(device.last_seen)}</span></div></div>')


def _devices_page(request: Request, user: User, device: Device | None, code: str | None = None,
                  note: str = "") -> HTMLResponse:
    hub = html.escape(_hub_address(request))
    parts = [STYLE, '<h1>Your PC</h1><p class="lead">Connect your own computer, then use your AI team on it from '
                    'anywhere: this website, or your phone.</p>']
    if note:
        parts.append(f'<div class="ok" role="status">{html.escape(note)}</div>')
    if device:
        parts.append(_pc(device))
    if code:
        parts.append(f"""<div class="code" aria-label="Pairing code">{html.escape(code)}</div>
<ol class="steps" style="padding-left:20px"><li>On your PC, open Stackee and go to <b>Settings</b>, then
<b>Use from anywhere</b>.</li>
<li>Paste this address and the code above, then press <b>Connect this PC</b>:
<code class="field">{hub}</code></li>
<li>That's all: Stackee stays connected whenever it's running on your PC.</li></ol>
<details class="alt"><summary>Or connect with a terminal instead</summary>
<p>In the Stackee folder on your PC, run (and leave it running):</p>
<code class="cmd">{COMMAND} pair {hub} {html.escape(code)}</code></details>
<p class="hint" id="wait">This code works once, for {relay.CODE_MINUTES} minutes. This page updates when your PC
connects.</p>
<script>(()=>{{const first={str(device.id if device else "")!r};const t=setInterval(async()=>{{try{{
const r=await fetch('/hub/devices/status',{{cache:'no-store'}});const d=await r.json();
if(d.device&&d.device.online&&d.device.id!==first){{clearInterval(t);location.href='/hub/devices?connected=1'}}}}
catch(e){{}}}},2000)}})();</script>""")
    else:
        verb = "Connect a different PC" if device else "Connect this PC"
        parts.append(f'<form method="post" action="/hub/devices/code" data-busy="Making a code...">'
                     f'<button class="primary">{verb}</button></form>')
    if (device and relay.online(device.id)) or instance_of(user):
        parts.append('<p class="switch"><a href="/">Open Stackee</a></p>')
    if device:
        parts.append('<form method="post" action="/hub/devices/remove"><button class="ghost">Remove this PC'
                     '</button></form>')
    parts.append('<form method="post" action="/hub/logout"><button class="ghost">Sign out</button></form>')
    return pages.page("Your PC", "".join(parts), story=PC_STORY)


def offline_page(device: Device) -> HTMLResponse:
    return pages.page("Your PC is offline", f"""{STYLE}<h1>Your PC is offline</h1><p class="lead">Your AI team runs on
your PC. Turn it on and start Stackee there: it connects again by itself. Then reload this page.</p>{_pc(device)}
<details class="alt"><summary>Connected with a terminal instead?</summary>
<p>In the Stackee folder on your PC, run:</p><code class="cmd">{COMMAND}</code></details>
<p class="switch"><a href="/hub/devices">Your PC's settings</a></p>""", 503, story=PC_STORY)


def _user(request: Request):
    with Session(engine) as session:
        return sessions.user_for(session, request)


@router.get("/hub/devices")
def devices_page(request: Request, connected: str = ""):
    user = _user(request)
    if user is None:
        return pages.to_login(request)
    with Session(engine) as session:
        device = relay.device_of(session, user.id)
    return _devices_page(request, user, device, note="Your PC is connected." if connected and device else "")


@router.post("/hub/devices/code")
def make_code(request: Request):
    if not pages._same_origin(request):
        return Response(status_code=403)
    user = _user(request)
    if user is None:
        return pages.to_login(request)
    with Session(engine) as session:
        code = relay.new_code(session, user.id)
        device = relay.device_of(session, user.id)
    return _devices_page(request, user, device, code)


@router.get("/hub/devices/status")
def status(request: Request):
    user = _user(request)
    if user is None:
        return JSONResponse({"detail": "Sign in first."}, 401)
    with Session(engine) as session:
        device = relay.device_of(session, user.id)
    if device is None:
        return {"device": None}
    return {"device": {"id": device.id, "name": device.name, "online": relay.online(device.id),
                       "last_seen": device.last_seen.isoformat() if device.last_seen else None}}


@router.post("/hub/devices/remove")
async def remove(request: Request):
    if not pages._same_origin(request):
        return Response(status_code=403)
    user = _user(request)
    if user is None:
        return pages.to_login(request)
    with Session(engine) as session:
        device = relay.device_of(session, user.id)
        if device:
            device_id = device.id
            relay.forget_keys(session, device_id)
            session.delete(device)
            session.commit()
            await relay.disconnect(device_id)
    return RedirectResponse("/hub/devices", 303)
