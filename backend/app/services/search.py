from sqlalchemy.orm import Session

from app.daos import post as post_dao
from app.daos import user as user_dao
from app.models.user import User
from app.schemas.search import SearchResults
from app.services import block as block_service
from app.services.post import _to_schema
from app.services.user import public_view

VALID_TYPES = {"all", "posts", "users"}


def search(db: Session, user: User, query: str, type_: str) -> SearchResults:
    query = query.strip()
    if type_ not in VALID_TYPES:
        type_ = "all"

    posts = []
    users = []
    hidden = block_service.hidden_ids(db, user)
    if query:
        if type_ in ("all", "posts"):
            found = post_dao.search(db, user.neighborhood, query)
            posts = [_to_schema(p, user, db) for p in found if p.author_id not in hidden]
    if type_ in ("all", "users") and (query or type_ == "users"):
        # A busca vazia exclusiva de usuários alimenta as sugestões genéricas
        # exibidas assim que alguém digita apenas "@". A ordenação por atividade
        # já aplicada pelo DAO mantém as sugestões úteis sem um termo digitado.
        # Usuários de outros bairros podem ser encontrados, mas vêm bloqueados.
        users = [public_view(user, u) for u in user_dao.search(db, query) if u.id not in hidden]

    return SearchResults(posts=posts, users=users)
