/**
 * Guarda na memória da instância o resultado de uma conta cara, feita uma vez.
 *
 * É o cache certo pros índices do site (pessoas, busca, menu, livros em
 * comum): os dados vêm do retrato embutido no build (lib/dados), então só
 * mudam com deploy novo, e deploy novo é instância nova.
 *
 * Antes eles usavam `unstable_cache` com `revalidate: false`. O cache de dados
 * da Vercel sobrevive ao deploy, e nada mais chamava /api/atualizar desde que
 * o site passou a ler o retrato (08/11/2026): o índice de pessoas ficou parado
 * naquele dia e todo mundo que entrou depois caía em "Pessoa não encontrada"
 * (mais da metade das pessoas em 29/11/2026).
 *
 * Se a conta falhar, não guarda o erro: a próxima chamada tenta de novo.
 */
export function umaVez<T>(conta: () => Promise<T>): () => Promise<T> {
  let guardado: Promise<T> | undefined;
  return () =>
    (guardado ??= conta().catch((erro) => {
      guardado = undefined;
      throw erro;
    }));
}
