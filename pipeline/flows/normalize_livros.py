"""
Normalização do acervo de livros. SEM custo de API — só operações no Supabase.

Diferente de `cleanup_livros.py` (que tem uma lista fixa de IDs pra mesclar),
aqui as decisões saem de regras aplicadas sobre os dados atuais, então o script
continua valendo depois de cada sync.

O que faz:
  1. Marca o que não é livro (filme, documentário, série) com tipo = 'outro'
  2. Zera autores-lixo ("Não especificado", "Não mencionado") pra NULL
  3. Unifica variações do mesmo autor ("Nassim Taleb" → "Nassim Nicholas Taleb")
  4. Aplica correções pontuais de título/autor (lista revisada à mão)
  5. Mescla duplicatas: mesmo título ignorando subtítulo/acento, e pares
     PT/EN declarados em ALIASES

Quando duas entradas com o mesmo título trazem autores diferentes, o merge
acontece do mesmo jeito e o autor vira "Autor 1 / Autor 2" — a incerteza fica
visível pra quem lê, em vez de o script escolher um e errar em silêncio.

O que NÃO faz sozinho: separar títulos que juntaram dois livros numa entrada
só. Esses saem listados em REVISAR_MANUAL.

Uso:
    python -m flows.normalize_livros            # dry-run: só imprime o plano
    python -m flows.normalize_livros --apply    # executa

Requer a migração supabase/migrations/001_normalize_livros.sql.
"""

import argparse
import os
import re
import sys
import unicodedata
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv
load_dotenv()

from load.supabase import supabase, todas
# as grafias de pessoa conferidas à mão valem aqui também (ver monta_plano)
from flows.normalize_pessoas import CANONICO as GRAFIA_CERTA

# Títulos e nomes têm acento; o console do Windows não é utf-8 por padrão.
sys.stdout.reconfigure(encoding="utf-8", errors="replace")


# ---------------------------------------------------------------- regras ----

# Autor que na verdade é ausência de autor.
AUTOR_VAZIO = re.compile(r"^n[ãa]o\s+(especificado|mencionado|informado|consta)", re.I)

# Sinais de que a entrada não é um livro. O extrator captura filme e série
# citados na conversa junto com os livros.
NAO_LIVRO = re.compile(
    r"\(\s*(filme|document[áa]rio|s[ée]rie[^)]*|refer[êe]ncia ao filme[^)]*)\s*\)"
    r"|^\s*roteiro de\b",
    re.I,
)

# Ruído no fim do nome do autor: "(coautor)", "(Professor HOC)", "(mencionado
# como trabalho de X)". Não vale pros parênteses que marcam não-livro — esses
# são testados antes.
PARENTESE_FINAL = re.compile(r"\s*\([^)]*\)\s*$")

# Filme, documentário e série que o extrator capturou como livro. Ficam aqui
# por título porque a pista original (o campo autor dizia "(filme)") some
# depois que o autor-lixo vira NULL.
NAO_LIVRO_TITULOS = {
    # o Bruno anunciou que vai escrever (#215) — ainda não existe
    "Manual de Guerrilha para Investidores",
    "A Felicidade Não Se Compra",
    "Children of Men",
    "Love on the Spectrum",
    "Margin Call",
    "One Child Nation",
}

# Correções revisadas à mão. Chave = título atual no banco.
TITLE_FIXES = {
    "Tractus Logico-Philosophicus": "Tractatus Logico-Philosophicus",
    "Almanaque de Navios": "Almanaque de Naval Ravikant",
    # Sem o subtítulo, a chave seria "oppenheimer" e o livro se fundiria com
    # o filme do Nolan (tipo `outro`).
    "Oppenheimer: O Prometeu Americano": "O Prometeu Americano",
    # A chave corta no ":", então as grafias sem dois-pontos ficavam num grupo
    # separado das com.
    "Bitcoin a moeda na era digital": "Bitcoin: a moeda na era digital",
    "Bitcoin, a moeda na era digital": "Bitcoin: a moeda na era digital",
    # título da edição brasileira; a entrada mantém o slug /livro/outliers
    "Outliers": "Fora de Série: Outliers",
    # Modern Wisdom: livro com edição brasileira fica com o título dela
    "Four Thousand Weeks": "Quatro Mil Semanas",
    "Start with Why": "Comece pelo Porquê",
    "Leaders Eat Last": "Líderes se Servem por Último",
    # duas revisões diferentes do mesmo grupo: sem o ":" a chave não junta as duas
    "Electrolyzed-Reduced Water: Review II: Safety Concerns and Effectiveness as a Source of Hydrogen Water":
        "Electrolyzed-Reduced Water Review II: Safety Concerns and Effectiveness as a Source of Hydrogen Water",
    "Electrolyzed-Reduced Water: Review I. Molecular Hydrogen Is the Exclusive Agent Responsible for the Therapeutic Effects":
        "Electrolyzed-Reduced Water Review I: Molecular Hydrogen Is the Exclusive Agent Responsible for the Therapeutic Effects",
}

AUTHOR_FIXES = {
    # 28/11/2026: Kaufman organizou o almanaque do Munger; a extração trocou
    # JL Collins por Jim Collins; Cunningham organizou os ensaios do Buffett
    "Poor Charlie's Almanack": "Charlie Munger",
    "The Simple Path to Wealth": "JL Collins",
    "The Essays of Warren Buffett": "Warren Buffett",
    "The War of Art": "Steven Pressfield",
    "The Comfort Crisis": "Michael Easter",
    "Almanaque de Navios": "Eric Jorgenson",
    "Uma Breve História da Inteligência": "Max Bennett",
    # Os três registros do mesmo livro (ver ALIASES) precisam do mesmo autor,
    # senão o merge acha que a autoria é incerta e junta os dois nomes.
    "A Máquina que Pensa": "Stephen Witt",
    "A criação da Nvidia e a máquina de pensar": "Stephen Witt",
    "A História da Nvidia": "Stephen Witt",
    # Extrações que discordaram do autor (nome ouvido errado na transcrição ou
    # só o sobrenome). Sem isto o merge exibia "Michael Conforto / Michel
    # Alcoforado" no site.
    "Coisa de Rico": "Michel Alcoforado",
    "Inteligência do Carisma": "Heni Ozi Cukier",
    "Crepúsculo dos Ídolos": "Friedrich Nietzsche",
    "Homens ou Fogo": "S. L. A. Marshall",
    "Suma Teológica": "Tomás de Aquino",
    "Guerra e Paz": "Liev Tolstói",
    "Divina Comédia": "Dante Alighieri",
    # o almanaque é sobre o Naval, mas quem escreveu foi o Jorgenson
    "Almanaque de Naval Ravikant": "Eric Jorgenson",
    "O Prometeu Americano": "Kai Bird e Martin J. Sherwin",
    "Organizações Exponenciais": "Salim Ismail",
    "Trabalhe 4 Horas por Semana": "Tim Ferriss",
    "Memórias do Subsolo": "Fiódor Dostoiévski",
    "Por Que as Nações Fracassam": "Daron Acemoglu e James Robinson",
    "Receita Previsível": "Aaron Ross",
    # grafias que a transcrição em inglês variou (sem isto o merge junta os
    # dois nomes com "/")
    "Hardwiring Happiness": "Rick Hanson",
    "Limbic Capitalism": "David Courtwright",
    "Jaws": "Sandra Kahn e Paul Ehrlich",
    # acervo do Ferriss: quem citou virou autor, ou o nome veio abreviado
    "Principia": "Isaac Newton",
    "The Tao of Seneca": "Sêneca",
    "Stumbling on Happiness": "Daniel Gilbert",
    "Por que nós dormimos": "Matthew Walker",
    "Why We Sleep": "Matthew Walker",
    "Think on These Things": "Jiddu Krishnamurti",
    "Studying Studies": "Peter Attia",
    # a de Homero, citada no Modern Wisdom sem autor
    "Odisseia": "Homero",
    # Duvidosos revisados pelo Paulo em 21/11/2026: mesma obra, o autor só
    # veio escrito de outro jeito (ou faltou em uma das entradas)
    "The Innovator's Dilemma": "Clayton Christensen",
    "Conscious Loving": "Gay Hendricks e Kathlyn Hendricks",
    "Freakonomics": "Steven Levitt e Stephen J. Dubner",
    "Mental Toughness Training for Sports": "Jim Loehr",
    "A Wandering Mind Is an Unhappy Mind": "Matthew Killingsworth e Daniel Gilbert",
    "The Healthy Writer": "Joanna Penn e Euan Lawson",
    "O Profeta": "Kahlil Gibran",
    "The Prophet": "Kahlil Gibran",
    # Haleh Liza Gafori é a tradutora
    "Gold": "Rumi",
    "Team of Teams": "Stanley McChrystal",
    "Criticism Capture Is More Dangerous Than Audience Capture": "Ethan Strauss",
    "What We Owe the Future": "William MacAskill",
    "I Don't Want to Talk About It": "Terrence Real",
    "Consilience": "Edward O. Wilson",
    "Brain Energy": "Christopher M. Palmer",
    "Chatter": "Ethan Kross",
    "Arquipélago Gulag": "Aleksandr Soljenítsin",
    "The Evolution of Human Sexuality": "Donald Symons",
    "A Second Chance": "Catherine Hoke",
    "Aerobics": "Kenneth Cooper",
    "Voluntary activation of the sympathetic nervous system and attenuation of the innate immune response in humans": "Kox et al.",
    "The Anabolic Diet": "Mauro Di Pasquale",
    "Hillbilly Elegy": "J.D. Vance",
    "Marketing Myopia": "Theodore Levitt",
    "Good Reasons for Bad Feelings": "Randolph Nesse",
    "Blind Artist": "Gary Haun",
    "Make the First Move": "Jon Birger",
    # o post favorito do Chris Williamson; "Kailash Nadh" foi autor errado
    "What Do You Want to Want?": "Kyle Eschenroeder",
    # homônimos (ver TITULOS_HOMONIMOS): a entrada sem autor é desta obra
    "Hamlet": "William Shakespeare",
    "Spark": "John Ratey",
    "Endurance": "Alfred Lansing",
}

