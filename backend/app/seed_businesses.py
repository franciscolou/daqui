"""
Contas empresariais fictícias (padarias, pet shops, bares, academias...) com
posts de várias categorias, campanhas de anúncio vinculadas à própria conta
e o histórico que elas geram (impressões, cliques, curtidas e comentários no
anúncio), além de vizinhos conversando com as empresas por DM.

Execute: python -m app.seed_businesses          (idempotente — pula se já rodou)
         python -m app.seed_businesses --reset  (apaga só o que ESTE seed criou e recria)

Requer moradores no banco (`python -m app.seed` e, de preferência,
`python -m app.seed_bulk`) — são eles que curtem, comentam e veem os anúncios.

Cenários cobertos:
- empresa com bairro de atuação (a maioria) e sem (feed "perto de mim"; os
  posts vão pro bairro do local marcado, os anúncios pra cidade toda);
- campanha ativa de cada formato no Leme (o francisco vê post, pin no mapa,
  linha em Mensagens, Novidades e poster da Busca);
- renovação (campanha expirada → ativa, mesma família no painel do anunciante),
  pausada, aguardando pagamento e aguardando conteúdo;
- campanha expirada com `linked_user_id` "assenta" como post no perfil da empresa.

Contas: `<username>@negocios.seed.daqui.com` / `senha123` (anunciante = mesmo
e-mail, então "Meus anúncios" aparece ao logar como a empresa).
"""
import random
import secrets
import sys
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import delete, insert, select

from app import seed_bulk as bulk
from app.core.br_documents import AdvertiserType
from app.core.security import hash_password
from app.database import SessionLocal
from app.models.ad import (
    AdCampaign,
    AdCampaignStatus,
    AdComment,
    AdCreative,
    AdEvent,
    AdEventType,
    AdFormat,
    AdLike,
    AdObjective,
    AdRepost,
    GeoScope,
    ObjectiveAction,
    PaymentProvider,
    default_schedule,
    default_targeting,
)
from app.models.message import Message
from app.models.post import PollOption, PollVote, Post, PostCategory
from app.models.report import Report
from app.models.user import AccountType, User, UserBadge
from app.services import ad_pricing
from app.services import event_type as event_type_service

EMAIL_DOMAIN = "negocios.seed.daqui.com"
POST_PREFIX = "biz"
rng = random.Random(4242)
NOW = datetime.now(timezone.utc)
TODAY = date.today()

