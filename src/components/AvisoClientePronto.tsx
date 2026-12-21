import { useEffect, useEffectEvent } from "react";
import { observarAviso } from "../services/avisosProntosTempoReal";
import { useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { CheckCheck, PhoneCall } from "lucide-react";
import { useAcesso } from "../auth/contexto";
import { podeAlterar } from "../auth/permissoes";
import { erroPublico } from "../lib/supabase";
import type { OrdemNoMapa } from "../lib/mapaOficina";
import type { OrdemServico } from "../services/ordensServico";
import type { PaginaServicos } from "../services/painelServicos";
import { registrarAvisoClientePronto } from "../services/avisoClientePronto";
import "./AvisoClientePronto.css";

type Registro = { id: string; revisao: number; cliente_avisado_em?: string | null };
type Props = Registro & { numero?: number; bloqueado?: boolean };

export function AvisoClientePronto({
  id,
  revisao,
  numero,
  cliente_avisado_em: anterior = null,
  bloqueado,
}: Props) {
  const acesso = useAcesso();
  const { demo, usuario } = acesso;
  const oficina = acesso.oficina!.id;
  const assistencia = acesso.oficina!.ramo === "assistencia_tecnica";
  const qc = useQueryClient();
  const mapa = ["mapa-oficina", demo, oficina];
  const lista = ["os", demo, oficina];
  const pagina = ["servicos", oficina, demo, "pagina", { tela: "atendimentos" }];
  const quadro = ["servicos", oficina, demo, "quadro", "prontos"];
  const chaves = assistencia ? [pagina, quadro] : [mapa, lista];
  async function atualizar(em: string | null) {
    // Evita que uma leitura periódica anterior ao clique reverta a confirmação.
    await Promise.all(
      chaves.map((queryKey) =>
        qc.cancelQueries({ queryKey, predicate: (q) => q.state.data !== undefined }),
      ),
    );
    const aplicar = <T extends Registro>(o: T) =>
      o.id === id && o.revisao === revisao ? { ...o, cliente_avisado_em: em } : o;
    if (assistencia) {
      const atualizar = (p: PaginaServicos) => ({
        ...p,
        atendimentos: p.atendimentos.map(aplicar),
      });
      qc.setQueriesData<PaginaServicos>({ queryKey: pagina }, (p) => p && atualizar(p));
      qc.setQueriesData<InfiniteData<PaginaServicos>>(
        { queryKey: quadro },
        (q) => q && { ...q, pages: q.pages.map(atualizar) },
      );
    } else {
      qc.setQueriesData<OrdemNoMapa[]>({ queryKey: mapa }, (m) => m?.map(aplicar));
      qc.setQueriesData<{ itens: OrdemServico[]; total: number }>(
        { queryKey: lista },
        (l) => l && { ...l, itens: l.itens.map(aplicar) },
      );
    }
  }
  const salvar = useMutation({
    networkMode: "always",
    mutationFn: (avisado: boolean) =>
      registrarAvisoClientePronto({
        oficina,
        demo,
        assistencia,
        id,
        revisao,
        anterior,
        avisado,
      }),
    onSuccess: atualizar,
    onError: () => {
      for (const queryKey of chaves) void qc.invalidateQueries({ queryKey });
    },
  });
  const receber = useEffectEvent((versao: number, em: string | null) => {
    if (versao === revisao && em !== anterior && !salvar.isPending) void atualizar(em);
  });
  useEffect(() => {
    if (demo || !usuario) return;
    return observarAviso(oficina, usuario, id, (versao, em) => receber(versao, em));
  }, [demo, usuario, oficina, id]);
  const editavel = podeAlterar(acesso, "work_orders");
  const marcado = salvar.isPending ? salvar.variables : !!anterior;
  const rotulo = marcado
    ? "Cliente avisado"
    : editavel
      ? "Cliente avisado?"
      : "Aviso pendente";
  const Icone = marcado ? CheckCheck : PhoneCall;
  return (
    <span className="aviso-cliente-pronto" data-avisado={marcado}>
      <label
        title={
          anterior
            ? `Avisado em ${new Date(anterior).toLocaleString("pt-BR")}`
            : "Confirme após avisar o cliente de que o serviço está pronto."
        }
      >
        <Icone size={16} aria-hidden="true" />
        <span aria-live="polite">{salvar.isPending ? "Salvando…" : rotulo}</span>
        <input
          type="checkbox"
          aria-label={`Cliente avisado de que a OS #${numero ?? id.slice(0, 8)} está pronta?`}
          checked={marcado}
          disabled={!editavel || bloqueado || salvar.isPending}
          onChange={(evento) => salvar.mutate(evento.target.checked)}
        />
      </label>
      {salvar.isError && <span role="alert">{erroPublico(salvar.error)}</span>}
    </span>
  );
}
