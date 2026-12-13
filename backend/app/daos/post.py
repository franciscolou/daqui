import math
from datetime import date, datetime

from sqlalchemy import desc, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session, selectinload

from app.core.text import like_pattern, sql_fold
from app.daos import comment as comment_dao
from app.models.comment import Comment
from app.models.event_type import EventType, PostEventType
from app.models.message import Message
from app.models.notification import MODERATION_NOTIFICATION_TYPES, Notification
from app.models.post import (
    AttendanceStatus,
    EventAttendance,
    PollOption,
    PollVote,
    Post,
    PostCategory,
    PostImpression,
    PostLike,
    PostRepost,
)
from app.models.report import Report
from app.models.user import User


def get_by_id(db: Session, post_id: int) -> Post | None:
    return db.query(Post).filter(Post.id == post_id, Post.moderation_deleted_at.is_(None)).first()


def get_by_id_including_deleted(db: Session, post_id: int) -> Post | None:
    return db.get(Post, post_id)


def get_by_public_id(db: Session, public_id: str) -> Post | None:
    return db.query(Post).filter(Post.public_id == public_id, Post.moderation_deleted_at.is_(None)).first()


def list_feed(
    db: Session,
    neighborhoods: list[str],
    category: PostCategory | None,
    offset: int,
    limit: int,
) -> list[Post]:
    q = db.query(Post).filter(Post.neighborhood.in_(neighborhoods), Post.moderation_deleted_at.is_(None))
    if category:
        q = q.filter(Post.category == category)
    return (
        q.order_by(desc(Post.created_at))
        .offset(offset)
        .limit(limit)
        .all()
    )


def list_feed_all(db: Session, neighborhoods: list[str], category: PostCategory | None) -> list[Post]:
    """Mesma query de `list_feed`, sem paginação — usada por `get_feed` pra
    mesclar com reposts em Python antes de paginar (ver `list_reposts_for_feed`).
    A ordem do SQL aqui não importa de verdade: `get_feed` reordena tudo pelo
    score de ranking (ver services/post.py::_score_post)."""
    q = db.query(Post).filter(Post.neighborhood.in_(neighborhoods), Post.moderation_deleted_at.is_(None))
    if category:
        q = q.filter(Post.category == category)
    return q.order_by(desc(Post.created_at)).all()


def list_reposts_for_feed(
    db: Session, neighborhoods: list[str], category: PostCategory | None
) -> list[tuple[Post, User, datetime]]:
    """Reposts simples (sem citação) entregues ao feed de bairro de quem
    repostou — mesmo critério de um post normal (bairro + categoria), mas
    usando o bairro de quem DEU O REPOST, não o bairro original do post: é
    o repostador quem está publicando de novo pros vizinhos dele, estilo
    retweet do Twitter. Exclui repost do próprio post (já aparece via
    `list_feed_all`, duplicaria)."""
    q = (
        db.query(Post, User, PostRepost.created_at)
        .join(PostRepost, PostRepost.post_id == Post.id)
        .join(User, User.id == PostRepost.user_id)
        .filter(User.neighborhood.in_(neighborhoods), Post.author_id != PostRepost.user_id)
        .filter(Post.moderation_deleted_at.is_(None))
    )
    if category:
        q = q.filter(Post.category == category)
    return [(post, reposter, reposted_at) for post, reposter, reposted_at in q.all()]


