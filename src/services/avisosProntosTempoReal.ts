import { rpc } from "../lib/rpc";
import { supabase } from "../lib/supabase";

type Marca = [id: string, revisao: number, em: string | null];
type Receber = (revisao: number, em: string | null) => void;
const paineis = new Map<string, ReturnType<typeof abrirPainel>>();

function abrirPainel(cliente: NonNullable<typeof supabase>, oficina: string) {
  const ouvintes = new Map<string, Set<Receber>>();
  const controle = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lendo = false;
  let pendente = false;

  // Um lote por rajada de sinais. Se algo mudar durante a leitura, busca novamente.
  function sincronizar() {
    if (controle.signal.aborted) return;
    pendente = true;
    if (!lendo && !timer) timer = setTimeout(ler, 40);
  }

  async function ler() {
    timer = undefined;
    lendo = true;
    pendente = false;
    try {
      const ids = [...ouvintes.keys()];
      for (let i = 0; i < ids.length; i += 200) {
        const marcas = await rpc<Marca[]>(
          "consultar_avisos_prontos",
          {
            p_oficina: oficina,
            p_ids: ids.slice(i, i + 200),
          },
          controle.signal,
        );
        if (controle.signal.aborted) return;
        for (const [id, revisao, em] of marcas) {
          ouvintes.get(id)?.forEach((receber) => receber(revisao, em));
        }
      }
    } catch {
      // A leitura periódica da tela continua sendo a reserva em caso de falha.
    } finally {
      lendo = false;
      if (pendente) sincronizar();
    }
  }

  const canal = cliente
    .channel("avisos-prontos:" + oficina, { config: { private: true } })
    .on("broadcast", { event: "mudou" }, sincronizar)
    .subscribe((estado) => {
      // Inclui a janela entre a carga inicial e a assinatura, além das reconexões.
      if (estado === "SUBSCRIBED") sincronizar();
    });
  window.addEventListener("online", sincronizar);
  function fechar() {
    controle.abort();
    clearTimeout(timer);
    window.removeEventListener("online", sincronizar);
    void cliente.removeChannel(canal);
  }
  return { ouvintes, fechar };
}

// Os cartões do mapa e da lista compartilham um único canal privado por sessão.
export function observarAviso(
  oficina: string,
  usuario: string,
  id: string,
  receber: Receber,
) {
  if (!supabase) return;
  const chave = oficina + ":" + usuario;
  const painel = paineis.get(chave) ?? abrirPainel(supabase, oficina);
  paineis.set(chave, painel);
  const grupo = painel.ouvintes.get(id) ?? new Set<Receber>();
  grupo.add(receber);
  painel.ouvintes.set(id, grupo);
  return () => {
    grupo.delete(receber);
    if (!grupo.size) painel.ouvintes.delete(id);
    if (painel.ouvintes.size) return;
    // A troca de cartões no mesmo render não precisa abrir outro canal.
    queueMicrotask(() => {
      if (painel.ouvintes.size || paineis.get(chave) !== painel) return;
      paineis.delete(chave);
      painel.fechar();
    });
  };
}
