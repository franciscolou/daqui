"""
Popula o banco com um volume grande de dados fictícios — centenas de
moradores, posts de todas as categorias (eventos, enquetes, vendas...),
comentários com respostas, curtidas, reposts, citações, impressões, presença
em eventos, DMs, grupos com chat, notificações, bloqueios, mutes,
avaliações, denúncias, chamados de suporte e analytics.

Execute: python -m app.seed_bulk          (idempotente — pula se já rodou)
         python -m app.seed_bulk --reset  (apaga só o que ESTE seed criou e recria)

Roda por cima do seed principal (`python -m app.seed`): os usuários que já
existem (francisco, anapaula...) entram como autores e recebem curtidas,
comentários, DMs e convites de grupo — então logar como francisco@daqui.com
já mostra feed, mensagens, grupos e novidades cheios. Random com semente
fixa (o volume varia um pouco entre execuções), coordenadas sem geocodificação (zero chamada externa).

Usuários criados aqui têm e-mail `@seed.daqui.com` e senha `senha123`.
"""
import random
import secrets
import sys
import unicodedata
import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import delete, insert, or_, select, text

from app import seed_images
from app.core.security import hash_password
from app.database import SessionLocal
from app.models.ad import AdComment, AdCreative, AdLike, AdRepost
from app.models.analytics import AnalyticsEvent, AnalyticsEventType
from app.models.block import UserBlock
from app.models.comment import Comment, CommentLike
from app.models.event_type import PostEventType
from app.models.group import (
    Group,
    GroupJoinRequest,
    GroupMember,
    GroupMessage,
    GroupPrivacy,
    GroupRole,
)
from app.models.message import Message
from app.models.mute import ConversationMute, MuteKind
from app.models.notification import Notification, NotificationType
from app.models.post import (
    AttendanceStatus,
    EventAttendance,
    PollOption,
    PollVote,
    Post,
    PostCategory,
    PostImpression,
    PostLike,
    PostRepost,
)
from app.models.report import Report, ReportReason, ReportStatus, ReportTargetType
from app.models.review import Review
from app.models.support_ticket import SupportTicket, SupportTicketStatus
from app.models.user import User, UserBadge
from app.services import event_type as event_type_service

EMAIL_DOMAIN = "seed.daqui.com"
SEED_PREFIX = "seed"
PASSWORD = "senha123"
rng = random.Random(2026)
NOW = datetime.now(timezone.utc)
TODAY = date.today()

# ── Geografia ────────────────────────────────────────────────────────────────
# bairro → (cidade, UF, lat, lng, espalhamento em graus, nº de moradores, ruas)
NEIGHBORHOODS = {
    "Leme": ("Rio de Janeiro", "RJ", -22.9634, -43.1683, 0.0022, 45,
             ["Rua Gustavo Sampaio", "Rua General Ribeiro da Costa", "Rua Aurelino Leal", "Av. Atlântica",
              "Av. Princesa Isabel", "Ladeira Ary Barroso", "Praça Almirante Júlio de Noronha", "Rua Anchieta"]),
    "Copacabana": ("Rio de Janeiro", "RJ", -22.9711, -43.1863, 0.006, 22,
                   ["Rua Barata Ribeiro", "Av. Nossa Senhora de Copacabana", "Rua Siqueira Campos",
                    "Rua Figueiredo Magalhães", "Rua Santa Clara", "Rua Bolívar", "Praça do Lido"]),
    "Botafogo": ("Rio de Janeiro", "RJ", -22.9519, -43.1846, 0.005, 14,
                 ["Rua Voluntários da Pátria", "Rua São Clemente", "Rua Real Grandeza", "Praia de Botafogo",
                  "Rua Sorocaba", "Rua Arnaldo Quintela"]),
    "Urca": ("Rio de Janeiro", "RJ", -22.9490, -43.1652, 0.0025, 7,
             ["Av. Portugal", "Av. João Luís Alves", "Rua Marechal Cantuária", "Praça General Tibúrcio"]),
    "Ipanema": ("Rio de Janeiro", "RJ", -22.9838, -43.2050, 0.005, 14,
                ["Rua Visconde de Pirajá", "Rua Farme de Amoedo", "Rua Garcia d'Ávila", "Praça Nossa Senhora da Paz",
                 "Rua Joana Angélica", "Av. Vieira Souto"]),
    "Leblon": ("Rio de Janeiro", "RJ", -22.9840, -43.2240, 0.004, 9,
               ["Av. Ataulfo de Paiva", "Rua Dias Ferreira", "Rua General Urquiza", "Av. Delfim Moreira"]),
    "Flamengo": ("Rio de Janeiro", "RJ", -22.9330, -43.1760, 0.004, 11,
                 ["Rua Marquês de Abrantes", "Rua Senador Vergueiro", "Praia do Flamengo", "Rua Paissandu"]),
    "Laranjeiras": ("Rio de Janeiro", "RJ", -22.9370, -43.1880, 0.004, 7,
                    ["Rua das Laranjeiras", "Rua General Glicério", "Rua Pinheiro Machado", "Rua Cardoso Júnior"]),
    "Tijuca": ("Rio de Janeiro", "RJ", -22.9250, -43.2330, 0.006, 9,
               ["Rua Conde de Bonfim", "Praça Saens Peña", "Rua Uruguai", "Rua Haddock Lobo"]),
    "Gávea": ("Rio de Janeiro", "RJ", -22.9760, -43.2300, 0.004, 5,
              ["Rua Marquês de São Vicente", "Praça Santos Dumont", "Rua Major Rubens Vaz"]),
    "Jardim Botânico": ("Rio de Janeiro", "RJ", -22.9660, -43.2210, 0.004, 5,
                        ["Rua Jardim Botânico", "Rua Pacheco Leão", "Rua Lopes Quintas"]),
    "Humaitá": ("Rio de Janeiro", "RJ", -22.9570, -43.1990, 0.003, 4,
                ["Rua Humaitá", "Rua Visconde de Silva", "Rua Capitão Salomão"]),
    "Santa Teresa": ("Rio de Janeiro", "RJ", -22.9210, -43.1880, 0.004, 6,
                     ["Rua Almirante Alexandrino", "Largo do Guimarães", "Rua Paschoal Carlos Magno"]),
    "Catete": ("Rio de Janeiro", "RJ", -22.9260, -43.1770, 0.003, 4,
               ["Rua do Catete", "Rua Bento Lisboa", "Largo do Machado"]),
    "Pinheiros": ("São Paulo", "SP", -23.5665, -46.6930, 0.006, 12,
                  ["Rua dos Pinheiros", "Rua Teodoro Sampaio", "Rua Cardeal Arcoverde", "Largo da Batata", "Rua Fradique Coutinho"]),
    "Vila Madalena": ("São Paulo", "SP", -23.5530, -46.6910, 0.004, 10,
                      ["Rua Aspicuelta", "Rua Harmonia", "Beco do Batman", "Rua Wisard", "Rua Mourato Coelho"]),
    "Moema": ("São Paulo", "SP", -23.6019, -46.6636, 0.005, 8,
              ["Av. Ibirapuera", "Alameda dos Maracatins", "Rua Canário", "Av. Rouxinol"]),
    "Itaim Bibi": ("São Paulo", "SP", -23.5850, -46.6790, 0.005, 8,
                   ["Rua João Cachoeira", "Av. Brigadeiro Faria Lima", "Rua Joaquim Floriano", "Rua Tabapuã"]),
    "Jardins": ("São Paulo", "SP", -23.5670, -46.6630, 0.005, 8,
                ["Rua Oscar Freire", "Rua Haddock Lobo", "Alameda Lorena", "Rua Bela Cintra"]),
    "Perdizes": ("São Paulo", "SP", -23.5370, -46.6790, 0.005, 7,
                 ["Rua Cardoso de Almeida", "Rua Monte Alegre", "Rua Cayowaá", "Rua Turiassu"]),
    "Vila Mariana": ("São Paulo", "SP", -23.5890, -46.6340, 0.005, 8,
                     ["Rua Domingos de Morais", "Rua França Pinto", "Rua Joaquim Távora", "Rua Rio Grande"]),
    "Bela Vista": ("São Paulo", "SP", -23.5600, -46.6450, 0.004, 6,
                   ["Rua 13 de Maio", "Rua Rui Barbosa", "Av. Paulista", "Rua Major Diogo"]),
    "Liberdade": ("São Paulo", "SP", -23.5580, -46.6350, 0.003, 5,
                  ["Rua Galvão Bueno", "Praça da Liberdade", "Rua dos Estudantes"]),
    "Savassi": ("Belo Horizonte", "MG", -19.9380, -43.9350, 0.004, 7,
                ["Rua Pernambuco", "Av. Cristóvão Colombo", "Rua Antônio de Albuquerque", "Praça Diogo de Vasconcelos"]),
    "Lourdes": ("Belo Horizonte", "MG", -19.9300, -43.9440, 0.004, 5,
                ["Rua Curitiba", "Rua Rio de Janeiro", "Av. Álvares Cabral", "Rua Santa Catarina"]),
}
CITY_OF = {n: (v[0], v[1]) for n, v in NEIGHBORHOODS.items()}

