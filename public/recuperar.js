// Independente do React, da sessão e do SDK: funciona mesmo quando a entrada falha.
// Não lê tokens, cadastros, localStorage nem IndexedDB; não remove caches ou dados.
const $ = id => document.getElementById(id);
const diagnostico = { pagina: 'recuperacao-v1', verificacoes: {} };
let ocupada = false;
let siteDisponivel = false;
function mostrarDiagnostico() { $('diagnostico').value = JSON.stringify(diagnostico, null, 2); }
function mensagem(texto) { $('mensagem').textContent = texto; }
function estado(id, texto, ok) { $(id).textContent = texto; $(id).className = ok ? 'bom' : 'falha'; }
async function consultar(url, validar) {
  const inicio = performance.now();
  try {
    const r = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
    const json = await r.json();
    return { ok: validar(r.status, json), status: r.status, ms: Math.round(performance.now() - inicio), versao: typeof json.build === 'string' ? json.build : undefined };
  } catch (e) { return { ok: false, erro: e.name === 'TimeoutError' || e.name === 'AbortError' ? 'TEMPO_ESGOTADO' : 'SEM_RESPOSTA', ms: Math.round(performance.now() - inicio) }; }
}
async function verificar() {
  if (ocupada) return;
  ocupada = true; $('verificar').disabled = true; $('atualizar').disabled = true;
  mensagem('Verificando a conexão deste navegador…');
  diagnostico.quando = new Date().toISOString();
  const sufixo = `?verificar=${Date.now()}`;
  const [site, conta, direta] = await Promise.all([
    consultar('/health.json' + sufixo, (s,j) => s === 200 && j.status === 'ok'),
    consultar('/_supabase/auth/v1/health' + sufixo, (s,j) => (s === 200 && !!j.name) || (s === 401 && typeof j.message === 'string')),
    consultar('https://hzihxtjirttetnfdujcx.supabase.co/auth/v1/health' + sufixo, (s,j) => (s === 200 && !!j.name) || (s === 401 && typeof j.message === 'string')),
  ]);
  diagnostico.verificacoes = { site, conta, direta };
  diagnostico.aplicativoInstalado = !!navigator.serviceWorker?.controller;
  siteDisponivel = site.ok;
  estado('site', site.ok ? 'Conectado' : 'Sem resposta', site.ok);
  estado('conta', conta.ok ? 'Conectada' : 'Sem resposta', conta.ok);
  estado('versao', site.versao || 'Não foi possível consultar', site.ok);
  mensagem(site.ok ? 'Você pode carregar uma cópia atualizada do aplicativo, mantendo seus dados.' : 'O site não respondeu neste navegador. Copie o diagnóstico abaixo para o suporte.');
  mostrarDiagnostico(); ocupada = false; $('verificar').disabled = false; $('atualizar').disabled = !siteDisponivel;
}
async function atualizar() {
  if (ocupada || !siteDisponivel) return;
  ocupada = true; $('atualizar').disabled = true; $('verificar').disabled = true;
  mensagem('Conferindo a versão atual antes de abrir…');
  try {
    // Fetch comum, com parâmetro e sem cache: não recebe o fallback de navegação do worker antigo.
    const destino = '/?atualizado=' + Date.now();
    const r = await fetch(destino, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
    if (!r.ok || !r.headers.get('content-type')?.includes('text/html')) throw Error('VERSAO_INDISPONIVEL');
    const html = new DOMParser().parseFromString(await r.text(), 'text/html');
    const arquivo = html.querySelector('script[type="module"][src]')?.getAttribute('src');
    const url = arquivo && new URL(arquivo, location.origin);
    if (!url || url.origin !== location.origin || !url.pathname.startsWith('/assets/')) throw Error('VERSAO_INDISPONIVEL');
    url.searchParams.set('verificar', String(Date.now()));
    const js = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
    if (!js.ok || !/javascript/.test(js.headers.get('content-type') || '')) throw Error('VERSAO_INDISPONIVEL');
    await js.arrayBuffer();
    if ('serviceWorker' in navigator) {
      const registros = await navigator.serviceWorker.getRegistrations();
      for (const registro of registros) {
        const worker = registro.active || registro.waiting || registro.installing;
        if (worker && new URL(worker.scriptURL).origin === location.origin && new URL(worker.scriptURL).pathname === '/sw.js' && registro.scope === location.origin + '/') await registro.unregister();
      }
    }
    diagnostico.atualizacao = 'PRONTA'; mostrarDiagnostico();
    mensagem('Versão atual disponível. Abrindo o sistema…');
    location.replace(destino);
  } catch (e) {
    diagnostico.atualizacao = e.name === 'TimeoutError' || e.name === 'AbortError' ? 'TEMPO_ESGOTADO' : 'NAO_CONCLUIDA';
    mostrarDiagnostico(); mensagem('Não foi possível carregar a versão atual. Seus dados continuam preservados. Copie o diagnóstico para o suporte.');
    ocupada = false; $('atualizar').disabled = false; $('verificar').disabled = false;
  }
}
$('verificar').addEventListener('click', () => void verificar());
$('atualizar').addEventListener('click', () => void atualizar());
$('copiar').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('diagnostico').value); mensagem('Diagnóstico copiado.'); }
  catch { $('diagnostico').focus(); $('diagnostico').select(); mensagem('Selecione e copie o diagnóstico acima.'); }
});
void verificar();