def engagement_history(
    db: Session, user_id: int, since: datetime
) -> tuple[list[tuple[int, str, int]], list[tuple[int, str, int]], list[tuple[int, str, int]]]:
    """Curtidas/comentários/reposts que `user_id` DEU (não recebeu) desde
    `since`, agrupados por `(author_id, category)` do post-alvo — sinal de
    afinidade por autor e por categoria usado no ranking do feed (ver
    services/post.py::_build_personalization_signals). Exclui interação do
    usuário com o próprio post (não é afinidade com outra pessoa)."""
    likes = (
        db.query(Post.author_id, Post.category, func.count(PostLike.id))
        .join(PostLike, PostLike.post_id == Post.id)
        .filter(PostLike.user_id == user_id, PostLike.created_at >= since, Post.author_id != user_id)
        .group_by(Post.author_id, Post.category)
        .all()
    )
    comments = (
        db.query(Post.author_id, Post.category, func.count(Comment.id))
        .join(Comment, Comment.post_id == Post.id)
        .filter(Comment.author_id == user_id, Comment.created_at >= since, Post.author_id != user_id)
        .group_by(Post.author_id, Post.category)
        .all()
    )
    reposts = (
        db.query(Post.author_id, Post.category, func.count(PostRepost.id))
        .join(PostRepost, PostRepost.post_id == Post.id)
        .filter(PostRepost.user_id == user_id, PostRepost.created_at >= since, Post.author_id != user_id)
        .group_by(Post.author_id, Post.category)
        .all()
    )
    return likes, comments, reposts


def top_important(db: Session, neighborhood: str) -> Post | None:
    return (
        db.query(Post)
        .filter(Post.neighborhood == neighborhood, Post.important.is_(True), Post.moderation_deleted_at.is_(None))
        .order_by(
            desc(Post.likes_count + Post.comments_count + Post.shares_count),
            desc(Post.created_at),
        )
        .first()
    )


def search(db: Session, neighborhood: str, query: str, limit: int = 30) -> list[Post]:
    like = f"%{query}%"
    return (
        db.query(Post)
        .join(User, Post.author_id == User.id)
        .filter(
            Post.neighborhood == neighborhood,
            Post.moderation_deleted_at.is_(None),
            User.searchable.is_(True),
            or_(
                Post.title.ilike(like),
                Post.content.ilike(like),
                User.name.ilike(like),
            ),
        )
        .order_by(
            desc(Post.likes_count + Post.comments_count + Post.shares_count),
            desc(Post.created_at),
        )
        .limit(limit)
        .all()
    )