# ── Tipos de negócio ─────────────────────────────────────────────────────────
# posts: (categoria, título, texto[, preço]); placeholders {nome} {rua} {bairro}
KINDS = {
    "padaria": dict(
        img="bakery,bread",
        posts=[
            (PostCategory.GERAL, "Pão de fermentação natural saindo agora!", "Fornada das 16h acabou de sair 🥖 Corre que acaba rápido. {nome}, {rua}."),
            (PostCategory.AVISO, "Horário especial no feriado", "No feriado abrimos das 7h às 13h. Encomendas de bolo até a véspera!"),
            (PostCategory.VENDA, "Bolo de cenoura com cobertura", "Bolo inteiro (1,2kg) por encomenda, retirada na loja.", 45),
            (PostCategory.VENDA, "Cesta de café da manhã", "Cesta com pães, frios, frutas, suco e bolo. Entregamos no {bairro}.", 129),
            (PostCategory.AJUDA, "Estamos contratando: atendente", "Vaga de atendente de balcão, turno da manhã. Preferência para quem mora no {bairro}. Mande mensagem!"),
            (PostCategory.PERDIDOS, "Esqueceram um guarda-chuva aqui", "Ficou um guarda-chuva azul no balcão ontem à tarde. Está guardado com a gente."),
        ],
        events=[("Oficina de pão caseiro", "Aprenda a fazer pão de fermentação natural com nosso padeiro. Vagas limitadas!", ["Oficina", "Gastronomia"])],
        polls=[("Qual sabor de bolo do mês vocês querem?", ["Cenoura", "Milho", "Laranja", "Chocolate"])],
        ads=[("Pão quentinho o dia todo", "Fornadas a cada 2 horas, café coado e pão na chapa. Passa aqui!", "Ver cardápio", AdObjective.MAP_OPENS)],
        questions=["Vocês fazem bolo de aniversário por encomenda?", "Que horas sai a fornada da tarde?", "Entregam aqui na minha rua?"],
        answers=["Fazemos sim! Precisa encomendar com 2 dias de antecedência.", "Sai às 16h todo dia 🥖", "Entregamos sim, pedido mínimo de R$ 30."],
    ),
    "cafe": dict(
        img="coffee,cafe",
        posts=[
            (PostCategory.GERAL, "Novo grão do mês: Mantiqueira", "Chegou o café da Serra da Mantiqueira, notas de chocolate e caramelo ☕ Venha provar!"),
            (PostCategory.AVISO, "Wi-fi e tomadas liberados", "Lembrando que o {nome} tem wi-fi rápido e tomadas em todas as mesas. Ótimo pra trabalhar."),
            (PostCategory.VENDA, "Café especial moído 250g", "Pacote de 250g do nosso blend da casa, moído na hora.", 42),
            (PostCategory.GERAL, "Cappuccino em dobro às quartas", "Toda quarta, cappuccino pequeno pelo preço do grande. Até as 11h!"),
            (PostCategory.ENQUETE, None, None),
        ],
        events=[("Degustação de cafés especiais", "Prove 5 cafés de origens diferentes com nosso barista. Gratuito!", ["Gastronomia", "Degustação"]),
                ("Sarau no café", "Microfone aberto para poesia e música acústica.", ["Cultura", "Música ao vivo"])],
        polls=[("Que lançamento vocês querem no cardápio?", ["Cold brew", "Matcha latte", "Pão de queijo recheado", "Bolo vegano"])],
        ads=[("Seu café da manhã no {bairro}", "Cafés especiais, bolos caseiros e um cantinho tranquilo pra trabalhar.", "Ver no mapa", AdObjective.MAP_OPENS)],
        questions=["Vocês têm leite vegetal?", "Dá pra reservar mesa pra 6 pessoas?", "Abrem domingo?"],
        answers=["Temos aveia, amêndoas e coco!", "Dá sim, me fala o dia e horário.", "Domingo abrimos das 8h às 14h ☕"],
    ),
    "pet": dict(
        img="dog,petshop",
        posts=[
            (PostCategory.PETS, "Banho e tosa com 20% OFF", "Essa semana banho e tosa com desconto pra qualquer porte. Agende pelo WhatsApp 🐾"),
            (PostCategory.PETS, "Feira de adoção no sábado", "Em parceria com a ONG do bairro: cães e gatos vacinados e castrados esperando um lar."),
            (PostCategory.VENDA, "Ração premium 15kg", "Ração premium para cães adultos, várias marcas. Entrega grátis no {bairro}.", 239),
            (PostCategory.VENDA, "Caminha para gatos", "Caminha iglu macia, várias cores.", 89),
            (PostCategory.AVISO, "Vacinação antirrábica gratuita", "A prefeitura vai vacinar cães e gatos aqui na porta da loja no sábado de manhã."),
            (PostCategory.PERDIDOS, "Cachorro encontrado perto da loja", "Apareceu um cachorrinho caramelo sem coleira aqui na {rua}. Está seguro com a gente. Reconhece?"),
        ],
        events=[("Encontro de cãopanheiros", "Passeio coletivo com os pets pela orla, com hidratação por nossa conta.", ["Pets", "Comunidade"])],
        polls=[("Que serviço vocês querem que a gente ofereça?", ["Hotelzinho", "Adestramento", "Táxi dog", "Creche"])],
        ads=[("Seu pet merece o melhor", "Banho e tosa, rações, acessórios e veterinário. Agende sem sair de casa!", "Chamar no WhatsApp", AdObjective.WHATSAPP_OPENS)],
        questions=["Vocês buscam o cachorro em casa?", "Quanto custa a tosa de um shih-tzu?", "Tem horário sábado?"],
        answers=["Buscamos sim, com o táxi dog!", "Tosa higiênica R$ 70, completa R$ 95.", "Sábado das 8h às 16h 🐶"],
    ),
    "fitness": dict(
        img="gym,yoga",
        posts=[
            (PostCategory.GERAL, "Aula experimental grátis", "Venha conhecer o {nome}! Primeira aula por nossa conta, é só agendar."),
            (PostCategory.AVISO, "Novo horário das 6h", "A partir de segunda temos turma às 6h. Pra quem gosta de começar o dia se mexendo 💪"),
            (PostCategory.VENDA, "Plano trimestral com desconto", "Plano de 3 meses com matrícula grátis em dezembro.", 297),
            (PostCategory.AJUDA, "Procuramos instrutor(a)", "Vaga para instrutor(a) com CREF, turno da noite. Mande seu currículo por mensagem."),
            (PostCategory.ENQUETE, None, None),
        ],
        events=[("Aulão gratuito na praia", "Treino funcional aberto ao público, todos os níveis.", ["Esporte", "Praia", "Bem-estar"]),
                ("Yoga ao nascer do sol", "Prática de 1h na areia, traga sua canga.", ["Bem-estar", "Esporte"])],
        polls=[("Que modalidade nova vocês querem?", ["Pilates", "Boxe", "Dança", "Spinning"])],
        ads=[("Comece hoje, a primeira aula é grátis", "Musculação, funcional e yoga com professores que moram no bairro.", "Agendar aula", AdObjective.WHATSAPP_OPENS)],
        questions=["Quanto é a mensalidade?", "Tem estacionamento?", "Posso fazer só yoga?"],
        answers=["A partir de R$ 119, temos planos trimestrais com desconto.", "Temos convênio com o estacionamento ao lado.", "Pode sim, tem plano só de yoga!"],
    ),
    "restaurante": dict(
        img="restaurant,food",
        posts=[
            (PostCategory.GERAL, "Prato do dia: feijoada completa", "Hoje tem feijoada completa com couve, farofa e laranja. Serve bem duas pessoas!"),
            (PostCategory.AVISO, "Agora com delivery próprio", "O {nome} agora entrega no {bairro} e arredores, sem taxa nas primeiras semanas."),
            (PostCategory.VENDA, "Combo família", "Pizza grande + refrigerante 2L + sobremesa.", 89),
            (PostCategory.GERAL, "Happy hour em dobro", "De segunda a quinta, das 17h às 20h, chope em dobro 🍻"),
            (PostCategory.AJUDA, "Vaga de garçom/garçonete", "Estamos contratando para o turno da noite. Experiência é diferencial."),
            (PostCategory.ENQUETE, None, None),
        ],
        events=[("Noite da pizza com música ao vivo", "Rodízio especial com voz e violão a partir das 20h.", ["Gastronomia", "Música ao vivo"])],
        polls=[("Qual prato volta pro cardápio?", ["Moqueca", "Risoto de cogumelos", "Picanha na chapa", "Lasanha"])],
        ads=[("Fome? A gente entrega no {bairro}", "Peça pelo WhatsApp e ganhe a sobremesa na primeira compra.", "Pedir agora", AdObjective.WHATSAPP_OPENS)],
        questions=["Vocês têm opção vegetariana?", "Aceitam reserva pra sexta?", "Qual o tempo de entrega?"],
        answers=["Temos vários pratos vegetarianos e veganos!", "Aceitamos sim, pra quantas pessoas?", "Em média 35 minutos."],
    ),
    "farmacia": dict(
        img="pharmacy",
        posts=[
            (PostCategory.AVISO, "Aplicação de vacina da gripe", "Já estamos aplicando a vacina da gripe. Sem agendamento, das 9h às 18h."),
            (PostCategory.SEGURANCA, "Golpe usando o nome da farmácia", "Estão ligando em nome do {nome} pedindo dados de cartão. Nós NUNCA pedimos isso por telefone!"),
            (PostCategory.VENDA, "Protetor solar FPS 50", "Leve 2 e pague 1,5 no protetor solar facial e corporal.", 59),
            (PostCategory.GERAL, "Medição de pressão gratuita", "Toda terça e quinta, medição de pressão e glicemia gratuitas aqui na loja."),
        ],
        events=[("Dia da saúde", "Medição de pressão, glicemia e orientação nutricional gratuitas.", ["Saúde", "Comunidade"])],
        polls=[],
        ads=[("Entregamos em até 30 minutos", "Medicamentos, higiene e beleza com entrega rápida no {bairro}.", "Chamar no WhatsApp", AdObjective.WHATSAPP_OPENS)],
        questions=["Vocês têm esse remédio em estoque?", "Entregam de madrugada?"],
        answers=["Me manda a foto da receita que eu confiro!", "Somos 24h, entregamos sim."],
    ),
    "loja": dict(
        img="shop,store",
        posts=[
            (PostCategory.VENDA, "Coleção nova chegou", "Peças novas da coleção de verão. Vem experimentar!", 149),
            (PostCategory.VENDA, "Queima de estoque", "Até 50% de desconto em peças selecionadas, só essa semana.", 79),
            (PostCategory.AVISO, "Estamos de endereço novo", "Mudamos para a {rua}, mesmo bairro, loja maior e mais confortável."),
            (PostCategory.GERAL, "Cliente da semana", "Obrigada a todos os vizinhos que passaram aqui esse mês 💛 Vocês fazem o {nome} existir."),
            (PostCategory.PERDIDOS, "Encontramos uma carteira", "Uma cliente esqueceu a carteira no provador. Guardamos aqui, venha buscar com documento."),
        ],
        events=[("Bazar de fim de ano", "Descontos, sorteios e um café pra quem passar.", ["Feira", "Brechó"])],
        polls=[("Que horário vocês preferem que a loja abra no sábado?", ["8h", "9h", "10h"])],
        ads=[("Novidades toda semana no {bairro}", "Passa aqui, conhece a loja e ganha 10% na primeira compra.", "Ver no Instagram", AdObjective.INSTAGRAM_OPENS)],
        questions=["Vocês fazem troca?", "Tem o tamanho M?", "Aceitam PIX?"],
        answers=["Fazemos em até 30 dias com etiqueta.", "Tem sim, separo pra você?", "Aceitamos PIX e cartão!"],
    ),
    "livraria": dict(
        img="bookstore,books",
        posts=[
            (PostCategory.GERAL, "Indicação da semana", "Nossa livreira indica: 'Torto Arado', de Itamar Vieira Junior. Imperdível 📚"),
            (PostCategory.VENDA, "Livros usados a partir de R$ 10", "Estante de sebo renovada, clássicos e infantis.", 10),
            (PostCategory.AVISO, "Clube do livro com vagas", "O clube do livro do {nome} tem vagas para o próximo ciclo. Encontros quinzenais."),
            (PostCategory.ENQUETE, None, None),
        ],
        events=[("Lançamento com sessão de autógrafos", "Bate-papo com autora do bairro e sessão de autógrafos.", ["Cultura", "Literatura"]),
                ("Contação de histórias infantil", "Para crianças de 3 a 8 anos, aos sábados.", ["Família", "Cultura"])],
        polls=[("Qual livro o clube lê no próximo mês?", ["Dom Casmurro", "Ensaio sobre a cegueira", "A hora da estrela", "Cem anos de solidão"])],
        ads=[("Uma livraria de bairro, do jeito que você gosta", "Novos e usados, café e clube do livro. Passe pra conhecer.", "Ver no mapa", AdObjective.MAP_OPENS)],
        questions=["Vocês encomendam livros?", "Compram livros usados?"],
        answers=["Encomendamos sim, chega em uns 5 dias.", "Compramos! Traz pra gente avaliar."],
    ),
    "bar": dict(
        img="bar,beer",
        posts=[
            (PostCategory.GERAL, "Chope gelado e petisco novo", "Chegou o bolinho de feijoada 😋 Acompanha muito bem o chope da casa."),
            (PostCategory.AVISO, "Jogo do Brasil no telão", "Vamos transmitir o jogo no telão com som. Reserve sua mesa!"),
            (PostCategory.VENDA, "Balde com 6 long necks", "Balde promocional de quinta a domingo.", 54),
            (PostCategory.ENQUETE, None, None),
        ],
        events=[("Samba de raiz no bar", "Roda de samba toda sexta a partir das 20h. Couvert R$ 15.", ["Música ao vivo", "Shows"]),
                ("Quiz de quinta", "Quiz em equipes com prêmios. Junte os amigos!", ["Jogos", "Comunidade"])],
        polls=[("Qual banda vocês querem no próximo sábado?", ["Samba", "Rock", "MPB", "Forró"])],
        ads=[("Happy hour todo dia no {bairro}", "Chope em dobro das 17h às 20h e música ao vivo no fim de semana.", "Ver no Instagram", AdObjective.INSTAGRAM_OPENS)],
        questions=["Tem música ao vivo hoje?", "Aceitam reserva pra aniversário?"],
        answers=["Hoje tem samba a partir das 20h!", "Aceitamos, reservamos a área do fundo pra você."],
    ),
    "beleza": dict(
        img="salon,beauty",
        posts=[
            (PostCategory.GERAL, "Antes e depois", "Transformação de hoje aqui no {nome} ✨ Agende o seu horário!"),
            (PostCategory.VENDA, "Pacote noiva", "Cabelo, maquiagem e manicure para o grande dia.", 650),
            (PostCategory.AVISO, "Agenda de dezembro aberta", "Dezembro lota rápido! Já estamos agendando para as festas de fim de ano."),
            (PostCategory.AJUDA, "Procuramos manicure", "Vaga para manicure com experiência, comissão atrativa."),
        ],
        events=[("Dia da beleza solidária", "Cortes a preço simbólico com renda doada à creche do bairro.", ["Solidariedade", "Comunidade"])],
        polls=[],
        ads=[("Seu horário no {bairro} em 1 clique", "Corte, cor, manicure e maquiagem com profissionais premiados.", "Agendar", AdObjective.WHATSAPP_OPENS)],
        questions=["Tem horário sábado de manhã?", "Quanto fica luzes em cabelo médio?"],
        answers=["Tenho às 10h, posso marcar?", "A partir de R$ 280, depende da avaliação."],
    ),
    "educacao": dict(
        img="classroom,school",
        posts=[
            (PostCategory.AVISO, "Matrículas abertas para 2027", "Turmas de inglês e espanhol para crianças, adolescentes e adultos. Vagas limitadas!"),
            (PostCategory.GERAL, "Aula aberta de conversação", "Toda sexta, conversação gratuita em inglês para a comunidade."),
            (PostCategory.VENDA, "Curso intensivo de férias", "Inglês intensivo em janeiro, 4 semanas.", 690),
            (PostCategory.ENQUETE, None, None),
        ],
        events=[("Noite internacional", "Comidas típicas, música e conversação em vários idiomas.", ["Cultura", "Gastronomia"])],
        polls=[("Que idioma novo vocês querem que a gente abra?", ["Francês", "Italiano", "Alemão", "Japonês"])],
        ads=[("Fale inglês com confiança", "Turmas pequenas, professores nativos e aula experimental grátis.", "Saiba mais", AdObjective.WEBSITE_OPENS)],
        questions=["Tem turma de inglês pra criança de 7 anos?", "A aula experimental é grátis mesmo?"],
        answers=["Temos turma kids aos sábados!", "É sim, só agendar 😊"],
    ),
    "mercado": dict(
        img="market,vegetables",
        posts=[
            (PostCategory.VENDA, "Cesta orgânica semanal", "Frutas, legumes e verduras orgânicos direto do produtor. Assinatura semanal.", 99),
            (PostCategory.GERAL, "Chegou manga palmer", "Manga palmer docinha a R$ 6,99 o quilo 🥭"),
            (PostCategory.AVISO, "Horário estendido no fim do ano", "Em dezembro ficamos abertos até as 22h todos os dias."),
            (PostCategory.VENDA, "Kit churrasco", "Picanha, linguiça, pão de alho e carvão.", 159),
            (PostCategory.ENQUETE, None, None),
        ],
        events=[("Feira de produtores locais", "Produtores da região vendendo direto ao consumidor na nossa calçada.", ["Feira", "Gastronomia"])],
        polls=[("Que produto vocês sentem falta no mercado?", ["Pães artesanais", "Queijos mineiros", "Produtos sem glúten", "Vinhos"])],
        ads=[("Feira fresquinha sem sair de casa", "Peça até 14h e receba no mesmo dia. Frete grátis acima de R$ 120.", "Pedir agora", AdObjective.WEBSITE_OPENS)],
        questions=["Vocês entregam no sábado?", "Tem produto sem lactose?"],
        answers=["Entregamos de segunda a sábado!", "Temos uma gôndola inteira sem lactose."],
    ),
    "servico": dict(
        img="workshop,tools",
        posts=[
            (PostCategory.GERAL, "Revisão completa com desconto", "Leve sua bike (ou peça) pra revisão essa semana e ganhe 15% de desconto."),
            (PostCategory.AVISO, "Atendimento a domicílio", "Agora o {nome} atende em casa no {bairro} e arredores. Chame no WhatsApp."),
            (PostCategory.VENDA, "Pacote mensal", "Pacote mensal com 4 atendimentos.", 180),
            (PostCategory.PERDIDOS, "Item esquecido na loja", "Um cliente deixou um capacete preto aqui. Está guardado com a gente."),
        ],
        events=[("Oficina gratuita de manutenção", "Aprenda o básico de manutenção em 1h. Traga suas dúvidas!", ["Oficina", "Comunidade"])],
        polls=[("Melhor horário para atendimento extra?", ["Sábado de manhã", "Domingo de manhã", "Dias úteis à noite"])],
        ads=[("Resolvido hoje, no {bairro}", "Orçamento sem compromisso e atendimento rápido.", "Pedir orçamento", AdObjective.WHATSAPP_OPENS)],
        questions=["Quanto custa o orçamento?", "Vocês atendem hoje ainda?"],
        answers=["O orçamento é gratuito!", "Atendemos até as 19h, consigo encaixar você."],
    ),
    "imobiliaria": dict(
        img="apartment,building",
        posts=[
            (PostCategory.VENDA, "Apartamento 2 quartos com vista", "2 quartos, varanda, vaga, 75m². Agende uma visita!", 980000),
            (PostCategory.VENDA, "Studio mobiliado perto do metrô", "Studio de 32m², mobiliado, pronto pra morar.", 420000),
            (PostCategory.GERAL, "Dicas para alugar sem dor de cabeça", "Separe comprovante de renda, verifique o condomínio e leia o contrato com calma. Dúvidas? Fale com a gente."),
            (PostCategory.AVISO, "Plantão de vendas no fim de semana", "Nosso time estará de plantão sábado e domingo para visitas."),
        ],
        events=[("Feirão de imóveis", "Condições especiais de financiamento e avaliação gratuita do seu imóvel.", ["Negócios", "Comunidade"])],
        polls=[],
        ads=[("Encontre seu lar no bairro que você ama", "Compra, venda e aluguel com quem conhece cada rua da cidade.", "Ver imóveis", AdObjective.WEBSITE_OPENS)],
        questions=["Esse apartamento aceita pet?", "Vocês fazem avaliação de imóvel?"],
        answers=["Aceita sim, o condomínio é pet friendly!", "Fazemos, sem custo. Qual o endereço?"],
    ),
}

