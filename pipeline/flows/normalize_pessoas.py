"""
Unifica as grafias de uma pessoa: "Felipe SantAna" vira "Felipe Sant'Ana".

A extração escreve o nome como ouviu, episódio a episódio, e cada grafia vira
uma pessoa no site: dividia os placares de quem mais cita, o filtro da estante
e a busca. Corrige nos três lugares onde o nome mora: `episode_livros.quem_citou`,
`episodes.convidados` e `livros.autor`.

A lista é conferida à mão, de propósito: por semelhança de texto, Rodrigo
Barbosa e Rodrigo Barros seriam a mesma pessoa. Grafia nova entra em ALIASES.
Roda sozinho no fim de `reprocessar_batch --coletar`.

Uso:
    python -m flows.normalize_pessoas           # só mostra
    python -m flows.normalize_pessoas --apply
"""

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from load.supabase import supabase, todas

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

# nome certo -> grafias a trocar
ALIASES = {
    "Felipe Sant'Ana": ["Felipe San'tAna", "Felipe Sant'Anna", "Felipe SantAna", "Felipe SantAnna", "Felipe Santana"],
    "Sérgio Sacani": ["Sergio Sacani"],
    "Fábio Fares": ["Fabio Fares"],
    "Heni Ozi Cukier": ["Heni Ozi Cukier (Professor HOC)", "Professor HOC"],
    "Duda Vieira": ["Duda Viera"],
    "Charles Wicz": ["Charles Wics"],
    "Ju Fraccaroli": ["Ju Fracaroli"],
    "Junior das Neves": ["Junior Das Neves"],
    "Mário Trentim": ["Mario Trentim"],
    "Natália Beauty": ["Natalia Beauty"],
    "Roberta Carbonari": ["Roberta Carbonari Muzy"],
    "Luciano Bruno": ["Dr. Luciano Bruno"],
    # 21/11/2026: pares do relatório de pendências (fica a grafia mais usada)
    "Alex O'Connor": ["Alex O’Connor"],
    "Alex Marson": ["Dr. Alex Marson"],
    "Alok Kanojia": ["Dr. Alok Kanojia (Dr. K)", "Dr K"],
    "Andrew Huberman": ["Dr Andrew Huberman"],
    "Mike Israetel": ["Dr Mike Israetel"],
    "Rhonda Patrick": ["Dr Rhonda Patrick"],
    "Julie Smith": ["Dr. Julie Smith"],
    "Arthur Brooks": ["Arthur C. Brooks"],
    "Daniel H. Pink": ["Daniel Pink"],
    "Jordan Peterson": ["Jordan B. Peterson"],
    "Kevin J. Tracey": ["Kevin Tracey"],
    "Richard Reeves": ["Richard V. Reeves"],
    "Scott H Young": ["Scott Young"],
    "Peter C. Brown": ["Peter C Brown"],
    "Mike Maples Jr.": ["Mike Maples, Jr."],
    "Aleksandr Soljenítsin": ["Aleksandr Solzhenitsyn"],
    "Baruch Spinoza": ["Baruch Espinosa", "Baruch Espinoza"],
    "Chip Heath e Dan Heath": ["Chip Heath, Dan Heath"],
    "Ezra Klein e Derek Thompson": ["Ezra Klein, Derek Thompson"],
    "Eric Kandel, Thomas Jessell e James Schwartz": ["Eric Kandel, Thomas Jessell, James Schwartz"],
    # 28/11/2026: grafias de autor (levantamento de duplicatas)
    "Nassim Nicholas Taleb": ["Nassim Taleb"],
    "Platão": ["Plato"],
    "Marco Aurélio": ["Marcus Aurelius"],
    "Fiódor Dostoiévski": ["Dostoiévski"],
    "Nicolau Maquiavel": ["Maquiavel"],
    "Tomás de Aquino": ["São Tomás de Aquino"],
    "Euclides": ["Euclid"],
    "Friedrich Hayek": ["F. A. Hayek"],
    "Tony Robbins": ["Anthony Robbins"],
    "Clayton Christensen": ["Clay Christensen"],
    "Philip Fisher": ["Phil Fisher"],
    "Edward O. Thorp": ["Edward Thorp", "Ed Thorp"],
    "William B. Irvine": ["William Irvine"],
    "Claude C. Hopkins": ["Claude Hopkins"],
    "Iain M. Banks": ["Iain Banks"],
    "Jiddu Krishnamurti": ["J. Krishnamurti"],
    "M. Mitchell Waldrop": ["Mitchell Waldrop"],
    "Don Miguel Ruiz": ["Dom Miguel Ruiz"],
    "Robert Kegan": ["Bob Kegan"],
    "James Stockdale": ["Jim Stockdale"],
    "Ashlee Vance": ["Ashley Vance"],
    "Elena Landau": ["Helena Landau"],
    "Nilton Bonder": ["Milton Bonder"],
    "Edward O. Wilson": ["E. O. Wilson"],
    "Terrence Real": ["Terry Real"],
    "Fabio Giambiagi": ["Fábio Giambiagi"],
    "Itamar Vieira Junior": ["Itamar Vieira Júnior"],
    "Mario Sergio Cortella": ["Mário Sérgio Cortella"],
    "Samuel Pessôa": ["Samuel Pessoa"],
    "Luiz Philippe de Orléans e Bragança": ["Luiz Philippe de Orleans e Bragança"],
    "Carlos Eduardo Ribeiro Lemos": ["Carlos Eduardo Lemos"],
    "Elting E. Morison": ["Elting Morison"],
    "Clóvis de Barros Filho": ["Clóvis de Barros"],
    "Brian Jay Jones": ["Brian J. Jones"],
    # mesmas pessoas, só muda o separador ou a ordem (o alias vale pra string inteira do campo)
    "Fabio Giambiagi e Gustavo Franco": ["Gustavo Franco e Fábio Giambiagi"],
    "Eric Schmidt, Henry Kissinger e Daniel Huttenlocher": ["Henry Kissinger, Eric Schmidt"],
    "Neil Gaiman e Terry Pratchett": ["Terry Pratchett e Neil Gaiman"],
    "Robert Kiyosaki e Donald Trump": ["Donald Trump e Robert Kiyosaki"],
    "Erik Brynjolfsson e Andrew McAfee": ["Andrew McAfee e Erik Brynjolfsson"],
    "Florian Bartunek, Juliana Napolitano e Pierre Moreau": ["Florian Bartunek e Juliana Napolitano"],
}