# Uma entrada que na verdade são duas obras. O extrator às vezes junta dois
# títulos citados na mesma frase; separar exige saber quais são, então fica
# aqui e não numa regra. Cada obra nova herda o contexto e o timestamp da
# citação original.
SPLITS = {
    "Jamaica e Rebecca": [
        ("Jamaica Inn", "Daphne du Maurier"),
        ("Rebecca", "Daphne du Maurier"),
    ],
}

# Mesma obra com títulos que nenhuma regra genérica aproxima (edição em outro
# idioma, título consagrado diferente). O primeiro da lista vira o canônico.
ALIASES = [
    ["Psicologia Financeira", "The Psychology of Money"],
    ["Arriscando a Própria Pele", "Skin in the Game"],
    ["Cartas a um Estoico", "Cartas"],
    # Mesmo livro do Stephen Witt registrado três vezes: uma pelo título, duas
    # pela descrição que o host deu no ar.
    ["A Máquina que Pensa", "A criação da Nvidia e a máquina de pensar",
     "A História da Nvidia"],
    # O livro do Bruno, com o título ouvido errado pela transcrição. O
    # "Inimigos do Povo" é ele divulgando o mesmo livro (ganhar o dinheiro
    # duas vezes por causa da inflação) no #254.
    ["Em Nome do Povo", "O Nome do Povo", "Inimigos do Povo"],
    ["Como Fazer Amigos e Influenciar Pessoas", "Como Fazer Amigos"],
    ["4 Horas para o Corpo", "Quatro Horas para o Corpo", "The 4-Hour Body"],
    # acervo do Ferriss: plural e título ouvido errado na transcrição
    ["No Biological Free Lunch", "No Biological Free Lunches"],
    ["How to Start a War", "If You Want to Start a War"],
    ["Fora de Série: Outliers", "Fora de Série (Outliers)"],
    # Modern Wisdom: título em inglês do livro que o Os Sócios cita em português
    ["Hábitos Atômicos", "Atomic Habits"],
    ["Morra sem Nada", "Die with Zero"],
    ["O Mesmo de Sempre", "Same as Ever"],
    ["Alice no País das Maravilhas", "Alice in Wonderland"],
    ["Quatro Mil Semanas", "4,000 Weeks"],
    # Tim Ferriss e Huberman: idem
    ["Trabalhe 4 Horas por Semana", "The 4-Hour Workweek",
     "Trabalhe 4 Horas por Semana (The 4-Hour Workweek)"],
    ["Essencialismo", "Essencialismo (Essentialism)", "Essentialism"],
    ["12 Regras para a Vida", "12 Rules for Life"],
    ["Rápido e Devagar", "Thinking Fast and Slow"],
    # Achados por `flows.titulos_alt --duplicatas` (nov/2026), revisados à mão.
    # Com edição brasileira, o título dela vem primeiro e vira o canônico.
    ["Trabalhe 4 Horas por Semana", "The Four-Hour Workweek"],
    ["As 48 Leis do Poder", "The 48 Laws of Power"],
    ["Almanaque de Naval Ravikant", "The Almanack of Naval Ravikant"],
    ["As Armas da Persuasão", "Influence"],
    ["A Arte da Sedução", "The Art of Seduction"],
    ["A Arte de Gastar Dinheiro", "The Art of Spending Money"],
    ["A Arte da Guerra", "The Art of War"],
    ["A Estratégia do Oceano Azul", "Blue Ocean Strategy"],
    ["BRICS: o futuro da ordem global", "BRICS e o Futuro da Ordem Global"],
    ["Empresas Feitas para Durar", "Built to Last"],
    ["O Choque das Civilizações", "O Choque de Civilizações"],
    ["Comer, Rezar, Amar", "Eat Pray Love"],
    ["A Coragem de Ser Imperfeito", "Daring Greatly"],
    ["A Coragem de Liderar", "Dare to Lead"],
    ["Empresas Feitas para Vencer", "Good to Great", "Feitas para Vencer"],
    ["Lições de Física", "Lectures on Physics"],
    ["O Fim da Idade Média e o Começo da Idade Mídia", "O fim da idade média"],
    ["Portões de Fogo", "Gates of Fire"],
    ["A Guerra da Arte", "The War of Art"],
    ["Ilíada", "The Iliad"],
    ["Odisseia", "The Odyssey"],
    ["Sobre a Brevidade da Vida", "A Brevidade da Vida"],
    ["Princípios para Lidar com a Nova Ordem Mundial",
     "Princípios para Lidar com a Ordem Mundial em Mudança"],
    ["Investindo em Ações no Longo Prazo", "Stocks for the Long Run"],
    ["Suma Teológica", "Summa Theologiae"],
    ["Tao Te Ching", "Tao Te King"],
    ["Ferramentas dos Titãs", "Tools of Titans"],
    ["Por que nós dormimos", "Why We Sleep"],
    ["Armas, Germes e Aço", "Guns, Germs, and Steel"],
    ["Nação Dopamina", "Dopamine Nation"],
    # Duvidosos revisados pelo Paulo em 21/11/2026: mesma obra sem autor,
    # com o título escrito de outro jeito
    ["O Profeta", "The Prophet"],
    ["Epopeia de Gilgamesh", "Epopeia de Gilgámesh", "A Epopeia de Gilgamesh"],
    ["DSM", "DSM - Manual Diagnóstico e Estatístico de Transtornos Mentais"],
    ["Dying Every Day", "Dying Every Day: Seneca at the Court of Nero"],
    ["Light-Emitting Diodes in Dermatology",
     "Light-Emitting Diodes in Dermatology: A Systematic Review of Randomized Controlled Trials"],
    ["Cluster Training", "Cluster Training: A Novel Approach to Developing Maximal Strength"],
    ["The Adventures of Huckleberry Finn", "Adventures of Huckleberry Finn"],
    ["The Oxygen Advantage", "Oxygen Advantage"],
    ["The Ethnopharmacologic Search for Psychoactive Drugs",
     "Ethnopharmacologic Search for Psychoactive Drugs"],
    # 28/11/2026: levantamento de duplicatas (retrato de 28/11), lido linha a
    # linha. O primeiro título é o que fica; a entrada que fica é a mais citada.
    # ── Estendem um grupo que JÁ existe em ALIASES (o primeiro título é o mesmo da linha existente)
    ["Trabalhe 4 Horas por Semana", "The 4-Hour Work Week", "A Semana de Trabalho de 4 Horas"],
    ["4 Horas para o Corpo", "O Corpo de 4 Horas"],
    ["Rápido e Devagar", "Thinking, Fast and Slow (Rápido e Devagar)"],
    ["Por que nós dormimos", "Por Que Dormimos"],
    ["Princípios para Lidar com a Nova Ordem Mundial", "The Changing World Order", "Princípios para a Ordem Mundial em Mudança", "Princípios para Lidar com a Mudança na Ordem Mundial"],
    ["Sobre a Brevidade da Vida", "The Shortness of Life", "On the Shortness of Life"],
    ["Cartas a um Estoico", "Cartas de um Estoico", "Letters from a Stoic"],
    ["Empresas Feitas para Durar", "Feitas para Durar"],
    ["The Adventures of Huckleberry Finn", "As Aventuras de Huckleberry Finn", "Huckleberry Finn"],
    ["Suma Teológica", "Summa Theologica"],
    ["Epopeia de Gilgamesh", "Gilgamesh", "The Epic of Gilgamesh"],
    ["Investindo em Ações no Longo Prazo", "Ações para o Longo Prazo"],
    # ── Pares PT/EN do mesmo autor que o `titulos_alt --duplicatas` lista hoje
    ["Em Busca de Sentido", "Man's Search for Meaning"],
    ["A Lógica do Cisne Negro", "The Black Swan"],
    ["Antifrágil", "Antifragile"],
    ["O Obstáculo é o Caminho", "The Obstacle Is the Way"],
    ["Iludidos pelo Acaso", "Iludido pelo Acaso", "Fooled by Randomness"],
    ["Cinquenta Tons de Cinza", "Fifty Shades of Grey"],
    ["O Alquimista", "The Alchemist"],
    ["Os 7 Hábitos das Pessoas Altamente Eficazes", "The 7 Habits of Highly Effective People"],
    ["O Ato Criativo", "The Creative Act", "A Arte de Criar"],
    ["O Jeito Peter Lynch de Investir", "One Up On Wall Street"],
    ["A Roupa Nova do Imperador", "Emperor's New Clothes"],
    ["Zen e a Arte da Manutenção de Motocicletas", "Zen and the Art of Motorcycle Maintenance"],
    ["Os Quatro Compromissos", "The Four Agreements"],
    ["Rei Lear", "King Lear"],
    ["Comece pelo Porquê", "Start with Why"],
    ["Prisioneiros da Geografia", "Prisoners of Geography"],
    ["Jogo Infinito", "The Infinite Game"],
    ["Tempo de Vida", "Lifespan"],
    ["Desafio aos Deuses", "Against the Gods"],
    ["A Dupla Hélice", "The Double Helix"],
    ["Orgulho e Preconceito", "Pride and Prejudice"],
    ["Principles of Neural Science", "Principles of Neuroscience"],
    ["A Ilha", "The Island"],
    ["O Oráculo da Noite", "O Mensageiro da Noite"],
    ["Planolândia", "Flatland"],
    ["A Era das Revoluções", "The Age of Revolutions"],
    ["Arrume Sua Cama", "Make Your Bed"],
    ["Além da Ordem", "Beyond Order"],
    ["Psicologia das Massas", "The Crowd"],
    # ── Pares que dependem de unificar o autor (aliases_pessoas.txt) ou de coautoria: rodar DEPOIS do normalize_pessoas --apply
    ["Meditações", "Meditations"],
    ["Responsabilidade Extrema", "Extreme Ownership"],
    ["A República", "The Republic"],
    ["Fixe o Conhecimento", "Make It Stick"],
    ["A Única Coisa", "The One Thing"],
    ["Como Chegar ao Sim", "Getting to Yes"],
    ["Canja de Galinha para a Alma", "Chicken Soup for the Soul"],
    ["O Banquete", "Symposium"],
    ["Ações Comuns, Lucros Extraordinários", "Common Stocks and Uncommon Profits"],
    ["Maneiras de Amar", "Attached"],
    ["Vencedoras por Opção", "Great by Choice"],
    ["Se Alguém Construir Isso, Todos Morrem", "If Anyone Builds It, Everyone Dies"],
    ["A Pretensão do Conhecimento", "The Pretence of Knowledge", "The Pretense of Knowledge"],
    ["Os Elementos", "Elements"],
    ["Discursos sobre a Primeira Década de Tito Lívio", "Discourses on Livy", "Comentários sobre Tito Lívio"],
    ["Belas Maldições", "Good Omens"],
    ["Por Que Queremos Que Você Fique Rico", "Nós Queremos Que Você Fique Rico"],
    # ── Entrada sem autor × entrada com autor (ou as duas sem autor)
    ["Superinteligência", "Superintelligence"],
    ["De Zero a Um", "Zero to One"],
    ["Pai Rico, Pai Pobre", "Rich Dad Poor Dad"],
    ["Princípios", "Principles"],
    ["Como Fazer Amigos e Influenciar Pessoas", "How to Win Friends and Influence People"],
    ["O Investidor Inteligente", "The Intelligent Investor"],
    ["Admirável Mundo Novo", "Brave New World"],
    ["A Revolução dos Bichos", "Animal Farm"],
    ["Fundação", "Foundation"],
    ["Deve Ser Brincadeira, Sr. Feynman!", "O Senhor Está Brincando, Sr. Feynman!", "Surely You're Joking, Mr. Feynman!"],
    ["A Sutil Arte de Ligar o F*da-se", "A Sutil Arte de Ligar o Foda-se", "The Subtle Art of Not Giving a F*ck", "The Subtle Art of Not Giving a Fuck"],
    ["A Bola de Neve", "The Snowball"],
    ["A Revolta de Atlas", "Atlas Shrugged"],
    ["O Poder do Hábito", "The Power of Habit"],
    ["O Corpo Guarda as Marcas", "The Body Keeps the Score"],
    ["Guerra e Paz", "War and Peace"],
    ["Por Que as Nações Fracassam", "Why Nations Fail"],
    ["A Loja de Tudo", "The Everything Store"],
    ["Os Axiomas de Zurique", "O Axioma de Zurique"],
    ["O Conde de Monte Cristo", "The Count of Monte Cristo"],
    ["A Arte da Negociação", "The Art of the Deal"],
    ["Game of Thrones", "A Guerra dos Tronos"],
    ["O Capital no Século XXI", "Capital in the Twenty-First Century"],
    ["O Início do Infinito", "O Começo do Infinito", "The Beginning of Infinity"],
    ["O Dilema da Inovação", "The Innovator's Dilemma"],
    ["O Senhor das Moscas", "Lord of the Flies"],
    ["As Portas da Percepção", "The Doors of Perception"],
    ["O Herói de Mil Faces", "The Hero with a Thousand Faces"],
    ["O Mais Importante para o Investidor", "The Most Important Thing"],
    ["Ciência picareta", "Bad Science"],
    ["As 22 Consagradas Leis do Marketing", "The 22 Immutable Laws of Marketing"],
    ["Sidarta", "Siddhartha"],
    ["Supere o Não", "Getting Past No"],
    ["O Princípio 80/20", "The 80/20 Principle"],
    ["O Ego é Seu Inimigo", "Ego Is the Enemy"],
    ["O Nome do Vento", "The Name of the Wind"],
    ["Os Anjos Bons da Nossa Natureza", "The Better Angels of Our Nature"],
    ["A Startup Enxuta", "The Lean Startup"],
    ["O Problema dos Três Corpos", "The Three-Body Problem"],
    ["O Pequeno Príncipe", "The Little Prince"],
    ["O Gene Egoísta", "The Selfish Gene"],
    ["O Ponto da Virada", "The Tipping Point"],
    ["Previsivelmente Irracional", "Predictably Irrational"],
    ["Anna Kariênina", "Anna Karenina"],
    ["Fronteiras do Universo", "His Dark Materials"],
    ["O Homem Mais Rico da Babilônia", "The Richest Man in Babylon"],
    ["Dopamina: A Molécula do Desejo", "The Molecule of More"],
    ["O Homem que Decifrou o Mercado", "O Homem que Resolveu o Mercado", "The Man Who Solved the Market"],
    ["Eclesiastes", "Ecclesiastes"],
    ["A Guerra dos Chips", "Chip War", "Chip Wars"],
    ["O Velho e o Mar", "The Old Man and the Sea"],
    ["O Otimista Racional", "The Rational Optimist"],
    ["Leviatã", "The Leviathan"],
    ["Quem Pensa Enriquece", "Think and Grow Rich"],
    ["A Bússola de Ouro", "The Golden Compass", "Northern Lights"],
    ["Só os Paranoicos Sobrevivem", "Only the Paranoid Survive"],
    ["Churchill's Ministry of Ungentlemanly Warfare", "Ministry of Ungentlemanly Warfare"],
    ["O Código Da Vinci", "The Da Vinci Code"],
    ["A Regra é Não Ter Regras", "No Rules Rules"],
    ["Reminiscências de um Especulador Financeiro", "Reminiscências de um Operador de Bolsa", "Reminiscências de um Operador da Bolsa", "Reminiscências de um Operador de Pregão", "Reminiscências de um Operador de Ações"],
    ["O Indivíduo Soberano", "The Sovereign Individual"],
    ["Crônicas de Nárnia", "Nárnia"],
    ["Medo e Delírio em Las Vegas", "Fear and Loathing in Las Vegas"],
    ["Como Mentir com Estatística", "How to Lie with Statistics"],
    ["O Exorcista", "The Exorcist"],
    ["Um Conto de Natal", "A Christmas Carol"],
    ["No Ar Rarefeito", "Into Thin Air"],
    ["Talmude", "Talmud"],
    ["Guinness World Records", "Guinness Book of Records", "Guinness Book"],
    ["As Cinco Linguagens do Amor", "The Five Love Languages"],
    ["O Drama da Criança Bem-Dotada", "The Drama of the Gifted Child"],
    ["Posicionamento", "Positioning"],
    ["Um passeio aleatório por Wall Street", "A Random Walk Down Wall Street"],
    ["A Curva do Sino", "The Bell Curve"],
    ["O Preço do Tempo", "The Price of Time"],
    ["O Lobo da Estepe", "Steppenwolf"],
    ["O Novo Iluminismo", "Enlightenment Now"],
    ["A Jornada de um Banqueiro", "Jornada de Banqueiro"],
    ["O Apanhador no Campo de Centeio", "The Catcher in the Rye"],
    ["O Federalista", "The Federalist Papers"],
    ["O Jeito Warren Buffett de Investir", "The Warren Buffett Way"],
    ["A Floresta Sombria", "The Dark Forest"],
    ["Salve-se Quem Puder", "Devil Take the Hindmost"],
    ["Dedique-se de Coração", "Pour Your Heart Into It"],
    ["Universidade Berkshire Hathaway", "University of Berkshire Hathaway"],
    ["The Adventures of Tom Sawyer", "Tom Sawyer"],
    ["Franklin and Washington", "Franklin and Washington: The Founding Partnership"],
    ["O Milagre da Manhã", "The Miracle Morning"],
    ["O Prometeu Americano", "American Prometheus"],
    ["O Treinador de Um Trilhão de Dólares", "Trillion Dollar Coach"],
    ["Crítica da Razão Pura", "Critique of Pure Reason"],
    ["O Mundo de Gelo e Fogo", "The World of Ice and Fire"],
    ["O Sagrado e o Profano", "The Sacred and the Profane"],
    ["Guerrilla Financing", "Guerilla Financing"],
    ["Hit Men", "The Hit Men"],
    # ── Mesmo autor, sem titulo_alt ligando as duas (leitura à mão) e grafias do mesmo título
    ["A Arte de Fazer Acontecer", "Getting Things Done"],
    ["1,000 True Fans", "1000 True Fans"],
    ["O Animal Moral", "The Moral Animal"],
    ["A Geração Ansiosa", "The Anxious Generation"],
    ["O Caminho do Homem Superior", "The Way of the Superior Man"],
    ["Comunicação Não Violenta", "Nonviolent Communication"],
    ["Lições da História", "The Lessons of History"],
    ["Como Evitar Preocupações e Começar a Viver", "How to Stop Worrying and Start Living"],
    ["A Loucura das Massas", "The Madness of Crowds"],
    ["Uma Vida Que Vale a Pena", "The Happiness Hypothesis"],
    ["Cem Anos de Solidão", "One Hundred Years of Solitude"],
    ["O Mito do Empreendedor", "The E-Myth Revisited"],
    ["O Lado Difícil das Situações Difíceis", "The Hard Thing About Hard Things"],
    ["O Segredo", "The Secret"],
    ["Cartas a Lucílio", "Moral Letters to Lucilius"],
    ["A Grande Aposta", "The Big Short"],
    ["A Negação da Morte", "The Denial of Death"],
    ["O Poder do Agora", "The Power of Now"],
    ["How to Make a Few Billion Dollars", "How to Make a Few Billion"],
    ["Um Estranho numa Terra Estranha", "Stranger in a Strange Land"],
    ["Vidas Paralelas", "Vidas Comparadas"],
    ["Cartas aos Acionistas da Berkshire Hathaway", "Cartas de Warren Buffett aos acionistas da Berkshire Hathaway", "Cartas anuais da Berkshire Hathaway", "Berkshire Hathaway Letters to Shareholders", "Warren Buffett's Shareholder Letters", "Warren Buffett Shareholder Letters"],
    ["Running Down a Dream", "Runnin' Down a Dream"],
    ["Expiração", "Exhalation"],
    ["Felicidade por Acaso", "Stumbling on Happiness"],
    ["O Fim da História e o Último Homem", "O Fim da História"],
    ["O Grande Gatsby", "The Great Gatsby"],
    ["A Arte da Resiliência", "The Art of Resilience"],
    ["A Mente Moralista", "The Righteous Mind"],
    ["Memórias do Subsolo", "Notas do Subsolo"],
    ["História da Guerra do Peloponeso", "A Guerra do Peloponeso"],
    ["A Origem da Consciência na Quebra da Mente Bicameral", "The Origin of Consciousness in the Breakdown of the Bicameral Mind"],
    ["From Strength to Strength", "Strength to Strength"],
    ["O Projeto Desfazer", "The Undoing Project"],
    ["Hackers & Painters", "Hackers and Painters"],
    ["Dominando o Ciclo de Mercado", "Dominando o Ciclo do Mercado", "Mastering the Market Cycle"],
    ["A Estrutura da Realidade", "The Fabric of Reality"],
    ["Cartas de um Diabo a Seu Aprendiz", "The Screwtape Letters"],
    ["A Teoria Geral do Emprego, do Juro e da Moeda", "Teoria Geral", "The General Theory of Employment, Interest and Money", "The General Theory"],
    ["Autobiografia de Benjamin Franklin", "The Autobiography of Benjamin Franklin"],
    ["Tribos", "Tribes"],
    ["Ulisses", "Ulysses"],
    ["Disciplina é Destino", "Discipline Is Destiny"],
    ["Diário Estoico", "The Daily Stoic"],
    ["Desbravando a Gestão de Portfólio", "Desbravando o Portfólio", "Pioneering Portfolio Management"],
    ["Greenlights", "Green Lights"],
    ["This Is Your Brain on Birth Control", "Your Brain on Birth Control"],
    ["A Paisagem Moral", "The Moral Landscape"],
    ["A Descendência do Homem", "The Descent of Man"],
    ["Ernest Hemingway on Writing", "Hemingway on Writing"],
    ["A Estrada", "The Road"],
    ["O Conto da Aia", "The Handmaid's Tale"],
    ["A Insustentável Leveza do Ser", "The Unbearable Lightness of Being"],
    ["Cartas a um Jovem Poeta", "Letters to a Young Poet"],
    ["Manual de Epicteto", "Enchiridion", "Encheirídion"],
    ["Principia", "Princípios Matemáticos da Filosofia Natural"],
    ["Cartas aos Acionistas da Amazon", "Cartas aos acionistas de Jeff Bezos", "Amazon Shareholder Letters"],
    ["Minha Luta", "Mein Kampf"],
    ["Das Revoluções das Esferas Celestes", "De Revolutionibus Orbium Coelestium", "De revolutionibus"],
    ["Da Guerra", "On War"],
    ["Count Down", "Countdown"],
    ["Criticism Capture Is More Dangerous Than Audience Capture", "Criticism Capture Is More Warping Than Audience Capture", "Criticism Capture Is More Deranging Than Audience Capture", "Criticism Capture"],
    ["Revolução dos Músculos", "Forever Strong"],
    ["Alegoria da Caverna", "O Mito da Caverna"],
    ["A Expressão das Emoções no Homem e nos Animais", "The Expression of the Emotions in Man and Animals"],
    ["Genealogia da Moral", "The Genealogy of Morals"],
    ["O Livro do Riso e do Esquecimento", "The Book of Laughter and Forgetting"],
    ["O que Aprendi sobre Investimentos com Darwin", "O que eu aprendi com Charles Darwin"],
    ["O Maior Vendedor do Mundo", "The Greatest Salesman in the World"],
    ["Bitcoin White Paper", "White Paper do Bitcoin"],
    ["A Era do Capitalismo de Vigilância", "The Age of Surveillance Capitalism"],
    ["The Art of Impossible", "The Art of the Impossible"],
    ["Meditations for Mortals", "Meditation for Mortals"],
    ["Contra Toda Censura", "Contra Toda a Censura"],
    ["The Easy Way to Stop Smoking", "The Easy Way to Quit Smoking"],
    ["Ricardo III", "Richard III"],
    ["Eu, Robô", "I, Robot"],
    ["O Sol Também se Levanta", "The Sun Also Rises"],
    ["For Sale: Baby Shoes, Never Worn", "For Sale, Baby Shoes, Never Worn"],
    ["Por que é difícil fazer reformas econômicas no Brasil?", "Por que é tão difícil fazer reformas?"],
    ["Anjos e Demônios", "Angels & Demons"],
    ["Discursos", "Discourses"],
    ["Poor Richard's Almanack", "Poor Richard's Almanac"],
    ["A Lógica da Pesquisa Científica", "The Logic of Scientific Discovery"],
    ["O Pensamento Lateral", "Lateral Thinking"],
    ["Autoconfiança", "Self-Reliance"],
    ["Os 11", "Os Onze"],
    ["Uma Breve História do Tempo", "A Brief History of Time"],
    ["Acima do Mercado", "Above The Market"],
    ["Ser e Tempo", "Being and Time"],
    ["Manual do Roteiro", "Screenplay"],
    ["Onde os Sonhos Acontecem", "The Ride of a Lifetime"],
    ["O Fim do Alzheimer", "The End of Alzheimer's"],
    ["Era uma Vez um Sonho", "Hillbilly Elegy"],
    ["A Ciência por Trás de Interestelar", "The Science of Interstellar"],
    ["Ascensão e Queda das Grandes Potências", "The Rise and Fall of the Great Powers"],
    ["Receita Previsível", "Receitas Previsíveis"],
    ["Do Terceiro Mundo para o Primeiro", "From Third World to First"],
    ["The 5AM Club", "The 5 AM Club"],
    ["Carb Back-Loading", "Carb Backloading"],
    ["How Not to Die Alone", "How to Not Die Alone"],
    ["The Essential Scratch and Sniff Guide to Becoming a Wine Expert", "The Essential Scratch & Sniff Guide to Becoming a Wine Expert"],
    ["The Perils of Audience Capture", "On the Perils of Audience Capture"],
    ["Scattered Minds", "Scattered"],
    ["O Poder da Atenção", "Attention Span"],
    ["Justiça", "Justice"],
    ["On the Suffering of the World", "On the Sufferings of the World"],
    ["Courage Is Calling", "A Coragem é Chamar"],
    ["Carta Sétima", "Carta VII"],
    ["Carta a uma Nação Cristã", "Letter to a Christian Nation"],
    ["Perfectly Reasonable Deviations from the Beaten Track", "Perfectly Reasonable Deviations"],
    ["O Diário de um Mago", "The Pilgrimage"],
    ["Colapso", "Collapse"],
    ["Paris é uma Festa", "A Moveable Feast"],
    ["Adeus às Armas", "A Farewell to Arms"],
    ["Da Utilidade e Desvantagem da História para a Vida", "On the Advantage and Disadvantage of History for Life"],
    ["As Crônicas de Gelo e Fogo", "A Song of Ice and Fire"],
    ["O Leão, a Feiticeira e o Guarda-Roupa", "The Lion, the Witch and the Wardrobe"],
    ["Cristianismo Puro e Simples", "Mere Christianity"],
    ["Um Novo Mundo", "A New Earth"],
    ["O Corredor Estreito", "The Narrow Corridor"],
    ["As Origens da Ordem Política", "The Origins of Political Order"],
    ["As Consolações da Filosofia", "The Consolations of Philosophy"],
    ["Dar e Receber", "Give and Take"],
    ["Os Problemas da Filosofia", "The Problems of Philosophy"],
    ["Doutrina das Cores", "Teoria das Cores"],
    ["Paz a Cada Passo", "Peace Is Every Step"],
    ["A Vontade de Crer", "The Will to Believe"],
    ["Viajando com Charley", "Travels with Charley"],
    ["Como o Mundo Funciona", "How the World Really Works"],
    ["Energia e Civilização", "Energy and Civilization"],
    ["Os Ungidos", "A Visão dos Ungidos"],
    ["Eichmann em Jerusalém", "Eichmann in Jerusalem"],
    ["O Fim do Mundo e o Impiedoso País das Maravilhas", "Hard-Boiled Wonderland and the End of the World"],
    ["Mauá: Empresário do Império", "Mauá, Empresário do Império"],
    ["Lobos da Planície", "Wolf of the Plains"],
    ["Eu e Tu", "I and Thou"],
    ["A Sabedoria dos Psicopatas", "The Wisdom of Psychopaths"],
    ["Como Enfrentar o Ódio", "Como Combater o Ódio"],
    ["Conversas com Gestores de Ações Brasileiros", "Conversas com Gestores Brasileiros"],
    ["A Armadilha da Identidade", "The Identity Trap"],
    ["Deixe de Ser Pobre", "Deixa de Ser Pobre"],
    ["A Redoma de Vidro", "The Bell Jar"],
    ["A Lição Final", "The Last Lecture"],
    ["Linguagem, Verdade e Lógica", "Language, Truth and Logic"],
    ["O Coração das Trevas", "Heart of Darkness"],
    ["Narrativas Econômicas", "Narrative Economics"],
    ["A Virtude da Raiva", "The Gift of Anger"],
    ["Por que o Liberalismo Fracassou", "Why Liberalism Failed"],
    ["Matéria Médica", "De Materia Medica"],
    ["No Limite", "On the Edge"],
    ["Virando a Própria Mesa", "Maverick"],
    ["Infiel", "Infidel"],
    ["Utilitarismo", "Utilitarianism"],
    ["Deskbound", "Desk Bound"],
    ["The Adventures of Johnny Bunko", "The Adventures of Johnny Bunco"],
    ["Amoralman", "Amoral Man"],
    ["From Transgender to Transhuman", "Transgender to Transhuman"],
    ["Ramit Sethi's 2007 Guide to Kicking Ass", "Ramit's 2007 Guide to Kicking Ass"],
    ["Is Sauna the Next Big Performance-Enhancing Drug?", "Are Saunas the Next Big Performance-Enhancing Drug?"],
    ["Screw It, Let's Do It", "Screw It, Just Do It"],
    ["The Pmarca Blog Archives", "Pmarca Blog Archive"],
    ["A Monetary and Fiscal History of the United States", "A Monetary and Fiscal History of the United States, 1961-2021"],
]