PLACES = {
    "padaria": ["Padaria Estrela do Mar", "Panificadora Aurora", "Pão de Ló da Esquina", "Padaria Real", "Forno da Vila"],
    "restaurante": ["Bistrô da Praça", "Cantina do Nonno", "Sabor de Casa", "Boteco do Zé", "Quintal Nordestino",
                    "Sushi Kai", "Empório Verde", "Churrascaria Fogo Alto", "Tasca Lusitana"],
    "cafe": ["Café Brisa", "Grão & Prosa", "Coado Café", "Café da Esquina"],
    "servico": ["Chaveiro Rápido", "Lavanderia Bolha", "Sapataria do Seu Antônio", "Costureira Dona Rita",
                "Eletricista Marcos", "Bicicletaria Pedal", "Pet Shop Patinhas", "Barbearia Navalha"],
}

# ── Pessoas ──────────────────────────────────────────────────────────────────
FIRST_F = ["Ana", "Beatriz", "Camila", "Daniela", "Eduarda", "Fernanda", "Gabriela", "Helena", "Isabela", "Juliana",
           "Larissa", "Luana", "Manuela", "Natália", "Olívia", "Paula", "Rafaela", "Sofia", "Tatiana", "Valentina",
           "Vitória", "Alice", "Bianca", "Carolina", "Débora", "Elisa", "Flávia", "Giovana", "Lívia", "Marina",
           "Priscila", "Renata", "Sabrina", "Thaís", "Yasmin", "Lúcia", "Cecília", "Joana", "Clara", "Rita"]
FIRST_M = ["André", "Bruno", "Caio", "Diego", "Eduardo", "Felipe", "Gabriel", "Henrique", "Igor", "João",
           "Lucas", "Marcelo", "Nicolas", "Otávio", "Pedro", "Rafael", "Samuel", "Tiago", "Vinícius", "Wagner",
           "Arthur", "Bernardo", "Cauã", "Davi", "Enzo", "Fábio", "Gustavo", "Heitor", "Leonardo", "Mateus",
           "Murilo", "Paulo", "Ricardo", "Sérgio", "Leandro", "Antônio", "José", "Luiz", "Renato", "Márcio"]
LAST = ["Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Alves", "Pereira", "Lima", "Gomes",
        "Costa", "Ribeiro", "Martins", "Carvalho", "Almeida", "Lopes", "Soares", "Fernandes", "Vieira", "Barbosa",
        "Rocha", "Dias", "Nascimento", "Andrade", "Moreira", "Nunes", "Marques", "Machado", "Mendes", "Freitas",
        "Cardoso", "Ramos", "Gonçalves", "Santana", "Teixeira", "Correia", "Pinto", "Araújo", "Monteiro", "Moura"]
BIOS = [
    "Moro aqui há {n} anos e amo esse bairro 💛", "Mãe do {pet}, apaixonada por praia e café.",
    "Engenheiro, ciclista e eterno aprendiz de cozinha.", "Professora aposentada. Adoro uma boa conversa na praça.",
    "Corredor amador, sempre na orla de manhã cedo 🏃", "Fotógrafa nas horas vagas 📷",
    "Dono de um pequeno negócio no bairro. Passa lá!", "Estudante de arquitetura. Plantas, livros e café.",
    "Síndico, para o bem ou para o mal 😅", "Músico. Toco num bar aqui perto às sextas.",
    "Voluntária na feira orgânica de sábado 🥬", "Tutor de dois gatos e um cachorro muito bagunceiro.",
    "Nascida e criada no {bairro}.", "Recém-chegado ao bairro, aberto a dicas!", "", "", "",
]
PET_NAMES = ["Thor", "Mel", "Luna", "Bob", "Nina", "Pipoca", "Fred", "Amora", "Bidu", "Lola", "Paçoca", "Max", "Mia", "Tobias"]

# ── Textos dos posts ─────────────────────────────────────────────────────────
TEXTS = {
    PostCategory.AVISO: [
        ("Falta de água na {rua}", "A Cedae avisou que vai faltar água na {rua} amanhã das 8h às 17h por manutenção. Encham os baldes!"),
        ("Obra na {rua}", "Começou a obra na {rua}. Previsão de {n} dias, com interdição parcial de uma faixa. Desviem pela rua de trás."),
        ("Coleta de lixo mudou de horário", "A partir de segunda a coleta passa a ser à noite, depois das 19h. Não deixem o lixo na calçada de manhã."),
        ("Poda de árvores na {rua}", "A Comlurb vai podar as árvores da {rua} na quinta. Tirem os carros da rua até as 7h."),
        ("Queda de energia programada", "A Light avisou desligamento programado no {bairro} no domingo, das 9h às 13h."),
        ("Feira mudou de lugar", "A feira de {dia} agora acontece na {rua}, do outro lado da praça. Mesmo horário."),
        ("Vacinação na clínica da família", "Campanha de vacinação contra a gripe nesta semana na clínica do {bairro}. Levem a carteirinha!"),
        ("Assembleia de moradores", "Assembleia da associação de moradores do {bairro} no {dia}, às 19h, no salão da igreja. Pauta: iluminação e segurança."),
        ("Bueiro entupido na {rua}", "O bueiro da esquina da {rua} entupiu de novo. Já abri chamado no 1746, protocolo anotado. Quem puder, reforce."),
        ("Interdição para evento", "Domingo a {rua} fica fechada para carros das 7h às 14h. Ótimo pra passear com as crianças!"),
    ],
    PostCategory.SEGURANCA: [
        ("Golpe do falso entregador", "Cuidado: tem gente tocando o interfone dizendo ter encomenda e pedindo pra descer. Não abram sem confirmar!"),
        ("Tentativa de furto na {rua}", "Hoje por volta das {h}h tentaram abrir um carro na {rua}. A pessoa fugiu de bicicleta. Fiquem atentos."),
        ("Iluminação apagada na {rua}", "Os postes da {rua} estão apagados há {n} dias. Já reclamei, mas à noite está bem perigoso."),
        ("Golpe do WhatsApp clonado", "Clonaram o WhatsApp de uma vizinha e estão pedindo PIX pros contatos dela. Confirmem por ligação antes de transferir!"),
        ("Celular roubado na orla", "Levaram o celular de uma senhora na {rua} hoje cedo. Andem com o celular guardado, principalmente no calçadão."),
        ("Viatura parada na {rua}", "Bastante movimentação policial na {rua} agora. Alguém sabe o que houve? Evitem passar por lá por enquanto."),
        ("Portão do prédio aberto", "Pessoal do prédio da {rua}: o portão da garagem está ficando aberto à noite. Vamos prestar atenção."),
        ("Câmeras da rua", "Estamos juntando vizinhos da {rua} pra instalar câmeras compartilhadas. Quem tiver interesse comenta aqui."),
    ],
    PostCategory.RECOMENDACAO: [
        ("{lugar} é sensacional", "Fui ontem no {lugar}, na {rua}. Atendimento ótimo e preço justo. Recomendo demais! ⭐⭐⭐⭐⭐"),
        ("Melhor pão do bairro", "Quem ainda não provou o pão de fermentação natural da {lugar} está perdendo. Sai quentinho às 16h 🥖"),
        ("Indicação de {servico}", "Precisei de um {servico} e o {lugar} resolveu em meia hora. Honesto e caprichoso."),
        ("Café novo na {rua}", "Abriu o {lugar} na {rua}! Café especial, bolo de cenoura com chocolate e wi-fi bom pra trabalhar ☕"),
        ("Dica de almoço", "Prato feito caprichado no {lugar} por um preço ótimo. Feijoada às quartas e sábados!"),
        ("Veterinário de confiança", "Levei a {pet} no veterinário da {rua} e fui super bem atendida. Paciência enorme com bicho nervoso."),
        ("Aula de yoga na praça", "Tem aula de yoga gratuita na {rua} às terças e quintas, 7h. Professora excelente 🧘"),
        ("Pizzaria que entrega rápido", "Pedi no {lugar} e chegou em 25 minutos, quentinha. A de calabresa com catupiry é a melhor."),
    ],
    PostCategory.AJUDA: [
        ("Alguém tem uma furadeira?", "Preciso pendurar umas prateleiras e não tenho furadeira. Alguém empresta por uma hora? Devolvo com um bolo 🍰"),
        ("Indicação de encanador", "Vazamento embaixo da pia. Alguém indica um encanador de confiança que atenda no {bairro}?"),
        ("Carona até o aeroporto", "Alguém vai pro aeroporto no {dia} de manhã? Divido a gasolina!"),
        ("Diarista de confiança", "Procuro indicação de diarista pra duas vezes por semana aqui na {rua}."),
        ("Ajuda com mudança", "Vou me mudar sábado, só alguns móveis. Alguém tem carro grande ou indica um carreto barato?"),
        ("Professor particular de matemática", "Meu filho está no 9º ano e precisa de reforço em matemática. Indicações no bairro?"),
        ("Onde consertar bicicleta?", "Furou o pneu e a corrente está fazendo barulho. Onde vocês consertam bike aqui perto?"),
        ("Cuidador para idoso", "Minha mãe precisa de acompanhante três tardes por semana. Alguém conhece alguém?"),
        ("Empréstimo de escada", "Preciso de uma escada de uns 3 metros pra trocar uma lâmpada. Alguém da {rua}?"),
    ],
    PostCategory.GERAL: [
        ("Que pôr do sol hoje!", "Alguém mais viu o céu agora há pouco? Parecia pintura 🌅"),
        ("Bom dia, vizinhos!", "Dia lindo no {bairro}. Já dei meu mergulho, agora é café e trabalho ☀️"),
        ("Saudade da antiga banca", "Alguém lembra da banca de jornal que ficava na {rua}? Passei hoje e bateu saudade."),
        ("Grupo de corrida", "Estamos montando um grupo pra correr às 6h30 na orla. Ritmo leve, todo mundo é bem-vindo!"),
        ("Clube do livro", "Pensando em fazer um clube do livro mensal aqui no bairro. Quem topa? Primeiro livro: Torto Arado."),
        ("Barulho de obra de domingo", "Alguém sabe se é permitido obra no domingo? Tem uma furadeira aqui desde as 8h 😩"),
        ("Fotos antigas do bairro", "Achei essas fotos do {bairro} nos anos 70 no álbum da minha avó. Como mudou!"),
        ("Achados da feira", "Feira de hoje estava ótima: manga a R$ 5 o quilo e o pastel continua o melhor da cidade."),
        ("Lua cheia na praia", "Tá todo mundo na areia olhando a lua. Bairro mais lindo 🌕"),
        ("Horta comunitária", "A horta da praça está precisando de voluntários pra regar no fim de semana. Bora?"),
    ],
    PostCategory.PETS: [
        ("Conheçam a {pet}!", "Adotei a {pet} semana passada e ela já é a dona da casa 🐶 Alguém indica um parquinho pra cachorro aqui perto?"),
        ("Feira de adoção no sábado", "Feira de adoção de cães e gatos no sábado na {rua}, das 10h às 16h. Todos vacinados e castrados 🐾"),
        ("Dog walker no {bairro}", "Procuro dog walker pra passear com o {pet} no meio do dia. Indicações?"),
        ("Ração com desconto", "O pet shop da {rua} está com ração premium 20% mais barata essa semana."),
        ("Gatinho para adoção", "Resgatamos um gatinho de uns 3 meses, muito dócil. Procurando lar responsável 🐱"),
        ("Cuidado com veneno", "Parece que jogaram veneno na praça da {rua}. Segurem os cães na coleira por lá!"),
    ],
    PostCategory.PERDIDOS: [
        ("Cachorro perdido: {pet}", "O {pet} fugiu hoje perto da {rua}. Porte médio, caramelo, coleira vermelha. Recompensa! Qualquer notícia, me chamem."),
        ("Chave encontrada", "Achei um molho de chaves com chaveiro de coruja na {rua}. Deixei na portaria do número {n}."),
        ("Carteira perdida", "Perdi minha carteira marrom entre a {rua} e a praia. Tem meus documentos. Quem achar, por favor me avise 🙏"),
        ("Gata desaparecida", "A {pet}, gata preta de olhos verdes, sumiu desde ontem à noite. Moramos na {rua}."),
        ("Óculos esquecidos no banco da praça", "Encontrei um óculos de grau num estojo azul no banco da {rua}. Está comigo."),
        ("Bicicleta infantil achada", "Uma bicicleta infantil rosa ficou na calçada da {rua} desde ontem. Alguém reconhece?"),
    ],
    PostCategory.VENDA: [
        ("{item}", "Vendo {item} em ótimo estado. Motivo: mudança. Retirar na {rua}."),
        ("{item} seminovo", "{item} usado poucas vezes, sem marcas. Aceito PIX. Interessados chamem no privado."),
        ("Desapego: {item}", "Desapegando de {item}. Funcionando perfeitamente, entrego aqui no {bairro}."),
        ("{item} — preço camarada", "Estou vendendo {item}. Quem quiser ver pessoalmente é só combinar."),
    ],
}
SALE_ITEMS = [("Sofá 3 lugares", 850), ("Bicicleta aro 29", 1200), ("Geladeira frost free", 1500), ("Mesa de jantar 6 lugares", 900),
              ("Cadeira de escritório", 350), ("Carrinho de bebê", 480), ("Air fryer", 220), ("Prancha de surfe 6'2", 1100),
              ("Guarda-roupa 4 portas", 700), ("Violão Giannini", 400), ("Patinete elétrico", 1800), ("Micro-ondas", 260),
              ("Estante de livros", 300), ("Monitor 27 polegadas", 900), ("Kit de panelas", 180), ("Cafeteira expresso", 550),
              ("Ventilador de teto", 200), ("Tapete persa", 650), ("Berço com colchão", 520), ("PlayStation 4", 1300)]
