from pydantic import BaseModel


class EventTypeOut(BaseModel):
    id: int
    name: str
    color: str
    # Eventos ainda não encerrados (último dia >= hoje) que usam este tipo.
    active_count: int
