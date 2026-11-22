"""
Reprocessa episódios já salvos com o extrator atual, via Batch API.

Por que lote: a sync é assíncrona por natureza (ninguém espera a resposta), e
a Batch API custa metade. Em troca o resultado leva de minutos a algumas horas.

Por que reprocessar: os episódios no banco foram extraídos com Haiku e com a
transcrição cortada em 150 mil caracteres — 29 dos 66 perderam o final. Num
teste direto, o mesmo episódio rendeu 2 obras no extrator antigo e 12 no atual.

As transcrições estão salvas em `episodes.transcricao`, então isto não depende
do YouTube (que bloqueia IP de datacenter).

Uso:
    python -m flows.reprocessar_batch --estimar        # custo, sem enviar
    python -m flows.reprocessar_batch --enviar [--limite N]
    python -m flows.reprocessar_batch --coletar <batch_id>

Na assinatura (sem custo de API): `--exportar --novos` grava o prompt de cada
episódio pendente em respostas/assinatura/; a rotina de domingo lê cada um
com o Claude da assinatura e escreve <id>.json ao lado; `--do-assinatura`
valida e grava. O que falhar continua `pending` e vai pro lote da API.
"""

import argparse
import json
import os
import sys
import time
import unicodedata
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv
load_dotenv()

import jsonschema
from anthropic import Anthropic

import etapas
from extract.youtube import fetch_descricoes
from load.supabase import grava_campos_ia, supabase, upsert_livros
from transform.claude import (
    MODELO_PADRAO, OUTPUT_SCHEMA, VERSAO_PROMPT, confere_modelo, extrai_json,
    extrator, monta_params, preco,
)

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

client = Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))

# Preço do modelo em uso (tabela em transform/claude.py). Em lote, metade.
USD_IN, USD_OUT = preco()
DESCONTO_LOTE = 0.5
USD_BRL = 5.5

# Toda resposta paga da API é salva aqui assim que chega, antes de qualquer
# gravação no banco. Assim, uma falha na gravação, uma mudança de ideia ou a
# vontade de reler o resultado nunca obriga a pagar a chamada de novo.
CACHE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "respostas"
)


def salva_resposta(ep_id: str, mensagem, dados: dict):
    """Salva a resposta ANTES de qualquer validação ou gravação. Se o JSON
    vier quebrado ou truncado, `dados` fica vazio mas o texto bruto fica em
    disco — a chamada foi cobrada do mesmo jeito, e dá pra ver o que saiu."""
    os.makedirs(CACHE, exist_ok=True)
    bruto = next((b.text for b in mensagem.content if b.type == "text"), "")
    with open(os.path.join(CACHE, f"{ep_id}.json"), "w", encoding="utf-8") as f:
        json.dump(
            {
                "dados": dados,
                "bruto": None if dados else bruto,
                "modelo": mensagem.model,
                "extrator": extrator(),
                "stop_reason": mensagem.stop_reason,
                "salvo_em": time.strftime("%Y-%m-%d %H:%M:%S"),
                "tokens_in": mensagem.usage.input_tokens,
                "tokens_out": mensagem.usage.output_tokens,
            },
            f, ensure_ascii=False, indent=2,
        )


def respostas_salvas(limite=None):
    """Lê o cache, na ordem dos episódios mais recentes, só os que existem."""
    por_id = {e["id"]: e for e in episodios()}
    achados = []
    for ep_id, ep in por_id.items():
        caminho = os.path.join(CACHE, f"{ep_id}.json")
        if os.path.exists(caminho):
            with open(caminho, encoding="utf-8") as f:
                salvo = json.load(f)
            if salvo["dados"]:  # resposta que falhou fica no disco, mas não é gravada
                achados.append((ep, salvo))
    return achados[:limite] if limite else achados


