from typing import Optional

from fastapi import Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user, get_db
from app.models.user import User
from app.schemas.event_type import EventTypeOut
from app.services import event_type


def search_event_types(
    q: Optional[str] = Query(None, max_length=60),
    limit: Optional[int] = Query(None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[EventTypeOut]:
    return event_type.search(db, q, limit)
