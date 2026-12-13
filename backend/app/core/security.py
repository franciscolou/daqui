from datetime import datetime, timedelta, timezone
from typing import Any

from jose import JWTError, jwt
from passlib.context import CryptContext

from app.core.config import settings

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def create_access_token(subject: Any, jti: str | None = None) -> str:
    expire = datetime.now(timezone.utc) + timedelta(
        minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    payload = {"sub": str(subject), "exp": expire}
    if jti:
        # Liga o token a uma sessão (ver models.session.UserSession) para permitir
        # listar/desconectar dispositivos em "Configurações > Dispositivos conectados".
        payload["jti"] = jti
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def _decode_access_payload(token: str) -> dict:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope"):
        # Tickets de propósito único (A2F, verificação de e-mail, redefinição
        # de senha) nunca valem como token de acesso.
        raise JWTError("Token de acesso inválido")
    return payload


def decode_token(token: str) -> str:
    return _decode_access_payload(token)["sub"]


def decode_token_claims(token: str) -> dict:
    """Payload completo (sub + jti quando presente) — usado para checar a sessão."""
    return _decode_access_payload(token)


# Ticket curto emitido após senha correta quando a A2F está ativa; só serve
# para completar o login em /auth/login/2fa (não autentica requisições).
_TWOFA_TICKET_MINUTES = 5


def create_2fa_ticket(subject: Any) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=_TWOFA_TICKET_MINUTES)
    payload = {"sub": str(subject), "scope": "2fa", "exp": expire}
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_2fa_ticket(token: str) -> str:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope") != "2fa":
        raise JWTError("Ticket de A2F inválido")
    return payload["sub"]


# Ticket emitido no cadastro (ou num login com e-mail ainda não confirmado);
# só serve para completar a verificação em /auth/verify-email. O código de 6
# dígitos em si (10 min) fica hasheado no usuário — ver services/auth.py.
_EMAIL_VERIFY_TICKET_MINUTES = 30


def create_email_verify_ticket(subject: Any) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=_EMAIL_VERIFY_TICKET_MINUTES)
    payload = {"sub": str(subject), "scope": "email_verify", "exp": expire}
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_email_verify_ticket(token: str) -> str:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope") != "email_verify":
        raise JWTError("Ticket de verificação inválido")
    return payload["sub"]


# Exportação de "Meus anúncios" (CSV/PDF): o app abre o arquivo como link
# (Linking.openURL), sem como mandar o header Authorization — então pede um
# ticket curto (logado) e o põe na URL, em vez do JWT de sessão (que ficaria
# em histórico/log de proxy por horas). Escopo próprio: não vale como sessão.
_MY_ADS_EXPORT_TICKET_MINUTES = 5


def create_my_ads_export_ticket(subject: Any) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=_MY_ADS_EXPORT_TICKET_MINUTES)
    payload = {"sub": str(subject), "scope": "my_ads_export", "exp": expire}
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_my_ads_export_ticket(token: str) -> str:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope") != "my_ads_export":
        raise JWTError("Ticket de exportação inválido")
    return payload["sub"]


# Token enviado por e-mail (link de redefinição de senha) — vale por 20 min.
_PASSWORD_RESET_TOKEN_MINUTES = 20


def create_password_reset_token(subject: Any) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=_PASSWORD_RESET_TOKEN_MINUTES)
    payload = {"sub": str(subject), "scope": "password_reset", "exp": expire}
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_password_reset_token(token: str) -> str:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope") != "password_reset":
        raise JWTError("Link de redefinição inválido")
    return payload["sub"]


# Convite de conta de staff por e-mail (ver services/staff.py). Vale por 7
# dias — bem mais que os outros tickets: ninguém confirma um convite de
# equipe na hora como confirma um cadastro.
_STAFF_INVITE_TOKEN_MINUTES = 60 * 24 * 7


