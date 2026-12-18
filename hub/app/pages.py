"""The hub's own pages: sign up, sign in (email or Google), sign out, and what a signed-in user sees before
their Stackee is ready. Everything else on the hub is the user's own Stackee (main.py)."""

import html
import re
import time
from urllib.parse import quote, urlsplit

from fastapi import APIRouter, Form, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from sqlmodel import Session, func, select

from . import google, passwords, sessions
from .config import settings
from .db import User, engine, instance_of

router = APIRouter()

# Wrong passwords per address before a pause, and how long the pause lasts.
LIMIT, WINDOW = 8, 300
_failed: dict[str, list[float]] = {}
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$")
NEXT_COOKIE = "stackee_hub_next"  # where to go after Google sends the browser back


def _ip(request: Request) -> str:
    return request.client.host if request.client else "?"


def _paused(ip: str) -> bool:
    now = time.monotonic()
    _failed[ip] = [t for t in _failed.get(ip, []) if now - t < WINDOW]
    return len(_failed[ip]) >= LIMIT


def _fail(ip: str) -> None:
    _failed.setdefault(ip, []).append(time.monotonic())


def safe_next(value: str | None) -> str:
    """Only a path on this hub: never another site (`//evil.example`, `/\\evil.example`)."""
    if value and value.startswith("/") and not value.startswith(("//", "/\\")):
        return value
    return "/"


def _same_origin(request: Request) -> bool:
    origin = request.headers.get("origin")
    if not origin or origin == "null":
        return request.headers.get("sec-fetch-site") in (None, "same-origin", "none")
    return urlsplit(origin).netloc == request.headers.get("host")


def _signed_in(response: Response, token: str) -> Response:
    response.set_cookie(sessions.COOKIE, token, max_age=sessions.DAYS * 86400, httponly=True, samesite="lax",
                        secure=settings.cookie_secure, path="/")
    return response


# ---------- the look ----------

# Stackee's mark (web/src/components/Logo.tsx): three offset bricks.
MARK = ('<svg width="28" height="28" viewBox="0 0 64 64" aria-hidden="true"><rect x="4" y="4" width="56" height="56" '
        'rx="14" fill="#171717"/><rect x="22" y="14" width="28" height="10" rx="5" fill="#fff"/><rect x="14" y="27" '
        'width="28" height="10" rx="5" fill="#A1A1A1"/><rect x="22" y="40" width="28" height="10" rx="5" fill="#fff"/>'
        '</svg>')

# Google's "G", as Google's sign-in branding guidelines show it.
GOOGLE_G = ('<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24'
            'v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 '
            '24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 '
            '4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path '
            'fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 '
            '39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 '
            '44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>')