# Títulos genéricos que são de fato obras diferentes de autores diferentes.
# A regra geral (mesmo título = mesmo livro com metadado ruim) erra aqui:
# Pedro Calmon e Rocha Pombo escreveram cada um a sua "História do Brasil".
# Com um destes títulos, só se mescla o que tem o mesmo autor.
TITULOS_HOMONIMOS = {
    # o livro de Sandra Kahn e Paul Ehrlich e o filme de 1975, citado sem autor
    "Jaws",
    "História do Brasil",
    # biografias de Ashlee Vance (2015) e Walter Isaacson (2023)
    "Elon Musk",
    # o livro do Orwell e a entrada `outro` sem autor, que guarda a carta da
    # Kinea com tema do filme — juntar as duas promoveria o filme a livro
    "1984",
    # a de Homero e "A Odisseia" do Nolan (filme, tipo `outro`)
    "Odisseia",
    # livro e filme (tipo `outro`) com o mesmo nome: juntar promoveria o
    # filme a livro
    "O Senhor dos Anéis",
    "Clube da Luta",
    # discursos de Demóstenes contra Filipe II e, séculos depois, os de
    # Cícero contra Marco Antônio, batizados em homenagem
    "Filípicas",
    # do acervo do Ferriss: livros diferentes com o mesmo título — Caro (2019)
    # e Terkel (1974); Edith Eger (memórias) e Russ Roberts (romance de
    # economia); Waldrop (1992) e Melanie Mitchell ("A Guided Tour")
    "Working",
    "The Choice",
    "Complexity",
    # o filme de 1987 e "Predator: Badlands" (2025); a trilogia do Tolkien e
    # a série "The Rings of Power" — o subtítulo cai na chave e juntava os dois
    "Predator",
    "The Lord of the Rings",
    # Duvidosos revisados pelo Paulo em 21/11/2026: obras diferentes com o
    # mesmo título (a entrada sem autor, quando há, vai pro autor de
    # AUTHOR_FIXES)
    "Hamlet", "Spark", "The Gift", "Kissinger", "Endurance", "Endure",
    "Open", "Blueprint", "True Believer", "Truth", "Mindfulness",
    "The Art of Nonfiction", "Peak", "The Second World War", "Abundance",
    "Tough", "Confidence", "Shift", "Adrift", "Chaos", "Henry V", "The Bear",
    "Leadership", "Principia Mathematica", "The First World War", "Outraged",
    "The Secret History",
    # 28/11/2026: a entrada sem autor é OUTRA obra, e o --auto a entregava ao
    # autor da homônima. O romance de Dostoiévski e o artigo de Gary Becker;
    # o livro bíblico e o romance de Leon Uris; o livro sobre a McKinsey
    # (Duff McDonald) e o thriller de John Grisham; um paper da Kinea e
    # Kafka; a conquista espanhola e o livro de Roger Crowley.
    "Crime and Punishment", "Êxodo", "The Firm", "Metamorfose", "Conquistadores",
}

