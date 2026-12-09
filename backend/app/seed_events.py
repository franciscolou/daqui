"""
Popula o banco com eventos futuros de teste, já com tipos (idempotente — pula
eventos já existentes pelo título). Requer o seed principal (`python -m app.seed`).
Execute: python -m app.seed_events

Datas são relativas a hoje (sempre "ativas" na hora de rodar), espalhadas
pelo Leme/Copacabana — perto do francisco — pra o modo "Eventos" do mapa e o
dropdown de tipos (com contagem de eventos ativos) aparecerem populados. Os
tipos se repetem entre eventos de propósito, pra contagem passar de 1.
"""

from datetime import date, timedelta

from app.database import SessionLocal
from app.models.post import Post, PostCategory
from app.models.user import User
from app.services import event_type as event_type_service

EVENTS = [
    dict(
        author="mariana", title="Aulão de vôlei de praia aberto",
        content="Rede montada em frente ao posto 1. Traga água e protetor — iniciantes são bem-vindos!",
        types=["Esporte", "Praia"], days=[2], time=("08:00", "10:30"),
        location="Praia do Leme, Posto 1", lat=-22.9628, lng=-43.1679,
    ),
    dict(
        author="anapaula", title="Samba de roda no Caminho dos Pescadores",
        content="Roda aberta com o pessoal do bairro, no fim de tarde.",
        types=["Shows", "Música ao vivo"], days=[4], time=("17:00", "21:00"),
        location="Caminho dos Pescadores, Leme", lat=-22.9655, lng=-43.1631,
    ),
    dict(
        author="beatriz", title="Feirinha de comidas da Gustavo Sampaio",
        content="Barracas de vizinhos: tapioca, bolo de aipim, cerveja artesanal e mais.",
        types=["Gastronomia", "Feira"], days=[5, 6], time=None,
        location="Rua Gustavo Sampaio, Leme", lat=-22.9639, lng=-43.1712,
        photo="https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=600",
    ),
    dict(
        author="thiago", title="Corrida noturna pela orla",
        content="5 km em ritmo leve, saindo do Leme até o Copacabana Palace e voltando.",
        types=["Esporte"], days=[3, 10], time=("19:30", None),
        location="Av. Atlântica, Leme", lat=-22.9645, lng=-43.1700,
    ),
    dict(
        author="juliaramos", title="Festival de jazz na praça",
        content="Três bandas, entrada gratuita. Leve sua cadeira de praia.",
        types=["Festivais", "Música ao vivo", "Shows"], days=[8, 9], time=("16:00", "22:00"),
        location="Praça do Lido, Copacabana", lat=-22.9672, lng=-43.1776,
        photo="https://images.unsplash.com/photo-1511192336575-5a79af67a629?w=600",
    ),
    dict(
        author="francisco", title="Mutirão de limpeza da areia",
        content="Sacos e luvas por nossa conta. Encontro na barraca azul.",
        types=["Meio ambiente", "Praia"], days=[12], time=("09:00", "12:00"),
        location="Praia do Leme", lat=-22.9622, lng=-43.1660,
    ),
]


def run() -> None:
    db = SessionLocal()
    try:
        users = {u.username: u for u in db.query(User).all()}
        if not users:
            print("Nenhum usuário — rode `python -m app.seed` antes.")
            return
        today = date.today()
        for spec in EVENTS:
            if db.query(Post).filter(Post.title == spec["title"]).first():
                print(f"· já existe: {spec['title']}")
                continue
            author = users.get(spec["author"])
            if not author:
                print(f"· autor ausente ({spec['author']}), pulando: {spec['title']}")
                continue
            dates = [(today + timedelta(days=d)).isoformat() for d in spec["days"]]
            start, end = spec["time"] or (None, None)
            post = Post(
                author_id=author.id,
                category=PostCategory.EVENTO,
                title=spec["title"],
                content=spec["content"],
                media=[{"url": spec["photo"], "type": "image"}] if spec.get("photo") else [],
                details={
                    "event_dates": dates,
                    "all_day": spec["time"] is None,
                    "event_time": start,
                    "event_end_time": end,
                    "location": spec["location"],
                },
                neighborhood=author.neighborhood,
                location=spec["location"],
                latitude=spec["lat"],
                longitude=spec["lng"],
                event_ends_on=date.fromisoformat(dates[-1]),
                event_types=event_type_service.resolve_names(db, author, spec["types"]),
            )
            db.add(post)
            author.posts_count = (author.posts_count or 0) + 1
            db.commit()
            print(f"+ {spec['title']} ({', '.join(spec['types'])})")
    finally:
        db.close()


if __name__ == "__main__":
    run()