CANONICO = {grafia: certo for certo, grafias in ALIASES.items() for grafia in grafias}

# Pessoas diferentes de nome parecido: o relatório de pendências não as sugere.
PESSOAS_DIFERENTES = [
    {"Rodrigo Barbosa", "Rodrigo Barros"},
    {"Neil Strauss", "Neil Howe e William Strauss"},
    {"Adam Lane Smith", "Adam Smith"},
    {"Christopher Booker", "Christopher Zook"},
    {"George Bridgman", "George Friedman"},
    {"John Keegan", "John Keenan"},
    {"Jordan Hall", "Jordan Shallow"},
    {"Mark Rober", "Mark Roberge"},
    {"Michael Blevins", "Michael Levin"},
    {"Robert Greene", "Robert Greenleaf"},
    {"Stephen Cave", "Stephen Covey"},
    {"Stephen Hawking", "Stephen King"},
    # 28/11/2026: levantamento de duplicatas
    {"Valter Longo", "Walter Longo"},
    {"Kamal Ravikant", "Naval Ravikant"},
    {"Tim Ferriss", "Timothy Ferris"},
    {"Brian Johnson", "Bryan Johnson"},
    {"Thomas Wolfe", "Tom Wolfe"},
    {"Dan Simmons", "Daniel Simons"},
    {"JL Collins", "Jim Collins"},
    {"Ben Shapiro", "Beth Shapiro"},
    {"Keith Cooper", "Kenneth Cooper"},
    {"C.L.R. James", "Clive James"},
    {"Eddie Jones", "Edward Jones"},
    {"C.S. Lewis", "Sinclair Lewis"},
]


def citacoes(aplicar: bool) -> int:
    n = 0
    for grafia, certo in CANONICO.items():
        linhas = supabase.table("episode_livros").select("episode_id").eq("quem_citou", grafia).execute().data
        n += len(linhas)
        if linhas and aplicar:
            supabase.table("episode_livros").update({"quem_citou": certo}).eq("quem_citou", grafia).execute()
    return n


def convidados(aplicar: bool) -> int:
    n = 0
    episodios = todas(lambda: supabase.table("episodes").select("id, convidados").order("id"))
    for e in episodios:
        atual = e.get("convidados") or []
        novo = list(dict.fromkeys(CANONICO.get(c.strip(), c) for c in atual))
        if novo != atual:
            n += 1
            if aplicar:
                supabase.table("episodes").update({"convidados": novo}).eq("id", e["id"]).execute()
    return n


def autores(aplicar: bool) -> int:
    n = 0
    for grafia, certo in CANONICO.items():
        for l in supabase.table("livros").select("id, titulo").eq("autor", grafia).execute().data:
            # (titulo, autor) é único: se o livro já existe com o nome certo,
            # é fusão de livros, e quem decide é o normalize_livros
            existe = supabase.table("livros").select("id").eq("titulo", l["titulo"]).eq("autor", certo).execute().data
            if existe:
                print(f"  ⚠️ {l['titulo']}: já existe com {certo}; ver normalize_livros")
                continue
            n += 1
            if aplicar:
                supabase.table("livros").update({"autor": certo}).eq("id", l["id"]).execute()
    return n


def main(aplicar: bool = True):
    print("=== PESSOAS ===")
    print(f"  citações: {citacoes(aplicar)}")
    print(f"  episódios com convidado: {convidados(aplicar)}")
    print(f"  livros com autor: {autores(aplicar)}")
    if not aplicar:
        print("Nada foi gravado. Rode com --apply pra executar.")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--apply", action="store_true")
    main(p.parse_args().apply)