# Entradas que precisam de decisão humana e que o script não tenta consertar.
REVISAR_MANUAL = {}


def sem_acento(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn"
    )


NUMEROS = {"one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6",
           "seven": "7", "eight": "8", "nine": "9", "ten": "10", "quatro": "4"}


def slug_titulo(titulo: str) -> str:
    """Chave de comparação: sem subtítulo, sem acento, sem pontuação e sem
    artigo inicial."""
    t = titulo.split(":")[0]
    t = re.split(r"\s+[-–—]\s+", t)[0]
    t = sem_acento(t).lower()
    t = re.sub(r"[^\w\s]", " ", t)
    # número por extenso: "The Four-Hour Chef" e "The 4-Hour Chef"
    t = re.sub(r"\b(" + "|".join(NUMEROS) + r")\b", lambda m: NUMEROS[m.group(1)], t)
    t = re.sub(r"\s+", " ", t).strip()
    # Artigo inicial não distingue livro: "A Psicologia Financeira" e
    # "Psicologia Financeira" ficavam em grupos separados e nunca se fundiam.
    return re.sub(r"^(a|o|as|os|um|uma|the|an)\s+", "", t)


def sobrenomes(autor: str) -> set[str]:
    """Último nome de cada autor. Comparar o nome inteiro juntava homônimos
    pelo prenome: o "Hamlet" de William Faulkner com o de William Shakespeare."""
    normal = re.sub(r"[^\w\s,/&]", " ", sem_acento(autor).lower())
    return {p.split()[-1] for p in re.split(r"\s+e\s+|\s+and\s+|[,/&]", normal) if p.split()}


