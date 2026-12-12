from pydantic import BaseModel, Field


class ResolveNeighborhoodRequest(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class NeighborhoodResolution(BaseModel):
    neighborhood: str
    city: str
    state: str
    display_name: str
    latitude: float
    longitude: float


class NearbyNeighborhoodsRequest(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class NearbyNeighborhood(BaseModel):
    neighborhood: str
    latitude: float
    longitude: float
    distance_m: float


class GeocodeRequest(BaseModel):
    address: str


class GeocodeResult(BaseModel):
    latitude: float
    longitude: float
    label: str


class SearchRequest(BaseModel):
    query: str


class PresenceHeartbeat(BaseModel):
    neighborhood: str
    city: str
    state: str