def create_staff_invite_token(email: str, role: str, invited_by: int) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=_STAFF_INVITE_TOKEN_MINUTES)
    payload = {
        "sub": email,
        "role": role,
        "invited_by": str(invited_by),
        "scope": "staff_invite",
        "exp": expire,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_staff_invite_token(token: str) -> dict:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope") != "staff_invite":
        raise JWTError("Convite inválido")
    return payload


# Emitido quando "Entrar com Google" é a primeira vez desse usuário (sem conta
# com o mesmo e-mail ainda): carrega o perfil já validado pelo Google (sub,
# e-mail, nome, foto) até o passo final do cadastro — escolher um nome de
# usuário — em /auth/google/complete-signup. Mesmo prazo do ticket de
# verificação de e-mail comum.
_GOOGLE_SIGNUP_TICKET_MINUTES = 30


def create_google_signup_ticket(
    google_id: str, email: str, name: str, avatar_url: str | None
) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=_GOOGLE_SIGNUP_TICKET_MINUTES)
    payload = {
        "sub": google_id,
        "email": email,
        "name": name,
        "picture": avatar_url,
        "scope": "google_signup",
        "exp": expire,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_google_signup_ticket(token: str) -> dict:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope") != "google_signup":
        raise JWTError("Ticket de cadastro Google inválido")
    return payload


# --- Painel de anúncios (AdAdmin) ---------------------------------------
#
# AdAdmin é um ator completamente separado de User (time interno de
# anúncios, não morador do app) mas compartilha processo/SECRET_KEY com o
# resto do backend desde a fusão do ads-backend. Todo token/ticket de AdAdmin
# carrega um `scope` próprio (prefixo "ads_"), nunca reaproveitado pelos
# tickets de User acima. Isso garante DOIS sentidos de isolamento:
#   1. Um token de AdAdmin nunca autentica como User: `_decode_access_payload`
#      (usado por get_current_user) já rejeita qualquer payload com `scope`
#      preenchido — o token de acesso normal do AdAdmin usa scope="ads_admin"
#      de propósito, então cai nessa rejeição de graça.
#   2. Um ticket/token de User (2fa/password_reset/staff_invite, mesmos nomes
#      de scope que existiam no ads-backend antes da fusão) nunca é aceito
#      pelos decoders abaixo, porque cada um exige seu próprio scope "ads_*"
#      exato — sem isso, um convite de staff do Daqui (scope="staff_invite")
#      seria aceito pelo "aceitar convite" do painel de anúncios e criaria
#      uma conta AdAdmin pro e-mail/role do token alheio.
def create_ads_admin_access_token(subject: Any) -> str:
    expire = datetime.now(timezone.utc) + timedelta(
        minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    payload = {"sub": str(subject), "scope": "ads_admin", "exp": expire}
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_ads_admin_access_token(token: str) -> str:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope") != "ads_admin":
        raise JWTError("Token de acesso inválido")
    return payload["sub"]


def create_ads_2fa_ticket(subject: Any) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=_TWOFA_TICKET_MINUTES)
    payload = {"sub": str(subject), "scope": "ads_2fa", "exp": expire}
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_ads_2fa_ticket(token: str) -> str:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope") != "ads_2fa":
        raise JWTError("Ticket de A2F inválido")
    return payload["sub"]


def create_ads_password_reset_token(subject: Any) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=_PASSWORD_RESET_TOKEN_MINUTES)
    payload = {"sub": str(subject), "scope": "ads_password_reset", "exp": expire}
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_ads_password_reset_token(token: str) -> str:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope") != "ads_password_reset":
        raise JWTError("Link de redefinição inválido")
    return payload["sub"]


def create_ads_staff_invite_token(email: str, role: str, invited_by: int) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=_STAFF_INVITE_TOKEN_MINUTES)
    payload = {
        "sub": email,
        "role": role,
        "invited_by": str(invited_by),
        "scope": "ads_staff_invite",
        "exp": expire,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_ads_staff_invite_token(token: str) -> dict:
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("scope") != "ads_staff_invite":
        raise JWTError("Convite inválido")
    return payload
