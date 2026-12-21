import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFile, readdir, lstat } from "node:fs/promises";
import { resolve, relative, sep } from "node:path";

const raiz = resolve("dist");
const ler = (arquivo) => readFile(resolve(raiz, arquivo), "utf8");
const configuracao = JSON.parse(await readFile("vercel.json", "utf8"));
assert.equal(configuracao.framework, "vite");
assert.equal(configuracao.outputDirectory, "dist");
assert.ok(
  configuracao.rewrites.some(
    (r) => r.source === "/(.*)" && r.destination === "/index.html",
  ),
  "Links diretos da aplicação precisam do fallback SPA na Vercel.",
);

async function conferirArquivo(caminho) {
  const absoluto = resolve(raiz, caminho.replace(/^\//, ""));
  const local = relative(raiz, absoluto);
  assert.ok(local && !local.startsWith(".." + sep) && local !== "..");
  const info = await lstat(absoluto);
  assert.ok(info.isFile() && !info.isSymbolicLink() && info.size > 0, caminho);
}

const html = await ler("index.html");
assert.match(html, /id="root"/);
assert.match(html, /<script[^>]+type="module"/);
assert.doesNotMatch(html, /\/@vite\/client|\/src\/main\./);

// Verifique a saída final do Vite. A página offline e os links diretos não
// devem baixar o roteador por causa da antecipação da página principal.
const inicio = html.match(/<script id="patio-inicio">([\s\S]*?)<\/script>/)?.[1];
assert.ok(inicio);
for (const pathname of ["/", "/entrar", "/execucao-offline"]) {
  const links = [];
  runInNewContext(inicio, {
    location: { pathname },
    document: {
      createElement: () => ({}),
      head: { appendChild: (link) => links.push(link) },
    },
  });
  if (pathname !== "/") {
    assert.equal(links.length, 0);
    continue;
  }
  assert.ok(links.some(({ href }) => href.startsWith("/assets/RotasSistema-")));
  assert.equal(new Set(links.map((link) => link.href)).size, links.length);
  for (const { href, rel } of links) {
    assert.match(href, /^\/assets\/[^/]+\.(js|css)$/);
    assert.equal(rel, href.endsWith(".js") ? "modulepreload" : "preload");
    assert.ok(!html.includes(`href="${href}"`) && !html.includes(`src="${href}"`));
    await conferirArquivo(href);
  }
}
for (const [, caminho] of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
  await conferirArquivo(caminho);
}

// Um painel fragmentado volta a enfileirar dezenas de pedidos em redes lentas.
// Confira o grafo real da versão gerada, incluindo CSS e dependências compartilhadas.
const mapa = JSON.parse(await ler(".vite/manifest.json"));
function arquivosIniciais(...entradas) {
  const arquivos = new Set();
  const visitar = (id) => {
    const item = mapa[id];
    assert.ok(item, "Falta a entrada " + id);
    if (arquivos.has(item.file)) return;
    arquivos.add(item.file);
    for (const css of item.css ?? []) arquivos.add(css);
    for (const modulo of item.imports ?? []) visitar(modulo);
  };
  entradas.forEach(visitar);
  return arquivos;
}

// O auxiliar compartilhado não deve bloquear o primeiro quadro se sua
// requisição atrasar. O arquivo físico ainda atende navegadores antigos.
for (const arquivo of arquivosIniciais("index.html")) {
  if (!arquivo.startsWith("assets/rolldown-runtime-")) continue;
  const mapaImportacoes = html.match(/<script type="importmap">(.+?)<\/script>/);
  assert.ok(mapaImportacoes, "O runtime passou a depender de uma requisição separada");
  assert.ok(
    mapaImportacoes.index <
      html.search(/<script[^>]+type="module"|<link[^>]+rel="modulepreload"/),
    "O navegador precisa receber o mapa antes dos módulos",
  );
  const original = await readFile(resolve(raiz, arquivo));
  assert.ok(original.length <= 2048, "Reavaliar o tamanho do runtime na página");
  const url = "/" + arquivo;
  const { imports } = JSON.parse(mapaImportacoes[1]);
  assert.equal(
    imports[url],
    "data:text/javascript;base64," + original.toString("base64"),
  );
  assert.ok(!html.includes(`href="${url}"`), "A pré-carga ainda solicita o auxiliar");
}
const comuns = arquivosIniciais("index.html", "src/RotasSistema.tsx");
const pacotesDeInterface = [...comuns].filter((p) => p.startsWith("assets/interface-"));
assert.equal(pacotesDeInterface.length, 1, "A interface comum foi fragmentada");
assert.ok(
  (await readFile(resolve(raiz, pacotesDeInterface[0]))).length <= 32 * 1024,
  "Reavaliar código extra de interface carregado na entrada",
);
assert.ok(comuns.size <= 10, "Excesso de requisições antes da busca rápida");
const porTela = JSON.parse(
  html.match(/<script id="patio-preparacao"[^>]*>(.*?)<\/script>/)?.[1] ?? "{}",
);
for (const pagina of ["MapaOficina", "Servicos"]) {
  const id = "src/pages/" + pagina + ".tsx";
  const arquivos = arquivosIniciais(id);
  assert.ok(!comuns.has(mapa[id].file), "Painel antecipado antes da autorização");
  assert.ok(
    new Set([...arquivos, ...comuns]).size <= 30,
    "Muitos arquivos para " + pagina,
  );
  for (const arquivo of arquivos)
    if (!comuns.has(arquivo))
      assert.ok(
        porTela[id]?.includes("/" + arquivo),
        "Recurso omitido do painel " + arquivo,
      );
}
const offline = arquivosIniciais("index.html", "src/pages/ExecucaoOffline.tsx");
assert.ok(!offline.has(mapa["src/RotasSistema.tsx"].file));
assert.ok(!offline.has(mapa["src/pages/MapaOficina.tsx"].file));
assert.ok(!offline.has(mapa["src/pages/Servicos.tsx"].file));

const health = JSON.parse(await ler("health.json"));
assert.equal(health.status, "ok");
assert.ok(health.build && Number.isFinite(Date.parse(health.geradoEm)));
const sw = await ler("sw.js");
const precache = sw.match(/const FILES=(\[[^\n;]+\]);/);
assert.ok(precache, "Manifesto do cache offline ausente.");
const arquivosCache = JSON.parse(precache[1]);
assert.ok(arquivosCache.includes("/index.html"));
for (const caminho of arquivosCache) await conferirArquivo(caminho);

// Exercita o worker gerado sem rede real e com relógio controlado.
async function verificarAbertura() {
  const origin = "https://app.test";
  const eventos = {};
  const local = { ok: true, origem: "cache" };
  const nova = { ok: true, origem: "rede" };
  let reserva = local;
  let aguardar;
  let alarme;
  const self = {
    location: { origin },
    addEventListener: (nome, acao) => (eventos[nome] = acao),
  };
  runInNewContext(sw, {
    self,
    URL,
    AbortSignal,
    Response,
    fetch: () => new Promise((resolve) => (aguardar = resolve)),
    setTimeout: (acao, ms) => (alarme = { acao, ms }),
    clearTimeout: (id) => {
      if (id === alarme) alarme = undefined;
    },
    caches: {
      open: async (nome) => {
        assert.equal(nome, "patio-static-" + health.build);
        return { match: async (path) => (path === "/index.html" ? reserva : null) };
      },
    },
  });

  function abrir(path, mode = "navigate", method = "GET") {
    let resposta;
    eventos.fetch({
      request: { mode, method, url: new URL(path, origin).href },
      respondWith: (p) => (resposta = p),
    });
    return resposta;
  }

  assert.equal(abrir("/_supabase/rest/v1/dados", "cors"), undefined);
  assert.equal(abrir("/", "navigate", "POST"), undefined);
  assert.equal(abrir("https://externo.test/"), undefined);
  const rapida = abrir("/");
  assert.ok(alarme);
  aguardar(nova);
  assert.equal(await rapida, nova);
  assert.equal(alarme, undefined, "A rede respondeu e o temporizador ficou ativo.");
  const lenta = abrir("/");
  assert.ok(alarme.ms > 0 && alarme.ms <= 250);
  alarme.acao();
  await new Promise((resolve) => setImmediate(resolve));
  aguardar(nova);
  assert.equal(await lenta, local);
  reserva = undefined;
  const vazia = abrir("/");
  alarme.acao();
  await new Promise((resolve) => setImmediate(resolve));
  aguardar(nova);
  assert.equal(await vazia, nova);
  const login = abrir("/entrar");
  assert.equal(alarme, undefined);
  aguardar(nova);
  assert.equal(await login, nova);
}
await verificarAbertura();

const manifesto = JSON.parse(await ler("manifest.webmanifest"));
for (const icone of manifesto.icons) await conferirArquivo(icone.src);

let quantidade = 0;
for (const arquivo of await readdir(raiz, { recursive: true })) {
  const info = await lstat(resolve(raiz, arquivo));
  assert.ok(!info.isSymbolicLink(), "Build não deve publicar links locais.");
  if (!info.isFile()) continue;
  quantidade++;
  assert.doesNotMatch(
    arquivo.replaceAll("\\", "/"),
    /(^|\/)(?:\.env[^/]*|.*\.local|credenciais[^/]*|backups|output|supabase)(\/|$)|\.(?:dump|pem|key|map|tsx?)$/i,
    "Arquivo privado ou fonte incluído no build.",
  );
  if (!/\.(js|html|css|json|webmanifest)$/.test(arquivo)) continue;
  const conteudo = await ler(arquivo);
  assert.doesNotMatch(conteudo, /\bsb_secret_[A-Za-z0-9_-]+/);
  for (const token of conteudo.matchAll(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g)) {
    let payload;
    try {
      payload = JSON.parse(
        Buffer.from(token[0].split(".")[1], "base64url").toString("utf8"),
      );
    } catch {
      continue;
    }
    assert.notEqual(payload.role, "service_role", "Chave administrativa no build.");
  }
}
console.log(
  `OK: ${quantidade} arquivos de produção; referências e cache offline íntegros; fallback Vercel e ausência de credenciais administrativas verificados.`,
);