SERVICES = ["eletricista", "chaveiro", "encanador", "costureira", "marido de aluguel", "técnico de ar-condicionado"]
WEEKDAYS = ["sábado", "domingo", "segunda", "terça", "quarta", "quinta", "sexta"]

EVENTS = [
    ("Aulão de vôlei de praia", "Rede montada na areia, iniciantes bem-vindos. Traga água e protetor!", ["Esporte", "Praia"]),
    ("Roda de samba na praça", "Samba de raiz com o pessoal do bairro. Chega mais!", ["Música ao vivo", "Shows"]),
    ("Feirinha gastronômica", "Barracas de vizinhos: tapioca, bolo de aipim, cerveja artesanal, comida vegana.", ["Gastronomia", "Feira"]),
    ("Corrida noturna", "5 km em ritmo leve pela orla. Encontro no posto de salva-vidas.", ["Esporte", "Corrida"]),
    ("Mutirão de limpeza", "Sacos e luvas por nossa conta. Vamos deixar o bairro mais bonito!", ["Meio ambiente", "Voluntariado"]),
    ("Cinema ao ar livre", "Telão na praça com clássico brasileiro. Leve canga e pipoca 🍿", ["Cinema", "Família"]),
    ("Bazar beneficente", "Roupas, livros e brinquedos com renda revertida para a creche do bairro.", ["Feira", "Solidariedade"]),
    ("Yoga ao nascer do sol", "Prática gratuita de 1h na areia. Traga sua canga.", ["Bem-estar", "Esporte", "Praia"]),
    ("Festival de jazz", "Três bandas, entrada gratuita. Leve sua cadeira!", ["Festivais", "Música ao vivo"]),
    ("Oficina de horta em casa", "Aprenda a montar uma horta de temperos na varanda. Vagas limitadas.", ["Oficina", "Meio ambiente"]),
    ("Contação de histórias infantil", "Para crianças de 3 a 8 anos, na biblioteca comunitária.", ["Família", "Cultura"]),
    ("Pedal pela cidade", "Passeio de bike de 15 km, ritmo tranquilo. Capacete obrigatório.", ["Esporte", "Ciclismo"]),
    ("Sarau de poesia", "Microfone aberto para poesia, música e conto. Inscrições na hora.", ["Cultura", "Arte"]),
    ("Exposição de fotografia", "Fotos de moradores retratando o bairro ao longo das décadas.", ["Arte", "Cultura"]),
    ("Bloco de pré-carnaval", "Ensaio aberto do bloco do bairro. Fantasia é opcional, alegria obrigatória 🎉", ["Carnaval", "Música ao vivo"]),
    ("Feira de adoção de pets", "Cães e gatos vacinados e castrados esperando um lar.", ["Pets", "Solidariedade"]),
    ("Torneio de futevôlei", "Duplas mistas, inscrição na hora. Premiação para os 3 primeiros!", ["Esporte", "Praia"]),
    ("Aula aberta de forró", "Aprenda os passos básicos. Não precisa levar par!", ["Dança", "Música ao vivo"]),
    ("Brechó na garagem", "Roupas, discos e móveis antigos com preços simbólicos.", ["Feira", "Brechó"]),
    ("Palestra sobre segurança no bairro", "Com a presença do comandante do batalhão local. Tire suas dúvidas.", ["Comunidade"]),
    ("Festa junina da rua", "Quadrilha, quentão, pescaria e forró pé de serra!", ["Festa", "Música ao vivo", "Gastronomia"]),
    ("Campeonato de xadrez na praça", "Partidas rápidas, todas as idades. Tabuleiros disponíveis.", ["Jogos", "Comunidade"]),
    ("Show de MPB no bar da esquina", "Voz e violão com repertório de Chico, Caetano e Gil.", ["Shows", "Música ao vivo"]),
    ("Caminhada histórica", "Guia conta a história dos prédios e ruas do bairro. 2h de caminhada leve.", ["Cultura", "Turismo"]),
]

POLLS = [
    ("Qual o melhor dia para a feira?", ["Sábado", "Domingo", "Quarta à tarde"]),
    ("Vocês apoiam fechar a rua aos domingos para lazer?", ["Sim!", "Não", "Só de manhã"]),
    ("Melhor padaria do bairro?", ["Estrela do Mar", "Aurora", "Pão de Ló da Esquina", "Forno da Vila"]),
    ("Que evento vocês querem no próximo mês?", ["Cinema ao ar livre", "Feira gastronômica", "Show de música", "Mutirão de limpeza"]),
    ("Deveríamos contratar segurança particular para a rua?", ["Sim", "Não", "Depende do valor"]),
    ("Horário ideal para a assembleia?", ["19h", "20h", "Sábado de manhã"]),
    ("Que tipo de comércio falta no bairro?", ["Livraria", "Academia", "Pet shop", "Restaurante vegano", "Lavanderia"]),
    ("Como vocês vão ao trabalho?", ["Metrô", "Ônibus", "Bicicleta", "Carro", "A pé"]),
    ("Instalar mais bicicletários na praça?", ["Sim", "Não"]),
    ("Qual a maior preocupação do bairro hoje?", ["Segurança", "Limpeza", "Barulho", "Trânsito", "Iluminação"]),
]

