"""Errors the services raise, and how every error becomes the same JSON answer:
{"error": {"code", "message"}} (plus "fields" for bad input).

Services raise these (never fastapi.HTTPException): they know the rule, not HTTP."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException


class AppError(Exception):
    status = 400
    code = "bad_request"

    def __init__(self, message: str, code: str | None = None, fields: dict | None = None):
        super().__init__(message)
        self.message = message
        self.code = code or self.code
        self.fields = fields


class BadInput(AppError):
    status, code = 400, "invalid_input"


class Unauthorized(AppError):
    status, code = 401, "unauthorized"


class Forbidden(AppError):
    status, code = 403, "forbidden"


class NotFound(AppError):
    status, code = 404, "not_found"


class Conflict(AppError):
    status, code = 409, "conflict"


class Locked(AppError):
    status, code = 423, "locked"


class TooManyRequests(AppError):
    """429: too many attempts; the handler adds the Retry-After header."""

    status, code = 429, "too_many_requests"

    def __init__(self, message: str, retry_after: float):
        super().__init__(message)
        self.retry_after = max(1, int(retry_after + 0.999))


HTTP_CODES = {400: "invalid_input", 401: "unauthorized", 403: "forbidden", 404: "not_found",
              405: "method_not_allowed", 409: "conflict", 429: "too_many_requests"}


def _body(code: str, message: str, fields: dict | None = None) -> dict:
    error = {"code": code, "message": message}
    if fields:
        error["fields"] = fields
    return {"error": error}


def register(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error(_: Request, exc: AppError):
        headers = {"Retry-After": str(exc.retry_after)} if isinstance(exc, TooManyRequests) else None
        return JSONResponse(_body(exc.code, exc.message, exc.fields), status_code=exc.status, headers=headers)

    # Starlette's HTTPException also covers FastAPI's and unknown addresses (404).
    @app.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException):
        return JSONResponse(_body(HTTP_CODES.get(exc.status_code, "error"), str(exc.detail)), status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def bad_input(_: Request, exc: RequestValidationError):
        fields = {".".join(str(p) for p in e["loc"][1:]) or "body": e["msg"] for e in exc.errors()}
        return JSONResponse(_body("invalid_input", "Some fields need fixing", fields), status_code=400)

    # Unexpected errors: logged with the request id, answered without any internals.
    @app.exception_handler(Exception)
    async def server_error(request: Request, exc: Exception):
        request_id = getattr(request.state, "request_id", "")
        logging.getLogger("app").exception("[%s] %s %s", request_id, request.method, request.url.path, exc_info=exc)
        body = _body("server_error", "Something went wrong.")
        body["error"]["requestId"] = request_id
        return JSONResponse(body, status_code=500)