STYLE = """
*{box-sizing:border-box}html,body{height:100%}
body{margin:0;background:#fafaf9;color:#171717;-webkit-font-smoothing:antialiased;overflow-x:hidden;
font:15px/1.5 "Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI","Apple SD Gothic Neo","Malgun Gothic",sans-serif}
.shell{min-height:100%;display:grid;grid-template-columns:minmax(0,1fr)}
@media(min-width:960px){.shell{grid-template-columns:minmax(0,1fr) minmax(0,1.05fr)}}
.side{position:relative;isolation:isolate;display:flex;flex-direction:column;padding:28px 28px 24px;min-height:100vh;
overflow:hidden}
.side:before{content:"";position:absolute;z-index:-1;width:620px;height:620px;left:-260px;top:-300px;border-radius:50%;
background:radial-gradient(closest-side,rgba(168,162,158,.22),rgba(250,250,249,0));filter:blur(8px);
animation:drift 18s ease-in-out infinite alternate}
@media(min-width:960px){.side{padding:32px 56px 28px}}
.brand{display:inline-flex;align-items:center;gap:10px;font-weight:650;font-size:16px;letter-spacing:-.01em;
color:inherit;text-decoration:none;align-self:flex-start}
.brand svg{transition:transform .6s cubic-bezier(.16,1,.3,1)}.brand:hover svg{transform:rotate(-8deg) scale(1.06)}
.center{flex:1;display:flex;align-items:center;justify-content:center;padding:40px 0}
.card{width:100%;max-width:384px}
h1{font-size:30px;line-height:1.15;letter-spacing:-.025em;font-weight:650;margin:0 0 8px;text-wrap:balance}
h1 .w{display:inline-block;white-space:pre}
.lead{margin:0 0 28px;color:#57534e;font-size:15px}
.google{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;height:46px;border-radius:12px;
border:1px solid #e7e5e4;background:#fff;color:#171717;font:inherit;font-weight:550;text-decoration:none;
box-shadow:0 1px 2px rgba(23,23,23,.04);transition:background .2s,border-color .2s,box-shadow .3s,
transform .3s cubic-bezier(.16,1,.3,1)}
.google:hover{background:#fff;border-color:#d6d3d1;box-shadow:0 6px 18px rgba(23,23,23,.08);transform:translateY(-1px)}
.google:active{transform:translateY(0) scale(.99)}
.or{display:flex;align-items:center;gap:14px;margin:22px 0;color:#a8a29e;font-size:12.5px}
.or:before,.or:after{content:"";flex:1;height:1px;background:#e7e5e4}
label{display:block;font-size:13px;font-weight:550;margin:0 0 6px;color:#292524}
.field{margin-bottom:14px}.wrap{position:relative}
input{width:100%;height:46px;border:1px solid #e7e5e4;border-radius:12px;padding:0 14px;font:inherit;
background:#fff;color:inherit;transition:border-color .2s,box-shadow .3s}
input::placeholder{color:#a8a29e}
input:focus{outline:none;border-color:#171717;box-shadow:0 0 0 4px rgba(23,23,23,.07)}
.wrap input{padding-right:64px}
.peek{position:absolute;right:6px;top:6px;height:34px;padding:0 10px;border:0;border-radius:8px;background:none;
color:#57534e;font:inherit;font-size:13px;cursor:pointer;transition:background .2s,color .2s}
.peek:hover{background:#f5f5f4;color:#171717}
.peek:focus-visible,.primary:focus-visible,.google:focus-visible,.switch a:focus-visible,.brand:focus-visible{
outline:2px solid #171717;outline-offset:2px}
.primary{position:relative;overflow:hidden;width:100%;height:46px;margin-top:8px;border:0;border-radius:12px;
background:#171717;color:#fff;font:inherit;font-weight:600;cursor:pointer;
transition:background .2s,opacity .2s,transform .3s cubic-bezier(.16,1,.3,1),box-shadow .3s}
.primary:after{content:"";position:absolute;inset:0;transform:translateX(-120%);
background:linear-gradient(100deg,transparent 30%,rgba(255,255,255,.16) 50%,transparent 70%);
transition:transform .9s cubic-bezier(.16,1,.3,1)}
.primary:hover{background:#262626;box-shadow:0 8px 22px rgba(23,23,23,.22);transform:translateY(-1px)}
.primary:hover:after{transform:translateX(120%)}
.primary:active{transform:translateY(0) scale(.985)}
.primary[disabled]{opacity:.65;cursor:default;transform:none;box-shadow:none}
.spin{display:inline-block;width:14px;height:14px;margin-right:8px;vertical-align:-2px;border-radius:50%;
border:2px solid rgba(255,255,255,.35);border-top-color:#fff;animation:spin .7s linear infinite}
.hint{margin:6px 0 0;font-size:12.5px;color:#78716c}
.err{display:flex;gap:8px;align-items:flex-start;background:#fef2f2;color:#b91c1c;border:1px solid #fee2e2;
border-radius:12px;padding:10px 12px;font-size:13.5px;margin:0 0 18px}
.switch{margin:22px 0 0;font-size:14px;color:#57534e;text-align:center}
.linkish{border:0;background:none;padding:0;font:inherit;color:#57534e;cursor:pointer;text-decoration:underline;
text-underline-offset:3px;text-decoration-color:#d6d3d1}.linkish:hover{color:#171717}
.switch a{color:#171717;font-weight:550;text-underline-offset:3px;text-decoration-color:#d6d3d1;
transition:text-decoration-color .2s}.switch a:hover{text-decoration-color:#171717}
.fine{font-size:12px;color:#a8a29e;text-align:center;margin:0}
.visual{display:none}
@media(min-width:960px){.visual{display:block;position:relative;margin:12px 12px 12px 0;border-radius:24px;
overflow:hidden;background:#1c1917}
.photo{position:absolute;inset:-24px;background:url('/home/hero.jpg') center/cover no-repeat;
filter:saturate(.9) contrast(1.05);will-change:transform}
.visual:after{content:"";position:absolute;inset:0;pointer-events:none;
background:linear-gradient(180deg,rgba(12,10,9,.05) 20%,rgba(12,10,9,.82)),
radial-gradient(120% 80% at 80% 0%,rgba(12,10,9,0),rgba(12,10,9,.28))}}
.story{position:absolute;left:40px;right:40px;bottom:40px;z-index:1;color:#fff}
.story h2{font-size:28px;line-height:1.2;letter-spacing:-.02em;font-weight:600;margin:0 0 20px;max-width:30ch;
text-wrap:balance}
.stack{position:relative;height:150px;max-width:420px;will-change:transform}
.note{position:absolute;left:0;right:0;display:flex;gap:12px;align-items:center;padding:12px 14px;border-radius:16px;
background:rgba(255,255,255,.95);color:#171717;box-shadow:0 14px 36px rgba(0,0,0,.28);font-size:13.5px;
-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.note[data-slot="0"]{top:0;left:0}.note[data-slot="1"]{top:72px;left:28px;right:-28px}
.dot{flex:none;width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:#171717;color:#fff;
font-size:13px;font-weight:600}.note b{display:block;font-weight:600}.note span{color:#57534e}
.pill{margin-left:auto;flex:none;padding:5px 11px;border-radius:999px;background:#171717;color:#fff;font-size:12px;
font-weight:600}
.wait .primary{margin-top:24px}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes drift{to{transform:translate(120px,90px) scale(1.15)}}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition:none!important}}
"""