def list_map(
    db: Session,
    *,
    bounds: tuple[float, float, float, float] | None,
    folded_query: str,
    match_categories: list[PostCategory],
    categories: list[PostCategory],
    events_only: bool,
    event_type_ids: list[int],
    today: date,
    near: tuple[float, float] | None,
    exclude_author_ids: set[int],
    offset: int,
    limit: int,
) -> list[Post]:
    # Posts com coordenadas — sem filtro de bairro (o mapa mostra tudo que
    # está na área que o usuário está vendo, ver services/post.py::get_map_posts).
    # `bounds` = (south, north, west, east); sem suporte a bbox cruzando o
    # antimeridiano (irrelevante pro Brasil).
    q = db.query(Post).filter(Post.latitude.isnot(None), Post.moderation_deleted_at.is_(None))
    if bounds:
        south, north, west, east = bounds
        q = q.filter(Post.latitude.between(south, north), Post.longitude.between(west, east))
    if exclude_author_ids:
        q = q.filter(Post.author_id.notin_(exclude_author_ids))
    if events_only:
        q = q.filter(Post.category == PostCategory.EVENTO, Post.event_ends_on >= today)
    elif categories:
        q = q.filter(Post.category.in_(categories))
    if event_type_ids:
        q = q.filter(
            Post.id.in_(
                db.query(PostEventType.post_id).filter(
                    PostEventType.event_type_id.in_(event_type_ids)
                )
            )
        )
    if folded_query:
        pattern = like_pattern(folded_query)
        matches_type = Post.id.in_(
            db.query(PostEventType.post_id)
            .join(EventType, EventType.id == PostEventType.event_type_id)
            .filter(EventType.key.like(pattern, escape="\\"))
        )
        conditions = [
            sql_fold(Post.title).like(pattern, escape="\\"),
            sql_fold(Post.content).like(pattern, escape="\\"),
            matches_type,
        ]
        if match_categories:
            conditions.append(Post.category.in_(match_categories))
        q = q.filter(or_(*conditions))
    if near:
        # Distância aproximada (equiretangular) — suficiente pra ordenar
        # resultados dentro de uma cidade, sem PostGIS.
        lat, lng = near
        k = math.cos(math.radians(lat))
        dist = func.pow(Post.latitude - lat, 2) + func.pow((Post.longitude - lng) * k, 2)
        q = q.order_by(dist)
    else:
        # `id` desempata: a paginação por `offset` precisa de ordem estável.
        q = q.order_by(desc(Post.created_at), desc(Post.id))
    return q.offset(offset).limit(limit).all()


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    # Mesmo cálculo de `daos/ad.py::_haversine_km` — duplicado de propósito
    # (não há um módulo compartilhado de matemática geo no projeto ainda).
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlambda / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def list_venda_public_radius(
    db: Session,
    center_lat: float,
    center_lng: float,
    radius_km: float,
    exclude_ids: set[int],
) -> list[Post]:
    """Posts de Vendas com `details.visibility == "public"` dentro de
    `radius_km` de `center_lat`/`center_lng` — usados por `get_feed` pra
    estender o alcance de Vendas além do bairro (ver services/post.py::get_feed).
    Pré-filtro por bounding box (mesmo espírito de `list_map`), raio exato
    resolvido em Python via haversine (SQLite não tem trig nativa performática
    — mesma resolução "em Python" do resto deste arquivo)."""
    lat_delta = radius_km / 111.0
    lng_delta = radius_km / (111.0 * max(math.cos(math.radians(center_lat)), 0.01))
    candidates = (
        db.query(Post)
        .filter(
            Post.category == PostCategory.VENDA,
            Post.moderation_deleted_at.is_(None),
            Post.latitude.isnot(None),
            Post.longitude.isnot(None),
            Post.latitude.between(center_lat - lat_delta, center_lat + lat_delta),
            Post.longitude.between(center_lng - lng_delta, center_lng + lng_delta),
        )
        .all()
    )
    result = []
    for post in candidates:
        if post.id in exclude_ids:
            continue
        if (post.details or {}).get("visibility") != "public":
            continue
        if _haversine_km(center_lat, center_lng, post.latitude, post.longitude) <= radius_km:
            result.append(post)
    return result


def list_by_author(db: Session, author_id: int) -> list[Post]:
    return (
        db.query(Post)
        .filter(Post.author_id == author_id, Post.moderation_deleted_at.is_(None))
        .order_by(desc(Post.created_at))
        .all()
    )


def count_by_author(db: Session, author_id: int) -> int:
    return db.query(Post).filter(Post.author_id == author_id, Post.moderation_deleted_at.is_(None)).count()


def list_reposted_by_author(db: Session, author_id: int) -> list[tuple[Post, datetime]]:
    """Posts de OUTROS autores que `author_id` deu repost simples (sem
    citação) — usados pra compor a timeline do perfil estilo "fulano
    repostou" (ver services/post.py::list_by_author). Exclui repost do
    próprio post (já apareceria via list_by_author, seria duplicado)."""
    rows = (
        db.query(Post, PostRepost.created_at)
        .join(PostRepost, PostRepost.post_id == Post.id)
        .filter(PostRepost.user_id == author_id, Post.author_id != author_id, Post.moderation_deleted_at.is_(None))
        .order_by(desc(PostRepost.created_at))
        .all()
    )
    return [(post, reposted_at) for post, reposted_at in rows]


def count_important_since(db: Session, author_id: int, since: datetime) -> int:
    """Quantos posts marcados como importantes o autor já publicou a partir de
    `since` (usado pra limitar posts importantes por mês, ver services/post.py)."""
    return (
        db.query(Post)
        .filter(
            Post.author_id == author_id,
            Post.important.is_(True),
            Post.created_at >= since,
            Post.moderation_deleted_at.is_(None),
        )
        .count()
    )


