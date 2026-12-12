"""Distritos dos municípios (malha do Censo 2022 do IBGE), importados uma vez
por `python -m app.import_districts` — nenhuma consulta externa em tempo de
requisição.

São a subdivisão de reserva do painel de bairros: cidade sem bairros
mapeados no OSM (ou com um resultado que não cobre a sede — ver
services/neighborhood.py) mostra os distritos oficiais no lugar. Em cidade
pequena é como as pessoas se localizam ("moro em Vargem Linda"). O distrito
cujo código termina em "05" é a sede: engloba a área urbana inteira. Município
com um distrito só (a própria sede) não tem subdivisão oficial nenhuma.
"""
from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class District(Base):
    __tablename__ = "districts"

    # Código IBGE de 9 dígitos (7 do município + 2 do distrito).
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    municipality_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("municipalities.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    is_seat: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    min_lng: Mapped[float] = mapped_column(Float, nullable=False)
    min_lat: Mapped[float] = mapped_column(Float, nullable=False)
    max_lng: Mapped[float] = mapped_column(Float, nullable=False)
    max_lat: Mapped[float] = mapped_column(Float, nullable=False)
    center_lng: Mapped[float] = mapped_column(Float, nullable=False)
    center_lat: Mapped[float] = mapped_column(Float, nullable=False)
    # MultiPolygon GeoJSON ([lng, lat]), já simplificado no import.
    polygons: Mapped[list] = mapped_column(JSON, nullable=False)