# Motion, with the browser's own animations (no third-party script on a page where passwords are typed). All of
# it is skipped when the device asks for less motion.
SCRIPT = """
(()=>{
const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease='cubic-bezier(.16,1,.3,1)';
document.querySelectorAll('.peek').forEach(b=>b.addEventListener('click',()=>{const i=b.previousElementSibling;
const show=i.type==='password';i.type=show?'text':'password';b.textContent=show?'Hide':'Show';
b.setAttribute('aria-pressed',show);b.setAttribute('aria-label',show?'Hide password':'Show password');i.focus()}));
document.querySelectorAll('form[data-busy]').forEach(f=>f.addEventListener('submit',()=>{const b=f.querySelector('.primary');
if(b){b.disabled=true;b.innerHTML='<span class="spin" aria-hidden="true"></span>'+f.dataset.busy}}));
if(calm)return;
// The heading arrives word by word; the rest of the form follows it up.
const h=document.querySelector('.card h1');let t=0;
if(h){const words=h.textContent.trim().split(/\\s+/);h.setAttribute('aria-label',h.textContent.trim());
h.innerHTML=words.map(w=>'<span class="w" aria-hidden="true">'+w.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))+' </span>').join('');
h.querySelectorAll('.w').forEach((w,i)=>{w.animate([{opacity:0,transform:'translateY(14px)',filter:'blur(6px)'},
{opacity:1,transform:'none',filter:'blur(0)'}],{duration:800,delay:120+i*70,easing:ease,fill:'backwards'});t=120+i*70});}
[...document.querySelectorAll('.card > :not(h1), .card form > *')].filter(e=>!e.matches('form, input[type=hidden]'))
.forEach((e,i)=>e.animate([{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}],
{duration:700,delay:t+160+i*55,easing:ease,fill:'backwards'}));
const err=document.querySelector('.err');
if(err)err.animate([{transform:'translateX(0)'},{transform:'translateX(-6px)'},{transform:'translateX(5px)'},
{transform:'translateX(-3px)'},{transform:'translateX(0)'}],{duration:420,delay:500,easing:'ease-out'});
// The photo opens from its edge and settles; then it drifts, and leans away from the pointer.
const v=document.querySelector('.visual'),p=document.querySelector('.photo'),s=document.querySelector('.stack');
if(!v||getComputedStyle(v).display==='none')return;
v.animate([{clipPath:'inset(0 0 0 100% round 24px)'},{clipPath:'inset(0 0 0 0 round 24px)'}],
{duration:1300,easing:'cubic-bezier(.77,0,.18,1)',fill:'backwards'});
p.animate([{transform:'scale(1.18)'},{transform:'scale(1.04)'}],{duration:2200,easing:ease,fill:'forwards'});
const h2=document.querySelector('.story h2');
h2.animate([{opacity:0,transform:'translateY(16px)'},{opacity:1,transform:'none'}],
{duration:900,delay:900,easing:ease,fill:'backwards'});
let mx=0,my=0,cx=0,cy=0;
v.addEventListener('pointermove',e=>{const r=v.getBoundingClientRect();mx=(e.clientX-r.left)/r.width-.5;
my=(e.clientY-r.top)/r.height-.5});v.addEventListener('pointerleave',()=>{mx=my=0});
(function loop(){cx+=(mx-cx)*.06;cy+=(my-cy)*.06;
p.style.translate=(-cx*18)+'px '+(-cy*14)+'px';s.style.translate=(cx*10)+'px '+(cy*8)+'px';
requestAnimationFrame(loop)})();
// What the team says, arriving one after another: the newest slides in under, the oldest lifts away.
const news=[['L','The menu page is ready','Lead, Bakery website','Approve'],
['C','Two new orders came in overnight','Chief, this morning\\'s brief',''],
['R','Pull request passed every check','PR reviewer, Booking app','Merge'],
['P','Your PC is connected','Stackee on your PC',''],
['D','Three layout ideas to pick from','Designer, Bakery website','Pick']];
const make=([d,b,sp,pill])=>{const n=document.createElement('div');n.className='note';
n.innerHTML='<div class="dot"></div><div><b></b><span></span></div>'+(pill?'<div class="pill"></div>':'');
n.querySelector('.dot').textContent=d;n.querySelector('b').textContent=b;n.querySelector('span').textContent=sp;
if(pill)n.querySelector('.pill').textContent=pill;return n};
s.replaceChildren();let next=0;
const arrive=()=>{const n=make(news[next++%news.length]);const old=[...s.querySelectorAll('.note:not(.leaving)')];
if(old.length>=2){const top=old[0],low=old[1];top.classList.add('leaving');
top.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-28px) scale(.94)',filter:'blur(4px)'}],
{duration:650,easing:ease,fill:'forwards'});setTimeout(()=>top.remove(),700);
const a=low.getBoundingClientRect();low.dataset.slot=0;const b=low.getBoundingClientRect();
low.animate([{transform:`translate(${a.left-b.left}px,${a.top-b.top}px)`},{transform:'none'}],{duration:750,easing:ease})}
n.dataset.slot=old.length?1:0;s.append(n);
n.animate([{opacity:0,transform:'translateY(36px) scale(.96)'},{opacity:1,transform:'none'}],
{duration:800,delay:old.length>=2?120:0,easing:ease,fill:'backwards'})};
setTimeout(()=>{arrive();setTimeout(arrive,700);setInterval(()=>{if(!document.hidden)arrive()},4200)},1100);
})();
"""