def grava_do_cache(limite=None):
    """Grava no banco o que já foi pago e salvo. Não chama a API."""
    achados = respostas_salvas(limite)
    print(f"=== GRAVANDO DO CACHE ({len(achados)} episódios, sem custo) ===\n")
    temas_renovados = set()
    for ep, salvo in achados:
        dados = salvo["dados"]
        # Arquivo sem o campo é do piloto, anterior ao tracking: prompt v2.
        grava_campos_ia(
            ep["id"], dados,
            extrator=salvo.get("extrator") or f"{MODELO_PADRAO}/v2",
            extraido_em=salvo.get("salvo_em"),
        )
        n = upsert_livros(ep["id"], dados.get("livros", []),
                          substituir=True, temas_renovados=temas_renovados)
        print(f"  OK {ep['titulo'][:50]} — {n} obras")


def confere_schema():
    """Para antes de gastar ou gravar se o banco não tem as colunas que a
    extração preenche. Sem isto o erro só aparecia na gravação, com o lote
    já pago."""
    try:
        supabase.table("episodes").select(
            "capitulos, frases, convidados_info, extrator, extraido_em"
        ).limit(1).execute()
        supabase.table("episode_livros").select(
            "citacao_literal, quem_citou, natureza"
        ).limit(1).execute()
    except Exception as e:
        sys.exit(
            "Faltam colunas no banco. Rode no SQL Editor do Supabase as "
            "migrações 004_citacao_rica.sql, 005_extras_episodio.sql e "
            "006_tracking_extracao.sql "
            f"(supabase/migrations/).\nDetalhe: {e}"
        )


# O id do último lote enviado, pra a rotina coletar sem precisar saber qual.
ULTIMO_LOTE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "respostas", "ultimo_lote.txt"
)
# O lote do acervo (rotina diária) tem marcador próprio: assim ele não toma o
# lugar do lote de domingo, que a rotina de segunda coleta por ultimo_lote.txt.
LOTE_ACERVO = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "respostas", "acervo", "lote_api.txt"
)
MARCADORES = {"ultimo": ULTIMO_LOTE, "acervo": LOTE_ACERVO}


def gasto_desde(data_iso: str) -> float:
    """R$ já comprometidos desde a data: custo real dos lotes coletados mais o
    pior caso dos enviados e ainda não coletados. É o que segura o crédito
    mensal da API (US$ 100 do plano Max) sem passar pro cartão."""
    evs = [e for e in etapas.eventos() if e.get("at", "") >= data_iso]
    coletados = {e["batch_id"]: e for e in evs if e["tipo"] == "lote_coletado"}
    total = sum(e.get("custo_brl") or 0 for e in coletados.values())
    for e in evs:
        if e["tipo"] == "lote_enviado" and e["batch_id"] not in coletados:
            # lote sem pior caso gravado: R$ 1,50 por episódio, folgado
            total += e.get("pior_brl") or 1.5 * e.get("n", 0)
    return total


def episodios(limite=None, podcast=None, pendentes=False, novos=False):
    """Episódios com transcrição salva, do mais recente pro mais antigo.

    podcast: trecho do nome ("socios"); None = todos.
    novos: só os `pending` — transcrição baixada, nunca extraídos.
    pendentes: só os que ainda não foram extraídos com a versão atual do
        prompt — é o que evita pagar duas vezes pelo mesmo episódio quando o
        acervo cresce em levas.
    """
    # `pending` = transcrição baixada por baixar_transcricoes, ainda sem
    # extração. Vira `done` quando o resultado é gravado.
    consulta = supabase.table("episodes").select(
        "id, titulo, data, transcricao, extrator, podcast_id"
    ).in_("status", ["pending"] if novos else ["done", "pending"])

    if podcast:
        consulta = consulta.eq("podcast_id", acha_podcast(podcast)["id"])

    eps = [
        e for e in consulta.order("data", desc=True).execute().data
        if (e.get("transcricao") or "").strip()
    ]
    if pendentes:
        atual = f"/{VERSAO_PROMPT}"
        eps = [e for e in eps if not (e.get("extrator") or "").endswith(atual)]
    return eps[:limite] if limite else eps


def acha_podcast(trecho: str) -> dict:
    """O podcast cujo nome contém o trecho. Para se casar com mais de um ou
    com nenhum, em vez de adivinhar."""
    achados = [
        p for p in supabase.table("podcasts").select("id, nome").execute().data
        if sem_acento(trecho) in sem_acento(p["nome"])
    ]
    if len(achados) != 1:
        sys.exit(f"--podcast '{trecho}' casou com {len(achados)} podcasts: "
                 f"{[p['nome'] for p in achados]}")
    print(f"podcast: {achados[0]['nome']}")
    return achados[0]


