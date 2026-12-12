"""Contornos das 27 UFs (malha do IBGE, qualidade intermediária), importados
junto com os municípios (`python -m app.import_municipalities`, ou só eles com
`--so-estados`). Usados pra destacar o estado escolhido na busca do painel de
bairros — nenhuma consulta externa em tempo de requisição.
"""
from sqlalchemy import JSON, Float, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class State(Base):
    __tablename__ = "states"

    uf: Mapped[str] = mapped_column(String(2), primary_key=True)
    code: Mapped[int] = mapped_column(Integer, nullable=False, unique=True)  # código IBGE (2 dígitos)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    min_lng: Mapped[float] = mapped_column(Float, nullable=False)
    min_lat: Mapped[float] = mapped_column(Float, nullable=False)
    max_lng: Mapped[float] = mapped_column(Float, nullable=False)
    max_lat: Mapped[float] = mapped_column(Float, nullable=False)
    # MultiPolygon GeoJSON ([lng, lat]).
    polygons: Mapped[list] = mapped_column(JSON, nullable=False)