STORY = """<h2>Your AI team,
on the web, your PC and your phone.</h2><div class="stack"><div class="note" data-slot="0"><div class="dot">L</div>
<div><b>The menu page is ready</b><span>Lead, Bakery website</span></div><div class="pill">Approve</div></div>
<div class="note" data-slot="1"><div class="dot">C</div><div><b>Two new orders came in overnight</b><span>Chief,
this morning's brief</span></div></div></div>"""


def page(title: str, body: str, status: int = 200, visual: bool = True, story: str = STORY) -> HTMLResponse:
    """A hub page: the card on the left and, on wide screens, the photo with a short story on the right."""
    aside = (f'<aside class="visual" aria-hidden="true"><div class="photo"></div><div class="story">{story}</div>'
             f"</aside>") if visual else ""
    return HTMLResponse(
        f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" '
        f'content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">'
        f'<title>{html.escape(title)} - Stackee</title><link rel="icon" href="/icon.svg"><style>{STYLE}</style></head>'
        f'<body><div class="shell"><section class="side"><a class="brand" href="/">{MARK}Stackee</a>'
        f'<div class="center"><main class="card">{body}</main></div>'
        f'<p class="fine">Your projects and keys stay in your own Stackee, never on this hub.</p></section>{aside}</div>'
        f"<script>{SCRIPT}</script></body></html>",
        status_code=status, headers={"cache-control": "no-store", "x-frame-options": "DENY",
                                     "referrer-policy": "same-origin"})


