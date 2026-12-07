/**
 * Listas que o site e o script da teia (scripts/teia.mjs) precisam ler iguais:
 * quais podcasts estão escondidos e quais autores são "da casa". Em .mjs
 * porque o script roda no Node, antes do build, e não lê TypeScript.
 * Quem usa no site importa de lib/podcasts, que reexporta daqui.
 */

/**
 * Podcasts que estão no banco mas não aparecem no site.
 *
 * Esconder em vez de apagar: os episódios e as citações continuam lá, e
 * religar é tirar o nome desta lista — sem baixar nem extrair nada de novo.
 * O Modern Wisdom ficou oculto até ser reextraído com o prompt atual (fala,
 * minuto e quem citou), em out/2026.
 *
 * @type {string[]}
 */
export const PODCASTS_OCULTOS = [];

/**
 * Quem apresenta o programa. Livro escrito por um deles sai das prateleiras
 * de destaque e ganha a "menção honrosa": o Bruno cita o próprio livro em
 * dezenas de episódios, quase sempre divulgando — no ranking geral ele
 * passava na frente de tudo sem ser indicação de leitura.
 *
 * @type {string[]}
 */
export const AUTORES_DA_CASA = ["Bruno Perini", "Malu Perini", "Chris Williamson"];

/**
 * Autor que só é "da casa" na própria estante. Os livros do Tim Ferriss são
 * divulgação no programa dele, mas no Os Sócios são recomendação de verdade:
 * tirá-los do site inteiro apagaria o Bruno falando de Trabalhe 4 Horas.
 *
 * @type {Record<string, string[]>}
 */
export const DA_CASA_SO_NO_PROPRIO_PODCAST = {
  "The Tim Ferriss Show": ["Tim Ferriss"],
  // Protocols: divulgação no Huberman Lab, indicação no Ferriss e no MW
  "Huberman Lab": ["Andrew Huberman"],
};

/**
 * `podcast`: a estante em questão; sem ele, a regra do site inteiro.
 *
 * @param {string | null} [autor]
 * @param {string | null} [podcast]
 * @returns {boolean}
 */
export function livroDaCasa(autor, podcast) {
  if (!autor) return false;
  return (
    AUTORES_DA_CASA.includes(autor) ||
    Boolean(podcast && DA_CASA_SO_NO_PROPRIO_PODCAST[podcast]?.includes(autor))
  );
}

/**
 * Podcasts em outra língua: têm estante própria, mas a fala literal deles não
 * entra no baralho da home, que é a primeira coisa lida em português.
 *
 * @type {string[]}
 */
export const PODCASTS_EM_INGLES = [
  "Modern Wisdom",
  "The Tim Ferriss Show",
  "Huberman Lab",
  "The Knowledge Project",
  "Founders",
];

/**
 * Cor de cada podcast, por parentesco: finanças do Brasil em verde, mente e
 * corpo em azul, negócios e biografia em rosa. O ouro é das pontes, por isso
 * nenhum podcast usa laranja ou amarelo. A ordem é a do círculo inicial:
 * vizinho de cor nasce vizinho de lugar (na teia). A home usa a mesma ordem
 * nos filtros da estante semana a semana.
 */
/** @type {Record<string, string>} */
export const CORES_PODCAST = {
  "Os Sócios Podcast": "#3ddc97",
  "Market Makers": "#b4e33d",
  Founders: "#e879f9",
  "The Tim Ferriss Show": "#ff6f91",
  "The Knowledge Project": "#a58bff",
  "Modern Wisdom": "#5aa9ff",
  "Huberman Lab": "#29d3e6",
};
export const COR_RESERVA = ["#7dd3c8", "#c4b5fd", "#fda4af", "#93c5fd"];