def params(eps):
    """Parâmetros da requisição de cada episódio, na mesma ordem. Busca as
    descrições no YouTube (grátis) numa leva só: elas não ficam no banco."""
    descricoes = fetch_descricoes([e["id"] for e in eps])
    sem = [e["titulo"][:40] for e in eps if not descricoes.get(e["id"])]
    if sem:
        print(f"aviso: {len(sem)} episódio(s) sem descrição no YouTube: {sem}")
    return [
        monta_params(e["transcricao"], e["titulo"], descricao=descricoes.get(e["id"]))
        for e in eps
    ]


def sem_acento(texto: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", texto.lower())
        if unicodedata.category(c) != "Mn"
    )


# ─────────────────────────────────────────────── estimativa ───

def estimar(eps):
    print(f"=== ESTIMATIVA ({len(eps)} episódios) ===\n")
    total_in = 0
    for p in params(eps):
        total_in += client.messages.count_tokens(
            model=p["model"],
            system=p["system"],
            messages=p["messages"],
        ).input_tokens

    # Saída medida no teste do Sonnet: ~1,7k tokens. Faixa generosa pro Opus,
    # que pensa mais antes de responder.
    print(f"tokens de entrada: {total_in:,}")
    for saida in (2_000, 5_000):
        usd = (total_in * USD_IN + len(eps) * saida * USD_OUT) * DESCONTO_LOTE
        print(f"  com {saida:,} tokens de saída/ep: "
              f"US$ {usd:.2f}  (R$ {usd * USD_BRL:.2f})")
    print("\n(já com os 50% de desconto do lote)")
    # pior caso (5 mil tokens de saída por episódio), em reais
    return usd * USD_BRL


def cabem_no_teto(eps, teto_brl):
    """Os mais recentes cujo pior caso, somado, cabe no teto. Com os quatro
    podcasts no lote semanal, uma semana cheia passa dos R$ 10: em vez de não
    enviar nada, vão os que cabem e o resto espera a semana seguinte."""
    escolhidos, total = [], 0.0
    for e, p in zip(eps, params(eps)):
        entrada = client.messages.count_tokens(
            model=p["model"], system=p["system"], messages=p["messages"],
        ).input_tokens
        pior = (entrada * USD_IN + 5_000 * USD_OUT) * DESCONTO_LOTE * USD_BRL
        if total + pior > teto_brl:
            break
        escolhidos.append(e)
        total += pior
    if len(escolhidos) < len(eps):
        print(f"Cabem {len(escolhidos)} de {len(eps)} no teto de R$ {teto_brl:.2f}; "
              f"ficam pra próxima semana: {[e['titulo'][:40] for e in eps[len(escolhidos):]]}")
    return escolhidos, total


# ──────────────────────────────────────────────────── envio ───

def enviar(eps, marcador=ULTIMO_LOTE, pior_brl=None):
    print(f"=== ENVIANDO LOTE ({len(eps)} episódios) ===\n")
    requests = [
        # o id do episódio é o video id do YouTube
        {"custom_id": e["id"], "params": p}
        for e, p in zip(eps, params(eps))
    ]

    lote = client.messages.batches.create(requests=requests)
    os.makedirs(os.path.dirname(marcador), exist_ok=True)
    with open(marcador, "w", encoding="utf-8") as f:
        f.write(lote.id)
    etapas.registra("lote_enviado", batch_id=lote.id, n=len(eps), ids=[e["id"] for e in eps],
                    pior_brl=round(pior_brl, 2) if pior_brl is not None else None)
    print(f"batch_id: {lote.id}")
    print(f"status:   {lote.processing_status}")
    print(f"\nGuarde o batch_id. Pra buscar o resultado depois:")
    print(f"  python -m flows.reprocessar_batch --coletar {lote.id}")
    return lote.id


# ─────────────────────────────────────────────────── coleta ───

