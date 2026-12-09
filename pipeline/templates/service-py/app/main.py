"""The website's API service: every page of the website (and any app or partner) reads and
changes data only through these addresses. The website itself never touches the database.

Layout (see service/README.md): core/ (settings, database, security, crypto, permissions, errors),
api/ (shared dependencies, the router list), modules/<resource>/ (router -> service -> repository -> models).

Security that applies to every address (keep it): security headers, a request-size limit, a request
id, CORS only for the website's own addresses, a per-address request limit, and errors that never
show internals."""

import sys
import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .api.deps import client_ip
from .api.router import api_router
from .core import errors
from .core.config import API_PREFIX, get_settings
from .core.throttle import hit

# Windows: the preview starts this service in its own process group, which switches Ctrl+C off for
# every process in it. uvicorn --reload restarts the server by sending it Ctrl+C, so switch it back on.
if sys.platform == "win32":
    try:
        import ctypes

        ctypes.windll.kernel32.SetConsoleCtrlHandler(None, False)
    except Exception:  # never stop the service from starting over this
        pass

settings = get_settings()
app = FastAPI(title=settings.app_name, docs_url="/docs", redoc_url=None, openapi_url="/openapi.json",
              redirect_slashes=False)

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-site",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}


@app.middleware("http")
async def guard(request: Request, call_next):
    """Request id, size limit, per-address limit on the API, and security headers on every answer."""
    request_id = request.headers.get("x-request-id", "")[:64] or str(uuid.uuid4())
    request.state.request_id = request_id
    size = request.headers.get("content-length")
    if size and size.isdigit() and int(size) > settings.body_limit_kb * 1024:
        response = JSONResponse({"error": {"code": "too_large", "message": "This request is too large."}},
                                status_code=413)
    else:
        try:
            if request.url.path.startswith(API_PREFIX + "/"):
                hit(f"api:{client_ip(request)}", 300, 60)
            response = await call_next(request)
        except errors.TooManyRequests as exc:
            response = JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=429,
                                    headers={"Retry-After": str(exc.retry_after)})
    for name, value in SECURITY_HEADERS.items():
        response.headers.setdefault(name, value)
    if settings.is_production:
        response.headers.setdefault("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload")
    if request.url.path.startswith(API_PREFIX + "/"):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    response.headers["X-Request-Id"] = request_id
    return response


# Added last so it runs first: answers the browser's CORS checks for the website's own addresses only.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-Id"],
    expose_headers=["Retry-After", "X-Request-Id"],
    max_age=600,
)


@app.get("/health", tags=["Health"])
def health():
    """The platform and Deployment check this to know the service is up (outside the version prefix)."""
    return {"ok": True}


app.include_router(api_router, prefix=API_PREFIX)
errors.register(app)
