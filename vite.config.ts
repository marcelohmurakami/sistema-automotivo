import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv, type Rolldown } from "vite";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Agent as AgenteHttps } from "node:https";
import { Agent as AgenteHttp } from "node:http";
import { telas } from "./src/lib/modulosNavegacao.ts";
let pastaBuild = "";
const arquivoRuntime = /^\/?assets\/rolldown-runtime-[^/]+\.js$/;

// Reúna os módulos pequenos que já participam da mesma abertura.
// Siga apenas imports estáticos. Páginas opcionais continuam sob demanda.
function agruparAbertura(): Rolldown.CodeSplittingGroup {
  const raiz = resolve(".").replaceAll("\\", "/") + "/";
  const icones = /\/lucide-react\/dist\/esm\//;
  const entradas = {
    base: "src/main.tsx",
    rotas: "src/RotasSistema.tsx",
    offline: telas.offline,
    mapa: telas.mapa,
    servicos: telas.servicos,
  };
  const grupos = new Map<string, Set<string>>();
  return {
    debugName: "abertura",
    test: (id) => icones.test(id) || id.startsWith(raiz + "src/"),
    minShareCount: 2,
    name(id, contexto) {
      if (icones.test(id)) return "interface";
      function visitar(chave: string, entrada: string) {
        if (!chave.startsWith(raiz + "src/")) return;
        const usados = grupos.get(chave) ?? new Set<string>();
        if (usados.has(entrada)) return;
        usados.add(entrada);
        grupos.set(chave, usados);
        for (const dep of contexto.getModuleInfo(chave)?.importedIds ?? [])
          visitar(dep, entrada);
      }
      if (!grupos.size)
        for (const [entrada, arquivo] of Object.entries(entradas))
          visitar(raiz + arquivo, entrada);
      const fontes = grupos.get(id);
      if (
        !fontes ||
        fontes.has("base") ||
        contexto.getModuleInfo(id)?.dynamicImporters.length
      )
        return;
      // O diálogo compartilhado com a tela offline também usa os ícones
      // da entrada. Evite duas requisições pequenas para a mesma interface.
      if (fontes.has("rotas")) return fontes.has("offline") ? "interface" : "navegacao";
      if (fontes.has("offline")) return;
      if (fontes.has("mapa") && fontes.has("servicos")) return "painel";
      return fontes.has("mapa") ? "oficina" : "atendimentos";
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const origem = env.VITE_SUPABASE_URL?.replace(/\/$/, "");
  const rotas = JSON.parse(readFileSync(resolve("vercel.json"), "utf8")).rewrites as {
    source: string;
    destination: string;
  }[];
  // Só ativa se a hospedagem encaminhar AMBAS as APIs ao mesmo projeto do build.
  // Outro projeto sem rotas compatíveis continua usando a conexão direta.
  const caminhoProxy =
    origem &&
    ["rest", "auth"].every((api) =>
      rotas.some(
        (r) =>
          r.source === `/_supabase/${api}/v1/:path*` &&
          r.destination === `${origem}/${api}/v1/:path*`,
      ),
    )
      ? "/_supabase"
      : "";
  // Sem agente, o proxy fecha a conexão e repete TCP/TLS a cada consulta.
  // O pool reutiliza somente o transporte; sessão e resposta não são armazenadas.
  const agenteProxy = caminhoProxy
    ? new (origem!.startsWith("https:") ? AgenteHttps : AgenteHttp)({
        keepAlive: true,
        maxSockets: 32,
        maxFreeSockets: 8,
        timeout: 30_000,
      })
    : undefined;
  return {
    define: {
      "import.meta.env.VITE_SUPABASE_PROXY_PATH": JSON.stringify(caminhoProxy),
    },
    // O servidor usado pela aplicação não compartilha o cache com bancadas Vite.
    cacheDir: "node_modules/.vite-app",
    build: {
      manifest: true,
      // O HTML já fornece o módulo auxiliar. Também elimine sua pré-carga nas
      // importações dinâmicas, que do contrário fariam a mesma requisição.
      modulePreload: {
        resolveDependencies: (_, deps) =>
          deps.filter((arquivo) => !arquivoRuntime.test(arquivo)),
      },
      rolldownOptions: {
        output: {
          codeSplitting: {
            includeDependenciesRecursively: false,
            groups: [
              {
                name: "react",
                test: /\/node_modules\/(?:react|react-dom|scheduler)\//,
              },
              { name: "consultas", test: /\/@tanstack\/(?:query-core|react-query)\// },
              agruparAbertura(),
            ],
          },
        },
      },
    },
    optimizeDeps: {
      // Não percorra os HTMLs de relatórios, builds antigos e fixtures de teste.
      entries: ["index.html"],
      include: ["react", "react-dom", "react-dom/client"],
    },
    server: {
      proxy: caminhoProxy
        ? {
            "^/_supabase/(rest|auth)/v1/": {
              target: origem,
              agent: agenteProxy,
              changeOrigin: true,
              rewrite: (path) => path.slice(caminhoProxy.length),
              configure(proxy) {
                proxy.on("proxyReq", (request) => request.removeHeader("cookie"));
                proxy.on("proxyRes", (response) => {
                  response.headers["cache-control"] = "private, no-store";
                  response.headers["cdn-cache-control"] = "no-store";
                  delete response.headers["set-cookie"];
                });
              },
            },
          }
        : undefined,
      // Evidências e PDFs da bancada não devem recarregar uma ficha em preenchimento.
      watch: { ignored: ["**/output/**", "**/backups/**"] },
      fs: {
        // Preserva os bloqueios do Vite e protege credenciais/artefatos de teste.
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem,key,p12,pfx,cer,der}",
          ".npmrc",
          ".yarnrc.yml",
          "**/.git/**",
          "**/*.local",
          "**/output/**",
          "**/backups/**",
          "**/docs/validacao-real/**",
        ],
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: "patio-conexoes-proxy",
        configureServer(server) {
          server.httpServer?.once("close", () => agenteProxy?.destroy());
        },
        configurePreviewServer(server) {
          server.httpServer.once("close", () => agenteProxy?.destroy());
        },
      },
      {
        name: "patio-offline",
        apply: "build",
        configResolved(config) {
          pastaBuild = resolve(config.root, config.build.outDir);
        },
        closeBundle() {
          // Forneça os arquivos finais para prefetch sem importar/executar os componentes.
          const entrada = resolve(pastaBuild, "index.html");
          const manifesto = resolve(pastaBuild, ".vite/manifest.json");
          if (existsSync(entrada) && existsSync(manifesto)) {
            type Entrada = {
              file: string;
              css?: string[];
              imports?: string[];
              dynamicImports?: string[];
            };
            const mapa = JSON.parse(readFileSync(manifesto, "utf8")) as Record<
              string,
              Entrada
            >;
            // Evite bloquear a inicialização em uma ida à rede só para o pequeno
            // runtime compartilhado. O mapa deve anteceder o primeiro módulo.
            // Navegadores sem import maps continuam usando o arquivo com hash.
            const runtime = Object.values(mapa).find((item) =>
              arquivoRuntime.test(item.file),
            );
            let importMap = "";
            if (
              runtime &&
              !runtime.imports?.length &&
              !runtime.dynamicImports?.length
            ) {
              const codigo = readFileSync(resolve(pastaBuild, runtime.file));
              if (codigo.length <= 2048) {
                const imports = {
                  ["/" + runtime.file]:
                    "data:text/javascript;base64," + codigo.toString("base64"),
                };
                importMap = `<script type="importmap">${JSON.stringify({ imports })}</script>`;
              }
            }
            const preparacao: Record<string, string[]> = {};
            function arquivosDe(chave: string) {
              const vistos = new Set<string>(),
                arquivos = new Set<string>();
              const incluir = (id: string) => {
                if (vistos.has(id)) return;
                vistos.add(id);
                const item = mapa[id];
                if (!item) return;
                arquivos.add("/" + item.file);
                item.css?.forEach((p) => arquivos.add("/" + p));
                item.imports?.forEach(incluir);
              };
              incluir(chave);
              return arquivos;
            }
            const base = arquivosDe("index.html");
            for (const chave of Object.values(telas).filter((k) => mapa[k])) {
              preparacao[chave] = [...arquivosDe(chave)].filter((p) => !base.has(p));
            }
            // Na raiz, antecipe o código comum da navegação em paralelo ao
            // pacote principal. Não importe páginas opcionais nem execute CSS.
            const rotas = [...arquivosDe("src/RotasSistema.tsx")].filter(
              (p) => !base.has(p),
            );
            const links = JSON.stringify(rotas).replaceAll("<", "\\u003c");
            const antecipar = `<script id="patio-inicio">
if(location.pathname==="/"){
  for(const href of ${links}){
    const link=document.createElement("link");
    link.crossOrigin="anonymous";
    link.rel=href.endsWith(".css")?"preload":"modulepreload";
    link.as=href.endsWith(".css")?"style":"script";
    link.href=href;
    document.head.appendChild(link);
  }
}
</script>`;
            const dados = JSON.stringify(preparacao).replaceAll("<", "\\u003c");
            writeFileSync(
              entrada,
              readFileSync(entrada, "utf8")
                .replace(/<meta\s+charset=[^>]+>/i, (charset) => charset + importMap)
                .replace(
                  '<link rel="stylesheet"',
                  () => antecipar + '<link rel="stylesheet"',
                )
                .replace(
                  "</head>",
                  `<script id="patio-preparacao" type="application/json">${dados}</script></head>`,
                ),
            );
          }
          // O Rolldown pode ajustar hashes após generateBundle. Use os nomes finais.
          const assets = readdirSync(resolve(pastaBuild, "assets"), {
            recursive: true,
          })
            .map(String)
            .filter((p) => /\.(js|css|woff2?)$/.test(p))
            .map((p) => "assets/" + p.replaceAll("\\", "/"))
            .sort();
          const version = ["offline-v9", ...assets]
            .join("|")
            .split("")
            .reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 0);
          const files = [
            "/index.html",
            "/manifest.webmanifest",
            "/icone-patio.svg",
            ...assets.map((p) => "/" + p),
          ];
          writeFileSync(
            resolve(pastaBuild, "sw.js"),
            `const CACHE='patio-static-${version}';const FILES=${JSON.stringify(files)};
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);let proximo=0;
  // Arquivos com hash são imutáveis. Reutilize a versão já baixada; o HTML sempre vem da rede.
  // Três downloads de baixa prioridade evitam disputar todas as conexões com a tela e a API.
  await Promise.all(Array.from({length:3},async()=>{
    while(proximo<FILES.length){
      const url=FILES[proximo++],imutavel=url.startsWith('/assets/');
      const req=new Request(url,{cache:imutavel?'default':'reload',priority:'low',signal:AbortSignal.timeout(15000)});
      const anterior=imutavel?await caches.match(req,{ignoreVary:true}):null;
      const resposta=anterior||await fetch(req);
      if(!resposta.ok)throw Error('Falha ao preparar o aplicativo sem internet.');
      await cache.put(req,resposta);
    }
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('patio-static-')&&k!==CACHE).slice(0,-1).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
// A reserva é o HTML estático do próprio build. Sessão, dados e permissões
// continuam sendo validados pelo aplicativo. O primeiro acesso usa a rede.
async function navegar(req, inicio) {
  const rede=fetch(req,{signal:AbortSignal.timeout(5000)}).then(r=>r.ok?r:null,()=>null);
  let timer;
  try {
    const resposta=inicio
      ? await Promise.race([rede,new Promise(resolve=>{timer=setTimeout(resolve,250)})])
      : await rede;
    if(resposta)return resposta;
    const local=await caches.open(CACHE).then(c=>c.match('/index.html')).catch(()=>null);
    return local||await rede||Response.error();
  } finally {
    clearTimeout(timer);
  }
}
self.addEventListener('fetch',event=>{
  const req=event.request,u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==self.location.origin)return;
  if(req.mode==='navigate'){
    event.respondWith(navegar(req,u.pathname==='/'));
    return;
  }
  if((FILES.includes(u.pathname)||u.pathname.startsWith('/assets/'))&&!u.search)
    event.respondWith(caches.open(CACHE).then(c=>c.match(req,{ignoreVary:true})).then(r=>r||caches.match(req,{ignoreVary:true})).then(r=>r||fetch(req)));
});`,
          );
          writeFileSync(
            resolve(pastaBuild, "health.json"),
            JSON.stringify({
              status: "ok",
              build: String(version),
              geradoEm: new Date().toISOString(),
            }),
          );
        },
      },
    ],
  };
});