# (nome, username, tipo, bairro de atuação ou None, cidade/UF quando sem bairro, bio)
BUSINESSES = [
    ("Padaria Aurora do Leme", "padariaaurora", "padaria", "Leme", None, "Pão artesanal desde 1987 na Gustavo Sampaio."),
    ("Café Brisa", "cafebrisa", "cafe", "Leme", None, "Café especial e bolo caseiro de frente pro mar ☕"),
    ("Pet Shop Patinhas", "petshoppatinhas", "pet", "Leme", None, "Banho, tosa, rações e muito carinho 🐾"),
    ("Studio Yoga Mar", "studioyogamar", "fitness", "Leme", None, "Yoga e pilates com vista para o Leme."),
    ("Forno do Leme Pizzaria", "fornodoleme", "restaurante", "Leme", None, "Pizza de longa fermentação em forno a lenha."),
    ("Farmácia Vida", "farmaciavida", "farmacia", "Copacabana", None, "Aberta 24h com entrega rápida."),
    ("Hamburgueria Brasa", "hamburgueriabrasa", "restaurante", "Copacabana", None, "Smash burger e batata rústica 🍔"),
    ("Academia Atlântica", "academiaatlantica", "fitness", "Copacabana", None, "Musculação, funcional e lutas."),
    ("Surf Shop Posto 6", "surfposto6", "loja", "Copacabana", None, "Pranchas, roupas e aulas de surf."),
    ("Livraria Entrelinhas", "livrariaentrelinhas", "livraria", "Botafogo", None, "Livros novos e usados, café e clube do livro."),
    ("Bar do Bonde", "bardobonde", "bar", "Botafogo", None, "Chope gelado, petiscos e samba às sextas."),
    ("Clínica Vet Botafogo", "vetbotafogo", "pet", "Botafogo", None, "Clínica veterinária com atendimento 24h."),
    ("Gelato Mio", "gelatomio", "cafe", "Ipanema", None, "Gelato artesanal italiano 🍨"),
    ("Salão Bella Ipanema", "bellaipanema", "beleza", "Ipanema", None, "Cabelo, unhas e maquiagem."),
    ("Ótica Visão Clara", "oticavisaoclara", "loja", "Ipanema", None, "Óculos de grau e de sol, exame de vista."),
    ("Floricultura Jardim da Urca", "jardimdaurca", "loja", "Urca", None, "Flores, plantas e arranjos sob encomenda 🌷"),
    ("Speak Idiomas", "speakidiomas", "educacao", "Flamengo", None, "Inglês e espanhol para todas as idades."),
    ("Empório Pinheiros", "emporiopinheiros", "mercado", "Pinheiros", None, "Orgânicos, queijos e vinhos selecionados."),
    ("Bicicletaria Pedal", "bicicletariapedal", "servico", "Pinheiros", None, "Conserto, revisão e venda de bikes 🚲"),
    ("Bar Aspicuelta", "baraspicuelta", "bar", "Vila Madalena", None, "O point da Vila, com música ao vivo."),
    ("Brechó Achados", "brechoachados", "loja", "Vila Madalena", None, "Moda circular com curadoria."),
    ("Lavanderia Bolha", "lavanderiabolha", "servico", "Moema", None, "Lavagem e passadoria com coleta em casa."),
    ("Café com Prosa", "cafecomprosabh", "cafe", "Savassi", None, "Café mineiro e pão de queijo quentinho."),
    ("Imobiliária Lar Carioca", "larcarioca", "imobiliaria", None, ("Rio de Janeiro", "RJ"), "Compra, venda e aluguel em toda a Zona Sul."),
    ("Delivery Verde", "deliveryverde", "mercado", None, ("São Paulo", "SP"), "Feira orgânica entregue na sua porta, em toda SP."),
]