def _error(text: str | None) -> str:
    return f'<div class="err" role="alert">{html.escape(text)}</div>' if text else ""


def _google_button(next_path: str, verb: str) -> str:
    if not google.configured():
        return ""
    href = f"/hub/google/start?next={quote(next_path, safe='')}"
    return f'<a class="google" href="{html.escape(href)}">{GOOGLE_G}{verb} with Google</a><div class="or">or</div>'


def _password_field(autocomplete: str, hint: str = "") -> str:
    minimum = f' minlength="{passwords.MIN_LENGTH}"' if autocomplete == "new-password" else ""
    hint_html = f'<p class="hint">{hint}</p>' if hint else ""
    return (f'<div class="field"><label for="password">Password</label><div class="wrap"><input id="password" '
            f'name="password" type="password" autocomplete="{autocomplete}" required{minimum}>'
            f'<button type="button" class="peek" aria-label="Show password" aria-pressed="false">Show</button></div>'
            f"{hint_html}</div>")


def _login_page(next_path: str, error: str | None = None, email: str = "", status: int = 200) -> HTMLResponse:
    switch = ('<p class="switch">New to Stackee? <a href="/hub/signup">Make an account</a></p>'
              if settings.signup_open else "")
    return page("Sign in", f"""<h1>Welcome back</h1><p class="lead">Sign in to reach your AI team.</p>
{_error(error)}{_google_button(next_path, "Continue")}
<form method="post" action="/hub/login" data-busy="Signing in...">
<input type="hidden" name="next" value="{html.escape(next_path)}">
<div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email"
required placeholder="you@example.com" value="{html.escape(email)}" autofocus></div>
{_password_field("current-password")}<button class="primary">Sign in</button></form>{switch}""", status)


def _signup_page(error: str | None = None, name: str = "", email: str = "", status: int = 200) -> HTMLResponse:
    return page("Make an account", f"""<h1>Make your Stackee account</h1><p class="lead">One account for the
website, your PC and your phone.</p>{_error(error)}{_google_button("/", "Sign up")}
<form method="post" action="/hub/signup" data-busy="Making your account...">
<div class="field"><label for="name">Your name</label><input id="name" name="name" autocomplete="name" required
maxlength="80" value="{html.escape(name)}" autofocus></div>
<div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email"
required placeholder="you@example.com" value="{html.escape(email)}"></div>
{_password_field("new-password", f"At least {passwords.MIN_LENGTH} characters.")}
<button class="primary">Make my account</button></form>
<p class="switch">Have an account? <a href="/hub/login">Sign in</a></p>""", status)