COMMENTS_GENERIC = [
    "Que legal! 👏", "Obrigado por avisar!", "Verdade, reparei isso também.", "Compartilhei no grupo do prédio.",
    "Boa! Vou lá conferir.", "Adorei 😍", "Alguém sabe mais detalhes?", "Concordo totalmente.",
    "Isso é muito importante, valeu!", "Que bom saber disso.", "Acontece direto por aqui 😕", "Top demais!",
    "Fico feliz em ver o bairro assim unido 💛", "Já passei por isso, é chato demais.", "Conta comigo!",
    "Salvei aqui, obrigada!", "Sempre útil esse app.", "Hahaha, a cara do bairro 😂", "Vou avisar meus pais.",
    "Que notícia boa!", "Alguém tem o telefone?", "Já tinha visto, obrigado por reforçar.",
]
COMMENTS_BY_CATEGORY = {
    PostCategory.EVENTO: ["Vou com certeza! 🎉", "Pode levar criança?", "Que horas termina?", "Precisa se inscrever?",
                          "Ano passado foi ótimo!", "Bora, pessoal!", "Vai ter onde sentar?", "Se chover, cancela?"],
    PostCategory.VENDA: ["Ainda disponível?", "Aceita R$ {p}?", "Tem mais fotos?", "Faz entrega?", "Te chamei no privado!",
                         "Qual a medida?", "Tem nota fiscal?"],
    PostCategory.PERDIDOS: ["Vou ficar de olho! 🙏", "Compartilhei!", "Vi um parecido perto da praça hoje cedo.",
                            "Torcendo para aparecer logo.", "Já olhou no abrigo municipal?"],
    PostCategory.SEGURANCA: ["Que absurdo! Já liguei pro 190.", "Precisamos de mais policiamento.", "Obrigado pelo alerta!",
                             "Aconteceu comigo semana passada.", "Vamos cobrar a prefeitura."],
    PostCategory.RECOMENDACAO: ["Confirmo, é ótimo!", "Vou experimentar!", "Achei meio caro, mas vale.", "Melhor do bairro mesmo.",
                                "Atendimento lá é impecável."],
    PostCategory.AJUDA: ["Tenho uma, te chamo no privado!", "Te mandei o contato de um rapaz muito bom.", "Posso ajudar sábado.",
                         "Também estou precisando!", "Indico o Marcos, faz tudo e é honesto."],
    PostCategory.PETS: ["Que fofura! 🐶", "Lindo demais!", "Seja bem-vindo(a) ao bairro!", "Quero adotar, como faço?"],
}
REPLIES = ["Pois é!", "Exatamente isso.", "Valeu pela dica!", "Também acho.", "Hahaha verdade", "Te chamei no privado.",
           "Obrigada!", "Boa ideia!", "Não sabia, obrigado.", "Concordo 👍", "Vamos juntos então!"]

DM_THREADS = [
    ["Oi! Vi seu post no feed, tudo bem?", "Oi! Tudo ótimo e você?", "Tudo certo! Queria saber mais sobre aquilo que você postou.",
     "Claro, pode perguntar!", "Ainda está disponível?", "Está sim!", "Perfeito, posso passar aí amanhã?", "Pode sim, depois das 18h.",
     "Combinado! Até amanhã 👋", "Até!"],
    ["Bom dia, vizinho! Sua encomenda ficou aqui na portaria por engano", "Nossa, obrigado! Passo aí agora",
     "Tranquilo, estou em casa o dia todo", "Muito obrigado mesmo 🙏", "Imagina!"],
    ["Você vai no evento de sábado?", "Vou sim! E você?", "Também! Vamos juntos?", "Bora! Te encontro na praça às 16h?",
     "Fechado 🎉"],
    ["Oi, você indicou um eletricista no grupo, pode me passar o contato?", "Claro! É o Marcos, 99999-1234",
     "Valeu! Ele cobra quanto mais ou menos?", "Depende do serviço, mas é bem justo", "Ótimo, vou ligar pra ele"],
    ["Ei, achei sua chave na rua!", "Sério?? Onde?", "Perto da padaria. Deixei com o porteiro do 305",
     "Você salvou meu dia 😭", "Hahaha de nada!"],
    ["Oi! Topa entrar no grupo de corrida?", "Topo! Que horário vocês correm?", "6h30, de segunda a sexta",
     "Vixe, cedo hein 😅", "Vale a pena, o nascer do sol é lindo", "Tá bom, me convenceu. Me adiciona!"],
    ["Seu cachorro é muito simpático, sempre encontro ele no calçadão", "Hahaha o Thor ama todo mundo",
     "Qual a raça?", "É vira-lata com golden, a gente acha", "Lindo demais!"],
    ["Você sabe se a reunião do condomínio foi remarcada?", "Foi pra quinta, 20h", "Ah, obrigada!",
     "Vai ter votação da obra da fachada", "Eita, preciso ir então"],
    ["Oi! Gostei muito da sua recomendação do restaurante", "Que bom! Foi lá?", "Fui ontem, comida maravilhosa",
     "O pudim de lá é imbatível", "Não pedi o pudim 😩 próxima vez!"],
    ["Pode me emprestar a furadeira hoje?", "Posso! Passa aqui às 19h", "Perfeito, obrigado!", "Só devolve até domingo 😉", "Combinado!"],
]
GROUPS = [
    ("Moradores do {b}", "Grupo geral dos moradores do {b}. Avisos, dúvidas e prosa.", GroupPrivacy.REQUEST),
    ("Feira & Trocas do {b}", "Compra, venda e troca entre vizinhos.", GroupPrivacy.PUBLIC),
    ("Pets do {b}", "Fotos, dicas de veterinário, passeios e adoção 🐾", GroupPrivacy.PUBLIC),
    ("Corrida na orla", "Treinos coletivos de manhã cedo e no fim de tarde.", GroupPrivacy.PUBLIC),
    ("Mães e pais do {b}", "Escolas, pediatras, festinhas e rede de apoio.", GroupPrivacy.REQUEST),
    ("Segurança {b}", "Alertas rápidos de segurança. Só moradores verificados.", GroupPrivacy.REQUEST),
    ("Condomínio {rua}", "Grupo do prédio. Só moradores.", GroupPrivacy.CLOSED),
    ("Clube do livro {b}", "Um livro por mês, encontro no café da esquina.", GroupPrivacy.PUBLIC),
    ("Horta comunitária", "Mutirões, sementes e colheitas da horta da praça 🌱", GroupPrivacy.PUBLIC),
    ("Futevôlei de domingo", "Quem vai hoje? Lista de presença e placar.", GroupPrivacy.PUBLIC),
    ("Gastronomia do {b}", "Dicas de restaurantes, padarias e receitas.", GroupPrivacy.PUBLIC),
    ("Família {sobrenome}", "Grupo da família 💛", GroupPrivacy.CLOSED),
]
GROUP_CHAT = [
    "Bom dia, pessoal! ☀️", "Alguém sabe se vai chover amanhã?", "Gente, olhem o post que coloquei no feed",
    "Quem vai no evento de sábado?", "Eu vou!", "Também!", "Não vou conseguir, tenho compromisso 😕",
    "Alguém tem indicação de eletricista?", "Te mando no privado", "Obrigado, pessoal!", "Hahahaha",
    "Que lindo 😍", "Fica a dica!", "Combinado então", "Boa noite, vizinhos 🌙", "Alguém perdeu um guarda-chuva preto?",
    "Chegou minha encomenda errada, alguém do 302?", "Bem-vindos aos novos membros! 👋", "Valeu pela ajuda ontem!",
    "Quem topa um café no sábado?", "Eu topo!", "Partiu", "Vou levar bolo 🍰", "Alguém viu o pôr do sol hoje?",
    "Atualizando: problema resolvido!", "Reunião confirmada para quinta às 20h", "Podem contar comigo",
    "Mandei a foto no feed", "Alguém tem carregador de iPhone pra emprestar?", "Que notícia boa!",
]

EVENT_TIMES = [("08:00", "10:30"), ("09:00", "12:00"), ("10:00", None), ("14:00", "18:00"), ("16:00", "22:00"),
               ("17:00", "21:00"), ("19:00", "23:00"), ("19:30", None), ("20:00", "02:00"), None]

REVIEW_COMMENTS = ["Ótimo app pra saber o que acontece no bairro!", "Uso todo dia, ajudou a achar meu cachorro.",
                   "Bom, mas poderia ter mais vizinhos ativos.", "Gostei muito dos eventos no mapa.",
                   "Às vezes demora a carregar.", "Melhor que grupo de WhatsApp do prédio!", "Muito útil.",
                   "Interface linda.", "Falta modo de vender com entrega.", "", "", ""]
TICKETS = [
    ("Não consigo mudar meu bairro", "Me mudei recentemente e não acho onde trocar meu bairro no perfil."),
    ("Notificações não chegam", "Ativei as notificações mas não recebo nada no celular."),
    ("Post sumiu", "Publiquei um aviso ontem e hoje ele não aparece mais no feed."),
    ("Como verifico minha conta?", "Vi que alguns vizinhos têm selo de verificado. Como consigo o meu?"),
    ("Erro ao enviar foto", "Quando tento anexar foto em um post aparece erro."),
    ("Usuário me incomodando", "Um usuário está mandando mensagens insistentes. Já bloqueei, mas queria reportar."),
    ("Sugestão de funcionalidade", "Seria legal poder agendar posts de eventos."),
    ("Esqueci meu e-mail de cadastro", "Não lembro qual e-mail usei, como recupero a conta?"),
    ("Mapa não carrega", "O mapa fica em branco no meu celular Android."),
    ("Quero excluir um grupo", "Sou dona de um grupo e queria excluir, mas não acho a opção."),
]
TICKET_ANSWERS = ["Olá! Você pode alterar em Configurações → Perfil. Qualquer dúvida, estamos aqui.",
                  "Obrigado pelo aviso! Já estamos investigando e retornamos em breve.",
                  "Verificamos e o problema foi resolvido. Pode tentar novamente?",
                  "Obrigado pela sugestão! Encaminhamos para o time de produto."]