def aguardar(batch_id, intervalo=60):
    while True:
        lote = client.messages.batches.retrieve(batch_id)
        c = lote.request_counts
        if lote.processing_status == "ended":
            print(f"\nlote concluído: {c.succeeded} ok, {c.errored} erro, "
                  f"{c.canceled} cancelado, {c.expired} expirado")
            return lote
        print(f"  {lote.processing_status}: {c.processing} processando, "
              f"{c.succeeded} prontos")
        time.sleep(intervalo)


def coletar(batch_id, esperar=True, sem_deploy=False):
    if not esperar:
        # modo da rotina: se o lote ainda não terminou, não fica esperando
        lote = client.messages.batches.retrieve(batch_id)
        if lote.processing_status != "ended":
            c = lote.request_counts
            print(f"Lote {batch_id} ainda processando ({c.processing} pendentes, "
                  f"{c.succeeded} prontos). Nada gravado; tente na próxima.")
            sys.exit(3)
    aguardar(batch_id)

    # Só o título: trazer as transcrições do banco inteiro aqui gastava o
    # Disk IO do Supabase grátis à toa (travou em 19/11/2026).
    titulos = {e["id"]: e["titulo"] for e in supabase.table("episodes")
               .select("id, titulo").execute().data}
    ok = falhas = 0
    total_livros = 0
    tokens_in = tokens_out = 0
    temas_renovados = set()

    print("\n=== GRAVANDO ===")
    for resultado in client.messages.batches.results(batch_id):
        ep_id = resultado.custom_id
        titulo = titulos.get(ep_id, ep_id)[:50]

        if resultado.result.type != "succeeded":
            print(f"  X  {titulo} — {resultado.result.type}")
            falhas += 1
            continue

        mensagem = resultado.result.message
        tokens_in += mensagem.usage.input_tokens
        tokens_out += mensagem.usage.output_tokens

        dados = extrai_json(mensagem)
        salva_resposta(ep_id, mensagem, dados)
        if not dados:
            print(f"  X  {titulo} — resposta sem JSON (texto bruto salvo)")
            falhas += 1
            continue

        grava_campos_ia(ep_id, dados, extrator())
        n = upsert_livros(ep_id, dados.get("livros", []),
                          substituir=True, temas_renovados=temas_renovados)
        total_livros += n
        ok += 1
        print(f"  OK {titulo} — {n} obras")

    custo = (tokens_in * USD_IN + tokens_out * USD_OUT) * DESCONTO_LOTE
    print(f"\n=== RESULTADO ===")
    print(f"  episódios gravados: {ok}  |  falhas: {falhas}")
    print(f"  citações gravadas:  {total_livros}")
    print(f"  tokens: {tokens_in:,} entrada / {tokens_out:,} saída")
    print(f"  custo real: US$ {custo:.2f}  (R$ {custo * USD_BRL:.2f})")
    etapas.registra("lote_coletado", batch_id=batch_id, ok=ok, falhas=falhas,
                    citacoes=total_livros, custo_brl=round(custo * USD_BRL, 2))
    # episódio e livro novos ganham endereço legível (/livro/titulo)
    from flows.preencher_slugs import main as preencher_slugs
    preencher_slugs()
    # grafia já conhecida não volta a dividir a pessoa no site
    from flows.normalize_pessoas import main as normalize_pessoas
    normalize_pessoas()
    # páginas ficam 1 dia em cache: avisa o site pra mostrar já
    if not sem_deploy:
        from flows.atualizar_site import main as atualizar_site
        atualizar_site()

    print("\nAgora rode, nesta ordem:")
    print("  python -m flows.normalize_livros          # confira o plano")
    print("  python -m flows.normalize_livros --apply")
    print("  python -m flows.backfill_capas")
    print("\nNÃO rode backfill_temas: ele sobrescreve livros.temas com as tags")
    print("dos episódios, que é justamente o que a extração veio substituir.")


# ──────────────────────────────────────────────── assinatura ───

# Prompts exportados e respostas escritas pela rotina. Fica dentro de
# respostas/, que é gitignored: tem transcrição inteira.
ASSINATURA = os.path.join(CACHE, "assinatura")