def count_feed(db: Session, neighborhoods: list[str], category: PostCategory | None) -> int:
    q = db.query(Post).filter(Post.neighborhood.in_(neighborhoods), Post.moderation_deleted_at.is_(None))
    if category:
        q = q.filter(Post.category == category)
    return q.count()


def create(
    db: Session,
    *,
    author_id: int,
    category: PostCategory,
    title: str | None,
    product_name: str | None = None,
    content: str,
    media: list[dict],
    details: dict | None,
    important: bool,
    neighborhood: str,
    location: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    quoted_post_id: int | None = None,
    quoted_comment_id: int | None = None,
    quoted_ad_id: int | None = None,
    event_ends_on: date | None = None,
    event_types: list | None = None,
) -> Post:
    post = Post(
        author_id=author_id,
        category=category,
        title=title,
        product_name=product_name,
        content=content,
        media=media,
        details=details,
        important=important,
        neighborhood=neighborhood,
        location=location,
        latitude=latitude,
        longitude=longitude,
        quoted_post_id=quoted_post_id,
        quoted_comment_id=quoted_comment_id,
        quoted_ad_id=quoted_ad_id,
        event_ends_on=event_ends_on,
        event_types=event_types or [],
    )
    db.add(post)
    db.commit()
    db.refresh(post)
    return post


def clear_references(db: Session, post: Post) -> None:
    """Desfaz tudo que aponta pro post ou pros comentários dele sem ON DELETE
    no banco — notificações, reposts, votos, DMs que encaminharam o post e
    citações (que passam a resolver pra None, mesmo comportamento já
    documentado em Post.quoted_post_id/Message.shared_post_id) — e apaga os
    comentários. Não apaga o post nem faz commit: serve à exclusão pelo autor
    (`delete`) e à eliminação da lixeira (services/trash.py::purge_expired).

    Denúncias não são apagadas: perdem a referência e continuam contando no
    relatório de transparência. Avisos de moderação ao autor também ficam,
    mas sem a cópia do conteúdo."""
    comment_ids = [cid for (cid,) in db.query(Comment.id).filter(Comment.post_id == post.id)]
    no_sync = {"synchronize_session": False}

    if comment_ids:
        comment_dao.clear_references(db, comment_ids)
    # Respostas apontam pro comentário-pai (FK na própria tabela): solta o
    # vínculo antes, pra ordem de exclusão não importar.
    db.query(Comment).filter(Comment.post_id == post.id).update({Comment.parent_id: None}, **no_sync)
    commenter_ids = {
        aid for (aid,) in db.query(Comment.author_id).filter(Comment.post_id == post.id).distinct()
    }
    db.query(Comment).filter(Comment.post_id == post.id).delete(**no_sync)
    # Contador denormalizado de quem tinha comentado aqui (mesma contagem de
    # daos/comment.py::count_by_author).
    for author_id in commenter_ids:
        commenter = db.get(User, author_id)
        if commenter:
            commenter.comments_count = (
                db.query(Comment)
                .join(Post, Post.id == Comment.post_id)
                .filter(
                    Comment.author_id == author_id,
                    Comment.moderation_deleted_at.is_(None),
                    Post.moderation_deleted_at.is_(None),
                )
                .count()
            )

    db.query(Notification).filter(
        Notification.post_id == post.id, Notification.type.in_(MODERATION_NOTIFICATION_TYPES)
    ).update(
        {Notification.post_id: None, Notification.target_text: None, Notification.snapshot: None},
        **no_sync,
    )
    db.query(Notification).filter(Notification.post_id == post.id).delete(**no_sync)
    db.query(Report).filter(Report.post_id == post.id).update({Report.post_id: None}, **no_sync)
    db.query(PostRepost).filter(PostRepost.post_id == post.id).delete(**no_sync)
    db.query(PollVote).filter(PollVote.post_id == post.id).delete(**no_sync)
    db.query(Message).filter(Message.shared_post_id == post.id).update(
        {Message.shared_post_id: None}, **no_sync
    )
    db.query(Post).filter(Post.quoted_post_id == post.id).update(
        {Post.quoted_post_id: None}, **no_sync
    )
    db.expire(post)