DM_OPENERS = ["Oi! Tudo bem?", "Boa tarde!", "Olá, vi o post de vocês no Daqui", "Oi, sou aqui do bairro"]
COMMENTS_ON_ADS = ["Adoro esse lugar!", "Vou passar aí essa semana", "Atendimento excelente 👏", "Preço bom mesmo",
                   "Já sou cliente, recomendo!", "Que legal ver vocês por aqui", "Tem promoção pra quem é do bairro?",
                   "Melhor do bairro!", "Fui ontem, amei", "Vocês abrem no domingo?"]


# ── Utilitários ──────────────────────────────────────────────────────────────
def make_cnpj(taken: set[str]) -> str:
    while True:
        base = "".join(str(rng.randint(0, 9)) for _ in range(8)) + "0001"
        d1 = bulk_check(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
        d2 = bulk_check(base + str(d1), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
        cnpj = f"{base}{d1}{d2}"
        if cnpj not in taken:
            taken.add(cnpj)
            return cnpj


def bulk_check(digits: str, weights: list[int]) -> int:
    rest = sum(int(d) * w for d, w in zip(digits, weights, strict=False)) % 11
    return 0 if rest < 2 else 11 - rest


def biz_id() -> str:
    return POST_PREFIX + secrets.token_urlsafe(6)


def phone_for(city: str) -> str:
    ddd = {"Rio de Janeiro": "21", "São Paulo": "11", "Belo Horizonte": "31"}.get(city, "21")
    return f"{ddd} 9{rng.randint(1000, 9999)}-{rng.randint(1000, 9999)}"


def target_url(objective: AdObjective, username: str, phone: str, lat: float | None, lng: float | None) -> str:
    digits = "".join(c for c in phone if c.isdigit())
    if objective == AdObjective.WHATSAPP_OPENS:
        return f"https://wa.me/55{digits}"
    if objective == AdObjective.INSTAGRAM_OPENS:
        return f"https://instagram.com/{username}"
    if objective == AdObjective.MAP_OPENS and lat is not None:
        return f"https://www.google.com/maps/search/?api=1&query={lat:.5f},{lng:.5f}"
    return f"https://{username}.com.br"


def same_city_neighbors(nb: str, k: int) -> list[str]:
    city = bulk.CITY_OF[nb][0]
    others = [n for n in bulk.NEIGHBORHOODS if n != nb and bulk.CITY_OF[n][0] == city]
    return rng.sample(others, min(k, len(others)))


def city_neighborhoods(city: str) -> list[str]:
    return [n for n in bulk.NEIGHBORHOODS if bulk.CITY_OF[n][0] == city]


# ── Etapas ───────────────────────────────────────────────────────────────────
def make_businesses(db) -> list[tuple[User, dict]]:
    hashed = hash_password(bulk.PASSWORD)
    taken_cnpj = {c for (c,) in db.execute(select(User.cnpj).where(User.cnpj.isnot(None)))}
    taken_users = {u for (u,) in db.execute(select(User.username))}
    out = []
    for name, username, kind, nb, city_uf, bio in BUSINESSES:
        if username in taken_users:
            username = f"{username}{rng.randint(2, 99)}"
        city, uf = bulk.CITY_OF[nb] if nb else city_uf
        place = bulk.jitter(nb) if nb else None
        user = User(
            username=username, name=name, email=f"{username}@{EMAIL_DOMAIN}", hashed_password=hashed,
            email_verified=True, account_type=AccountType.BUSINESS, cnpj=make_cnpj(taken_cnpj),
            badge=UserBadge.BUSINESS, verified=rng.random() < 0.75, bio=bio,
            avatar_url=bulk.image(KINDS[kind]["img"])["url"], cover_url=bulk.image(KINDS[kind]["img"])["url"],
            # Bairro de atuação opcional; sem ele, nada de localização (como no cadastro).
            neighborhood=nb or "", city=city if nb else "", state=uf if nb else "",
            latitude=None, longitude=None, created_at=bulk.ago(days=rng.randint(30, 400)),
        )
        db.add(user)
        out.append((user, dict(kind=kind, nb=nb, city=city, uf=uf, place=place, phone=phone_for(city))))
    db.flush()
    return out


def make_business_posts(db, businesses, residents) -> list[Post]:
    posts: list[Post] = []
    for user, info in businesses:
        kind = KINDS[info["kind"]]
        templates = list(kind["posts"])
        rng.shuffle(templates)
        picks = templates + rng.sample(templates, min(len(templates), rng.randint(0, 3)))
        for cat, title, content, *extra in picks:
            # Sem bairro de atuação: o post vai pro bairro do local marcado.
            nb = info["nb"] or rng.choice(city_neighborhoods(info["city"]))
            created = bulk.recent_time(75)
            if cat == PostCategory.ENQUETE:
                if not kind["polls"]:
                    continue
                question, options = rng.choice(kind["polls"])
                post = Post(public_id=biz_id(), author_id=user.id, category=cat, title=question, content=question,
                            neighborhood=nb, created_at=created, media=[], poll_multiple=False,
                            poll_closes_at=NOW + timedelta(days=rng.randint(2, 10)) if rng.random() < 0.7 else bulk.after(created, 96))
                db.add(post)
                db.flush()
                opts = [PollOption(post_id=post.id, text=t, position=i) for i, t in enumerate(options)]
                db.add_all(opts)
                db.flush()
                for voter in bulk.weighted_users(residents, nb, rng.randint(5, 45)):
                    o = rng.choice(opts)
                    db.add(PollVote(post_id=post.id, option_id=o.id, user_id=voter.id, created_at=bulk.after(created)))
                    o.votes_count += 1
                posts.append(post)
                continue
            fmt = dict(nome=user.name, bairro=nb, rua=rng.choice(bulk.streets(nb)))
            loc_point = info["place"] or bulk.jitter(nb)
            loc = f"{user.name} — {fmt['rua']}, {nb}"
            post = Post(public_id=biz_id(), author_id=user.id, category=cat, title=title.format(**fmt),
                        content=content.format(**fmt), neighborhood=nb, created_at=created, media=[])
            if cat in (PostCategory.VENDA, PostCategory.AVISO, PostCategory.PERDIDOS, PostCategory.SEGURANCA,
                       PostCategory.GERAL, PostCategory.PETS) and rng.random() < 0.7:
                post.location = loc
                post.latitude, post.longitude = loc_point
            if cat == PostCategory.VENDA:
                post.product_name = post.title[:60]
                post.details = {"price": float(extra[0]), "price_negotiable": False,
                                "visibility": "public" if rng.random() < 0.5 else "neighborhood", "location": post.location}
            elif cat in (PostCategory.PERDIDOS, PostCategory.SEGURANCA):
                post.details = {"location": post.location}
            if cat != PostCategory.SEGURANCA and rng.random() < 0.75:
                post.media = [bulk.image(kind["img"]) for _ in range(rng.randint(1, 3))]
            posts.append(post)
        for title, content, types in kind["events"]:
            for _ in range(rng.randint(1, 2)):
                nb = info["nb"] or rng.choice(city_neighborhoods(info["city"]))
                start = rng.randint(-30, 30)
                days = sorted({start, start + rng.choice([0, 0, 1, 7])})
                dates = [(TODAY + timedelta(days=d)).isoformat() for d in days]
                times = rng.choice(bulk.EVENT_TIMES)
                lat, lng = info["place"] or bulk.jitter(nb)
                place = f"{user.name} — {rng.choice(bulk.streets(nb))}, {nb}"
                ev = Post(public_id=biz_id(), author_id=user.id, category=PostCategory.EVENTO, title=title,
                          content=content, neighborhood=nb, location=place, latitude=lat, longitude=lng,
                          media=[bulk.image(kind["img"])] if rng.random() < 0.7 else [],
                          details={"event_dates": dates, "all_day": times is None,
                                   "event_time": times[0] if times else None,
                                   "event_end_time": times[1] if times else None, "location": place},
                          event_ends_on=date.fromisoformat(dates[-1]),
                          created_at=min(NOW - timedelta(hours=1), NOW + timedelta(days=min(start, 0) - rng.randint(2, 15))))
                ev.event_types = event_type_service.resolve_names(db, user, types)
                posts.append(ev)
    db.add_all(posts)
    db.flush()
    return posts


def quote_price(formats, duration, targeting, objective) -> int:
    try:
        return ad_pricing.quote(formats=formats, duration_days=duration, targeting=targeting,
                                schedule=default_schedule(), objective=objective)["price_cents"]
    except Exception:  # noqa: BLE001 — preço é só cosmético no seed
        return 2_000 * duration


def make_campaigns(db, businesses, residents) -> list[AdCampaign]:
    campaigns: list[AdCampaign] = []
    # Garante cada formato ativo no Leme (bairro do francisco), um por empresa de lá.
    leme_formats = iter([AdFormat.CONVERSATION, AdFormat.NOTIFICATION, AdFormat.SEARCH_POSTER])
    for user, info in businesses:
        forced = next(leme_formats, None) if info["nb"] == "Leme" else None
        campaigns += campaigns_for(db, user, info, forced)
    db.flush()
    return campaigns


def campaigns_for(db, user: User, info: dict, forced: AdFormat | None) -> list[AdCampaign]:
    """Campanhas de uma empresa: às vezes um período expirado renovado pela ativa,
    às vezes pausada, e de vez em quando uma aguardando pagamento ou conteúdo."""
    campaigns: list[AdCampaign] = []
    kind = KINDS[info["kind"]]
    title, content, cta, objective = rng.choice(kind["ads"])
    nb = info["nb"]
    targeting = default_targeting()
    if nb:
        targeting["geo_scope"] = GeoScope.NEIGHBORHOOD
        targeting["neighborhoods"] = [nb, *same_city_neighbors(nb, rng.randint(0, 2))]
    else:
        targeting["geo_scope"] = GeoScope.CITYWIDE
        targeting["city"] = info["city"]
    lat, lng = info["place"] or (None, None)
    base = [AdFormat.POST, AdFormat.MAP] if lat is not None else [AdFormat.POST]
    extras = rng.sample([AdFormat.CONVERSATION, AdFormat.NOTIFICATION, AdFormat.SEARCH_POSTER], rng.choice([0, 0, 1, 2]))
    if forced and forced not in extras:
        extras.append(forced)
    formats = base + extras
    bairro = nb or info["city"]
    url = target_url(objective, user.username, info["phone"], lat, lng)

    def creatives(t=title, c=content, f=formats):
        items = [dict(format=None, title=t.format(bairro=bairro), content=c.format(bairro=bairro),
                      image_url=bulk.image(kind["img"])["url"], cta_label=cta, target_url=url,
                      latitude=lat, longitude=lng, linked_user_id=user.id)]
        for fmt in (AdFormat.CONVERSATION, AdFormat.NOTIFICATION):
            if fmt in f and rng.random() < 0.5:
                items.append(dict(format=fmt, title=t.format(bairro=bairro), content=c.format(bairro=bairro),
                                  image_url=user.avatar_url, cta_label=cta, target_url=url,
                                  latitude=lat, longitude=lng, linked_user_id=user.id))
        return items

    common = dict(advertiser_name=user.name, advertiser_email=user.email, advertiser_phone=info["phone"],
                  advertiser_type=AdvertiserType.COMPANY, advertiser_document=user.cnpj,
                  currency="BRL", objective=objective, priority=3, rotation_weight=1.0, schedule=default_schedule())

    def create(status, formats_, duration, start_days_ago, renewed_from=None, with_content=True):
        starts = NOW - timedelta(days=start_days_ago, hours=rng.randint(0, 20)) if start_days_ago is not None else None
        camp = AdCampaign(
            **common, status=status, formats=formats_, duration_days=duration, targeting=targeting,
            price_cents=quote_price(formats_, duration, targeting, objective),
            starts_at=starts, ends_at=starts + timedelta(days=duration) if starts else None,
            paid_at=starts, payment_provider=PaymentProvider.ASAAS if starts else None,
            payment_reference=f"seed_biz_{secrets.token_hex(6)}" if starts else None,
            renewed_from_id=renewed_from.id if renewed_from else None,
            root_campaign_id=renewed_from.root_campaign_id if renewed_from else None,
            created_at=(starts or NOW - timedelta(days=rng.randint(0, 5))) - timedelta(hours=rng.randint(1, 48)),
        )
        db.add(camp)
        db.flush()
        if camp.root_campaign_id is None:
            camp.root_campaign_id = camp.id
        if with_content:
            for item in creatives(f=formats_):
                db.add(AdCreative(campaign_id=camp.id, **item))
        campaigns.append(camp)
        return camp

    previous = None
    if rng.random() < 0.5:  # já anunciou antes: período expirado + renovação
        previous = create(AdCampaignStatus.EXPIRED, base, 30, rng.randint(40, 75))
    roll = rng.random()
    if nb == "Leme" or roll < 0.8:
        create(AdCampaignStatus.ACTIVE, formats, rng.choice([15, 30]), rng.randint(1, 10), renewed_from=previous)
    else:
        create(AdCampaignStatus.PAUSED, formats, 30, rng.randint(5, 15), renewed_from=previous)
    extra = rng.random()
    if extra < 0.15:
        create(AdCampaignStatus.PENDING_PAYMENT, formats, 15, None)
    elif extra < 0.25:
        create(AdCampaignStatus.AWAITING_CONTENT, formats, 15, None, with_content=False)
    return campaigns


def make_ad_activity(db, campaigns: list[AdCampaign], residents: list[User]) -> None:
    by_nb: dict[str, list[User]] = {}
    for u in residents:
        by_nb.setdefault(u.neighborhood, []).append(u)
    action_for = {AdObjective.WHATSAPP_OPENS: ObjectiveAction.WHATSAPP, AdObjective.INSTAGRAM_OPENS: ObjectiveAction.INSTAGRAM,
                  AdObjective.WEBSITE_OPENS: ObjectiveAction.WEBSITE, AdObjective.MAP_OPENS: ObjectiveAction.MAP,
                  AdObjective.PROFILE_VISITS: ObjectiveAction.PROFILE}
    events = []
    likes, comments, reposts = [], [], []
    for c in campaigns:
        if not c.starts_at:
            continue
        db.refresh(c)
        creatives = {cr.format: cr for cr in c.creatives}
        hoods = c.targeting.get("neighborhoods") or city_neighborhoods(c.targeting.get("city") or "Rio de Janeiro")
        audience = [u for n in hoods for u in by_nb.get(n, [])] or residents
        end = min(c.ends_at, NOW)
        if c.status == AdCampaignStatus.PAUSED:
            end = min(end, c.starts_at + timedelta(days=rng.randint(2, 6)))
        base = max(15, min(150, c.price_cents // 100 // max(1, c.duration_days) * rng.randint(3, 7)))
        ctr = rng.uniform(0.015, 0.07)
        day = c.starts_at
        imps = clicks = 0
        last = None
        while day < end:
            n_imp = int(base * rng.uniform(0.5, 1.4))
            n_clk = round(n_imp * ctr * rng.uniform(0.6, 1.4))
            for i in range(n_imp + n_clk):
                is_click = i >= n_imp
                fmt = rng.choice(c.formats)
                cr = creatives.get(fmt) or creatives.get(None)
                viewer = rng.choice(audience)
                at = min(end, day + timedelta(seconds=rng.randint(0, 86_399)))
                events.append(dict(
                    campaign_id=c.id, creative_id=cr.id if cr else None,
                    event_type=AdEventType.CLICK if is_click else AdEventType.IMPRESSION, format=fmt,
                    neighborhood=viewer.neighborhood or None, viewer_id=str(viewer.id), ip_hash=secrets.token_hex(16),
                    objective_action=action_for.get(c.objective) if is_click else None, occurred_at=at,
                ))
                if cr:
                    if is_click:
                        cr.clicks_count += 1
                    else:
                        cr.impressions_count += 1
                last = max(last or at, at)
            imps += n_imp
            clicks += n_clk
            day += timedelta(days=1)
        c.impressions_count, c.clicks_count, c.last_served_at = imps, clicks, last

        if AdFormat.POST in c.formats:
            fans = rng.sample(audience, min(len(audience), rng.randint(4, 45)))
            for u in fans:
                likes.append(dict(campaign_id=c.id, user_id=u.id, created_at=bulk.after(c.starts_at, 24 * 10)))
            for u in rng.sample(fans, min(len(fans), rng.randint(0, 10))):
                comments.append(dict(campaign_id=c.id, user_id=u.id, content=rng.choice(COMMENTS_ON_ADS),
                                     created_at=bulk.after(c.starts_at, 24 * 10)))
            for u in rng.sample(fans, min(len(fans), rng.randint(0, 4))):
                reposts.append(dict(campaign_id=c.id, user_id=u.id, created_at=bulk.after(c.starts_at, 24 * 10)))
            c.likes_count = len(fans)
            c.comments_count = sum(1 for x in comments if x["campaign_id"] == c.id)
            c.reposts_count = sum(1 for x in reposts if x["campaign_id"] == c.id)
    for table, rows in ((AdEvent, events), (AdLike, likes), (AdComment, comments), (AdRepost, reposts)):
        for i in range(0, len(rows), 5000):
            db.execute(insert(table), rows[i:i + 5000])
    db.flush()


def make_business_dms(db, businesses, residents, hub: list[User]) -> None:
    for user, info in businesses:
        kind = KINDS[info["kind"]]
        area = info["nb"] or rng.choice(city_neighborhoods(info["city"]))
        clients = bulk.weighted_users(residents, area, rng.randint(2, 5))
        clients += [h for h in hub if h.neighborhood == area and h not in clients]
        for client in clients:
            q = rng.randrange(len(kind["questions"]))
            script = [(client, rng.choice(DM_OPENERS)), (client, kind["questions"][q]), (user, kind["answers"][q])]
            if rng.random() < 0.6:
                script += [(client, rng.choice(["Perfeito, obrigado!", "Ótimo, vou passar aí 😊", "Combinado!"])),
                           (user, rng.choice(["Te esperamos!", "Nós que agradecemos 💛", "Qualquer coisa é só chamar."]))]
            t = bulk.recent_time(40)
            unread_tail = rng.random() < 0.35
            for i, (sender, text) in enumerate(script):
                receiver = user if sender is client else client
                t = bulk.after(t, 3)
                last = i == len(script) - 1
                db.add(Message(sender_id=sender.id, receiver_id=receiver.id, content=text, created_at=t,
                               read=not (last and unread_tail), delivered_at=t + timedelta(seconds=rng.randint(1, 120))))
    db.flush()


def reset(db) -> None:
    camp_ids = [i for (i,) in db.execute(select(AdCampaign.id).where(AdCampaign.advertiser_email.like(f"%@{EMAIL_DOMAIN}")))]
    if camp_ids:
        for table in (AdEvent, AdLike, AdComment, AdRepost, AdCreative):
            db.execute(delete(table).where(table.campaign_id.in_(camp_ids)))
        db.execute(delete(Report).where(Report.ad_campaign_id.in_(camp_ids)))
        # renewed_from_id/root_campaign_id apontam pra dentro do próprio lote:
        # um DELETE só resolve (FK checada no fim do statement).
        db.execute(delete(AdCampaign).where(AdCampaign.id.in_(camp_ids)))
        print(f"🗑  Apagadas {len(camp_ids)} campanhas das empresas do seed.")
    bulk.reset(db, EMAIL_DOMAIN, POST_PREFIX)


def run() -> None:
    db = SessionLocal()
    try:
        if "--reset" in sys.argv:
            reset(db)
        if db.query(User).filter(User.email.like(f"%@{EMAIL_DOMAIN}")).first():
            print("Empresas do seed já existem (use --reset para recriar).")
            return
        residents = db.query(User).filter(User.account_type == AccountType.PERSONAL, User.staff_role.is_(None)).all()
        if len(residents) < 10:
            print("Poucos moradores no banco — rode `python -m app.seed` e `python -m app.seed_bulk` antes.")
            return
        hub = [u for u in residents if u.email in ("francisco@daqui.com", "ana@daqui.com")]

        print("🏪 contas empresariais...")
        businesses = make_businesses(db)
        print("📝 posts das empresas...")
        posts = make_business_posts(db, businesses, residents)
        by_id = {u.id: u for u in residents} | {u.id: u for u, _ in businesses}
        print("❤️  curtidas, comentários, impressões, presença em eventos...")
        stats = bulk.engage(db, posts, residents, by_id)
        bulk.make_notifications(db, stats, posts, residents, by_id)
        print("📣 campanhas de anúncio...")
        campaigns = make_campaigns(db, businesses, residents)
        print("📈 impressões, cliques e interações nos anúncios...")
        make_ad_activity(db, campaigns, residents)
        print("💬 conversas com clientes...")
        make_business_dms(db, businesses, residents, hub)
        bulk.recount(db, [u for u, _ in businesses] + residents)
        db.commit()

        by_status: dict[str, int] = {}
        for c in campaigns:
            by_status[c.status] = by_status.get(c.status, 0) + 1
        print(f"✅ {len(businesses)} empresas, {len(posts)} posts, {len(campaigns)} campanhas "
              f"({', '.join(f'{k}: {v}' for k, v in sorted(by_status.items()))}).")
        print(f"   Login: <username>@{EMAIL_DOMAIN} / {bulk.PASSWORD} (ex.: padariaaurora@{EMAIL_DOMAIN})")
    finally:
        db.close()


if __name__ == "__main__":
    run()