def exportar(eps):
    """Grava o prompt de cada episódio (system + user, igual ao do lote) pra
    o Claude da assinatura ler. Não chama a API."""
    os.makedirs(ASSINATURA, exist_ok=True)
    print(f"=== EXPORTANDO ({len(eps)} episódios) ===\n")
    for e, p in zip(eps, params(eps)):
        texto = p["system"] + "\n\n" + p["messages"][0]["content"]
        with open(os.path.join(ASSINATURA, f"{e['id']}.prompt.txt"), "w", encoding="utf-8") as f:
            f.write(texto)
        print(f"  {e['id']}  {e['titulo'][:60]}")


def grava_assinatura(sem_deploy=False):
    """Grava as respostas da assinatura que passarem no schema. Cada uma vai
    antes pro cache (respostas/<id>.json, como a resposta paga), então
    `--do-cache` também a regrava. A que falhar fica na pasta e o episódio
    segue `pending`: o lote da API pega na mesma noite."""
    titulos = {e["id"]: e for e in episodios(novos=True)}
    ok = falhas = total_livros = 0
    temas_renovados = set()
    print("=== GRAVANDO DA ASSINATURA (sem custo de API) ===\n")
    for nome in sorted(os.listdir(ASSINATURA)) if os.path.isdir(ASSINATURA) else []:
        if not nome.endswith(".json"):
            continue
        ep_id = nome[:-5]
        ep = titulos.get(ep_id)
        if not ep:
            print(f"  -  {ep_id} — não está pending, ignorado")
            continue
        caminho = os.path.join(ASSINATURA, nome)
        try:
            with open(caminho, encoding="utf-8") as f:
                dados = json.load(f)
            jsonschema.validate(dados, OUTPUT_SCHEMA)
        except (ValueError, jsonschema.ValidationError) as erro:
            print(f"  X  {ep['titulo'][:50]} — {getattr(erro, 'message', erro)!s:.120}")
            falhas += 1
            continue
        # O structured output da API garante a forma, não o conteúdo; aqui
        # nem a forma é garantida, então o minuto também é conferido.
        inventados = [l["titulo"] for l in dados["livros"]
                      if l["timestamp"] and l["timestamp"] not in ep["transcricao"]]
        if inventados:
            print(f"  !  {ep['titulo'][:50]} — timestamp fora da transcrição: {inventados}")

        os.makedirs(CACHE, exist_ok=True)
        with open(os.path.join(CACHE, f"{ep_id}.json"), "w", encoding="utf-8") as f:
            json.dump({
                "dados": dados, "bruto": None, "modelo": MODELO_PADRAO,
                "origem": "assinatura", "extrator": extrator(),
                "stop_reason": None,
                "salvo_em": time.strftime("%Y-%m-%d %H:%M:%S"),
                "tokens_in": 0, "tokens_out": 0,
            }, f, ensure_ascii=False, indent=2)

        grava_campos_ia(ep_id, dados, extrator())
        n = upsert_livros(ep_id, dados["livros"], substituir=True,
                          temas_renovados=temas_renovados)
        os.remove(caminho)
        prompt = os.path.join(ASSINATURA, f"{ep_id}.prompt.txt")
        if os.path.exists(prompt):
            os.remove(prompt)
        total_livros += n
        ok += 1
        print(f"  OK {ep['titulo'][:50]} — {n} obras")

    print(f"\n  episódios gravados: {ok}  |  falhas: {falhas}  |  citações: {total_livros}")
    etapas.registra("assinatura", ok=ok, falhas=falhas, citacoes=total_livros)
    if ok:
        from flows.preencher_slugs import main as preencher_slugs
        preencher_slugs()
        from flows.normalize_pessoas import main as normalize_pessoas
        normalize_pessoas()
        from flows.atualizar_site import main as atualizar_site
        if not sem_deploy:
            atualizar_site()


# ─────────────────────────────────────────────────── síncrono ───