def delete(db: Session, post: Post) -> None:
    """Exclusão definitiva (pelo autor)."""
    clear_references(db, post)
    db.delete(post)
    db.commit()


def get_like(db: Session, post_id: int, user_id: int) -> PostLike | None:
    return (
        db.query(PostLike)
        .filter(PostLike.post_id == post_id, PostLike.user_id == user_id)
        .first()
    )


def record_impressions(db: Session, user_id: int, post_ids: list[int]) -> None:
    """Registra que `user_id` viu cada post (fora os dele) — idempotente por
    (post, usuário) via ON CONFLICT, e só incrementa `impressions_count` dos
    posts em que a linha foi de fato inserida agora."""
    if not post_ids:
        return
    eligible = [
        pid
        for (pid,) in db.query(Post.id).filter(
            Post.id.in_(post_ids),
            Post.author_id != user_id,
            Post.moderation_deleted_at.is_(None),
        )
    ]
    if not eligible:
        return
    inserted = db.execute(
        pg_insert(PostImpression)
        .values([{"post_id": pid, "user_id": user_id} for pid in eligible])
        .on_conflict_do_nothing(constraint="uq_post_impressions_post_user")
        .returning(PostImpression.post_id)
    ).scalars().all()
    if inserted:
        db.query(Post).filter(Post.id.in_(inserted)).update(
            {Post.impressions_count: Post.impressions_count + 1}, synchronize_session=False
        )
    db.commit()


def get_attendance(db: Session, post_id: int, user_id: int) -> EventAttendance | None:
    return (
        db.query(EventAttendance)
        .filter(EventAttendance.post_id == post_id, EventAttendance.user_id == user_id)
        .first()
    )


def set_attendance(db: Session, post_id: int, user_id: int, status: AttendanceStatus) -> None:
    db.add(EventAttendance(post_id=post_id, user_id=user_id, status=status))


def add_like(db: Session, post_id: int, user_id: int) -> None:
    db.add(PostLike(post_id=post_id, user_id=user_id))


def remove_like(db: Session, like: PostLike) -> None:
    db.delete(like)


def count_likers(db: Session, post_id: int, exclude_user_id: int | None = None) -> int:
    q = db.query(func.count(PostLike.id)).filter(PostLike.post_id == post_id)
    if exclude_user_id is not None:
        q = q.filter(PostLike.user_id != exclude_user_id)
    return q.scalar() or 0


def list_likers(db: Session, post_id: int) -> list[User]:
    """Quem curtiu o post, curtida mais recente primeiro — usado no modal
    "Curtidas" da tela de detalhe do post."""
    return (
        db.query(User)
        .join(PostLike, PostLike.user_id == User.id)
        .filter(PostLike.post_id == post_id)
        .order_by(desc(PostLike.created_at))
        .all()
    )


# ── Repost simples (sem citação) ─────────────────────────────────────
def get_repost(db: Session, post_id: int, user_id: int) -> PostRepost | None:
    return (
        db.query(PostRepost)
        .filter(PostRepost.post_id == post_id, PostRepost.user_id == user_id)
        .first()
    )


def add_repost(db: Session, post_id: int, user_id: int) -> None:
    db.add(PostRepost(post_id=post_id, user_id=user_id))


def remove_repost(db: Session, repost: PostRepost) -> None:
    db.delete(repost)


def count_quotes_by_author(db: Session, post_id: int, author_id: int) -> int:
    """Quantas vezes o usuário já citou este post (posts próprios com
    quoted_post_id apontando pra ele) — usado só pra decidir o estado do botão."""
    return (
        db.query(Post)
        .filter(Post.quoted_post_id == post_id, Post.author_id == author_id)
        .count()
    )


