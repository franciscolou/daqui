from sqlalchemy.orm import Session

from app.models.district import District


def for_municipality(db: Session, municipality_id: int) -> list[District]:
    return (
        db.query(District)
        .filter(District.municipality_id == municipality_id)
        .order_by(District.name)
        .all()
    )
