from fastapi import APIRouter

from app.controllers import geo
from app.core.rate_limit import rate_limit
from app.schemas.geo import GeocodeResult, NearbyNeighborhood, NeighborhoodResolution

router = APIRouter(prefix="/geo", tags=["geo"])

router.post("/resolve",  response_model=NeighborhoodResolution)(geo.resolve_neighborhood)
router.post("/presence", response_model=NeighborhoodResolution)(geo.record_presence)
router.post("/nearby",   response_model=list[NearbyNeighborhood], dependencies=[rate_limit("geo")])(geo.nearby_neighborhoods)
router.post("/geocode",  response_model=GeocodeResult, dependencies=[rate_limit("geo")])(geo.geocode)
router.post("/search",   response_model=list[GeocodeResult], dependencies=[rate_limit("geo")])(geo.search_address)