# ── Estado do usuário em lote (feed) ──────────────────────────────────
# Versões em lote de get_like/get_repost/count_quotes_by_author/
# get_attendance/get_user_votes: uma query por tipo para a página inteira, em
# vez de uma por post (ver services/post.py::_viewer_flags).
def liked_post_ids(db: Session, user_id: int, post_ids: list[int]) -> set[int]:
    rows = db.execute(
        select(PostLike.post_id).where(PostLike.user_id == user_id, PostLike.post_id.in_(post_ids))
    )
    return {r[0] for r in rows}


def reposted_post_ids(db: Session, user_id: int, post_ids: list[int]) -> set[int]:
    """Posts que o usuário repostou (simples) ou citou — os dois acendem o botão."""
    reposts = db.execute(
        select(PostRepost.post_id).where(PostRepost.user_id == user_id, PostRepost.post_id.in_(post_ids))
    )
    quotes = db.execute(
        select(Post.quoted_post_id).where(Post.author_id == user_id, Post.quoted_post_id.in_(post_ids))
    )
    return {r[0] for r in reposts} | {r[0] for r in quotes}


def attendance_by_post(db: Session, user_id: int, post_ids: list[int]) -> dict[int, str]:
    rows = db.execute(
        select(EventAttendance.post_id, EventAttendance.status).where(
            EventAttendance.user_id == user_id, EventAttendance.post_id.in_(post_ids)
        )
    )
    return {post_id: status for post_id, status in rows}


def votes_by_post(db: Session, user_id: int, post_ids: list[int]) -> dict[int, list[int]]:
    rows = db.execute(
        select(PollVote.post_id, PollVote.option_id).where(
            PollVote.user_id == user_id, PollVote.post_id.in_(post_ids)
        )
    )
    votes: dict[int, list[int]] = {}
    for post_id, option_id in rows:
        votes.setdefault(post_id, []).append(option_id)
    return votes


def preload_for_schema(db: Session, post_ids: list[int]) -> None:
    """Carrega de uma vez as relações que o PostOut lê (autor, citações,
    enquete, tipos de evento) nos posts já presentes na sessão — senão cada
    uma vira uma query preguiçosa por post na hora de montar a resposta."""
    if not post_ids:
        return
    db.scalars(
        select(Post)
        .where(Post.id.in_(post_ids))
        .options(
            selectinload(Post.author),
            selectinload(Post.quoted_post).selectinload(Post.author),
            selectinload(Post.quoted_comment).selectinload(Comment.author),
            selectinload(Post.poll_options),
            selectinload(Post.event_types),
        )
    ).all()


# ── Enquete ───────────────────────────────────────────────────────────
def add_poll_option(db: Session, post_id: int, text: str, position: int) -> PollOption:
    option = PollOption(post_id=post_id, text=text, position=position, votes_count=0)
    db.add(option)
    return option


def get_option(db: Session, option_id: int) -> PollOption | None:
    return db.get(PollOption, option_id)


def delete_poll_option(db: Session, option: PollOption) -> None:
    # Remove também os votos ligados a essa opção (cascade da relação).
    db.delete(option)


def get_user_votes(db: Session, post_id: int, user_id: int) -> list[int]:
    rows = (
        db.query(PollVote.option_id)
        .filter(PollVote.post_id == post_id, PollVote.user_id == user_id)
        .all()
    )
    return [r[0] for r in rows]


def clear_user_votes(db: Session, post_id: int, user_id: int) -> None:
    db.query(PollVote).filter(
        PollVote.post_id == post_id, PollVote.user_id == user_id
    ).delete()


def add_vote(db: Session, post_id: int, option_id: int, user_id: int) -> None:
    db.add(PollVote(post_id=post_id, option_id=option_id, user_id=user_id))


def recount_options(db: Session, post: Post) -> None:
    """Recalcula votes_count de cada opção a partir da tabela de votos."""
    counts = dict(
        db.query(PollVote.option_id, func.count(PollVote.id))
        .filter(PollVote.post_id == post.id)
        .group_by(PollVote.option_id)
        .all()
    )
    for opt in post.poll_options:
        opt.votes_count = counts.get(opt.id, 0)
