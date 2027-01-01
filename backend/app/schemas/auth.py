import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field, StringConstraints, field_validator

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Password = Annotated[str, Field(min_length=8, max_length=72)]  # bcrypt ignores bytes past 72


class _EmailMixin(BaseModel):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def _lower(cls, v: str) -> str:
        return v.lower()


class SignupRequest(_EmailMixin):
    password: Password
    full_name: Name
    organization_name: Name


class LoginRequest(_EmailMixin):
    password: str = Field(min_length=1, max_length=72)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class LoginResponse(BaseModel):
    """Either a finished login (`access_token`) or, when the account has two-factor on, a request for the
    code (`mfa_required` + a short-lived `mfa_token` that is good for nothing else)."""

    access_token: str | None = None
    token_type: str = "bearer"
    mfa_required: bool = False
    mfa_token: str | None = None


class MfaLoginRequest(BaseModel):
    mfa_token: str = Field(min_length=1, max_length=2000)
    code: str = Field(min_length=1, max_length=32)  # a 6-digit app code or a backup code


class PasswordAndCode(BaseModel):
    password: str = Field(min_length=1, max_length=72)
    code: str = Field(min_length=1, max_length=32)


class PasswordOnly(BaseModel):
    password: str = Field(min_length=1, max_length=72)


class CodeOnly(BaseModel):
    code: str = Field(min_length=1, max_length=32)


class OrganizationOut(BaseModel):
    id: uuid.UUID
    name: str
    brand_color: str | None = None
    logo_version: int | None = None  # set when the company has a logo; changes whenever the logo does
    status: str = "active"  # "suspended" means the platform operator has switched the company off


class SupportInfo(BaseModel):
    """Present only while a platform operator is looking at this company in a read-only support session."""

    session_id: uuid.UUID
    expires_at: datetime
    reason: str
    operator_name: str


class MeResponse(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    role: str
    role_label: str = ""  # "Manager", or the name of the person's custom role
    permissions: list[str] = []  # what this person may do; the UI shows or hides things from this
    lead_scope: str = "all"  # which leads this person can see: all | team | own
    is_platform_admin: bool = False  # platform staff only: shows the console in the menu
    email_verified: bool = False
    email_verification_available: bool = False  # false when this server cannot deliver the link
    support: SupportInfo | None = None
    organization: OrganizationOut


class CompanyOut(BaseModel):
    id: uuid.UUID
    name: str
    role_label: str
    status: str
    current: bool


class SwitchCompanyRequest(BaseModel):
    organization_id: uuid.UUID


class TeamMemberCreate(_EmailMixin):
    full_name: Name
    password: Password
    # "owner" can't be granted through the API.
    role: Literal["admin", "manager", "employee"] = "employee"
    custom_role_id: uuid.UUID | None = None  # when set, `role` is ignored


class TeamMemberOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    role: str  # the built-in role
    role_label: str = ""
    custom_role_id: uuid.UUID | None = None


class ForgotPasswordRequest(_EmailMixin):
    pass


class ForgotPasswordResponse(BaseModel):
    detail: str
    # Only filled in development with the mock email provider, so the flow can be tried without an inbox.
    dev_reset_link: str | None = None


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=10, max_length=2000)
    new_password: Password

class InviteCreate(_EmailMixin):
    # "owner" can't be granted through the API.
    role: Literal["admin", "manager", "employee"] = "employee"
    custom_role_id: uuid.UUID | None = None  # when set, `role` is ignored: the person gets this custom role


class InviteOut(BaseModel):
    id: uuid.UUID
    email: str
    role: str
    role_label: str = ""
    custom_role_id: uuid.UUID | None = None
    expires_at: datetime
    created_at: datetime


class InviteCreated(InviteOut):
    link: str  # shown once, here only: just a hash of the secret is stored


class InviteInfo(BaseModel):
    """What someone holding the link may see before accepting."""

    organization_name: str
    email: str
    role: str
    role_label: str = ""
    existing_account: bool = False  # this address already has a Nexora account: join with its password instead


class InviteJoin(BaseModel):
    password: str = Field(min_length=1, max_length=72)
    code: str | None = Field(None, max_length=32)  # two-factor code, when the account has it on


class InviteAccept(BaseModel):
    full_name: Name
    password: Password


class VerifyEmailRequest(BaseModel):
    token: str = Field(max_length=2000)


class ResendVerificationResponse(BaseModel):
    detail: str
    dev_verify_link: str | None = None  # development with simulated email only
