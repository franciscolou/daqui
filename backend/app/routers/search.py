from fastapi import APIRouter

from app.controllers import search
from app.core.rate_limit import rate_limit
from app.schemas.search import SearchResults

router = APIRouter(prefix="/search", tags=["search"])

router.get("", response_model=SearchResults, dependencies=[rate_limit("search")])(search.search_all)
