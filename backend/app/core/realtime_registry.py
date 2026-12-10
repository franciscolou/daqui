"""Registro em memória das conexões WS abertas, para acordá-las fora do ciclo de polling.

Mesma filosofia do `typing_registry`: sem infra de pub/sub externo, um único
processo uvicorn. O loop de `routers/ws.py` dorme até `WS_POLL_INTERVAL_SECONDS`
ou até `wake(user_id)` ser chamado — o que vier primeiro — e então roda o
ciclo de leitura mais cedo (ex.: notificação nova, conta suspensa). `wake`
costuma ser chamado a partir de uma thread de worker (services síncronos
rodam em threadpool), por isso o registro é protegido por lock e usa
`call_soon_threadsafe` para sinalizar o `asyncio.Event`, que só pode ser
setado com segurança a partir do próprio event loop da conexão.

Cada `wake` carrega um motivo (`WakeReason`), acumulado por conexão até o
loop drenar. Isso separa o acordar barato (só "digitando", que vem a cada ~2s
por quem digita e não precisa tocar no banco) do resumo completo (contadores
de não-lidas, mensagens/notificações novas — várias queries): o loop só monta
o resumo quando algum motivo pendente pede, ou no heartbeat.
"""

import asyncio
import threading
from dataclasses import dataclass, field
from enum import StrEnum


class WakeReason(StrEnum):
    # Resumo completo (mensagem/notificação nova, suspensão...).
    SUMMARY = "summary"
    # Só o estado de "digitando" mudou — sem queries no banco.
    TYPING = "typing"
    # Algo foi marcado como lido em outro dispositivo do mesmo usuário:
    # resumo completo + sinal pros clientes atualizarem o estado de leitura.
    NOTIFICATIONS_READ = "notifications_read"
    MESSAGES_READ = "messages_read"
    # Mensagem que EU mandei foi entregue/lida pelo outro lado — o app
    # recarrega a thread aberta pra atualizar os ✓/✓✓.
    MESSAGES_STATUS = "messages_status"


@dataclass(eq=False)
class Connection:
    loop: asyncio.AbstractEventLoop
    # `UserSession` do dispositivo dono desta conexão (None em token antigo
    # sem jti) — permite acordar "os OUTROS dispositivos" do mesmo usuário.
    session_id: int | None = None
    event: asyncio.Event = field(default_factory=asyncio.Event)
    # Motivos acumulados desde a última drenagem (protegido por `_lock`).
    pending: set[WakeReason] = field(default_factory=set)


_lock = threading.Lock()
_connections: dict[int, set[Connection]] = {}


def register(
    user_id: int, loop: asyncio.AbstractEventLoop, session_id: int | None = None
) -> Connection:
    conn = Connection(loop=loop, session_id=session_id)
    with _lock:
        _connections.setdefault(user_id, set()).add(conn)
    return conn


def unregister(user_id: int, conn: Connection) -> None:
    with _lock:
        conns = _connections.get(user_id)
        if not conns:
            return
        conns.discard(conn)
        if not conns:
            del _connections[user_id]


def drain(conn: Connection) -> set[WakeReason]:
    """Devolve e zera os motivos pendentes da conexão."""
    with _lock:
        reasons, conn.pending = conn.pending, set()
    conn.event.clear()
    return reasons


def wake(
    user_id: int,
    reason: WakeReason = WakeReason.SUMMARY,
    exclude_session_id: int | None = None,
) -> None:
    """Acorda imediatamente todas as conexões WS abertas desse usuário —
    exceto as do dispositivo `exclude_session_id` (quem originou o evento, ex.:
    leitura sincronizada, que só interessa aos outros dispositivos)."""
    with _lock:
        conns = [
            c
            for c in _connections.get(user_id, ())
            if exclude_session_id is None or c.session_id != exclude_session_id
        ]
        for conn in conns:
            conn.pending.add(reason)
    for conn in conns:
        conn.loop.call_soon_threadsafe(conn.event.set)
