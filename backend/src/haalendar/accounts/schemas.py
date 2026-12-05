"""Request and response models of the accounts endpoints (contract: api/modules/accounts.yaml).

+++===+++ 2026-10-15 — Hasan Alizada — HAAL-160. Inputs derive from ApiModel (unknown fields rejected). Password length
is validated by the password policy atom (to report all violations together), not by the schema.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field

from haalendar.security.schemas import ApiModel
from haalendar.texts import Language


class RegistrationIn(ApiModel):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=1, max_length=1024)
    display_name: str = Field(min_length=1, max_length=80)
    time_zone: str = Field(min_length=1, max_length=64)
    invite_token: str | None = Field(default=None, max_length=128)
    # +++===+++ 2026-12-05 12:00 +04 — Hasan Alizada — HAAL-232 (D-147). The interface language the person signed up
    # in (the web app sends its current one); absent → English.
    locale: Language | None = None


class TokenIn(ApiModel):
    token: str = Field(min_length=1, max_length=128)


class LoginIn(ApiModel):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=1, max_length=1024)
    totp_code: str | None = Field(default=None, pattern=r"^\d{6}$")
    recovery_code: str | None = Field(default=None, max_length=32)


class MeOut(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str
    avatar_url: str | None = None
    role: Literal["admin", "user"]
    time_zone: str
    locale: Language
    totp_enabled: bool
    must_change_password: bool
    csrf_token: str | None = None
    version: int


# +++===+++ 2026-11-30 17:30 +04 — Hasan Alizada — HAAL-203. GET /auth/session: `me` is null for a visitor not signed in (no 401).
class SessionStateOut(BaseModel):
    me: MeOut | None


class LoginOut(BaseModel):
    me: MeOut
    csrf_token: str


# +++===+++ 2026-10-15 — Hasan Alizada — HAAL-161. Password reset, re-authentication, password change, admin reset.


class PasswordResetRequestIn(ApiModel):
    email: EmailStr = Field(max_length=254)


class PasswordResetConfirmIn(ApiModel):
    token: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=1, max_length=1024)


class ReauthIn(ApiModel):
    password: str = Field(min_length=1, max_length=1024)
    totp_code: str | None = Field(default=None, pattern=r"^\d{6}$")


class ChangePasswordIn(ApiModel):
    new_password: str = Field(min_length=1, max_length=1024)


# +++===+++ 2026-10-15 — Hasan Alizada — HAAL-162. Two-factor authentication (TOTP) enrolment.


class TotpSetupOut(BaseModel):
    otpauth_uri: str
    secret: str


class TotpEnableIn(ApiModel):
    totp_code: str = Field(pattern=r"^\d{6}$")


class TotpEnableOut(BaseModel):
    recovery_codes: list[str]


# +++===+++ 2026-10-15 — Hasan Alizada — HAAL-163. First-run setup.


class SetupStatusOut(BaseModel):
    setup_required: bool
    setup_token_required: bool
    registration_mode: Literal["invite", "open"]
    demo_mode: bool


class SetupAdminIn(ApiModel):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=1, max_length=1024)
    display_name: str = Field(min_length=1, max_length=80)
    time_zone: str = Field(min_length=1, max_length=64)
    setup_token: str | None = Field(default=None, max_length=256)
    locale: Language | None = None  # HAAL-232, as in RegistrationIn


# +++===+++ 2026-10-15 — Hasan Alizada — HAAL-164. Admin panel: users, invitations, role and status changes.
# Responses carry account data only, never content (ADR-0005). Optional fields are omitted when empty.

UserStatus = Literal["active", "deactivated", "locked", "unverified"]
Role = Literal["admin", "user"]


class AdminUserOut(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str
    role: Role
    status: UserStatus
    totp_enabled: bool
    last_login_at: datetime | None
    created_at: datetime
    version: int


class AdminUserPageOut(BaseModel):
    data: list[AdminUserOut]
    next_cursor: str | None


class AdminUserActionOut(BaseModel):
    user: AdminUserOut
    delivery: Literal["email", "one_time_password"] | None = None
    one_time_password: str | None = None


class AdminUserPatchIn(ApiModel):
    role: Role | None = None


class AdminInviteOut(BaseModel):
    id: uuid.UUID
    email: str
    role: Role
    created_at: datetime
    expires_at: datetime


class AdminInviteListOut(BaseModel):
    data: list[AdminInviteOut]


class AdminInviteIn(ApiModel):
    email: EmailStr = Field(max_length=254)
    role: Role = "user"
    display_name: str | None = Field(default=None, min_length=1, max_length=80)


class AdminInviteCreatedOut(BaseModel):
    delivery: Literal["email", "one_time_password"]
    invite: AdminInviteOut | None = None
    user: AdminUserOut | None = None
    one_time_password: str | None = None


class InviteInfoOut(BaseModel):
    email: str
    expires_at: datetime


class PasswordResetInfoOut(BaseModel):
    """A usable reset link (HAAL-174): only when it ends, nothing about the account."""

    expires_at: datetime


# +++===+++ 2026-10-15 — Hasan Alizada — HAAL-166. Profile (FR-ACC-08): merge-patch of name, time zone and locale.


class ProfilePatchIn(ApiModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=80)
    time_zone: str | None = Field(default=None, min_length=1, max_length=64)
    locale: Language | None = None


# +++===+++ 2026-10-15 — Hasan Alizada — HAAL-171. Verification resend, sessions, recovery codes, instance settings.


class EmailIn(ApiModel):
    email: EmailStr = Field(max_length=254)


class SessionOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    last_seen_at: datetime
    device: str
    ip_prefix: str | None
    current: bool


class SessionListOut(BaseModel):
    data: list[SessionOut]


class RecoveryCodesOut(BaseModel):
    recovery_codes: list[str]


class InstanceSettingsOut(BaseModel):
    registration_mode: Literal["invite", "open"]
    require_admin_2fa: bool
    demo_mode: bool
    smtp_configured: bool
    version: int


class InstanceSettingsPatchIn(ApiModel):
    registration_mode: Literal["invite", "open"] | None = None
    require_admin_2fa: bool | None = None
