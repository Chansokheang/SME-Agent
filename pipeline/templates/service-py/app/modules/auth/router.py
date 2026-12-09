"""POST /api/v1/auth/login            {email, password}               -> {data: session}   (public)
POST /api/v1/auth/refresh          {refreshToken}                  -> {data: session}   (public)
POST /api/v1/auth/logout           {refreshToken}                  -> {data: {ok}}      (public)
POST /api/v1/auth/logout-all                                       -> {data: {ok}}
POST /api/v1/auth/change-password  {currentPassword, newPassword}  -> {data: session}
GET  /api/v1/auth/me                                               -> {data: user}

A router is HTTP only: read the request (schemas), call the service, answer {"data": ...}.
No queries and no business rules here."""

from fastapi import APIRouter, Depends

from ...api.deps import AuditContext, CurrentUser, DbSession, rate_limit, require_user
from . import service
from .schemas import ChangePasswordIn, LoginIn, MeAnswer, OkAnswer, RefreshIn, SessionAnswer

router = APIRouter(prefix="/auth", tags=["Auth"])


# public: signing in is how a visitor gets an account's token.
@router.post("/login", response_model=SessionAnswer, dependencies=[Depends(rate_limit("login", 10, 60))])
def login(body: LoginIn, db: DbSession, ctx: AuditContext):
    return {"data": service.login(db, body.email, body.password, ctx)}


# public: the refresh token itself is the proof.
@router.post("/refresh", response_model=SessionAnswer, dependencies=[Depends(rate_limit("refresh", 30, 60))])
def refresh(body: RefreshIn, db: DbSession, ctx: AuditContext):
    return {"data": service.refresh(db, body.refresh_token, ctx)}


# public: ending a session needs only that session's refresh token.
@router.post("/logout", response_model=OkAnswer, dependencies=[Depends(rate_limit("logout", 30, 60))])
def logout(body: RefreshIn, db: DbSession, ctx: AuditContext):
    service.logout(db, body.refresh_token, ctx)
    return {"data": {"ok": True}}


@router.post("/logout-all", response_model=OkAnswer)
def logout_all(db: DbSession, ctx: AuditContext, user: CurrentUser = Depends(require_user())):
    service.logout_everywhere(db, user.user_id, ctx)
    return {"data": {"ok": True}}


@router.post("/change-password", response_model=SessionAnswer,
             dependencies=[Depends(rate_limit("change-password", 10, 60))])
def change_password(body: ChangePasswordIn, db: DbSession, ctx: AuditContext,
                    user: CurrentUser = Depends(require_user())):
    return {"data": service.change_password(db, user.user_id, body.current_password, body.new_password, ctx)}


@router.get("/me", response_model=MeAnswer)
def me(db: DbSession, user: CurrentUser = Depends(require_user())):
    return {"data": service.me(db, user.user_id)}
