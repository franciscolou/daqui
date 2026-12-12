from fastapi import Query
from fastapi.responses import FileResponse, RedirectResponse

from app.services import media


def get_private_media(
    filename: str,
    exp: int = Query(...),
    sig: str = Query(...),
) -> FileResponse | RedirectResponse:
    return media.serve_private(filename, exp, sig)