def waiting(user: User, online: bool = False) -> HTMLResponse:
    """Signed in, but no Stackee of their own yet: connect a PC (devices.py), or, for the people on the owner's
    list, a Stackee of their own on this server (online.py)."""
    hi = f"<h1>Hi {html.escape(user.name or user.email)}</h1>"
    signout = ('<form method="post" action="/hub/logout"><p class="switch"><button class="linkish">Sign out</button>'
               "</p></form>")
    if online:
        return page("Almost ready", f"""<div class="wait">{hi}
<p class="lead">Your account is made. Use your AI assistant and bots online, nothing to install. Or connect your
PC to work on folders on it.</p><form method="post" action="/hub/online"><button class="primary">Use it online
</button></form><p class="switch"><a href="/hub/devices">Connect your PC instead</a></p>{signout}</div>""")
    return page("Almost ready", f"""<div class="wait">{hi}
<p class="lead">Your account is made. Connect your PC, and your AI team works on it from here and from your
phone.</p><form method="get" action="/hub/devices"><button class="primary">Connect your PC</button></form>
{signout}</div>""")


def starting() -> HTMLResponse:
    """While a user's online Stackee starts (online.py): it asks every second or two, then opens the app."""
    return page("Setting up", """<div class="wait"><h1>Setting up your Stackee</h1>
<p class="lead" id="say">This takes a few seconds the first time.</p><button class="primary" disabled><span class="spin">
</span>Starting</button><p class="hint" id="problem" role="alert" hidden></p></div>
<script>(()=>{let tries=0;const go=async()=>{tries++;try{const r=await fetch('/hub/online/status',{cache:'no-store'});
const s=await r.json();if(s.ready){location.replace('/');return}
if(s.problem){const p=document.getElementById('problem');p.textContent=s.problem;p.hidden=false;return}}catch(e){}
if(tries===20)document.getElementById('say').textContent='Still starting. It can take up to a minute.';
if(tries<90)setTimeout(go,1500)};setTimeout(go,800)})();</script>""")


def _first_account(session: Session) -> bool:
    return not session.exec(select(func.count()).select_from(User)).one()


def _new_user(session: Session, **fields) -> User:
    """The first account is the owner's: it reaches the owner's own Stackee on this computer."""
    first = _first_account(session)
    user = User(is_owner=first, instance_url=settings.owner_instance if first else None, **fields)
    session.add(user)
    session.commit()
    return user


# ---------- routes ----------

@router.get("/hub/health")
def health():
    return {"ok": True}


@router.get("/hub/login")
def login_form(request: Request, next: str | None = None):  # noqa: A002 - the query parameter's name
    with Session(engine) as session:
        if sessions.user_for(session, request):
            return RedirectResponse(safe_next(next), 303)
    return _login_page(safe_next(next))


@router.post("/hub/login")
def login(request: Request, email: str = Form(""), password: str = Form(""), next: str = Form("/")):  # noqa: A002
    next_path = safe_next(next)
    if not _same_origin(request):
        return _login_page(next_path, "Sign in from Stackee's own page.", status=403)
    ip = _ip(request)
    if _paused(ip):
        return _login_page(next_path, "Too many tries. Wait a few minutes, then try again.", email, 429)
    with Session(engine) as session:
        user = session.exec(select(User).where(User.email == email.strip().lower())).first()
        if user is None or not user.password_hash or not passwords.verify(password, user.password_hash):
            _fail(ip)
            why = ("This account signs in with Google." if user and not user.password_hash and user.google_sub
                   else "That email and password don't match.")
            return _login_page(next_path, why, email, 401)
        token = sessions.create(session, user.id)
    return _signed_in(RedirectResponse(next_path, 303), token)


@router.get("/hub/signup")
def signup_form():
    with Session(engine) as session:
        if not settings.signup_open and not _first_account(session):
            return page("Sign-up is closed", '<h1>Sign-up is closed</h1><p class="lead">Ask the person who runs this '
                                             'Stackee for an account.</p><p class="switch"><a href="/hub/login">Sign '
                                             'in</a></p>', 403)
    return _signup_page()


