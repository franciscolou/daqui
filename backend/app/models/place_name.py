"""Índice de busca do painel de bairros: tudo que é do nível de bairro —
bairros, distritos e subdistritos — com nome, ponto do rótulo e caixa (sem
polígono: pra desenhar, o painel usa os limites do OSM ou `districts`).

Fontes:
- IBGE (`source="ibge"`): bairros e subdistritos oficiais do Censo 2022 e os
  distritos (copiados de `districts`) — `python -m app.import_place_names`.
- OSM (`source="osm"`): os bairros que o painel de fato desenha numa cidade,
  indexados na hora em que ela é aberta (services/neighborhood.py::_index_osm)
  — é o que faz a busca achar bairros de cidade onde o IBGE não tem bairro
  oficial (São Paulo, por exemplo), sem consulta extra a provedor nenhum.

Cidades e estados não entram aqui: saem de `municipalities`.
"""
from sqlalchemy import Float, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

PLACE_KINDS = ("neighborhood", "district", "subdistrict")
PLACE_SOURCES = ("ibge", "osm")


class PlaceName(Base):
    __tablename__ = "place_names"
    __table_args__ = (
        UniqueConstraint("municipality_id", "kind", "source", "key", name="uq_place_names_mun_kind_source_key"),
        Index("ix_place_names_key", "key"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    municipality_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("municipalities.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    key: Mapped[str] = mapped_column(String(160), nullable=False)  # fold(name)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    source: Mapped[str] = mapped_column(String(4), nullable=False)
    center_lng: Mapped[float] = mapped_column(Float, nullable=False)
    center_lat: Mapped[float] = mapped_column(Float, nullable=False)
    min_lng: Mapped[float] = mapped_column(Float, nullable=False)
    min_lat: Mapped[float] = mapped_column(Float, nullable=False)
    max_lng: Mapped[float] = mapped_column(Float, nullable=False)
    max_lat: Mapped[float] = mapped_column(Float, nullable=False)