SEARCHES = ["padaria", "eletricista", "feira", "cachorro perdido", "show", "yoga", "vende bicicleta", "encanador",
            "festa junina", "praia", "café", "veterinário", "corrida", "aluguel", "segurança", "pizza", "brechó"]
SCREENS = [("(tabs)/index", 55), ("(tabs)/map", 12), ("(tabs)/messages", 10), ("[handle]/post/[publicId]", 9),
           ("(tabs)/notifications", 6), ("(tabs)/search", 4), ("[handle]/index", 4), ("messages/[username]/index", 6),
           ("groups/index", 3), ("groups/[publicId]/index", 4), ("neighborhoods/index", 2), ("(tabs)/publish", 3),
           ("(tabs)/profile", 3), ("settings", 1)]
CLICKS = ["like_post", "comment_post", "repost_post", "publish_post", "send_message", "send_group_message",
          "join_group", "event_going", "event_interested", "tab_map", "tab_messages", "tab_search"]


# ── Utilitários ──────────────────────────────────────────────────────────────
def fold(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower()


def ago(**kw) -> datetime:
    return NOW - timedelta(**kw)


def recent_time(max_days: float = 90) -> datetime:
    # Viés pro recente: metade dos posts nos últimos ~10 dias.
    days = min(max_days, rng.expovariate(1 / 14))
    return NOW - timedelta(days=days, minutes=rng.randint(0, 1439))


def after(t: datetime, max_hours: float = 72) -> datetime:
    """Instante aleatório depois de `t`, sem passar de agora."""
    span = min(max_hours * 3600, max(60, (NOW - t).total_seconds()))
    return min(NOW, t + timedelta(seconds=rng.uniform(30, span)))


def jitter(nb: str) -> tuple[float, float]:
    _, _, lat, lng, spread, *_ = NEIGHBORHOODS[nb]
    return lat + rng.uniform(-spread, spread), lng + rng.uniform(-spread, spread)


def seed_id() -> str:
    """public_id com prefixo próprio — é como o --reset acha posts/grupos deste seed
    que pertencem a usuários pré-existentes (francisco etc.)."""
    return SEED_PREFIX + secrets.token_urlsafe(6)


def streets(nb: str) -> list[str]:
    return NEIGHBORHOODS[nb][6] if nb in NEIGHBORHOODS else ["Rua Principal"]


def image(tag: str) -> dict:
    """Foto temática (ver app/seed_images.py — rode `python -m app.seed_images` antes pra baixá-las)."""
    return {"url": seed_images.pick(tag, rng.randint(0, 99999)), "type": "image"}


def weighted_users(users: list[User], nb: str, k: int, exclude: set[int] = frozenset()) -> list[User]:
    """Amostra `k` usuários sem repetir, com viés forte pro mesmo bairro (depois mesma cidade)."""
    city = CITY_OF.get(nb, ("", ""))[0]
    pool, weights = [], []
    for u in users:
        if u.id in exclude:
            continue
        w = 12 if u.neighborhood == nb else (3 if CITY_OF.get(u.neighborhood, ("",))[0] == city else 0.3)
        pool.append(u)
        weights.append(w)
    chosen: list[User] = []
    k = min(k, len(pool))
    while len(chosen) < k:
        i = rng.choices(range(len(pool)), weights)[0]
        chosen.append(pool.pop(i))
        weights.pop(i)
    return chosen


def fill(template: str, nb: str, **extra) -> str:
    values = dict(
        rua=rng.choice(streets(nb)), bairro=nb, n=rng.randint(2, 15), h=rng.randint(6, 23),
        dia=rng.choice(WEEKDAYS), pet=rng.choice(PET_NAMES), servico=rng.choice(SERVICES),
        lugar=rng.choice(sum(PLACES.values(), [])),
    )
    values.update(extra)
    return template.format(**values)


# ── Etapas ───────────────────────────────────────────────────────────────────
def make_users(db) -> list[User]:
    hashed = hash_password(PASSWORD)
    taken = {u for (u,) in db.execute(select(User.username))}
    users = []
    for nb, (city, uf, *_rest) in NEIGHBORHOODS.items():
        count = NEIGHBORHOODS[nb][5]
        for _ in range(count):
            female = rng.random() < 0.5
            first = rng.choice(FIRST_F if female else FIRST_M)
            last = rng.choice(LAST)
            base = fold(f"{first}{last}").replace(" ", "")[:24]
            username, i = base, 1
            while username in taken:
                i += 1
                username = f"{base}{i}"
            taken.add(username)
            lat, lng = jitter(nb)
            created = ago(days=rng.randint(5, 500))
            here_now = rng.random() < 0.35
            roll = rng.random()
            badge = UserBadge.RESIDENT if roll < 0.7 else UserBadge.BUSINESS if roll < 0.82 else UserBadge.LEADER if roll < 0.92 else None
            users.append(User(
                username=username, name=f"{first} {last}", email=f"{username}@{EMAIL_DOMAIN}",
                hashed_password=hashed, email_verified=True,
                bio=rng.choice(BIOS).format(n=rng.randint(1, 40), pet=rng.choice(PET_NAMES), bairro=nb),
                avatar_url=f"https://randomuser.me/api/portraits/{'women' if female else 'men'}/{rng.randint(0, 99)}.jpg",
                cover_url=image("city,landscape")["url"] if rng.random() < 0.3 else None,
                neighborhood=nb, city=city, state=uf, latitude=lat, longitude=lng,
                current_neighborhood=nb if here_now else None,
                current_neighborhood_at=ago(minutes=rng.randint(1, 55)) if here_now else None,
                current_city=city if here_now else None, current_state=uf if here_now else None,
                badge=badge, verified=rng.random() < 0.55, created_at=created,
            ))
    db.add_all(users)
    db.flush()
    return users


def make_posts(db, authors: list[User], everyone: list[User]) -> list[Post]:
    posts: list[Post] = []
    weights = {PostCategory.GERAL: 16, PostCategory.AVISO: 10, PostCategory.RECOMENDACAO: 13, PostCategory.AJUDA: 11,
               PostCategory.SEGURANCA: 8, PostCategory.PETS: 8, PostCategory.PERDIDOS: 6, PostCategory.VENDA: 12}
    cats, cw = list(weights), list(weights.values())
    for author in authors:
        if author.neighborhood not in NEIGHBORHOODS:
            continue
        n = rng.choices([0, 1, 2, 3, 4, 6, 9], [8, 20, 22, 18, 14, 10, 8])[0]
        if author.email == "francisco@daqui.com":
            n = 14
        for _ in range(n):
            nb = author.neighborhood
            cat = rng.choices(cats, cw)[0]
            title_t, body_t = rng.choice(TEXTS[cat])
            item, price = rng.choice(SALE_ITEMS)
            extra = {"item": item}
            title, content = fill(title_t, nb, **extra), fill(body_t, nb, **extra)
            created = recent_time()
            post = Post(public_id=seed_id(), author_id=author.id, category=cat, title=title, content=content, neighborhood=nb,
                        created_at=created, media=[])
            has_place = cat in (PostCategory.RECOMENDACAO, PostCategory.VENDA, PostCategory.PERDIDOS,
                                PostCategory.SEGURANCA, PostCategory.AVISO) and rng.random() < 0.8
            loc = f"{rng.choice(streets(nb))}, {nb}" if has_place else None
            if has_place:
                post.location = loc
                post.latitude, post.longitude = jitter(nb)
            if cat == PostCategory.VENDA:
                negotiable = rng.random() < 0.15
                post.product_name = item
                post.details = {"price": None if negotiable else float(round(price * rng.uniform(0.7, 1.3), -1)),
                                "price_negotiable": negotiable,
                                "visibility": "public" if rng.random() < 0.3 else "neighborhood", "location": loc}
                post.media = [image("furniture" if "Sofá" in item or "Mesa" in item else "product") for _ in range(rng.randint(1, 3))]
                if rng.random() < 0.15:
                    post.details["resolved_status"] = "sold"
                    post.details["resolved_at"] = after(created).isoformat()
            elif cat == PostCategory.RECOMENDACAO:
                post.details = {"place_name": fill("{lugar}", nb), "location": loc}
                if rng.random() < 0.6:
                    post.media = [image("restaurant,food")]
            elif cat == PostCategory.PERDIDOS:
                post.details = {"location": loc}
                if rng.random() < 0.7:
                    post.media = [image("dog" if "achorro" in title else "cat" if "ata" in title else "keys")]
                if rng.random() < 0.25:
                    post.details["resolved_status"] = "found"
                    post.details["resolved_at"] = after(created).isoformat()
            elif cat == PostCategory.SEGURANCA:
                post.details = {"location": loc}
                post.important = rng.random() < 0.25
            elif cat == PostCategory.AVISO:
                post.important = rng.random() < 0.12
            elif cat == PostCategory.PETS and rng.random() < 0.85:
                post.media = [image(rng.choice(["dog", "cat", "puppy"])) for _ in range(rng.randint(1, 2))]
            elif cat == PostCategory.GERAL and rng.random() < 0.4:
                post.media = [image(rng.choice(["beach,sunset", "street,rio", "city", "garden"]))]
            posts.append(post)
    db.add_all(posts)
    db.flush()
    return posts


def make_events(db, authors: list[User]) -> list[Post]:
    events = []
    for _ in range(140):
        author = rng.choice(authors)
        nb = author.neighborhood
        if nb not in NEIGHBORHOODS:
            continue
        title, content, types = rng.choice(EVENTS)
        past = rng.random() < 0.3
        start = rng.randint(-60, -2) if past else rng.randint(0, 45)
        span = rng.choices([1, 1, 1, 2, 3], k=1)[0]
        days = sorted({start + d for d in range(span)} | ({start + 7} if rng.random() < 0.1 else set()))
        dates = [(TODAY + timedelta(days=d)).isoformat() for d in days]
        times = rng.choice(EVENT_TIMES)
        place = f"{rng.choice(streets(nb))}, {nb}"
        lat, lng = jitter(nb)
        created = NOW + timedelta(days=min(start, 0) - rng.randint(1, 20), minutes=-rng.randint(0, 1400))
        created = min(created, NOW - timedelta(minutes=5))
        post = Post(
            public_id=seed_id(), author_id=author.id, category=PostCategory.EVENTO, title=f"{title} — {nb}" if rng.random() < 0.5 else title,
            content=content, neighborhood=nb, location=place, latitude=lat, longitude=lng,
            media=[image(rng.choice(["concert", "party", "beach", "festival", "market"]))] if rng.random() < 0.6 else [],
            details={"event_dates": dates, "all_day": times is None, "event_time": times[0] if times else None,
                     "event_end_time": times[1] if times else None, "location": place},
            event_ends_on=date.fromisoformat(dates[-1]), created_at=created,
        )
        post.event_types = event_type_service.resolve_names(db, author, types[: rng.randint(1, len(types))])
        events.append(post)
    db.add_all(events)
    db.flush()
    return events


def make_polls(db, authors: list[User], everyone: list[User]) -> list[Post]:
    polls = []
    for _ in range(45):
        author = rng.choice(authors)
        nb = author.neighborhood
        question, options = rng.choice(POLLS)
        created = recent_time(60)
        closed = rng.random() < 0.3
        post = Post(public_id=seed_id(), author_id=author.id, category=PostCategory.ENQUETE, title=question, content=question, neighborhood=nb,
                    created_at=created, poll_multiple=rng.random() < 0.25,
                    poll_closes_at=after(created, 120) if closed else NOW + timedelta(days=rng.randint(1, 14)), media=[])
        db.add(post)
        db.flush()
        opts = [PollOption(post_id=post.id, text=t, position=i) for i, t in enumerate(options)]
        db.add_all(opts)
        db.flush()
        for voter in weighted_users(everyone, nb, rng.randint(3, 40)):
            picks = rng.sample(opts, rng.randint(1, 2)) if post.poll_multiple else [rng.choices(opts, [len(opts) - i for i in range(len(opts))])[0]]
            for o in picks:
                db.add(PollVote(post_id=post.id, option_id=o.id, user_id=voter.id, created_at=after(created)))
                o.votes_count += 1
        polls.append(post)
    db.flush()
    return polls


def engage(db, posts: list[Post], everyone: list[User], by_id: dict[int, User]) -> dict:
    """Curtidas, comentários (com respostas e menções), likes em comentário, impressões e presença em evento."""
    stats = {"likes": [], "comments": [], "mentions": []}
    likes, impressions, comment_likes, attendances = [], [], [], []
    for post in posts:
        author = by_id[post.author_id]
        nb = post.neighborhood
        popularity = rng.paretovariate(1.6)
        n_likes = min(70, int(rng.uniform(0, 6) * popularity))
        likers = weighted_users(everyone, nb, n_likes, {author.id})
        for u in likers:
            t = after(post.created_at, 96)
            likes.append(dict(post_id=post.id, user_id=u.id, created_at=t))
            stats["likes"].append((post, u, t))
        post.likes_count = len(likers)

        viewers = {u.id for u in likers} | {u.id for u in weighted_users(everyone, nb, int(n_likes * 2 + rng.randint(3, 25)), {author.id})}
        for uid in viewers:
            impressions.append(dict(post_id=post.id, user_id=uid, created_at=after(post.created_at, 48)))
        post.impressions_count = len(viewers)

        n_comments = min(25, int(rng.uniform(0, 3.5) * popularity))
        top: list[Comment] = []
        pool = COMMENTS_GENERIC + COMMENTS_BY_CATEGORY.get(post.category, []) * 2
        for _ in range(n_comments):
            c_author = weighted_users(everyone, nb, 1)[0]
            parent = rng.choice(top) if top and rng.random() < 0.3 else None
            text = rng.choice(REPLIES if parent else pool).format(p=rng.randint(50, 500))
            mentioned = None
            if parent and rng.random() < 0.5:
                mentioned = by_id[parent.author_id]
            elif rng.random() < 0.08:
                mentioned = rng.choice(everyone)
            if mentioned and mentioned.id != c_author.id:
                text = f"@{mentioned.username} {text}"
            else:
                mentioned = None
            created = after(parent.created_at if parent else post.created_at, 48)
            c = Comment(post_id=post.id, author_id=c_author.id, parent_id=parent.id if parent else None,
                        content=text, created_at=created)
            db.add(c)
            db.flush()
            if not parent:
                top.append(c)
            stats["comments"].append((post, c, c_author))
            if mentioned:
                stats["mentions"].append((post, c, c_author, mentioned))
            for u in weighted_users(everyone, nb, min(12, int(rng.expovariate(0.6))), {c_author.id}):
                comment_likes.append(dict(comment_id=c.id, user_id=u.id, created_at=after(created, 24)))
                c.likes_count += 1
        post.comments_count = n_comments

        if post.category == PostCategory.EVENTO:
            for u in weighted_users(everyone, nb, int(rng.uniform(0, 8) * popularity), {author.id}):
                status = AttendanceStatus.GOING if rng.random() < 0.45 else AttendanceStatus.INTERESTED
                attendances.append(dict(post_id=post.id, user_id=u.id, status=status, created_at=after(post.created_at)))
                if status == AttendanceStatus.GOING:
                    post.going_count += 1
                else:
                    post.interested_count += 1

    for table, rows in ((PostLike, likes), (PostImpression, impressions), (CommentLike, comment_likes),
                        (EventAttendance, attendances)):
        for i in range(0, len(rows), 5000):
            db.execute(insert(table), rows[i:i + 5000])
    db.flush()
    return stats


def make_reposts_and_quotes(db, posts: list[Post], everyone: list[User], by_id: dict[int, User]) -> None:
    seen = set()
    for post in rng.sample(posts, len(posts) // 3):
        for u in weighted_users(everyone, post.neighborhood, rng.randint(1, 4), {post.author_id}):
            if (post.id, u.id) in seen:
                continue
            seen.add((post.id, u.id))
            db.add(PostRepost(post_id=post.id, user_id=u.id, created_at=after(post.created_at)))
            post.shares_count += 1
    quotes = ["Importante! 👇", "Olha isso, pessoal", "Repassando pra quem não viu", "Exatamente o que eu falei ontem",
              "Alguém mais? 👀", "Vou nessa!", "Que demais 😍", "Fica a dica"]
    for target in rng.sample(posts, 60):
        quoter = weighted_users(everyone, target.neighborhood, 1, {target.author_id})[0]
        db.add(Post(public_id=seed_id(), author_id=quoter.id, category=PostCategory.GERAL, content=rng.choice(quotes),
                    neighborhood=quoter.neighborhood, quoted_post_id=target.id, created_at=after(target.created_at), media=[]))
        target.shares_count += 1
    db.flush()


def make_dms(db, everyone: list[User], hub: list[User], posts: list[Post]) -> None:
    pairs = set()
    existing_ids = {u.id for u in everyone if not u.email.endswith(EMAIL_DOMAIN)}

    def add_pair(a, b):  # pelo menos um lado é do seed, pro --reset conseguir apagar a conversa
        if a.id != b.id and not (a.id in existing_ids and b.id in existing_ids):
            pairs.add(tuple(sorted((a.id, b.id))))
    for h in hub:  # usuários de teste com inbox cheia
        for other in weighted_users(everyone, h.neighborhood, 28, {h.id}):
            add_pair(h, other)
    for _ in range(220):
        a = rng.choice(everyone)
        add_pair(a, weighted_users(everyone, a.neighborhood, 1, {a.id})[0])
    by_id = {u.id: u for u in everyone}
    hub_ids = {h.id for h in hub}
    for a_id, b_id in pairs:
        a, b = by_id[a_id], by_id[b_id]
        if b_id in hub_ids and a_id not in hub_ids:
            a, b = b, a
        script = rng.choice(DM_THREADS)[: rng.randint(2, 10)]
        t = recent_time(60)
        sender_first = rng.choice([a, b])
        prev = None
        unread_tail = rng.random() < 0.3
        for i, body in enumerate(script):
            sender = sender_first if i % 2 == 0 else (b if sender_first is a else a)
            receiver = b if sender is a else a
            t = after(t, 6)
            last = i == len(script) - 1
            m = Message(sender_id=sender.id, receiver_id=receiver.id, content=body, created_at=t,
                        read=not (last and unread_tail), delivered_at=t + timedelta(seconds=rng.randint(1, 300)),
                        reply_to_id=prev.id if prev and rng.random() < 0.08 else None)
            if i == 0 and rng.random() < 0.15:
                m.shared_post_id = rng.choice(posts).id
            db.add(m)
            db.flush()
            prev = m
    db.flush()


def make_groups(db, everyone: list[User], hub: list[User]) -> list[Group]:
    groups = []
    by_nb: dict[str, list[User]] = {}
    for u in everyone:
        by_nb.setdefault(u.neighborhood, []).append(u)
    for nb, residents in by_nb.items():
        if nb not in NEIGHBORHOODS or len(residents) < 4:
            continue
        specs = rng.sample(GROUPS, min(len(GROUPS), 9 if nb == "Leme" else rng.randint(1, 4)))
        for name_t, desc_t, privacy in specs:
            owner = rng.choice(residents)
            name = name_t.format(b=nb, rua=rng.choice(streets(nb)).replace("Rua ", "").replace("Av. ", ""),
                                 sobrenome=owner.name.split()[-1])
            g = Group(public_id=seed_id(), name=name, description=desc_t.format(b=nb), privacy=privacy, owner_id=owner.id, neighborhood=nb,
                      avatar_url=image("neighborhood,people")["url"] if rng.random() < 0.6 else None,
                      created_at=ago(days=rng.randint(10, 300)))
            db.add(g)
            db.flush()
            size = rng.randint(4, min(60, len(residents) + 15))
            members = [owner] + weighted_users(everyone, nb, size, {owner.id})
            for h in hub:
                if h.neighborhood == nb and h not in members and rng.random() < 0.7:
                    members.append(h)
            gm = {}
            for i, u in enumerate(members):
                role = GroupRole.OWNER if i == 0 else GroupRole.ADMIN if rng.random() < 0.08 else GroupRole.MEMBER
                gm[u.id] = GroupMember(group_id=g.id, user_id=u.id, role=role, joined_at=after(g.created_at, 24 * 60))
            db.add_all(gm.values())
            g.members_count = len(gm)
            if privacy == GroupPrivacy.REQUEST:
                for u in weighted_users(everyone, nb, rng.randint(0, 4), set(gm)):
                    db.add(GroupJoinRequest(group_id=g.id, user_id=u.id, created_at=ago(hours=rng.randint(1, 200))))
            t = recent_time(30)
            msgs = []
            for _ in range(rng.randint(5, 70)):
                t = after(t, 8)
                sender = rng.choice(members)
                m = GroupMessage(group_id=g.id, sender_id=sender.id, content=rng.choice(GROUP_CHAT), created_at=t,
                                 reply_to_id=rng.choice(msgs).id if msgs and rng.random() < 0.12 else None)
                if rng.random() < 0.05:
                    m.media = [image("neighborhood")]
                db.add(m)
                db.flush()
                msgs.append(m)
            for member in gm.values():
                behind = rng.choice([0, 0, 0, 1, 3, 8, len(msgs)])
                idx = max(-1, len(msgs) - 1 - behind)
                member.last_read_message_id = msgs[idx].id if idx >= 0 else None
                member.last_delivered_message_id = msgs[-1].id
            groups.append(g)
    db.flush()
    return groups


def make_notifications(db, stats: dict, posts: list[Post], everyone: list[User], by_id: dict[int, User]) -> None:
    rows = []
    cutoff = ago(days=21)
    for post, liker, t in stats["likes"]:
        if t > cutoff:
            rows.append(dict(user_id=post.author_id, actor_id=liker.id, type=NotificationType.LIKE_POST,
                             content="curtiu seu post", target_text=(post.title or post.content)[:300],
                             post_id=post.id, read=t < ago(days=2), created_at=t))
    for post, c, c_author in stats["comments"]:
        if c.created_at > cutoff and c_author.id != post.author_id:
            rows.append(dict(user_id=post.author_id, actor_id=c_author.id, type=NotificationType.COMMENT,
                             content="comentou no seu post", target_text=c.content[:300], post_id=post.id,
                             read=c.created_at < ago(days=2), created_at=c.created_at))
    for post, c, c_author, mentioned in stats["mentions"]:
        rows.append(dict(user_id=mentioned.id, actor_id=c_author.id, type=NotificationType.MENTION,
                         content="mencionou você", target_text=c.content[:300], post_id=post.id,
                         read=c.created_at < ago(days=2), created_at=c.created_at))
    for post in posts:
        if post.important and post.created_at > cutoff:
            for u in everyone:
                if u.neighborhood == post.neighborhood and u.id != post.author_id:
                    rows.append(dict(user_id=u.id, actor_id=post.author_id, type=NotificationType.NEIGHBORHOOD_ALERT,
                                     content="publicou um alerta importante no seu bairro",
                                     target_text=(post.title or post.content)[:300], post_id=post.id,
                                     read=post.created_at < ago(days=2), created_at=post.created_at))
    for i in range(0, len(rows), 5000):
        db.execute(insert(Notification), rows[i:i + 5000])


def make_misc(db, everyone: list[User], new_users: list[User], posts: list[Post], hub: list[User]) -> None:
    # Bloqueios
    for _ in range(25):
        a, b = rng.sample(new_users, 2)
        if not db.query(UserBlock).filter_by(blocker_id=a.id, blocked_id=b.id).first():
            db.add(UserBlock(blocker_id=a.id, blocked_id=b.id, created_at=ago(days=rng.randint(1, 60))))
            db.flush()
    # Mutes de DM/grupo dos usuários de teste
    for h in hub:
        partners = {m.receiver_id if m.sender_id == h.id else m.sender_id
                    for m in db.query(Message).filter(or_(Message.sender_id == h.id, Message.receiver_id == h.id)).limit(200)}
        for pid in rng.sample(sorted(partners), min(3, len(partners))):
            if not db.query(ConversationMute).filter_by(user_id=h.id, kind=MuteKind.DM, target_id=pid).first():
                db.add(ConversationMute(user_id=h.id, kind=MuteKind.DM, target_id=pid,
                                        muted_until=rng.choice([None, NOW + timedelta(hours=8), NOW + timedelta(days=7)])))
        gids = [gm.group_id for gm in db.query(GroupMember).filter_by(user_id=h.id).limit(20)]
        for gid in rng.sample(gids, min(2, len(gids))):
            if not db.query(ConversationMute).filter_by(user_id=h.id, kind=MuteKind.GROUP, target_id=gid).first():
                db.add(ConversationMute(user_id=h.id, kind=MuteKind.GROUP, target_id=gid, muted_until=None))
    # Avaliações do app
    for u in rng.sample(new_users, 110):
        rating = rng.choices([5, 4.5, 4, 3.5, 3, 2, 1], [35, 15, 22, 8, 10, 5, 5])[0]
        db.add(Review(user_id=u.id, rating=rating, comment=rng.choice(REVIEW_COMMENTS), created_at=ago(days=rng.randint(0, 120))))
    # Denúncias
    comments = db.query(Comment).filter(Comment.post_id.in_([p.id for p in posts[:400]])).limit(300).all()
    for _ in range(60):
        reporter = rng.choice(everyone)
        kind = rng.choices([ReportTargetType.POST, ReportTargetType.COMMENT, ReportTargetType.USER], [5, 3, 2])[0]
        r = Report(reporter_id=reporter.id, target_type=kind, comment=rng.choice(["", "Conteúdo ofensivo", "Isso é spam", "Não é do bairro", "Perfil falso, foto da internet"]),
                   status=rng.choices([ReportStatus.PENDING, ReportStatus.REVIEWED, ReportStatus.DISMISSED], [6, 2, 2])[0],
                   created_at=ago(hours=rng.randint(1, 900)))
        if kind == ReportTargetType.POST:
            r.post_id = rng.choice(posts).id
            r.reason = rng.choice([ReportReason.OFFENSIVE, ReportReason.WRONG_CATEGORY, ReportReason.SPAM, ReportReason.HARMFUL])
        elif kind == ReportTargetType.COMMENT and comments:
            r.comment_id = rng.choice(comments).id
            r.reason = rng.choice([ReportReason.OFFENSIVE, ReportReason.SPAM, ReportReason.HARMFUL])
        else:
            r.target_type = ReportTargetType.USER
            r.reported_user_id = rng.choice(new_users).id
            r.reason = rng.choice([ReportReason.FAKE_ACCOUNT, ReportReason.NOT_NEIGHBOR, ReportReason.HARMFUL_PERSON])
        db.add(r)
    # Chamados de suporte
    for u in rng.sample(new_users, 40):
        subject, message = rng.choice(TICKETS)
        created = ago(hours=rng.randint(1, 1500))
        answered = rng.random() < 0.5
        db.add(SupportTicket(user_id=u.id, subject=subject, message=message, created_at=created,
                             status=SupportTicketStatus.ANSWERED if answered else SupportTicketStatus.PENDING,
                             response=rng.choice(TICKET_ANSWERS) if answered else None,
                             responded_at=after(created, 48) if answered else None))
    # Analytics de uso (aba Analytics do moderator)
    rows = []
    screens, sw = [s for s, _ in SCREENS], [w for _, w in SCREENS]
    for u in rng.sample(everyone, min(len(everyone), 200)):
        for day in range(30):
            if rng.random() > (0.6 if u in hub else 0.3):
                continue
            sid = f"{SEED_PREFIX}-{uuid.uuid4().hex[:31]}"
            t = NOW - timedelta(days=day, hours=rng.randint(0, 23), minutes=rng.randint(0, 59))
            platform = rng.choice(["web", "ios", "android", "android"])
            n_screens = rng.randint(2, 14)
            for i in range(n_screens):
                dur = int(rng.lognormvariate(10, 1))
                rows.append(dict(user_id=u.id, session_id=sid, event_type=AnalyticsEventType.SCREEN_VIEW,
                                 screen=rng.choices(screens, sw)[0], duration_ms=dur, is_exit=i == n_screens - 1,
                                 platform=platform, created_at=t))
                t += timedelta(milliseconds=dur)
                if rng.random() < 0.4:
                    rows.append(dict(user_id=u.id, session_id=sid, event_type=AnalyticsEventType.CLICK,
                                     label=rng.choice(CLICKS), platform=platform, created_at=t, is_exit=False))
                if rng.random() < 0.08:
                    rows.append(dict(user_id=u.id, session_id=sid, event_type=AnalyticsEventType.SEARCH,
                                     query=rng.choice(SEARCHES), screen="(tabs)/search", platform=platform,
                                     created_at=t, is_exit=False))
    for i in range(0, len(rows), 5000):
        db.execute(insert(AnalyticsEvent), rows[i:i + 5000])


def reset(db, email_domain: str = EMAIL_DOMAIN, prefix: str = SEED_PREFIX) -> None:
    """Apaga tudo que pertence aos usuários deste seed (e o que referencia esses dados).
    `email_domain`/`prefix` deixam o seed de empresas (`seed_businesses`) reaproveitar."""
    ids = [i for (i,) in db.execute(select(User.id).where(User.email.like(f"%@{email_domain}")))]
    if not ids:
        print("Nada a apagar.")
        return
    post_ids = [i for (i,) in db.execute(select(Post.id).where(or_(
        Post.author_id.in_(ids), Post.public_id.like(f"{prefix}%"))))]
    group_ids = [i for (i,) in db.execute(select(Group.id).where(or_(
        Group.owner_id.in_(ids), Group.public_id.like(f"{prefix}%"))))]
    comment_ids = [i for (i,) in db.execute(select(Comment.id).where(or_(
        Comment.author_id.in_(ids), Comment.post_id.in_(post_ids))))]
    # Respostas de outras pessoas (ex.: francisco) a um comentário que vai sair.
    frontier = comment_ids
    while frontier:
        frontier = [i for (i,) in db.execute(select(Comment.id).where(
            Comment.parent_id.in_(frontier), Comment.id.notin_(comment_ids)))]
        comment_ids += frontier
    stmts = [
        delete(AnalyticsEvent).where(or_(AnalyticsEvent.user_id.in_(ids), AnalyticsEvent.session_id.like(f"{prefix}-%"))),
        delete(Notification).where(or_(Notification.user_id.in_(ids), Notification.actor_id.in_(ids),
                                       Notification.extra_actor_id.in_(ids), Notification.post_id.in_(post_ids))),
        delete(Report).where(or_(Report.reporter_id.in_(ids), Report.reported_user_id.in_(ids),
                                 Report.post_id.in_(post_ids), Report.comment_id.in_(comment_ids))),
        delete(SupportTicket).where(SupportTicket.user_id.in_(ids)),
        delete(Review).where(Review.user_id.in_(ids)),
        delete(UserBlock).where(or_(UserBlock.blocker_id.in_(ids), UserBlock.blocked_id.in_(ids))),
        delete(ConversationMute).where(or_(ConversationMute.user_id.in_(ids),
                                           (ConversationMute.kind == MuteKind.DM) & ConversationMute.target_id.in_(ids),
                                           (ConversationMute.kind == MuteKind.GROUP) & ConversationMute.target_id.in_(group_ids))),
        delete(Message).where(or_(Message.sender_id.in_(ids), Message.receiver_id.in_(ids),
                                  Message.shared_post_id.in_(post_ids), Message.shared_comment_id.in_(comment_ids))),
        delete(GroupMessage).where(or_(GroupMessage.sender_id.in_(ids), GroupMessage.group_id.in_(group_ids))),
        delete(GroupJoinRequest).where(or_(GroupJoinRequest.user_id.in_(ids), GroupJoinRequest.group_id.in_(group_ids))),
        delete(GroupMember).where(or_(GroupMember.user_id.in_(ids), GroupMember.group_id.in_(group_ids))),
        delete(Group).where(Group.id.in_(group_ids)),
        delete(PollVote).where(or_(PollVote.user_id.in_(ids), PollVote.post_id.in_(post_ids))),
        delete(PollOption).where(PollOption.post_id.in_(post_ids)),
        delete(EventAttendance).where(or_(EventAttendance.user_id.in_(ids), EventAttendance.post_id.in_(post_ids))),
        delete(PostImpression).where(or_(PostImpression.user_id.in_(ids), PostImpression.post_id.in_(post_ids))),
        delete(PostRepost).where(or_(PostRepost.user_id.in_(ids), PostRepost.post_id.in_(post_ids))),
        delete(PostLike).where(or_(PostLike.user_id.in_(ids), PostLike.post_id.in_(post_ids))),
        delete(CommentLike).where(or_(CommentLike.user_id.in_(ids), CommentLike.comment_id.in_(comment_ids))),
        delete(PostEventType).where(PostEventType.post_id.in_(post_ids)),
        delete(AdLike).where(AdLike.user_id.in_(ids)),
        delete(AdComment).where(AdComment.user_id.in_(ids)),
        delete(AdRepost).where(AdRepost.user_id.in_(ids)),
    ]
    for s in stmts:
        db.execute(s)
    # Posts de quem não é do seed que citam posts do seed (ex.: francisco citando), e comentários.
    db.query(Post).filter(Post.quoted_post_id.in_(post_ids)).update({Post.quoted_post_id: None}, synchronize_session=False)
    db.query(Post).filter(Post.quoted_comment_id.in_(comment_ids)).update({Post.quoted_comment_id: None}, synchronize_session=False)
    # FK de comments.parent_id/posts.quoted_* é checada no fim de cada statement:
    # apagar o lote inteiro de uma vez resolve pai/filho sem ordenar.
    db.execute(delete(Comment).where(Comment.id.in_(comment_ids)))
    db.execute(delete(Post).where(Post.id.in_(post_ids)))
    db.query(AdCreative).filter(AdCreative.linked_user_id.in_(ids)).update(
        {AdCreative.linked_user_id: None}, synchronize_session=False)
    _clear_user_references(db, ids)
    db.execute(delete(User).where(User.id.in_(ids)))
    recount(db, db.query(User).all())
    db.commit()
    print(f"🗑  Apagados {len(ids)} usuários, {len(post_ids)} posts e {len(group_ids)} grupos do seed.")


def _clear_user_references(db, ids: list[int]) -> None:
    """Qualquer outra FK pra users (sessões de quem logou com a conta, push
    tokens, logs...): apaga a linha se a coluna é obrigatória, anula se é opcional."""
    rows = db.execute(text("""
        SELECT cl.relname, att.attname, att.attnotnull
        FROM pg_constraint con
        JOIN pg_class cl ON cl.oid = con.conrelid
        JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
        WHERE con.contype = 'f' AND con.confrelid = 'users'::regclass AND cl.relname <> 'users'
    """)).all()
    for table, column, not_null in rows:
        if not_null:
            db.execute(text(f'DELETE FROM "{table}" WHERE "{column}" = ANY(:ids)'), {"ids": ids})
        else:
            db.execute(text(f'UPDATE "{table}" SET "{column}" = NULL WHERE "{column}" = ANY(:ids)'), {"ids": ids})


def recount(db, users: list[User]) -> None:
    for u in users:
        u.posts_count = db.query(Post).filter(Post.author_id == u.id, Post.moderation_deleted_at.is_(None)).count()
        u.comments_count = db.query(Comment).filter(Comment.author_id == u.id, Comment.moderation_deleted_at.is_(None)).count()


def run() -> None:
    db = SessionLocal()
    try:
        if "--reset" in sys.argv:
            reset(db)
        if db.query(User).filter(User.email.like(f"%@{EMAIL_DOMAIN}")).first():
            print("Seed em massa já aplicado (use --reset para recriar).")
            return
        existing = db.query(User).filter(User.staff_role.is_(None)).all()
        if not existing:
            print("Rode `python -m app.seed` antes (o seed em massa gira em torno dos usuários de teste).")
            return
        hub = [u for u in existing if u.email in ("francisco@daqui.com", "ana@daqui.com", "lotiungames@gmail.com")]

        print("👥 usuários...")
        new_users = make_users(db)
        everyone = existing + new_users
        by_id = {u.id: u for u in everyone}
        authors = [u for u in everyone if u.neighborhood in NEIGHBORHOODS]

        print("📝 posts...")
        posts = make_posts(db, authors, everyone)
        print("📅 eventos...")
        events = make_events(db, authors)
        print("📊 enquetes...")
        polls = make_polls(db, authors, everyone)
        all_posts = posts + events + polls
        print("❤️  curtidas, comentários, impressões, presença...")
        stats = engage(db, all_posts, everyone, by_id)
        print("🔁 reposts e citações...")
        make_reposts_and_quotes(db, posts + events, everyone, by_id)
        print("💬 mensagens diretas...")
        make_dms(db, everyone, hub, all_posts)
        print("👨‍👩‍👧 grupos...")
        groups = make_groups(db, everyone, hub)
        print("🔔 notificações...")
        make_notifications(db, stats, all_posts, everyone, by_id)
        print("🧩 bloqueios, mutes, avaliações, denúncias, chamados, analytics...")
        make_misc(db, everyone, new_users, all_posts, hub)
        recount(db, everyone)
        db.commit()

        print(f"✅ {len(new_users)} usuários, {len(posts)} posts, {len(events)} eventos, {len(polls)} enquetes, "
              f"{len(stats['comments'])} comentários, {len(stats['likes'])} curtidas, {len(groups)} grupos.")
        print(f"   Login de qualquer um: <username>@{EMAIL_DOMAIN} / {PASSWORD}")
    finally:
        db.close()


if __name__ == "__main__":
    run()