# Pessoas diferentes com o mesmo primeiro e último nome: a chave delas é o
# nome inteiro. Michael S. Malone (jornalista de tecnologia) e Michael P.
# Malone (historiador, biógrafo de James J. Hill).
NOME_INTEIRO = {"Michael P. Malone"}


def chave_autor(autor: str) -> str:
    """Primeiro + último token — junta 'Nassim Taleb' e 'Nassim Nicholas Taleb'.

    Nomes com mais de um autor ficam de fora dessa aproximação: colapsar
    'Neil Howe e William Strauss' em (neil, strauss) o fundiria com
    'Neil Strauss', que é outra pessoa.
    """
    normal = re.sub(r"[^\w\s]", " ", sem_acento(autor).lower())
    tokens = normal.split()
    if not tokens:
        return ""
    if autor in NOME_INTEIRO or re.search(r"\b(e|and|com)\b|,|&", sem_acento(autor).lower()):
        return " ".join(tokens)
    return f"{tokens[0]} {tokens[-1]}" if len(tokens) > 1 else tokens[0]


def limpa_autor(autor):
    """Autor exibível, ou None quando o episódio não disse quem escreveu."""
    if not autor:
        return None
    a = autor.strip()
    if AUTOR_VAZIO.match(a):
        return None
    a = PARENTESE_FINAL.sub("", a).strip()
    return a or None