def sincrono(eps, gravar=False):
    """Chamada normal da API, sem desconto de lote (preço cheio), mas com
    resposta em minutos. Serve de piloto. Por padrão não grava: só mostra o
    que seria gravado, pra conferir a qualidade antes de tocar no banco."""
    print(f"=== SÍNCRONO ({len(eps)} episódios, gravar={gravar}) ===\n")
    tokens_in = tokens_out = 0
    temas_renovados = set()
    for e, p in zip(eps, params(eps)):
        titulo = e["titulo"][:60]
        msg = client.messages.create(**p)
        tokens_in += msg.usage.input_tokens
        tokens_out += msg.usage.output_tokens
        dados = extrai_json(msg)
        salva_resposta(e["id"], msg, dados)
        if not dados:
            print(f"  X  {titulo} — sem JSON (texto bruto salvo)")
            continue

        livros = dados.get("livros", [])
        print(f"\n  {titulo} — {len(livros)} obras")
        print(f"    insight: {dados.get('main_insight', '')}")
        for l in livros:
            print(f"    - [{l.get('natureza')}] {l.get('titulo')} "
                  f"({l.get('autor')}) {l.get('timestamp')} "
                  f"· {l.get('quem_citou')}")
            print(f"        \"{l.get('citacao_literal')}\"")
            print(f"        temas: {l.get('temas')}")

        if gravar:
            grava_campos_ia(e["id"], dados, extrator())
            upsert_livros(e["id"], livros, substituir=True,
                          temas_renovados=temas_renovados)

    custo = tokens_in * USD_IN + tokens_out * USD_OUT  # sem desconto de lote
    print(f"\n=== CUSTO REAL ===")
    print(f"  tokens: {tokens_in:,} entrada / {tokens_out:,} saída")
    print(f"  US$ {custo:.2f}  (R$ {custo * USD_BRL:.2f})")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--do-cache", action="store_true",
                   help="grava no banco as respostas já salvas, sem chamar a API")
    p.add_argument("--exportar", action="store_true",
                   help="grava os prompts em respostas/assinatura/ (use com --novos)")
    p.add_argument("--do-assinatura", action="store_true",
                   help="valida e grava as respostas da assinatura, sem chamar a API")
    p.add_argument("--sincrono", action="store_true",
                   help="chamada normal (preço cheio); use com --limite")
    p.add_argument("--gravar", action="store_true",
                   help="com --sincrono, grava no banco (padrão: só mostra)")
    p.add_argument("--estimar", action="store_true", help="só calcula o custo")
    p.add_argument("--enviar", action="store_true", help="cria o lote")
    p.add_argument("--coletar", metavar="BATCH_ID",
                   help="aguarda e grava o resultado; 'ultimo' = o último enviado")
    p.add_argument("--sem-esperar", action="store_true",
                   help="com --coletar: se o lote não terminou, sai sem esperar")
    p.add_argument("--teto-brl", type=float, metavar="R$",
                   help="com --enviar: mede antes e só envia se o pior caso couber no teto")
    p.add_argument("--ate-caber", action="store_true",
                   help="com --teto-brl: envia os mais recentes que cabem, em vez de nada")
    p.add_argument("--orcamento-brl", type=float, metavar="R$",
                   help="com --enviar: teto do total gasto desde --orcamento-desde "
                        "(coletados + pior caso dos não coletados); o teto do envio encolhe pra caber")
    p.add_argument("--orcamento-desde", metavar="AAAA-MM-DD",
                   help="início da conta do --orcamento-brl (ex.: o dia em que o crédito chegou)")
    p.add_argument("--marcador", choices=list(MARCADORES), default="ultimo",
                   help="com --enviar: onde guardar o batch_id ('acervo' = rotina diária)")
    p.add_argument("--limite", type=int, help="processa só os N mais recentes")
    p.add_argument("--sem-deploy", action="store_true",
                   help="com --do-assinatura ou --coletar: não pede deploy")
    p.add_argument("--podcast", help='só este podcast (trecho do nome, ex.: "socios")')
    p.add_argument("--pendentes", action="store_true",
                   help=f"só os ainda não extraídos com o prompt {VERSAO_PROMPT}")
    p.add_argument("--novos", action="store_true",
                   help="só os que nunca foram extraídos (status pending)")
    p.add_argument("--desde-dias", type=int, metavar="N",
                   help="só episódio lançado nos últimos N dias: o lote pago de domingo "
                        "não pega o acervo antigo, que precisa de ok do Paulo")
    p.add_argument("--exceto", nargs="+", default=[], metavar="ID",
                   help="ids de episódio a deixar de fora")
    args = p.parse_args()

    def alvo():
        eps = episodios(None, args.podcast, args.pendentes, args.novos)
        eps = [e for e in eps if e["id"] not in args.exceto]
        if args.desde_dias is not None:
            corte = (date.today() - timedelta(days=args.desde_dias)).isoformat()
            eps = [e for e in eps if (e.get("data") or "") >= corte]
        return eps[:args.limite] if args.limite else eps

    # Antes de qualquer coisa, inclusive da estimativa: a seleção dos
    # episódios já lê a coluna de tracking.
    confere_schema()
    # e antes de gastar: modelo mais novo da mesma família no ar = para
    if not (args.do_cache or args.coletar or args.exportar or args.do_assinatura):
        confere_modelo()

    if args.do_cache:
        grava_do_cache(args.limite)
    elif args.exportar:
        exportar(alvo())
    elif args.do_assinatura:
        grava_assinatura(sem_deploy=args.sem_deploy)
    elif args.sincrono:
        sincrono(alvo(), gravar=args.gravar)
    elif args.coletar:
        batch_id = args.coletar
        if batch_id in MARCADORES:
            if not os.path.exists(MARCADORES[batch_id]):
                sys.exit(f"Nenhum lote '{batch_id}' esperando coleta.")
            batch_id = open(MARCADORES[batch_id], encoding="utf-8").read().strip()
        coletar(batch_id, esperar=not args.sem_esperar, sem_deploy=args.sem_deploy)
        # coletado: some o marcador, pra não coletar o mesmo lote de novo
        # (vale também quando o lote foi coletado pelo id, não pelo apelido)
        for marcador in MARCADORES.values():
            if (os.path.exists(marcador)
                    and open(marcador, encoding="utf-8").read().strip() == batch_id):
                os.remove(marcador)
    elif args.enviar:
        eps = alvo()
        if not eps:
            print("Nada pra enviar.")
            return
        marcador = MARCADORES[args.marcador]
        if args.marcador != "ultimo" and os.path.exists(marcador):
            sys.exit(f"Já há um lote '{args.marcador}' esperando coleta "
                     f"({open(marcador, encoding='utf-8').read().strip()}): colete antes.")
        teto = args.teto_brl
        if args.orcamento_brl is not None:
            if not args.orcamento_desde:
                sys.exit("--orcamento-brl precisa de --orcamento-desde.")
            gasto = gasto_desde(args.orcamento_desde)
            sobra = args.orcamento_brl - gasto
            print(f"Orçamento: R$ {gasto:.2f} comprometidos desde {args.orcamento_desde} "
                  f"de R$ {args.orcamento_brl:.2f}; sobram R$ {sobra:.2f}.")
            teto = sobra if teto is None else min(teto, sobra)
            if teto <= 0:
                print("NÃO ENVIADO: orçamento esgotado.")
                sys.exit(2)
        pior = None
        if teto is not None and args.ate_caber:
            eps, pior = cabem_no_teto(eps, teto)
            if not eps:
                print("NÃO ENVIADO: nem o episódio mais recente cabe no teto. Precisa do ok do Paulo.")
                sys.exit(2)
            print(f"\nDentro do teto (pior caso R$ {pior:.2f} ≤ R$ {teto:.2f}).\n")
        elif teto is not None:
            # Gasto autorizado pelo Paulo sem aprovação caso a caso, desde que
            # caiba no teto. Mede com count_tokens (grátis) e compara o PIOR
            # caso; se passar, não envia e diz quanto seria.
            pior = estimar(eps)
            if pior > teto:
                print(f"\nNÃO ENVIADO: pior caso R$ {pior:.2f} passa do teto de "
                      f"R$ {teto:.2f}. Precisa do ok do Paulo.")
                sys.exit(2)
            print(f"\nDentro do teto (pior caso R$ {pior:.2f} ≤ R$ {teto:.2f}).\n")
        enviar(eps, marcador, pior)
    else:
        estimar(alvo())


if __name__ == "__main__":
    main()
