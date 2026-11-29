import type GraphT from "graphology";
import type SigmaT from "sigma";
import type { NodeDisplayData } from "sigma/types";
import {
  COR_PONTE,
  FUNDO_TEIA,
  PASSO_DO_FIO,
  bits,
  mistura,
  urlDaCapa,
  type GrafoTeia,
  type PontoTeia,
} from "@/lib/teiaComum";

/**
 * O desenho da teia: sigma (WebGL) pros pontos e fios, e por cima uma camada
 * de canvas comum com as capas, que surgem conforme o ponto cresce na tela.
 *
 * As capas não vão pelo WebGL de propósito: o Google Books não manda o
 * cabeçalho de CORS, e textura sem ele o navegador recusa. No canvas 2D
 * qualquer imagem desenha.
 *
 * Fica fora do React: quem manda aqui são os quadros da animação, não o
 * estado. O componente (components/Teia) só chama `foca`, `focaGrupo`,
 * `realca`, `filtra` e `zoom`.
 */

export interface Vizinhanca {
  /** Por livro: [episódio, minuto, quem citou]. */
  epsDoLivro: [number, number, number][][];
  /** Por episódio: [livro, minuto, quem citou]. */
  livrosDoEp: [number, number, number][][];
}

export function vizinhanca(g: GrafoTeia): Vizinhanca {
  const epsDoLivro: [number, number, number][][] = g.livros.map(() => []);
  const livrosDoEp: [number, number, number][][] = g.eps.map(() => []);
  for (let a = 0; a < g.fios.length; a += PASSO_DO_FIO) {
    epsDoLivro[g.fios[a]].push([g.fios[a + 1], g.fios[a + 2], g.fios[a + 3]]);
    livrosDoEp[g.fios[a + 1]].push([g.fios[a], g.fios[a + 2], g.fios[a + 3]]);
  }
  return { epsDoLivro, livrosDoEp };
}

/** Um fio do grafo: livro, episódio, podcast e quem citou. */
export interface FioTeia {
  l: number;
  e: number;
  p: number;
  q: number;
}

/** Vários pontos acesos de uma vez: os livros de um autor, o que uma pessoa citou. */
export interface GrupoTeia {
  livros: number[];
  eps: number[];
  /** Quais fios ficam acesos. */
  liga: (fio: FioTeia) => boolean;
}

/** Espaço que o cartão aberto cobre, em px: o foco desvia dele. */
export interface Margem {
  direita: number;
  baixo: number;
  /** A busca e a legenda, no alto. */
  cima: number;
}

export interface MotorTeia {
  foca(ponto: PontoTeia | null, margem: Margem): void;
  focaGrupo(grupo: GrupoTeia, margem: Margem): void;
  /** Marca um ponto sem mudar o foco: o mouse sobre uma linha do cartão. */
  realca(ponto: PontoTeia | null): void;
  /** Deixa um ponto marcado (anel, nome e capa) sem apagar o resto: a primeira ponta do caminho. */
  marca(ponto: PontoTeia | null): void;
  /** Índice do podcast, -1 pras pontes, null pra tudo. */
  filtra(filtro: number | null): void;
  /**
   * Período: só os episódios lançados entre `de` e `ate` ("AAAA-MM-DD") e os
   * livros que eles citaram; null mostra tudo. `enquadra` leva a câmera até o
   * que sobrou; com `crescendo` (a animação da linha do tempo) os pontos não
   * ganham o destaque de quando são poucos.
   */
  tempo(periodo: PeriodoTeia | null, opcoes?: { enquadra?: Margem; crescendo?: boolean }): void;
  /** Leva a câmera até estes pontos, sem mudar o foco. */
  voaPara(pontos: PontoTeia[], margem: Margem): void;
  zoom(fator: number): void;
  recentra(): void;
  /** Quanto a capa do livro mais citado cresce além das outras (0 = como o ponto; ver ENFASE_DAS_CAPAS). */
  capas(enfase: number): void;
  mata(): void;
}

const APAGADO = "#14211b";
const TEXTO = "#ece6d6";
const DURACAO_ENTRADA = 1700;
/** Raio na tela (px) a partir do qual o livro mostra a capa. */
const RAIO_DA_CAPA = 4.2;
/**
 * A capa acompanha o ponto (2,7 × o raio), mas com piso de 17 px: sem mais
 * nada, a da Bíblia (120 citações) ficava com 27 px e a de um livro de 20
 * citações com 17, quase iguais. Por isso a capa ganha um fator a mais pelas
 * citações: (citações ÷ CITADO_DE_BASE) elevado a esta ênfase, nunca menos
 * que 1. Com 0,35 a mais citada chega a ~50 px; com 0 volta ao que era.
 */