def escolhe_forma(counter: Counter) -> str:
    """Forma mais frequente do nome. Empate → a mais completa; depois alfabética."""
    return min(counter.items(), key=lambda kv: (-kv[1], -len(kv[0]), kv[0]))[0]


# ----------------------------------------------------------------- plano ----

def chave_titulo_inteiro(titulo: str) -> str:
    """Título inteiro, com subtítulo, sem acento, caixa nem pontuação."""
    t = sem_acento(titulo).lower()
    t = re.sub(r"[^\w\s]", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def autor_que_cobre(autores: list[str]) -> str | None:
    """O nome que contém todos os outros ("Sheryl Sandberg e Adam Grant" cobre
    "Sheryl Sandberg"), ou None se não há autor ou se eles divergem."""
    if not autores:
        return None
    tokens = {a: set(re.sub(r"[^\w\s]", " ", sem_acento(a).lower()).split()) for a in autores}
    maior = max(autores, key=lambda a: len(tokens[a]))
    if all(tokens[a] <= tokens[maior] for a in autores):
        return maior
    return None


def obvio(chave: str, membros: list[dict], autores: list[str], unico: str | None) -> bool:
    """Fusão que não precisa de leitura humana:
    - par PT/EN que já está em ALIASES (alguém já decidiu), desde que os
      autores não divirjam: o alias vale pelo título, e um "Princípios" de
      outro autor entraria no do Ray Dalio com o autor apagado;
    - mesmo tipo (nada de livro com filme) e
      - um autor só (ou coautoria que um nome cobre), ou
      - ninguém com autor, mas o título inteiro igual (só caixa, acento e
        pontuação mudam): "Cartas" sem autor e "Cartas: ..." sem autor podem
        ser livros diferentes.
    Autores que divergem ("Jaws" de Benchley e de outro) ficam pra leitura."""
    if chave.startswith("alias:"):
        return not autores or unico is not None
    if len({m["tipo"] for m in membros}) > 1:
        return False
    if autores:
        return unico is not None
    return len({chave_titulo_inteiro(m["titulo"]) for m in membros}) == 1


# Grupos que o modo automático deixou pra leitura (preenchido por monta_plano).
duvidosos: list[list[dict]] = []


def monta_plano(livros, so_obvios=False):
    """Decide tudo em memória, a partir do snapshot. Não escreve nada.

    so_obvios: só as fusões de `obvio()`; as outras vão pra `duvidosos` e
    ficam como estão (nem o canônico delas muda)."""
    nao_livro_slugs = {slug_titulo(t) for t in NAO_LIVRO_TITULOS}
    # por chave (sem artigo, acento, subtítulo), não pelo texto exato
    autor_por_slug = {slug_titulo(t): a for t, a in AUTHOR_FIXES.items()}
    homonimos = {slug_titulo(t) for t in TITULOS_HOMONIMOS}

    estado = {}
    for l in livros:
        titulo = (l["titulo"] or "").strip()
        titulo = TITLE_FIXES.get(titulo, titulo)

        # A evidência de "não é livro" mora no campo autor ("Não especificado
        # (filme)") — que este mesmo script zera. Então `tipo` já gravado no
        # banco tem a palavra final: uma vez 'outro', continua 'outro'. Sem
        # isso a segunda execução promoveria os filmes de volta a livro.
        eh_outro = (
            (l.get("tipo") or "livro") == "outro"
            or slug_titulo(titulo) in nao_livro_slugs
            or bool(NAO_LIVRO.search(l.get("autor") or ""))
            or bool(NAO_LIVRO.search(l["titulo"] or ""))
        )
        autor = None if eh_outro else limpa_autor(l.get("autor"))
        # O normalize_pessoas pula o livro quando o mesmo título já existe com
        # o nome certo ("Os Quatro Compromissos" de Dom e de Don Miguel Ruiz):
        # aqui as duas entradas passam a ter o mesmo autor e se fundem.
        if autor:
            autor = GRAFIA_CERTA.get(autor, autor)
        # só livro: filme não tem autor, e a chave sem artigo junta "A Odisseia"
        # (o filme) com "Odisseia" (Homero)
        correcao = autor_por_slug.get(slug_titulo(titulo))
        # em título homônimo a correção só vale pra grafia do mesmo autor: o
        # "Jaws" de Peter Benchley não pode virar o de Kahn e Ehrlich
        outro_autor = (
            slug_titulo(titulo) in homonimos and autor
            and not sobrenomes(autor) & sobrenomes(correcao or "")
        )
        if correcao and not eh_outro and not outro_autor:
            autor = correcao

        estado[l["id"]] = {
            "id": l["id"],
            "titulo_orig": l["titulo"],
            "autor_orig": l.get("autor"),
            "titulo": titulo,
            "autor": autor,
            "tipo": "outro" if eh_outro else "livro",
            "tipo_orig": l.get("tipo") or "livro",
            "titulo_alt": list(l.get("titulo_alt") or []),
            "titulo_alt_orig": sorted(set(l.get("titulo_alt") or [])),
            "citacoes": len(l.get("episode_livros") or []),
        }

    # --- canonização de autor: a forma mais usada vence entre as variantes ---
    formas = defaultdict(Counter)
    for e in estado.values():
        if e["autor"]:
            formas[chave_autor(e["autor"])][e["autor"]] += e["citacoes"] or 1
    canonico_autor = {k: escolhe_forma(c) for k, c in formas.items()}
    for e in estado.values():
        if e["autor"]:
            e["autor"] = canonico_autor[chave_autor(e["autor"])]

    # --- agrupamento pra merge ---
    alias_de = {}
    for grupo in ALIASES:
        chave = f"alias:{slug_titulo(grupo[0])}"
        for titulo in grupo:
            alias_de[slug_titulo(titulo)] = chave
    ordem_alias = {slug_titulo(t): i for g in ALIASES for i, t in enumerate(g)}

    # Entradas que viram duas obras ficam fora de merge e update — elas deixam
    # de existir e são substituídas pelas obras separadas.
    splits = [
        (e, SPLITS[e["titulo_orig"]])
        for e in estado.values()
        if e["titulo_orig"] in SPLITS
    ]
    ids_split = {e["id"] for e, _ in splits}

    grupos = defaultdict(list)
    for e in estado.values():
        if e["id"] in ids_split:
            continue
        slug = slug_titulo(e["titulo"])
        chave = alias_de.get(slug, slug)
        if slug in homonimos:
            # livro e filme homônimos nunca se juntam, nem com autor vazio
            chave = f"{chave}|{e['tipo']}|{chave_autor(e['autor']) if e['autor'] else ''}"
        grupos[chave].append(e)

    merges, incertos = [], []
    duvidosos.clear()
    for chave, membros in grupos.items():
        if len(membros) < 2:
            continue

        # Mesmo título com autores diferentes é quase sempre metadado ruim, não
        # dois livros distintos. Mescla assim mesmo e mostra os dois nomes
        # separados por " / " — a incerteza fica visível na UI em vez de o
        # script fingir que sabe qual está certo.
        autores = sorted({m["autor"] for m in membros if m["autor"]})

        if so_obvios:
            # Filme e livro do mesmo nome ficam separados: só os livros do
            # grupo se juntam ("Duna" de Herbert com "Duna" sem autor), e o
            # filme continua sendo filme.
            so_livros = [m for m in membros if m["tipo"] == "livro"]
            # (vale pra ALIASES também: "A Prophet", o filme, tem a mesma
            # chave de "The Prophet" e entraria no "O Profeta")
            if so_livros and len(so_livros) < len(membros):
                membros = so_livros
                if len(membros) < 2:
                    continue
                autores = sorted({m["autor"] for m in membros if m["autor"]})
            unico = autor_que_cobre(autores)
            if not obvio(chave, membros, autores, unico):
                # grupo só de filmes não aparece no site: nem vai pra leitura
                if so_livros:
                    duvidosos.append(membros)
                continue
            # coautoria ("Sandberg" e "Sandberg e Grant"): fica o nome completo
            autores = [unico] if unico else []

        preferido = None
        if chave.startswith("alias:"):
            # O título que fica é o primeiro da linha de ALIASES (o brasileiro),
            # mas a ENTRADA que fica é a mais citada: é dela o endereço
            # /livro/<slug> que já circula, e slug nunca é reescrito. Antes
            # ficava a do primeiro título, e "Getting Things Done" (39
            # citações) sumia pra dar lugar a "A Arte de Fazer Acontecer" (1).
            membros.sort(key=lambda m: (ordem_alias.get(slug_titulo(m["titulo"]), 99), -m["citacoes"]))
            preferido = membros[0]["titulo"]
            membros.sort(key=lambda m: -m["citacoes"])
        else:
            # mesmo título: fica a forma sem subtítulo e, entre essas, a mais
            # citada. "Mais curto" sozinho tirava o artigo ("O Padrão Bitcoin"
            # virava "Padrão Bitcoin") desde que a chave passou a ignorá-lo.
            def tem_subtitulo(m):
                return bool(re.search(r":|\s[-–—]\s", m["titulo"]))

            membros.sort(
                key=lambda m: (tem_subtitulo(m), -m["citacoes"], len(m["titulo"]))
            )

        canonico, duplicatas = membros[0], membros[1:]
        if preferido and canonico["titulo"] != preferido:
            canonico["titulo_alt"].append(canonico["titulo"])
            canonico["titulo"] = preferido
        canonico["autor"] = " / ".join(autores) if autores else None
        if len(autores) > 1:
            incertos.append(canonico)
        for d in duplicatas:
            if d["titulo"] != canonico["titulo"]:
                canonico["titulo_alt"].append(d["titulo"])
            # os títulos que a duplicata já tinha absorvido também vêm junto
            canonico["titulo_alt"].extend(d["titulo_alt"])
        # Só continua sendo 'outro' se nenhum membro do grupo era livro: "A
        # Grande Aposta" existe como livro do Michael Lewis e como filme, e a
        # entrada do filme não pode contaminar a do livro.
        canonico["tipo"] = "outro" if all(m["tipo"] == "outro" for m in membros) else "livro"
        merges.append((canonico, duplicatas))

    ids_removidos = {d["id"] for _, dups in merges for d in dups}

    updates = []
    for e in estado.values():
        if e["id"] in ids_removidos or e["id"] in ids_split:
            continue
        campos = {}
        if e["titulo"] != e["titulo_orig"]:
            campos["titulo"] = e["titulo"]
        if e["autor"] != e["autor_orig"]:
            campos["autor"] = e["autor"]
        if e["tipo"] != e["tipo_orig"]:
            campos["tipo"] = e["tipo"]
        alt = sorted(set(e["titulo_alt"]))
        if alt and alt != e["titulo_alt_orig"]:
            campos["titulo_alt"] = alt
        if campos:
            updates.append((e, campos))

    return estado, splits, merges, incertos, updates


# --------------------------------------------------------------- relatório ---

def imprime_plano(estado, splits, merges, incertos, updates):
    outros = [e for e in estado.values() if e["tipo"] == "outro"]
    print(f"\n=== NÃO SÃO LIVROS ({len(outros)}) ===")
    for e in sorted(outros, key=lambda e: e["titulo"]):
        print(f"  · {e['titulo']}  ←  autor original: {e['autor_orig']}")

    zerados = [
        e for e in estado.values()
        if e["autor"] is None and e["autor_orig"] and e["tipo"] == "livro"
    ]
    print(f"\n=== AUTOR VIRA NULL ({len(zerados)}) ===")
    for e in sorted(zerados, key=lambda e: e["titulo"]):
        print(f"  · {e['titulo']}  ←  \"{e['autor_orig']}\"")

    renomeados = [
        e for e in estado.values()
        if e["autor"] and e["autor_orig"] and e["autor"] != e["autor_orig"]
    ]
    print(f"\n=== AUTOR CANONIZADO ({len(renomeados)}) ===")
    for e in sorted(renomeados, key=lambda e: e["titulo"]):
        print(f"  · {e['titulo']}: \"{e['autor_orig']}\" → \"{e['autor']}\"")

    retitulados = [e for e in estado.values() if e["titulo"] != e["titulo_orig"]]
    print(f"\n=== TÍTULO CORRIGIDO ({len(retitulados)}) ===")
    for e in retitulados:
        print(f"  · \"{e['titulo_orig']}\" → \"{e['titulo']}\"")

    print(f"\n=== MERGES ({len(merges)}) ===")
    for canonico, duplicatas in merges:
        total = canonico["citacoes"] + sum(d["citacoes"] for d in duplicatas)
        plural = "citação" if total == 1 else "citações"
        print(f"  ✔ {canonico['titulo']} — {canonico['autor'] or 'sem autor'} "
              f"({total} {plural} após merge)")
        for d in duplicatas:
            print(f"      absorve: \"{d['titulo']}\" / {d['autor_orig']} "
                  f"({d['citacoes']} cit.)")

    print(f"\n=== SPLITS ({len(splits)}) ===")
    for e, alvos in splits:
        print(f"  ✂ \"{e['titulo_orig']}\" ({e['citacoes']} cit.) vira:")
        for titulo, autor in alvos:
            print(f"      {titulo} — {autor}")

    print(f"\n=== AUTORIA INCERTA — MERGE COM OS DOIS NOMES ({len(incertos)}) ===")
    for e in incertos:
        print(f"  ? {e['titulo']} → autor: \"{e['autor']}\"")

    pendentes = [e for e in estado.values() if e["titulo_orig"] in REVISAR_MANUAL]
    print(f"\n=== REVISAR À MÃO ({len(pendentes)}) ===")
    for e in pendentes:
        print(f"  ? {e['titulo_orig']}: {REVISAR_MANUAL[e['titulo_orig']]}")

    absorvidos = {d["id"] for _, ds in merges for d in ds}
    citacoes_extra = Counter()
    for canonico, duplicatas in merges:
        citacoes_extra[canonico["id"]] = sum(d["citacoes"] for d in duplicatas)

    ids_split = {e["id"] for e, _ in splits}
    # Cada split troca uma entrada por N obras — todas visíveis se a original era.
    novos_por_split = sum(
        len(alvos) for e, alvos in splits if e["citacoes"] > 0
    )

    sobrevivem = [
        e for e in estado.values()
        if e["id"] not in absorvidos and e["id"] not in ids_split
    ]
    livros_depois = [e for e in sobrevivem if e["tipo"] == "livro"]
    # O site só mostra livro com pelo menos uma citação — é esse número que
    # dá pra comparar com o que está no ar hoje.
    visiveis = [
        e for e in livros_depois if e["citacoes"] + citacoes_extra[e["id"]] > 0
    ]
    visiveis_hoje = len([
        e for e in estado.values()
        if e["citacoes"] > 0 and e["tipo_orig"] == "livro"
    ])

    print("\n=== RESUMO ===")
    print(f"  entradas hoje:          {len(estado)}")
    print(f"  removidas por merge:    {len(absorvidos)}")
    print(f"  marcadas como 'outro':  {len(outros)}")
    print(f"  updates de campo:       {len(updates)}")
    print(f"  splits:                 {len(splits)} (+{novos_por_split} obras)")
    print(f"  no site: {visiveis_hoje} → {len(visiveis) + novos_por_split} livros")


def imprime_duvidosos():
    print(f"\n=== DUVIDOSOS: FICAM PRA LEITURA ({len(duvidosos)}) ===")
    for membros in sorted(duvidosos, key=lambda g: -sum(m["citacoes"] for m in g)):
        print("  ? " + "  ×  ".join(
            f"\"{m['titulo']}\" / {m['autor'] or 'sem autor'} ({m['tipo']}, {m['citacoes']} cit.)"
            for m in membros))


# ---------------------------------------------------------------- execução ---

def busca_ou_cria(titulo: str, autor):
    """ID do livro com esse título/autor, criando se não existir.

    Não dá pra usar upsert: `UNIQUE(titulo, autor)` não pega duas linhas com
    autor NULL, porque no Postgres NULL nunca colide com NULL.
    """
    q = supabase.table("livros").select("id").eq("titulo", titulo)
    q = q.is_("autor", "null") if autor is None else q.eq("autor", autor)
    achado = q.execute()
    if achado.data:
        return achado.data[0]["id"]
    criado = supabase.table("livros").insert(
        {"titulo": titulo, "autor": autor, "tipo": "livro"}
    ).execute()
    return criado.data[0]["id"]


def aplica_splits(splits):
    print("\n=== APLICANDO SPLITS ===")
    for e, alvos in splits:
        rels = supabase.table("episode_livros").select("*").eq(
            "livro_id", e["id"]
        ).execute()

        for titulo, autor in alvos:
            novo_id = busca_ou_cria(titulo, autor)
            for rel in rels.data:
                # Cada obra herda o contexto e o timestamp da citação original:
                # foi uma menção só, cobrindo as duas.
                supabase.table("episode_livros").upsert(
                    {
                        "episode_id": rel["episode_id"],
                        "livro_id": novo_id,
                        "contexto": rel.get("contexto"),
                        "timestamp_seg": rel.get("timestamp_seg"),
                    },
                    on_conflict="episode_id,livro_id",
                ).execute()
            print(f"  {e['titulo_orig']} → {titulo}")

        supabase.table("episode_livros").delete().eq("livro_id", e["id"]).execute()
        supabase.table("livros").delete().eq("id", e["id"]).execute()


def herda(canonico_id, duplicata_id):
    """Capa, descrição e título original que só a duplicata tem passam pro
    canônico: a linha dela é apagada, e o livro ficava sem capa."""
    campos = "capa_url, descricao, titulo_original"
    try:
        fica = supabase.table("livros").select(campos).eq("id", canonico_id).execute().data
        sai = supabase.table("livros").select(campos).eq("id", duplicata_id).execute().data
        if not fica or not sai:
            return
        falta = {k: v for k, v in sai[0].items() if v and not fica[0].get(k)}
        if falta:
            supabase.table("livros").update(falta).eq("id", canonico_id).execute()
    except Exception as err:
        print(f"  (não herdou capa/descrição de {duplicata_id}: {err})")


def aplica_merges(merges):
    print("\n=== APLICANDO MERGES ===")
    for canonico, duplicatas in merges:
        for d in duplicatas:
            herda(canonico["id"], d["id"])
            rels = supabase.table("episode_livros").select("*").eq(
                "livro_id", d["id"]
            ).execute()

            for rel in rels.data:
                existente = supabase.table("episode_livros").select("*").eq(
                    "episode_id", rel["episode_id"]
                ).eq("livro_id", canonico["id"]).execute()

                if existente.data:
                    # Já há citação nesse episódio: fica a que tem contexto.
                    atual = existente.data[0]
                    if not atual.get("contexto") and rel.get("contexto"):
                        supabase.table("episode_livros").update({
                            "contexto": rel["contexto"],
                            "timestamp_seg": rel.get("timestamp_seg"),
                        }).eq("episode_id", rel["episode_id"]).eq(
                            "livro_id", canonico["id"]
                        ).execute()
                    supabase.table("episode_livros").delete().eq(
                        "episode_id", rel["episode_id"]
                    ).eq("livro_id", d["id"]).execute()
                else:
                    supabase.table("episode_livros").update(
                        {"livro_id": canonico["id"]}
                    ).eq("episode_id", rel["episode_id"]).eq(
                        "livro_id", d["id"]
                    ).execute()

            supabase.table("livros").delete().eq("id", d["id"]).execute()
            print(f"  {canonico['titulo']} ← {d['titulo']}")


def aplica_updates(updates):
    print("\n=== APLICANDO UPDATES ===")
    for e, campos in updates:
        try:
            supabase.table("livros").update(campos).eq("id", e["id"]).execute()
            print(f"  {e['titulo']}: {campos}")
        except Exception as err:
            print(f"  FALHOU {e['titulo']}: {err}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true",
                        help="executa as mudanças (sem esta flag é só dry-run)")
    parser.add_argument("--auto", action="store_true",
                        help="só as fusões óbvias (ver obvio()); as duvidosas ficam listadas "
                             "pro Paulo e o painel as conta. Com --apply, grava.")
    parser.add_argument("--sem-deploy", action="store_true",
                        help="com --apply: não pede deploy (a rotina de domingo pede um só no fim)")
    args = parser.parse_args()

    try:
        linhas = todas(lambda: supabase.table("livros").select(
            "id, titulo, autor, tipo, titulo_alt, episode_livros(episode_id)"
        ).order("id"))
        migrado = True
    except Exception:
        # Sem a migração ainda: dá pra ver o plano, não dá pra aplicar.
        linhas = todas(lambda: supabase.table("livros").select(
            "id, titulo, autor, episode_livros(episode_id)"
        ).order("id"))
        migrado = False

    estado, splits, merges, incertos, updates = monta_plano(linhas, so_obvios=args.auto)
    imprime_plano(estado, splits, merges, incertos, updates)
    if args.auto:
        imprime_duvidosos()

    if not migrado:
        print("\nAs colunas `tipo` e `titulo_alt` ainda não existem no banco.")
        print("Rode supabase/migrations/001_normalize_livros.sql antes de aplicar.")

    if not args.apply:
        print("\nDRY-RUN — nada foi gravado. Rode com --apply pra executar.")
        return

    if not migrado:
        print("\nAbortando: migração pendente.")
        return

    aplica_splits(splits)
    aplica_merges(merges)
    aplica_updates(updates)
    import etapas
    etapas.registra("normalize", fusoes=len(merges), removidos=sum(len(d) for _, d in merges),
                    duvidosos=len(duvidosos) if args.auto else None)

    if not args.sem_deploy:
        from flows.atualizar_site import main as atualizar_site
        atualizar_site()

    final = supabase.table("livros").select("id", count="exact").execute()
    livros = supabase.table("livros").select(
        "id", count="exact"
    ).eq("tipo", "livro").execute()
    print(f"\n=== FINAL: {final.count} entradas, {livros.count} livros ===")
    # NÃO rodar backfill_temas depois do reprocessamento: ele sobrescreve
    # livros.temas (temas do livro, vindos da extração) com as tags dos
    # episódios.
    print("Próximo passo: `python -m flows.backfill_capas`.")


if __name__ == "__main__":
    main()
