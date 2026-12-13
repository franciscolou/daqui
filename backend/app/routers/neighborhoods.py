from fastapi import APIRouter

from app.controllers import neighborhood
from app.core.rate_limit import rate_limit
from app.schemas.neighborhood import (
    MunicipalitiesView,
    NeighborhoodBoundariesBatch,
    NeighborhoodDetail,
    NeighborhoodsOverview,
    PlaceSearchResult,
    StateOutline,
    StatesView,
)

router = APIRouter(prefix="/neighborhoods", tags=["neighborhoods"])

# Painel "Bairros" (barra lateral → Descobrir). Só /boundaries pode chegar a
# um provedor externo (Overpass, uma vez por cidade, numa fila em segundo
# plano — ver services/neighborhood.py), e só ele conta no escopo "geo" (e
# só quando enfileira consulta nova). /municipalities é a malha do IBGE já
# importada no nosso banco.
router.get("/overview",       response_model=NeighborhoodsOverview)(neighborhood.get_overview)
router.get("/municipalities", response_model=MunicipalitiesView)(neighborhood.get_municipalities)
router.get("/boundaries",     response_model=NeighborhoodBoundariesBatch)(neighborhood.get_boundaries)
router.get("/detail",         response_model=NeighborhoodDetail)(neighborhood.get_detail)
# Busca de estado/cidade/bairro/distrito: só o nosso banco, mas conta no
# escopo "search" como a busca geral.
# Estados (zoom de país) — rota estática antes da /{uf}.
router.get("/states",         response_model=StatesView)(neighborhood.get_states)
router.get("/states/{uf}",    response_model=StateOutline)(neighborhood.get_state_outline)
router.get("/search",         response_model=list[PlaceSearchResult], dependencies=[rate_limit("search")])(neighborhood.search)
