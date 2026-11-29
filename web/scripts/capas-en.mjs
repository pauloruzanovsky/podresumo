/**
 * Capas em inglês pra teia em inglês (/en/graph).
 *
 * O banco guarda uma capa por livro, e quando o livro tem edição brasileira é
 * a dela ("Hábitos Atômicos"). Na teia em inglês o título vira "Atomic Habits"
 * e a capa em português destoa. Este script procura na Open Library a capa da
 * obra pelo título em inglês e grava scripts/capas-en.json, que
 * scripts/teia.mjs usa por cima da capa do banco, só na versão em inglês.
 *
 * Roda à mão, depois de scripts/teia.mjs (precisa de retrato/teia-en-grafo.json):
 *
 *   node scripts/capas-en.mjs            # só os livros que ainda não têm entrada
 *   node scripts/capas-en.mjs --tudo     # refaz todos
 *
 * Só entram os livros cujo título em inglês é diferente do título do banco
 * (uns 470): os outros já têm capa da edição em inglês. Livro sem autor fica
 * de fora (a busca só pelo título erra muito). Quem a busca não acha fica com
 * `0` no arquivo, pra não ser procurado de novo, e continua com a capa do banco.
 * A Open Library é gratuita; são 3 pedidos por vez.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const SAIDA = join(RAIZ, "scripts", "capas-en.json");

const d = JSON.parse(readFileSync(join(RAIZ, "retrato", "dados.json"), "utf8"));
const g = JSON.parse(readFileSync(join(RAIZ, "retrato", "teia-en-grafo.json"), "utf8"));
const noBanco = new Map(d.livros.map((l) => [l.slug || l.id, l]));
const capas = !process.argv.includes("--tudo") && existsSync(SAIDA) ? JSON.parse(readFileSync(SAIDA, "utf8")) : {};

const simples = (t) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// [slug da página do livro, título em inglês, autor]
const fila = g.livros
  .filter((l) => l[3] && noBanco.get(l[9]) && noBanco.get(l[9]).titulo !== l[2] && !(l[9] in capas))
  .sort((a, b) => b[6] - a[6])
  .map((l) => [l[9], l[2], l[3]]);
console.log(`  capas em inglês: ${fila.length} livros pra procurar, ${Object.keys(capas).length} já no arquivo`);

async function procura(titulo, autor) {
  // o primeiro autor basta: "Peter Thiel and Blake Masters" não acha nada
  const primeiro = autor.split(/ and |,/)[0].trim();
  const url =
    "https://openlibrary.org/search.json?limit=5&fields=title,cover_i,language&title=" +
    encodeURIComponent(titulo) +
    "&author=" +
    encodeURIComponent(primeiro);
  const r = await fetch(url, { headers: { "User-Agent": "capas-en-script/1.0" } });
  if (!r.ok) throw new Error(`Open Library ${r.status}`);
  const { docs = [] } = await r.json();
  const alvo = simples(titulo);
  // a obra cujo título bate (ou começa igual: a Open Library costuma ter o subtítulo)
  const achado = docs.find((doc) => {
    const t = simples(doc.title ?? "");
    return doc.cover_i && (t === alvo || t.startsWith(alvo + " ") || alvo.startsWith(t + " "));
  });
  return achado ? `o${achado.cover_i}` : 0;
}

let feitos = 0;
let achados = 0;
async function operario() {
  for (;;) {
    const item = fila.shift();
    if (!item) return;
    const [slug, titulo, autor] = item;
    try {
      capas[slug] = await procura(titulo, autor);
      if (capas[slug]) achados += 1;
    } catch (erro) {
      // falha de rede não vira "não achei": fica pra próxima rodada
      console.log(`    ${titulo}: ${erro.message}`);
    }
    feitos += 1;
    if (feitos % 50 === 0) {
      console.log(`    ${feitos} procurados, ${achados} com capa`);
      writeFileSync(SAIDA, JSON.stringify(capas, null, 1));
    }
  }
}
await Promise.all([operario(), operario(), operario()]);

// em ordem, pra o arquivo mudar pouco de uma rodada pra outra
const ordenado = Object.fromEntries(Object.entries(capas).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(SAIDA, JSON.stringify(ordenado, null, 1) + "\n");
console.log(`  capas em inglês: ${achados} achadas agora; ${Object.values(ordenado).filter(Boolean).length} no arquivo`);
