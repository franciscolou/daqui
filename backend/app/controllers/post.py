from typing import Optional

from fastapi import Depends, File, Query, Request, UploadFile
from sqlalchemy.orm import Session

from app.core.config import MAP_BOUNDS_PAGE_MAX
from app.core.deps import get_current_moderator, get_current_user, get_db
from app.models.post import PostCategory
from app.models.user import User
from app.schemas.moderation import ModerationRemoval
from app.schemas.post import (
    AttendanceIn,
    ImportantQuota,
    PollVoteIn,
    PostCreate,
    PostFeed,
    PostImpressionsIn,
    PostMediaItem,
    PostOut,
    PostUpdate,
)
from app.schemas.user import UserPublic
from app.services import post
from app.services import user as user_service


def get_feed(
    category: Optional[PostCategory] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    neighborhood: Optional[str] = Query(None),
    latitude: Optional[float] = Query(None),
    longitude: Optional[float] = Query(None),
    include_nearby: bool = Query(False),
    sale_radius_km: Optional[float] = Query(None, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostFeed:
    return post.get_feed(
        db,
        current_user,
        category,
        page,
        page_size,
        neighborhood=neighborhood,
        latitude=latitude,
        longitude=longitude,
        include_nearby=include_nearby,
        sale_radius_km=sale_radius_km,
    )


def resolve_post(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostOut:
    return post.resolve_post(db, post_id, current_user)


def list_by_author(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[PostOut]:
    return post.list_by_author(db, user_id, current_user)


def get_top_important(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Optional[PostOut]:
    return post.get_top_important(db, current_user)


def get_map_posts(
    min_lat: Optional[float] = Query(None),
    max_lat: Optional[float] = Query(None),
    min_lng: Optional[float] = Query(None),
    max_lng: Optional[float] = Query(None),
    q: Optional[str] = Query(None, max_length=100),
    match_categories: list[PostCategory] = Query([]),
    categories: list[PostCategory] = Query([]),
    events_only: bool = Query(False),
    event_types: list[int] = Query([]),
    near_lat: Optional[float] = Query(None),
    near_lng: Optional[float] = Query(None),
    offset: int = Query(0, ge=0),
    limit: Optional[int] = Query(None, ge=1, le=MAP_BOUNDS_PAGE_MAX),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[PostOut]:
    bounds = (
        (min_lat, max_lat, min_lng, max_lng)
        if None not in (min_lat, max_lat, min_lng, max_lng)
        else None
    )
    near = (near_lat, near_lng) if near_lat is not None and near_lng is not None else None
    return post.get_map_posts(
        db,
        current_user,
        bounds=bounds,
        query=q,
        match_categories=match_categories,
        categories=categories,
        events_only=events_only,
        event_type_ids=event_types,
        near=near,
        offset=offset,
        limit=limit,
    )


def get_post(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostOut:
    return post.get_post(db, post_id, current_user)


def get_post_by_public_id(
    public_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostOut:
    return post.get_post_by_public_id(db, public_id, current_user)


def upload_media(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
) -> PostMediaItem:
    return post.upload_media(current_user, str(request.base_url), file)


def get_important_quota(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ImportantQuota:
    return post.get_important_quota(db, current_user)


def create_post(
    payload: PostCreate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostOut:
    return post.create_post(db, current_user, payload, str(request.base_url))


def update_post(
    post_id: int,
    payload: PostUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostOut:
    return post.update_post(db, post_id, current_user, payload)


def vote_poll(
    post_id: int,
    payload: PollVoteIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostOut:
    return post.vote_poll(db, post_id, current_user, payload.option_ids)


def unvote_poll(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostOut:
    return post.unvote_poll(db, post_id, current_user)


def record_impressions(
    payload: PostImpressionsIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    post.record_impressions(db, current_user, payload.post_ids)


def toggle_like(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostOut:
    return post.toggle_like(db, post_id, current_user)


def list_likers(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[UserPublic]:
    likers = post.list_likers(db, post_id)
    return [user_service.public_view(current_user, u) for u in likers]


def set_attendance(
    post_id: int,
    payload: AttendanceIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostOut:
    return post.set_attendance(db, post_id, current_user, payload.status)


def toggle_repost(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PostOut:
    return post.toggle_repost(db, post_id, current_user)


def delete_post(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    post.delete_post(db, post_id, current_user)


# ── Moderador (app de moderação) ──────────────────────────────────────
def admin_list_by_author(
    user_id: int,
    db: Session = Depends(get_db),
    _mod: User = Depends(get_current_moderator),
) -> list[PostOut]:
    return post.admin_list_by_author(db, user_id, _mod)


def admin_delete_post(
    post_id: int,
    payload: ModerationRemoval,
    db: Session = Depends(get_db),
    _mod: User = Depends(get_current_moderator),
) -> None:
    post.admin_delete_post(db, post_id, _mod, payload)
