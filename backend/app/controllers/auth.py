from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.deps import get_current_user, get_db
from app.models.user import User
from app.schemas.auth import (
    AvailabilityResponse,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    GoogleAuthRequest,
    GoogleAuthResponse,
    GoogleCompleteSignupRequest,
    LoginRequest,
    LoginResponse,
    ResendVerificationRequest,
    ResetPasswordRequest,
    SignupRequest,
    TokenResponse,
    TwoFactorCodeRequest,
    TwoFactorLoginRequest,
    TwoFactorSetupResponse,
    VerificationTicketResponse,
    VerifyEmailRequest,
)
from app.schemas.session import SessionOut
from app.schemas.user import CommunityStats, UserMe
from app.services import auth
from app.services import user as user_service


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def signup(
    payload: SignupRequest, request: Request, db: Session = Depends(get_db)
) -> VerificationTicketResponse:
    return auth.signup(db, payload, request.headers.get("user-agent", ""), _client_ip(request))


def verify_email(
    payload: VerifyEmailRequest, request: Request, db: Session = Depends(get_db)
) -> TokenResponse:
    return auth.verify_email(db, payload, request.headers.get("user-agent", ""), _client_ip(request))


def resend_verification(
    payload: ResendVerificationRequest, db: Session = Depends(get_db)
) -> VerificationTicketResponse:
    return auth.resend_verification(db, payload)


def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)) -> None:
    auth.forgot_password(db, payload)


def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)) -> None:
    auth.reset_password(db, payload)


def check_username(username: str, db: Session = Depends(get_db)) -> AvailabilityResponse:
    # Público: checagem em tempo real no cadastro.
    return auth.check_username(db, username)


def check_email(email: str, db: Session = Depends(get_db)) -> AvailabilityResponse:
    # Público: checagem em tempo real no cadastro.
    return auth.check_email(db, email)


def check_cnpj(cnpj: str, db: Session = Depends(get_db)) -> AvailabilityResponse:
    # Público: checagem em tempo real no cadastro de conta empresarial.
    return auth.check_cnpj(db, cnpj)


def community_stats(db: Session = Depends(get_db)) -> CommunityStats:
    # Público: vitrine da tela de boas-vindas (pré-login).
    return user_service.community_stats(db)


def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)) -> LoginResponse:
    return auth.login(db, payload, request.headers.get("user-agent", ""), _client_ip(request))


def login_2fa(
    payload: TwoFactorLoginRequest, request: Request, db: Session = Depends(get_db)
) -> TokenResponse:
    return auth.login_2fa(db, payload, request.headers.get("user-agent", ""), _client_ip(request))


def google_auth(
    payload: GoogleAuthRequest, request: Request, db: Session = Depends(get_db)
) -> GoogleAuthResponse:
    return auth.google_auth(db, payload, request.headers.get("user-agent", ""), _client_ip(request))


def google_complete_signup(
    payload: GoogleCompleteSignupRequest, request: Request, db: Session = Depends(get_db)
) -> TokenResponse:
    return auth.google_complete_signup(
        db, payload, request.headers.get("user-agent", ""), _client_ip(request)
    )


def me(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> UserMe:
    return auth.me(db, current_user)


def two_factor_setup(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TwoFactorSetupResponse:
    return auth.start_2fa_setup(db, current_user)


def two_factor_enable(
    payload: TwoFactorCodeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> UserMe:
    auth.enable_2fa(db, current_user, payload.code)
    return current_user


def two_factor_disable(
    payload: TwoFactorCodeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> UserMe:
    auth.disable_2fa(db, current_user, payload.code)
    return current_user


def change_password(
    payload: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    auth.change_password(db, current_user, payload)


def logout(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    auth.logout(db, current_user)


def list_sessions(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[SessionOut]:
    return auth.list_sessions(db, current_user)


def revoke_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    auth.revoke_session(db, current_user, session_id)