@router.post("/hub/signup")
def signup(request: Request, name: str = Form(""), email: str = Form(""), password: str = Form("")):
    name, email = name.strip()[:80], email.strip().lower()
    if not _same_origin(request):
        return _signup_page("Sign up from Stackee's own page.", name, email, 403)
    if _paused(_ip(request)):
        return _signup_page("Too many tries. Wait a few minutes, then try again.", name, email, 429)
    if not name:
        return _signup_page("Add your name.", name, email, 400)
    if not EMAIL.match(email):
        return _signup_page("That doesn't look like an email address.", name, email, 400)
    if (problem := passwords.problem(password)):
        return _signup_page(problem, name, email, 400)
    with Session(engine) as session:
        if not settings.signup_open and not _first_account(session):
            return _signup_page("Sign-up is closed.", name, email, 403)
        if session.exec(select(User).where(User.email == email)).first():
            _fail(_ip(request))
            return _signup_page("There's already an account with that email. Sign in instead.", name, email, 409)
        user = _new_user(session, email=email, name=name, password_hash=passwords.hash(password))
        token = sessions.create(session, user.id)
    return _signed_in(RedirectResponse("/", 303), token)


@router.get("/hub/google/start")
def google_start(request: Request, next: str | None = None):  # noqa: A002
    if not google.configured():
        return RedirectResponse("/hub/login", 303)
    url, state = google.start(request)
    response = RedirectResponse(url, 303)
    for key, value in ((google.STATE_COOKIE, state), (NEXT_COOKIE, safe_next(next))):
        response.set_cookie(key, value, max_age=600, httponly=True, samesite="lax", secure=settings.cookie_secure,
                            path="/hub/google")
    return response


@router.get("/hub/google/callback")
async def google_callback(request: Request, code: str = "", state: str = "", error: str = ""):
    next_path = safe_next(request.cookies.get(NEXT_COOKIE))
    if error or not google.configured():
        return _login_page(next_path, "Google sign-in was cancelled." if error else None)
    try:
        who = await google.finish(request, code, state)
    except google.GoogleError as problem:
        return _login_page(next_path, str(problem), status=400)
    with Session(engine) as session:
        user = session.exec(select(User).where(User.google_sub == who["sub"])).first()
        if user is None:
            user = session.exec(select(User).where(User.email == who["email"])).first()
            if user is not None:
                # Google proves this email is theirs. A password set when the account was made wasn't proven
                # (anyone can type any email at sign-up), so it is dropped, and so is every other session.
                user.google_sub, user.password_hash = who["sub"], ""
                session.add(user)
                session.commit()
                sessions.end_all(session, user.id)
            elif not settings.signup_open and not _first_account(session):
                return _login_page(next_path, "Sign-up is closed. Ask the person who runs this Stackee.", status=403)
            else:
                user = _new_user(session, email=who["email"], name=who["name"], google_sub=who["sub"])
        token = sessions.create(session, user.id)
    response = _signed_in(RedirectResponse(next_path, 303), token)
    for key in (google.STATE_COOKIE, NEXT_COOKIE):
        response.delete_cookie(key, path="/hub/google")
    return response


@router.post("/hub/logout")
def logout(request: Request):
    if not _same_origin(request):
        return Response(status_code=403)
    with Session(engine) as session:
        sessions.end(session, request)
    response = RedirectResponse("/hub/login", 303)
    response.delete_cookie(sessions.COOKIE, path="/")
    return response


@router.get("/hub/me")
def me(request: Request):
    with Session(engine) as session:
        user = sessions.user_for(session, request)
    if user is None:
        return JSONResponse({"detail": "Sign in first."}, 401)
    return {"email": user.email, "name": user.name, "owner": user.is_owner, "ready": bool(instance_of(user))}


def to_login(request: Request) -> RedirectResponse:
    target = request.url.path + (f"?{request.url.query}" if request.url.query else "")
    return RedirectResponse(f"/hub/login?next={quote(safe_next(target), safe='')}", 303)