export const ENFASE_DAS_CAPAS = 0.35;
const CITADO_DE_BASE = 20;
const MAX_CAPAS = 170;
const MAX_BAIXANDO = 8;

/** Um intervalo de datas de lançamento, "AAAA-MM-DD" (comparam como texto). */
export interface PeriodoTeia {
  de: string;
  ate: string;
}

/** Com até tantos pontos no período, eles crescem e ganham nome e capa. */
const POUCOS = 500;

const limita = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const corta = (texto: string, max: number) =>
  texto.length > max ? texto.slice(0, max - 1).trimEnd() + "…" : texto;

function retangulo(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function criaMotor({
  Graph,
  Sigma,
  caixa,
  grafo: g,
  viz,
  semEntrada,
  aoTocar,
  aoTerminarEntrada,
}: {
  Graph: typeof GraphT;
  Sigma: typeof SigmaT;
  caixa: HTMLElement;
  grafo: GrafoTeia;
  viz: Vizinhanca;
  /** Sem a animação de abertura (link direto pra um ponto, movimento reduzido). */
  semEntrada: boolean;
  aoTocar: (ponto: PontoTeia | null) => void;
  aoTerminarEntrada: () => void;
}): MotorTeia {
  const Q = g.quadro;
  /** Meia largura (px) de cada capa desenhada no último quadro: o nome do livro desvia dela. */
  const meiaCapa = new Map<string, number>();
  // Os tamanhos são em px de tela: no celular o mesmo grafo cabe em 1/5 da
  // área, e com o tamanho do computador vira uma mancha só.
  const fator = limita(Math.sqrt(caixa.clientWidth * caixa.clientHeight) / 1050, 0.5, 1.15);
  const toque = window.matchMedia("(pointer: coarse)").matches;
  const fonte = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";

  const corPodcast = g.podcasts.map((p) => p.cor);
  // livro de um podcast só: a cor dele, mais baixa, pra o episódio (o núcleo)
  // e a ponte (o ouro) se destacarem
  const corLivro = corPodcast.map((c) => mistura(c, FUNDO_TEIA, 0.4));
  const ponte = g.livros.map((l) => bits(l[8]) > 1);

  // de onde cada ponto parte na abertura: o meio do podcast dele
  const soma = corPodcast.map(() => [0, 0, 0]);
  for (const e of g.eps) {
    const s = soma[e[5]];
    s[0] += e[0];
    s[1] += e[1];
    s[2] += 1;
  }
  const meio = soma.map((s) => [s[0] / (s[2] || 1), s[1] / (s[2] || 1)]);
  const partida = (x: number, y: number, mascara: number) => {
    let cx = 0;
    let cy = 0;
    let n = 0;
    for (let k = 0; k < meio.length; k++)
      if (mascara & (1 << k)) {
        cx += meio[k][0];
        cy += meio[k][1];
        n += 1;
      }
    cx /= n || 1;
    cy /= n || 1;
    return [cx + (x - cx) * 0.05, cy + (y - cy) * 0.05];
  };

  const grafo = new Graph({ type: "undirected", multi: false });
  const poe = (
    chave: string,
    x: number,
    y: number,
    mascara: number,
    resto: Record<string, unknown>
  ) => {
    const [x0, y0] = semEntrada ? [x, y] : partida(x, y, mascara);
    // o sigma conta o y pra cima; o layout foi gravado com o y pra baixo
    grafo.addNode(chave, { x: x0, y: Q - y0, x0, y0: Q - y0, x1: x, y1: Q - y, ...resto });
  };
  g.eps.forEach((e, j) =>
    poe(`e${j}`, e[0], e[1], 1 << e[5], {
      size: 1.5 * fator,
      color: corPodcast[e[5]],
      nome: corta(e[2], 60),
      zIndex: 1,
    })
  );
  g.livros.forEach((l, i) =>
    poe(`l${i}`, l[0], l[1], l[8], {
      size: (0.9 + 0.82 * Math.sqrt(l[7])) * fator,
      color: ponte[i] ? COR_PONTE : corLivro[Math.log2(l[8])],
      nome: corta(l[2], 44),
      zIndex: ponte[i] ? 3 : 2,
    })
  );
  for (let a = 0; a < g.fios.length; a += PASSO_DO_FIO) {
    const i = g.fios[a];
    const j = g.fios[a + 1];
    const p = g.eps[j][5];
    grafo.addEdge(`l${i}`, `e${j}`, { l: i, e: j, p, q: g.fios[a + 3], color: corPodcast[p] + "3c", size: 0.5 });
  }

  /** Um livro com capa e o peso dele (citações) na lista que está valendo. */
  interface ComCapa {
    i: number;
    chave: string;
    capa: string | null;
    tamanho: number;
  }

  // ---------------------------------------------------------------- estado
  let foco: {
    /** O ponto escolhido; num grupo (autor, pessoa) não há um só. */
    principal: string | null;
    nos: Set<string>;
    liga: (fio: FioTeia) => boolean;
  } | null = null;
  /** O ponto sob o mouse no cartão (`realca`). */
  let destaque: string | null = null;
  /** O ponto marcado (`marca`): fica até ser desmarcado. */
  let marcado: string | null = null;
  /** Largura que o cartão aberto cobre à direita: o nome do ponto não entra ali. */
  let cobertoADireita = 0;
  let filtro: number | null = null;
  /**
   * Com um podcast aceso ou um período escolhido, o tamanho de cada livro (e a
   * lista de capas) conta só as citações desse recorte: no Os Sócios o maior é
   * o mais citado lá, não a Bíblia; em 2021, o mais citado em 2021. Null sem
   * recorte e nas pontes, que seguem a régua da teia inteira. `umaCitacao` é
   * quanto pesa um livro citado uma vez só (as contagens são esticadas).
   */
  let noFiltro: { tamanho: Float32Array; capas: ComCapa[]; umaCitacao: number } | null = null;
  let sobre: string | null = null;
  let entrando = !semEntrada;
  // período: quais episódios e livros estão dentro (null = sem filtro de data)
  let noPeriodo: {
    eps: Uint8Array;
    livros: Uint8Array;
    poucos: boolean;
    comNome: boolean;
    /** A animação da linha do tempo: os pontos crescem com as citações que vão chegando. */
    crescendo: boolean;
  } | null = null;
  const foraDoPeriodo = (no: string) =>
    noPeriodo !== null && !(no[0] === "e" ? noPeriodo.eps : noPeriodo.livros)[Number(no.slice(1))];

  const passa = (no: string) => {
    if (filtro === null) return true;
    const i = Number(no.slice(1));
    if (no[0] === "e") return filtro < 0 || g.eps[i][5] === filtro;
    return filtro < 0 ? ponte[i] : Boolean(g.livros[i][8] & (1 << filtro));
  };

  const renderer = new Sigma(grafo, caixa, {
    zIndex: true,
    enableCameraRotation: false,
    minCameraRatio: 0.012,
    maxCameraRatio: 1.5,
    stagePadding: toque ? 14 : 36,
    renderLabels: !entrando,
    labelFont: fonte,
    labelSize: 12,
    labelWeight: "500",
    labelColor: { color: TEXTO },
    labelDensity: 0.55,
    labelGridCellSize: 150,
    labelRenderedSizeThreshold: 3.6,
    defaultEdgeColor: "#24362e",
    minEdgeThickness: 0.5,
    nodeReducer(no, dados) {
      const r: Partial<NodeDisplayData> = { ...dados };
      if (foraDoPeriodo(no)) {
        r.hidden = true;
        r.label = "";
        return r;
      }
      if (no === destaque || no === marcado) {
        r.highlighted = true;
        r.label = dados.nome;
        r.forceLabel = true;
        r.size = Math.max(dados.size * 1.6, 4.5 * fator);
        r.zIndex = 20;
        return r;
      }
      if (foco) {
        if (!foco.nos.has(no)) {
          r.color = APAGADO;
          r.label = "";
          r.zIndex = 0;
          return r;
        }
        // No celular o cartão já diz qual é o ponto escolhido, e 18 nomes
        // forçados numa tela de 375 px viram um borrão.
        if (foco.principal === null) {
          // grupo: só os livros levam nome (os episódios são o caminho até eles)
          r.label = no[0] === "l" ? dados.nome : "";
          r.forceLabel = foco.nos.size <= (toque ? 16 : 60);
        } else {
          r.label = toque && no === foco.principal ? "" : dados.nome;
          r.forceLabel = no === foco.principal || foco.nos.size <= (toque ? 12 : 36);
        }
        r.zIndex = no === foco.principal ? 12 : 10;
        // os vizinhos crescem: episódio de 1,5 px some no meio dos fios acesos
        r.size = Math.max(dados.size * 1.5, 3 * fator);
        if (no === foco.principal) r.highlighted = true;
        return r;
      }
      if (!passa(no)) {
        r.color = APAGADO;
        r.label = "";
        r.zIndex = 0;
        return r;
      }
      // episódio só ganha nome com o mouse em cima: 2,7 mil títulos longos
      // cobririam os livros
      r.label = no[0] === "l" || no === sobre ? dados.nome : "";
      if (noFiltro && no[0] === "l") r.size = noFiltro.tamanho[Number(no.slice(1))];
      if (noPeriodo?.poucos) {
        // uma semana são uns 60 pontos espalhados: sem crescer, somem na tela
        r.size = Math.max((r.size ?? dados.size) * 1.5, 3 * fator);
        // nome em todos só quando cabem: 140 nomes num celular viram um borrão
        r.forceLabel = noPeriodo.comNome && no[0] === "l";
      }
      return r;
    },
    edgeReducer(_fio, dados) {
      if (entrando || (noPeriodo && !noPeriodo.eps[dados.e])) return { ...dados, hidden: true };
      if (foco) {
        return foco.liga(dados as FioTeia)
          ? { ...dados, color: corPodcast[dados.p] + "d0", size: 1.1, zIndex: 1 }
          : { ...dados, hidden: true };
      }
      if (filtro !== null) {
        const ok = filtro < 0 ? ponte[dados.l] : dados.p === filtro;
        return ok ? { ...dados, color: corPodcast[dados.p] + "58" } : { ...dados, hidden: true };
      }
      return dados;
    },
    defaultDrawNodeLabel(ctx, dados, opcoes) {
      if (!dados.label) return;
      const t = opcoes.labelSize;
      ctx.font = `${opcoes.labelWeight} ${t}px ${opcoes.labelFont}`;
      // ao lado do ponto, ou da capa quando ela é mais larga que ele
      const x = dados.x + Math.max(dados.size * 1.25, meiaCapa.get((dados as { key?: string }).key ?? "") ?? 0) + 4;
      const y = dados.y + t / 3;
      ctx.lineJoin = "round";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(7,17,13,0.9)";
      ctx.strokeText(dados.label, x, y);
      ctx.fillStyle = TEXTO;
      ctx.fillText(dados.label, x, y);
    },
    defaultDrawNodeHover(ctx, dados, opcoes) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(dados.x, dados.y, dados.size + 3.5, 0, Math.PI * 2);
      ctx.strokeStyle = "#f7f2e7";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (dados.label) {
        ctx.font = `600 13px ${opcoes.labelFont}`;
        const largura = ctx.measureText(dados.label).width;
        const telaL = ctx.canvas.clientWidth || ctx.canvas.width;
        let x = dados.x + dados.size * 1.25 + 10;
        // sem espaço à direita, o nome vai pro outro lado
        if (x + largura + 14 > telaL - cobertoADireita) x = dados.x - dados.size * 1.25 - 10 - largura;
        retangulo(ctx, x - 7, dados.y - 13, largura + 14, 26, 8);
        ctx.fillStyle = "rgba(15,46,36,0.96)";
        ctx.fill();
        ctx.strokeStyle = "#2b5143";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = "#f7f2e7";
        ctx.textBaseline = "middle";
        ctx.fillText(dados.label, x, dados.y + 1);
      }
      ctx.restore();
    },
  });
  // quadro fixo: sem isto o sigma reenquadra a cada quadro da abertura e a
  // teia "abrindo" pareceria parada
  renderer.setCustomBBox({ x: [0, Q], y: [0, Q] });
  const camera = renderer.getCamera();
  // Em tela em pé a teia (um disco) deixaria metade da altura vazia: abre um
  // pouco mais perto, cortando só a borda dos pontos soltos.
  const ratioInicial = caixa.clientHeight > caixa.clientWidth * 1.3 ? 0.8 : 1;
  camera.setState({ ratio: ratioInicial });

  // Capa que termina de baixar depois que a pessoa saiu da página pediria um
  // quadro a um desenho que já foi desmontado (erro no console).
  let morto = false;
  let enfase = ENFASE_DAS_CAPAS;
  const redesenha = () => {
    if (!morto) renderer.scheduleRender();
  };

  // ---------------------------------------------------------------- capas
  const comCapa: ComCapa[] = g.livros
    .map((l, i) => ({ i, chave: `l${i}`, capa: urlDaCapa(l[5]), tamanho: l[7] }))
    .filter((c) => c.capa)
    .sort((a, b) => b.tamanho - a.tamanho);
  const capaDaChave = new Map(comCapa.map((c) => [c.chave, c]));

  /**
   * O peso de cada livro dentro do recorte que está valendo (o podcast aceso,
   * o período, ou os dois): em quantos episódios do recorte foi citado, sem
   * contar o livro do apresentador no próprio programa (`g.casa`, como nos
   * rankings). Recorte pequeno tem contagens baixas (o mais citado do Knowledge
   * Project, ou de uma semana, aparece em poucos episódios), e com a régua da
   * teia inteira nenhum ponto cresceria: as contagens são esticadas até o
   * primeiro colocado chegar perto do tamanho do mais citado da teia, no
   * máximo 4×, pra livro de uma citação só não virar ponto grande. Na animação
   * da linha do tempo não estica: os pontos crescem com as citações chegando.
   */
  const maiorDaTeia = Math.max(1, ...g.livros.map((l) => l[7]));
  function pesosDoRecorte(): typeof noFiltro {
    const k = filtro !== null && filtro >= 0 ? filtro : null;
    const eps = noPeriodo?.eps ?? null;
    if (k === null && !eps) return null;
    const citado = new Float32Array(g.livros.length);
    let maior = 0;
    viz.epsDoLivro.forEach((lista, i) => {
      const casa = g.casa?.[i] ?? 0;
      let n = 0;
      for (const [j] of lista) {
        const p = g.eps[j][5];
        if ((k !== null && p !== k) || (eps && !eps[j]) || casa & (1 << p)) continue;
        n += 1;
      }
      citado[i] = n;
      if (n > maior) maior = n;
    });
    const estica = noPeriodo?.crescendo ? 1 : limita(maiorDaTeia / Math.max(1, maior), 1, 4);
    return {
      tamanho: citado.map((n) => (0.9 + 0.82 * Math.sqrt(n * estica)) * fator),
      capas: comCapa
        .map((c) => ({ ...c, tamanho: citado[c.i] * estica }))
        .filter((c) => c.tamanho > 0)
        .sort((a, b) => b.tamanho - a.tamanho),
      umaCitacao: estica,
    };
  }
  /** Com um ponto em foco, só os livros dele mostram capa, do tamanho que for. */
  let capasDoFoco: ComCapa[] = [];
  /** O mesmo quando o período deixa poucos pontos. */
  let capasDoPeriodo: ComCapa[] = [];
  type Capa = { img: HTMLImageElement; pronta: number } | "baixando" | "falhou";
  const capas = new Map<number, Capa>();
  let baixando = 0;
  const tela = renderer.createCanvas("capas", { afterLayer: "nodes" });
  tela.style.pointerEvents = "none";
  const ctxCapas = tela.getContext("2d")!;

  function baixa(i: number, url: string) {
    if (baixando >= MAX_BAIXANDO) return;
    baixando += 1;
    capas.set(i, "baixando");
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      baixando -= 1;
      // capa que falta no Open Library volta como gif de 1px
      capas.set(i, img.naturalWidth > 8 ? { img, pronta: performance.now() } : "falhou");
      redesenha();
    };
    img.onerror = () => {
      baixando -= 1;
      capas.set(i, "falhou");
      redesenha();
    };
    img.src = url;
  }

  function desenhaCapas() {
    const { width, height } = renderer.getDimensions();
    const dpr = window.devicePixelRatio || 1;
    if (tela.width !== Math.round(width * dpr) || tela.height !== Math.round(height * dpr)) {
      tela.width = Math.round(width * dpr);
      tela.height = Math.round(height * dpr);
      // O sigma só dá tamanho de tela às camadas que ele mesmo cria. Sem isto,
      // em celular (2 ou 3 px por ponto) a camada ficava com o dobro do
      // tamanho: capas fora do lugar e a caixa da teia rolando por dentro.
      tela.style.width = `${width}px`;
      tela.style.height = `${height}px`;
    }
    ctxCapas.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctxCapas.clearRect(0, 0, width, height);
    if (entrando) return;

    const agora = performance.now();
    let desenhadas = 0;
    const pedir: ComCapa[] = [];
    let surgindo = false;
    const todas = !foco && !noPeriodo?.poucos;
    meiaCapa.clear();
    // na teia inteira a lista vem do mais pro menos citado (pra parar cedo), e
    // a capa maior tem que ficar por cima: junta primeiro, desenha de trás pra frente
    const pintar: (() => void)[] = [];
    for (const c of foco ? capasDoFoco : noPeriodo?.poucos ? capasDoPeriodo : (noFiltro?.capas ?? comCapa)) {
      if (desenhadas >= MAX_CAPAS) break;
      const d = renderer.getNodeDisplayData(c.chave);
      if (!d || d.hidden) continue;
      const raio = renderer.scaleSize(d.size);
      // a lista vai do maior pro menor: daqui pra frente nenhum passa
      if (todas && raio < RAIO_DA_CAPA) break;
      if (d.color === APAGADO) continue;
      const p = renderer.framedGraphToViewport(d);
      const h = todas
        ? Math.max(raio * 2.7, 17) * Math.max(1, (c.tamanho / CITADO_DE_BASE) ** enfase)
        : !foco
          ? // período com poucos pontos: todas as capas aparecem, e a de quem foi
            // citado mais vezes na fatia fica maior
            Math.max(raio * 2.7, 28) * Math.max(1, (c.tamanho / (noFiltro?.umaCitacao ?? c.tamanho)) ** enfase)
          : Math.max(raio * 2.7, c.chave === foco.principal ? 50 : 30);
      if (p.x < -h || p.x > width + h || p.y < -h || p.y > height + h) continue;
      desenhadas += 1;
      const capa = capas.get(c.i);
      if (!capa) {
        pedir.push(c);
        continue;
      }
      if (capa === "baixando" || capa === "falhou") continue;
      const proporcao = limita(capa.img.naturalWidth / capa.img.naturalHeight, 0.56, 0.8);
      const w = h * proporcao;
      const alfa = Math.min(1, (agora - capa.pronta) / 260);
      if (alfa < 1) surgindo = true;
      if (todas) meiaCapa.set(c.chave, w / 2 + 1.5);
      const { img } = capa;
      const cor = d.color;
      pintar.push(() => {
        ctxCapas.globalAlpha = alfa;
        // a moldura leva a cor do ponto: a capa não apaga de qual podcast é
        ctxCapas.fillStyle = cor;
        retangulo(ctxCapas, p.x - w / 2 - 1.5, p.y - h / 2 - 1.5, w + 3, h + 3, 2.5);
        ctxCapas.fill();
        ctxCapas.drawImage(img, p.x - w / 2, p.y - h / 2, w, h);
      });
    }
    if (todas) pintar.reverse();
    for (const pinta of pintar) pinta();
    // o livro marcado mostra a capa do tamanho que for
    const doMarcado = marcado && !foco ? capaDaChave.get(marcado) : undefined;
    if (doMarcado) {
      const d = renderer.getNodeDisplayData(doMarcado.chave);
      const capa = capas.get(doMarcado.i);
      if (!capa) pedir.push(doMarcado);
      else if (d && capa !== "baixando" && capa !== "falhou") {
        const p = renderer.framedGraphToViewport(d);
        const h = 48;
        const w = h * limita(capa.img.naturalWidth / capa.img.naturalHeight, 0.56, 0.8);
        ctxCapas.globalAlpha = 1;
        ctxCapas.fillStyle = "#f7f2e7";
        retangulo(ctxCapas, p.x - w / 2 - 2, p.y - h / 2 - 2, w + 4, h + 4, 3);
        ctxCapas.fill();
        ctxCapas.drawImage(capa.img, p.x - w / 2, p.y - h / 2, w, h);
      }
    }
    ctxCapas.globalAlpha = 1;
    // Pede primeiro as dos livros mais citados: as listas de foco e de período
    // vêm do menos pro mais citado (pra a capa maior ficar por cima), e nessa
    // ordem a Bíblia seria a última a aparecer.
    pedir.sort((a, b) => b.tamanho - a.tamanho);
    for (const c of pedir) baixa(c.i, c.capa!);
    if (surgindo) requestAnimationFrame(() => redesenha());
  }
  renderer.on("afterRender", desenhaCapas);

  // ---------------------------------------------------------------- toque
  const pontoDe = (no: string): PontoTeia => ({ tipo: no[0] as "l" | "e", i: Number(no.slice(1)) });

  renderer.on("clickNode", ({ node }) => aoTocar(pontoDe(node)));
  renderer.on("enterNode", ({ node }) => {
    sobre = node;
    caixa.style.cursor = "pointer";
    renderer.refresh({ partialGraph: { nodes: [node] }, skipIndexation: true });
  });
  renderer.on("leaveNode", ({ node }) => {
    sobre = null;
    caixa.style.cursor = "";
    renderer.refresh({ partialGraph: { nodes: [node] }, skipIndexation: true });
  });
  // Ponto de 2 px não se acerta com o dedo: toque no vazio pega o ponto mais
  // perto, se houver um a menos de um dedo de distância.
  renderer.on("clickStage", ({ event }) => {
    const alcance = toque ? 22 : 7;
    let melhor: string | null = null;
    let menor = alcance * alcance;
    grafo.forEachNode((no) => {
      const d = renderer.getNodeDisplayData(no);
      if (!d || d.hidden || d.color === APAGADO) return;
      const p = renderer.framedGraphToViewport(d);
      const dx = p.x - event.x;
      const dy = p.y - event.y;
      const dist = dx * dx + dy * dy;
      if (dist < menor) {
        menor = dist;
        melhor = no;
      }
    });
    aoTocar(melhor ? pontoDe(melhor) : null);
  });

  // ---------------------------------------------------------------- abertura
  let quadro = 0;
  if (entrando) {
    const fios = renderer.getCanvases().edges;
    const inicio = performance.now();
    const passo = (agora: number) => {
      const k = Math.min(1, (agora - inicio) / DURACAO_ENTRADA);
      const e = 1 - Math.pow(1 - k, 3);
      grafo.updateEachNodeAttributes(
        (_no, a) => {
          a.x = a.x0 + (a.x1 - a.x0) * e;
          a.y = a.y0 + (a.y1 - a.y0) * e;
          return a;
        },
        { attributes: ["x", "y"] }
      );
      if (k < 1) {
        quadro = requestAnimationFrame(passo);
        return;
      }
      // pontos no lugar: os fios aparecem aos poucos, depois os nomes e as capas
      entrando = false;
      if (fios) fios.style.opacity = "0";
      renderer.setSetting("renderLabels", true);
      renderer.refresh();
      quadro = requestAnimationFrame(() => {
        if (fios) {
          fios.style.transition = "opacity 1.3s ease";
          fios.style.opacity = "1";
        }
        aoTerminarEntrada();
      });
    };
    quadro = requestAnimationFrame(passo);
  } else {
    aoTerminarEntrada();
  }

  // ---------------------------------------------------------------- comandos
  function enquadra(nos: Set<string>, margem: Margem) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const no of nos) {
      const d = renderer.getNodeDisplayData(no);
      if (!d) continue;
      if (d.x < minX) minX = d.x;
      if (d.x > maxX) maxX = d.x;
      if (d.y < minY) minY = d.y;
      if (d.y > maxY) maxY = d.y;
    }
    if (!Number.isFinite(minX)) return;
    const { width, height } = renderer.getDimensions();
    // com a câmera em 1, o quadro inteiro (lado 1) ocupa o menor lado da tela
    const menorLado = Math.min(width, height);
    const livreL = Math.max(120, width - margem.direita);
    const livreA = Math.max(120, height - margem.baixo - margem.cima);
    const ratio = limita(
      Math.max(((maxX - minX) * menorLado) / livreL, ((maxY - minY) * menorLado) / livreA) * 1.35,
      0.035,
      1.2
    );
    camera.animate(
      {
        x: (minX + maxX) / 2 + ((margem.direita / 2) * ratio) / menorLado,
        y: (minY + maxY) / 2 - (((margem.baixo - margem.cima) / 2) * ratio) / menorLado,
        ratio,
      },
      { duration: 650, easing: "cubicInOut" }
    );
  }

  return {
    foca(ponto, margem) {
      cobertoADireita = ponto ? margem.direita : 0;
      if (!ponto) {
        foco = null;
        renderer.refresh();
        return;
      }
      const principal = `${ponto.tipo}${ponto.i}`;
      const nos = new Set<string>([principal]);
      if (ponto.tipo === "l") for (const [j] of viz.epsDoLivro[ponto.i]) nos.add(`e${j}`);
      else for (const [i] of viz.livrosDoEp[ponto.i]) nos.add(`l${i}`);
      const i = ponto.i;
      foco = { principal, nos, liga: ponto.tipo === "l" ? (f) => f.l === i : (f) => f.e === i };
      capasDoFoco = comCapa.filter((c) => nos.has(c.chave));
      // a do ponto escolhido por último: fica por cima das outras
      capasDoFoco.sort((a, b) => Number(a.chave === principal) - Number(b.chave === principal));
      renderer.refresh();
      enquadra(nos, margem);
    },
    focaGrupo(grupo, margem) {
      const nos = new Set<string>();
      for (const i of grupo.livros) nos.add(`l${i}`);
      for (const j of grupo.eps) nos.add(`e${j}`);
      cobertoADireita = margem.direita;
      foco = { principal: null, nos, liga: grupo.liga };
      // do menos pro mais citado: a capa maior fica por cima
      capasDoFoco = comCapa.filter((c) => nos.has(c.chave)).reverse();
      renderer.refresh();
      enquadra(nos, margem);
    },
    realca(ponto) {
      const novo = ponto ? `${ponto.tipo}${ponto.i}` : null;
      if (novo === destaque) return;
      const mudaram = [destaque, novo].filter((n): n is string => n !== null);
      destaque = novo;
      renderer.refresh({ partialGraph: { nodes: mudaram }, skipIndexation: true });
    },
    marca(ponto) {
      const novo = ponto ? `${ponto.tipo}${ponto.i}` : null;
      if (novo === marcado) return;
      const mudaram = [marcado, novo].filter((n): n is string => n !== null);
      marcado = novo;
      renderer.refresh({ partialGraph: { nodes: mudaram }, skipIndexation: true });
    },
    filtra(novo) {
      filtro = novo;
      noFiltro = pesosDoRecorte();
      if (noPeriodo?.poucos) capasDoPeriodo = [...(noFiltro?.capas ?? [])].reverse();
      renderer.refresh();
    },
    tempo(periodo, opcoes) {
      if (!periodo) {
        noPeriodo = null;
        noFiltro = pesosDoRecorte();
        capasDoPeriodo = [];
        renderer.refresh();
        return;
      }
      const eps = new Uint8Array(g.eps.length);
      const livros = new Uint8Array(g.livros.length);
      const nos = new Set<string>();
      g.eps.forEach((e, j) => {
        const data = e[6] || "";
        if (data < periodo.de || data > periodo.ate) return;
        eps[j] = 1;
        nos.add(`e${j}`);
        for (const [i] of viz.livrosDoEp[j]) {
          livros[i] = 1;
          nos.add(`l${i}`);
        }
      });
      const poucos = !opcoes?.crescendo && nos.size <= POUCOS;
      const quantos = livros.reduce((n, v) => n + v, 0);
      noPeriodo = { eps, livros, poucos, comNome: quantos <= (toque ? 18 : 60), crescendo: Boolean(opcoes?.crescendo) };
      noFiltro = pesosDoRecorte();
      // do menos pro mais citado na fatia: a capa maior fica por cima
      capasDoPeriodo = poucos ? [...(noFiltro?.capas ?? [])].reverse() : [];
      renderer.refresh();
      if (opcoes?.enquadra && nos.size > 0) enquadra(nos, opcoes.enquadra);
    },
    voaPara(pontos, margem) {
      enquadra(new Set(pontos.map((p) => `${p.tipo}${p.i}`)), margem);
    },
    zoom(vezes) {
      camera.animate(
        { ratio: limita(camera.ratio / vezes, 0.012, 1.5) },
        { duration: 280, easing: "quadraticOut" }
      );
    },
    capas(nova) {
      enfase = limita(nova, 0, 1);
      redesenha();
    },
    recentra() {
      camera.animate({ x: 0.5, y: 0.5, ratio: ratioInicial }, { duration: 600, easing: "cubicInOut" });
    },
    mata() {
      morto = true;
      cancelAnimationFrame(quadro);
      renderer.kill();
    },
  };
}
