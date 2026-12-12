import asyncio
from datetime import datetime, timezone

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from jose import JWTError
from starlette.concurrency import run_in_threadpool

from app.core import realtime_registry, typing_registry
from app.core.config import WS_POLL_INTERVAL_SECONDS
from app.core.deps import suspension_message
from app.core.realtime_registry import WakeReason
from app.core.security import decode_token_claims
from app.daos import group as group_dao
from app.daos import message as message_dao
from app.daos import notification as notification_dao
from app.daos import session as session_dao
from app.database import SessionLocal
from app.models.user import User
from app.services import group as group_service
from app.services import message as message_service

router = APIRouter(tags=["realtime"])


def _authenticate(token: str) -> tuple[User, int | None] | None:
    """Usuário do token + id da `UserSession` dele (None em token sem jti)."""
    try:
        claims = decode_token_claims(token)
        user_id = int(claims["sub"])
    except (JWTError, ValueError, KeyError):
        return None
    db = SessionLocal()
    try:
        user = db.get(User, user_id)
        if not user:
            return None
        session = session_dao.get_by_jti(db, claims["jti"]) if claims.get("jti") else None
        return user, session.id if session else None
    finally:
        db.close()


def _typing_state(user_id: int, group_ids: list[int]) -> dict:
    """"Digitando": lê o registro em memória (ver core/typing_registry) — não
    bate no banco, é só um dict com timestamps recentes."""
    return {
        "typing_dm": typing_registry.typing_to(user_id),
        "typing_groups": {
            gid: senders
            for gid in group_ids
            if (senders := typing_registry.typing_in_group(gid, user_id))
        },
    }


def _summary(user_id: int, since: datetime) -> dict:
    """Consultas do resumo, síncronas. Roda numa thread (`run_in_threadpool`),
    nunca direto no loop: com o banco síncrono, cada resumo travava o processo
    inteiro (todas as requisições e todos os outros sockets) enquanto durava, e
    com centenas de conexões o heartbeat sozinho ocupava o loop quase o tempo
    todo. Devolve {"forced_logout": motivo} se a conta sumiu ou foi suspensa."""
    db = SessionLocal()
    try:
        current = db.get(User, user_id)
        if current is None or current.is_currently_suspended:
            return {"forced_logout": suspension_message(current) if current else None}

        new_messages = message_dao.new_received_since(db, user_id, since)
        # Conectado = o que chegou pra ele já está no dispositivo.
        message_service.mark_delivered(db, user_id)
        group_service.mark_delivered(db, user_id)
        group_ids = [g.id for g in group_dao.list_user_groups(db, user_id)]
        new_group_messages = group_dao.new_messages_since(db, group_ids, user_id, since)
        new_notifications = notification_dao.new_since(db, user_id, since)
        return {
            "group_ids": group_ids,
            "unread_messages": message_service.unread_count(db, current),
            "unread_notifications": notification_dao.count_unread(db, user_id),
            "new_message_senders": sorted({m.sender_id for m in new_messages}),
            "new_group_message_groups": sorted({m.group_id for m in new_group_messages}),
            "has_new_notification": len(new_notifications) > 0,
        }
    finally:
        db.close()


@router.websocket("/ws")
async def realtime(websocket: WebSocket, token: str):
    auth = await run_in_threadpool(_authenticate, token)
    if not auth:
        await websocket.close(code=4401)
        return
    user, session_id = auth

    await websocket.accept()
    user_id = user.id
    last_check = datetime.now(timezone.utc)
    loop = asyncio.get_running_loop()
    conn = realtime_registry.register(user_id, loop, session_id)
    # Grupos do usuário, atualizados a cada resumo — reaproveitados nos
    # frames só de "digitando", que não tocam no banco.
    group_ids: list[int] = []
    # Primeiro ciclo (logo após conectar) sempre manda o resumo completo.
    reasons: set[WakeReason] = {WakeReason.SUMMARY}

    try:
        while True:
            if not reasons:
                try:
                    await asyncio.wait_for(conn.event.wait(), timeout=WS_POLL_INTERVAL_SECONDS)
                except asyncio.TimeoutError:
                    pass
                reasons = realtime_registry.drain(conn)
                # Heartbeat (timeout sem wake): resumo completo de segurança.
                if not reasons:
                    reasons = {WakeReason.SUMMARY}

            if reasons == {WakeReason.TYPING}:
                # Acordar barato: só o registro de "digitando" em memória.
                reasons = set()
                await websocket.send_json({"type": "typing", **_typing_state(user_id, group_ids)})
                continue

            now = datetime.now(timezone.utc)
            summary = await run_in_threadpool(_summary, user_id, last_check)
            if "forced_logout" in summary:
                await websocket.send_json({"forced_logout": True, "reason": summary["forced_logout"]})
                await websocket.close(code=4403)
                return
            last_check = now
            group_ids = summary.pop("group_ids")

            await websocket.send_json(
                {
                    "type": "summary",
                    **summary,
                    # Leitura feita em outro dispositivo do mesmo usuário.
                    "notifications_read": WakeReason.NOTIFICATIONS_READ in reasons,
                    "messages_read": WakeReason.MESSAGES_READ in reasons,
                    # Mensagem minha entregue/lida do outro lado (✓/✓✓).
                    "messages_status": WakeReason.MESSAGES_STATUS in reasons,
                    **_typing_state(user_id, group_ids),
                }
            )
            reasons = set()
    except (WebSocketDisconnect, RuntimeError):
        return
    finally:
        realtime_registry.unregister(user_id, conn)
