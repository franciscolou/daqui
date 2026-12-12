from fastapi import HTTPException
from fastapi.responses import FileResponse, RedirectResponse

from app.core import private_media


def serve_private(filename: str, exp: int, sig: str) -> FileResponse | RedirectResponse:
    """Entrega uma foto/vídeo de conversa a partir de um link assinado (ver
    core/private_media.py). Sem login de propósito: o app carrega a mídia
    direto na tag de imagem/vídeo, sem cabeçalho de autorização; quem dá o
    acesso é a assinatura, que só sai para quem participa da conversa."""
    if not private_media.verify(filename, exp, sig):
        raise HTTPException(status_code=404, detail="Arquivo não encontrado")
    # Cache só no aparelho (nunca em proxy compartilhado), e não além do link.
    headers = {"Cache-Control": "private, max-age=3600"}
    redirect = private_media.r2_redirect_url(filename)
    if redirect:
        return RedirectResponse(redirect, status_code=302, headers=headers)
    path = private_media.local_path(filename)
    if not path:
        raise HTTPException(status_code=404, detail="Arquivo não encontrado")
    return FileResponse(path, headers=headers)
