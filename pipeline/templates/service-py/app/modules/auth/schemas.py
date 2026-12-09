"""What the auth addresses take and answer (request and response shapes)."""

from pydantic import BaseModel, Field

# Signing in only needs the shape of an address (EmailStr would refuse test domains like example.test).
EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=254, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=1, max_length=200)


class RefreshIn(BaseModel):
    refresh_token: str = Field(alias="refreshToken", min_length=20, max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(alias="currentPassword", min_length=1, max_length=200)
    new_password: str = Field(alias="newPassword", min_length=12, max_length=200)


class UserOut(BaseModel):
    id: str
    email: str
    name: str | None = None
    role: str


class SessionOut(BaseModel):
    accessToken: str
    refreshToken: str
    expiresIn: int
    refreshExpiresAt: str
    user: UserOut


class SessionAnswer(BaseModel):
    data: SessionOut


class MeAnswer(BaseModel):
    data: UserOut


class Ok(BaseModel):
    ok: bool


class OkAnswer(BaseModel):
    data: Ok
