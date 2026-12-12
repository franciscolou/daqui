from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field

from app.core.config import POST_IMPRESSIONS_MAX_BATCH
from app.core.uploads import MediaType
from app.models.post import AttendanceStatus, PostCategory
from app.schemas.message import SharedCommentOut, SharedPostOut
from app.schemas.user import UserPublic


class PostMediaItem(BaseModel):
    url: str
    type: MediaType


class ImportantQuota(BaseModel):
    """Cota mensal de posts marcados como importantes (ver
    core/config.py::MAX_IMPORTANT_POSTS_PER_MONTH) — usada pra desabilitar o
    toggle "Marcar como importante" no app antes de o usuário tentar publicar."""

    used: int
    limit: int
    remaining: int
    resets_at: datetime  # início do próximo mês (UTC)


# ── Enquete ───────────────────────────────────────────────────────────
class PollCreate(BaseModel):
    options: list[str]
    multiple: bool = False
    closes_at: datetime


class PollOptionEdit(BaseModel):
    # id presente → opção existente (preserva votos); ausente → nova opção.
    id: Optional[int] = None
    text: str


class PollUpdate(BaseModel):
    options: list[PollOptionEdit]
    multiple: bool
    closes_at: datetime


class PollVoteIn(BaseModel):
    option_ids: list[int]


class PollOptionOut(BaseModel):
    id: int
    text: str
    votes_count: int


class PollOut(BaseModel):
    multiple: bool
    closes_at: datetime
    closed: bool
    total_votes: int
    options: list[PollOptionOut]
    my_votes: list[int]  # ids das opções em que o usuário votou


class EventTypeRef(BaseModel):
    id: int
    name: str
    color: str

    model_config = {"from_attributes": True}


class PostCreate(BaseModel):
    category: PostCategory
    title: Optional[str] = None
    # Vendas: nome do produto anunciado (obrigatório só nessa categoria — ver
    # services/post.py::create_post). Coluna própria em Post, não em `details`.
    product_name: Optional[str] = None
    content: str
    # Já enviados via POST /posts/media (imagens e/ou vídeos), até 10 itens.
    media: list[PostMediaItem] = []
    details: Optional[dict] = None  # campos específicos da categoria
    important: bool = False
    # Coordenadas já resolvidas no cliente (autocomplete ou pin no mapa —
    # ambos já filtrados pro bairro do usuário lá na origem). Quando ausentes
    # (cliente antigo, ou local digitado sem escolher sugestão), o backend
    # geocodifica `details.location` do zero — ver services/post.py::create_post.
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    poll: Optional[PollCreate] = None
    # Eventos: nomes dos tipos escolhidos/criados no formulário (ao menos um,
    # ver services/event_type.py::resolve_names). Ignorado nas outras categorias.
    event_types: list[str] = []
    # Repost com citação (estilo Twitter): no máximo um dos três preenchido —
    # ver services/post.py::create_post.
    quoted_post_id: Optional[int] = None
    quoted_comment_id: Optional[int] = None
    # Citação de um anúncio (ads-backend, id opaco — ver models/post.py::quoted_ad_id).
    quoted_ad_id: Optional[int] = None
    # Só conta empresarial sem bairro de atuação: bairro de destino do post
    # quando ele não tem local marcado (o app manda o bairro "perto de mim"
    # do feed) — ver services/post.py::create_post. Ignorado nas outras contas.
    target_neighborhood: Optional[str] = None


class PostUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None
    poll: Optional[PollUpdate] = None


class PostImpressionsIn(BaseModel):
    post_ids: list[int] = Field(min_length=1, max_length=POST_IMPRESSIONS_MAX_BATCH)


class AttendanceIn(BaseModel):
    # None = desmarcar.
    status: Optional[AttendanceStatus] = None


class PostOut(BaseModel):
    id: int
    # Identificador de URL (estilo Twitter, opaco) — ver models/post.py::public_id.
    public_id: str
    category: PostCategory
    title: Optional[str]
    product_name: Optional[str] = None
    content: str
    media: list[PostMediaItem] = []
    image_urls: list[str] = []  # compat: só as imagens de `media`
    details: Optional[dict] = None
    neighborhood: str
    location: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    likes_count: int
    comments_count: int
    shares_count: int
    impressions_count: int = 0
    # Presença em evento ("Vou"/"Quero ir") — só eventos; my_attendance é do
    # usuário logado.
    going_count: int = 0
    interested_count: int = 0
    my_attendance: Optional[AttendanceStatus] = None
    important: bool
    created_at: datetime
    author: UserPublic
    # True quando o bairro atual do autor é o mesmo do post — exibe o selo de Morador.
    author_is_resident: bool = False
    liked: bool = False
    # True quando o usuário logado deu repost simples (sem citação) neste post.
    reposted: bool = False
    # Preenchido quando este post é uma citação (repost com comentário, estilo
    # Twitter) — no máximo um dos três.
    quoted_post: Optional[SharedPostOut] = None
    quoted_comment: Optional[SharedCommentOut] = None
    # Eco cru do id do anúncio citado (sem preview embutido — este backend não
    # tem acesso aos dados do ads-backend; o frontend resolve via adsApi).
    quoted_ad_id: Optional[int] = None
    poll: Optional[PollOut] = None
    event_types: list[EventTypeRef] = []
    # Preenchidos só na timeline do perfil, quando este item aparece porque o
    # dono do perfil deu repost SIMPLES (sem citação) neste post de outro
    # autor — estilo "fulano repostou" do Twitter. None nos demais contextos
    # (feed, post/[id], etc.) e para os próprios posts do dono do perfil.
    reposted_by: Optional[UserPublic] = None
    reposted_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class PostFeed(BaseModel):
    items: list[PostOut]
    total: int
    page: int
    page_size: int
