from fastapi import APIRouter

from app.controllers import event_type
from app.schemas.event_type import EventTypeOut

router = APIRouter(prefix="/event-types", tags=["event-types"])

# Busca de tipos de evento (tags criadas pelos usuários) com a contagem de
# eventos ativos de cada — alimenta o dropdown do formulário de evento e o
# filtro "Eventos" do mapa. Criação acontece implicitamente ao publicar.
router.get("/", response_model=list[EventTypeOut])(event_type.search_event_types)
