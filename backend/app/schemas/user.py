from datetime import datetime

from pydantic import BaseModel, EmailStr, field_validator, model_validator

# Regra única de username (compartilhada com o cadastro).
from app.core.username import USERNAME_RE
from app.core.username import validate as _validate_username
from app.models.user import AccountType, StaffRole, UserBadge

__all__ = ["USERNAME_RE"]  # re-exportado para quem importa daqui


class UserPublic(BaseModel):
    id: int
    username: str
    name: str
    bio: str | None
    avatar_url: str | None
    cover_url: str | None = None
    neighborhood: str
    city: str | None = None
    state: str | None = None
    badge: UserBadge | None
    account_type: AccountType = AccountType.PERSONAL
    verified: bool
    posts_count: int
    interactions_count: int
    created_at: datetime
    latitude: float | None = None
    longitude: float | None = None
    # True quando o perfil é de outro bairro: só nome, @username, foto e nº de posts.
    locked: bool = False
    # True quando quem vê bloqueou este usuário (ver services/block.py).
    is_blocked: bool = False

    model_config = {"from_attributes": True}

    @model_validator(mode="before")
    @classmethod
    def _hide_private_location(cls, data):
        """UserPublic é o autor de post/comentário/mensagem/membro de grupo —
        visto por outras pessoas. Nunca leva as coordenadas do cadastro, e
        nada de localização de quem desativou "Mostrar localização
        aproximada" ou de conta empresarial. Só vale montando direto do ORM
        como UserPublic; UserMe/UserAdminOut (o próprio usuário e a
        moderação) veem tudo."""
        if cls is not UserPublic or isinstance(data, dict) or not hasattr(data, "account_type"):
            return data
        out = {name: getattr(data, name) for name in cls.model_fields if hasattr(data, name)}
        out["latitude"] = out["longitude"] = None
        is_business = data.account_type == AccountType.BUSINESS
        if is_business or not data.show_location:
            out["neighborhood"] = ""
        if is_business:
            out["city"] = out["state"] = None
        return out


class UserMe(UserPublic):
    email: EmailStr
    # Só dígitos; só conta empresarial tem (a UI reaplica a máscara).
    cnpj: str | None = None
    # Lido de User.two_factor_enabled (property → totp_enabled).
    two_factor_enabled: bool = False
    # False = conta criada via Google que nunca definiu senha própria — ver
    # User.has_password. Usado pelas Configurações pra trocar a seção
    # "Trocar senha" por "Definir senha" (fluxo de redefinição por e-mail).
    has_password: bool = True
    # Aviso de moderação pendente (post/comentário removido) — não persistido no
    # modelo, computado e "consumido" (marcado como lido) a cada /auth/me.
    pending_notice: str | None = None
    # Privacidade e preferências de notificação (só visíveis para o próprio usuário).
    show_location: bool = True
    searchable: bool = True
    hide_resident_badge: bool = False
    notify_likes: bool = True
    notify_comments: bool = True
    notify_messages: bool = True
    notify_neighborhood_alerts: bool = True
    # "Incluir redondezas": inclui bairros vizinhos no feed (ver User.include_nearby).
    include_nearby: bool = False
    # Cargo de staff (app de moderação). None = residente comum.
    staff_role: StaffRole | None = None
    # Já contratou algum anúncio com o e-mail desta conta — decide se a sidebar
    # do app mostra "Meus anúncios" ou "Anuncie conosco". Não persistido:
    # computado a cada /auth/me (ver services/auth.py::me), que o app já busca
    # 1x por sessão, em vez de uma consulta própria a cada troca de tela.
    has_ad_campaigns: bool = False


class UserAdminOut(UserPublic):
    """Visão de usuário para o app de moderação: inclui estado de suspensão."""

    is_suspended: bool
    suspended_until: datetime | None = None
    suspension_reason: str | None = None
    cnpj: str | None = None


class UserSuspendIn(BaseModel):
    # until=None → suspensão por tempo indeterminado.
    until: datetime | None = None
    reason: str = ""


class UserDeleteIn(BaseModel):
    """Confirmação explícita exigida para a exclusão irreversível pela moderação."""

    username: str


class AccountDeleteIn(BaseModel):
    """Exclusão da própria conta: digitar o @ confirma a intenção; a senha só é
    exigida de quem tem uma (conta criada via Google sem senha não tem)."""

    username: str
    password: str | None = None


class UsernameAvailability(BaseModel):
    username: str
    valid: bool
    available: bool


class NeighborhoodStats(BaseModel):
    neighborhood: str
    neighbors: int
    posts: int


class CommunityStats(BaseModel):
    """Vitrine pública (sem login) da tela de boas-vindas — ver welcome.tsx."""

    total_users: int
    avatar_urls: list[str]


class AvatarUpdate(BaseModel):
    image: str  # data URL base64: "data:image/png;base64,...."


class CoverUpdate(BaseModel):
    image: str  # data URL base64: "data:image/png;base64,...."


class UserUpdate(BaseModel):
    username: str | None = None
    name: str | None = None
    bio: str | None = None
    neighborhood: str | None = None
    city: str | None = None
    state: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    avatar_url: str | None = None
    show_location: bool | None = None
    searchable: bool | None = None
    hide_resident_badge: bool | None = None
    notify_likes: bool | None = None
    notify_comments: bool | None = None
    notify_messages: bool | None = None
    notify_neighborhood_alerts: bool | None = None
    include_nearby: bool | None = None

    @field_validator("username")
    @classmethod
    def check_username(cls, value: str | None) -> str | None:
        return _validate_username(value) if value is not None else value
