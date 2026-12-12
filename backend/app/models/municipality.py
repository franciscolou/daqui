"""Contornos dos municípios brasileiros (malha do IBGE), importados uma vez
por `python -m app.import_municipalities` — nenhuma consulta externa em
tempo de requisição.

É o que deixa o painel de bairros enxergar todas as cidades do recorte do
mapa: "quais municípios cruzam este retângulo" é uma consulta no nosso banco
(caixa envolvente, colunas `min_*`/`max_*`), e cada município achado aqui é a
unidade de cache dos limites de bairro buscados no Overpass (ver
services/neighborhood.py). No zoom distante, os próprios contornos são o
que aparece no mapa.

Duas resoluções da mesma malha: `polygons_low` (qualidade "mínima" do IBGE,
~25 pontos por município) pra quando o mapa mostra um estado inteiro, e
`polygons` ("intermediária", ~100 pontos) a partir do zoom de região.
"""
from sqlalchemy import JSON, Float, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Municipality(Base):
    __tablename__ = "municipalities"
    __table_args__ = (
        Index("ix_municipalities_state_key", "state", "key", unique=True),
        Index("ix_municipalities_bbox", "min_lng", "max_lng", "min_lat", "max_lat"),
    )

    # Código IBGE de 7 dígitos — estável, vem da própria malha.
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    state: Mapped[str] = mapped_column(String(2), nullable=False)  # UF
    key: Mapped[str] = mapped_column(String(120), nullable=False)  # fold(name) — casa com User.city
    min_lng: Mapped[float] = mapped_column(Float, nullable=False)
    min_lat: Mapped[float] = mapped_column(Float, nullable=False)
    max_lng: Mapped[float] = mapped_column(Float, nullable=False)
    max_lat: Mapped[float] = mapped_column(Float, nullable=False)
    # Onde fica o rótulo (dentro do maior polígono).
    center_lng: Mapped[float] = mapped_column(Float, nullable=False)
    center_lat: Mapped[float] = mapped_column(Float, nullable=False)
    # MultiPolygon GeoJSON ([lng, lat]).
    polygons: Mapped[list] = mapped_column(JSON, nullable=False)
    polygons_low: Mapped[list] = mapped_column(JSON, nullable=False)
