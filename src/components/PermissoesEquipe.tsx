import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAcesso } from "../auth/contexto";
import { rpc } from "../lib/rpc";
import { erroEquipe, type MembroEquipe } from "../services/equipe";
import "../pages/DadosSeguranca.css";
import { modulosAcesso } from "../lib/planosAcesso";
type Restricao = {
  usuario_id: string;
  regras: Record<string, string>;
  revisao: number;
};
export function PermissoesEquipe({ membro }: { membro: MembroEquipe }) {
  const qc = useQueryClient();
  const a = useAcesso(),
    w = a.oficina!.id,
    [busy, setBusy] = useState(false),
    [aviso, setAviso] = useState(""),
    [erro, setErro] = useState("");
  const q = useQuery({
    queryKey: ["restricoes-acesso", a.usuario, w],
    enabled: !a.demo,
    queryFn: ({ signal }) =>
      rpc<Restricao[]>("consultar_restricoes_acesso", { p_oficina: w }, signal),
    retry: false,
  });
  const atual = q.data?.find((r) => r.usuario_id === membro.usuario_id);
  const vinculos = useQuery({
    queryKey: ["vinculos-equipe", a.usuario, w],
    enabled: !a.demo,
    queryFn: ({ signal }) =>
      rpc<{
        membros: {
          usuario_id: string;
          funcionario_id: string | null;
          revisao: number;
        }[];
        funcionarios: { id: string; nome: string }[];
      }>("consultar_vinculos_equipe", { p_oficina: w }, signal),
  });
  const vinculo = vinculos.data?.membros.find(
    (m) => m.usuario_id === membro.usuario_id,
  );
  return (
    <div className="dados-bloco">
      <p>{membro.email}</p>
      <p>
        Limite o acesso por área. “Padrão do perfil” mantém as permissões do gerente ou
        funcionário e do plano contratado.
      </p>
      {membro.perfil === "staff" && (
        <p>
          Este funcionário vê somente os atendimentos atribuídos a ele. Use “Definir
          responsável” na OS ou vincule o cadastro que já participa da equipe do
          atendimento.
        </p>
      )}
      {vinculos.data && (
        <label>
          Cadastro do funcionário
          <select
            value={vinculo?.funcionario_id || ""}
            disabled={busy}
            onChange={async (e) => {
              if (!vinculo) return;
              const id = e.target.value;
              setBusy(true);
              setErro("");
              try {
                await rpc("vincular_acesso_funcionario", {
                  p_oficina: w,
                  p_usuario: membro.usuario_id,
                  p_funcionario: id || null,
                  p_revisao: vinculo.revisao,
                });
                await vinculos.refetch();
                await qc.invalidateQueries({ queryKey: ["equipe"] });
                setAviso("Vínculo atualizado.");
              } catch (e) {
                setErro(erroEquipe(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <option value="">Sem vínculo — atribuir diretamente na OS</option>
            {vinculos.data.funcionarios.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome}
              </option>
            ))}
          </select>
        </label>
      )}
      {q.isPending && !a.demo ? (
        <p role="status">Consultando permissões…</p>
      ) : q.isError ? (
        <p role="alert">{erroEquipe(q.error)}</p>
      ) : (
        <form
          key={atual?.revisao || 0}
          className="dados-permissoes"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            const regras = {
              ...atual?.regras,
              ...Object.fromEntries(new FormData(e.currentTarget)),
            };
            setBusy(true);
            setErro("");
            setAviso("");
            void (async () => {
              try {
                if (!a.demo) {
                  await rpc("salvar_restricoes_acesso", {
                    p_oficina: w,
                    p_usuario: membro.usuario_id,
                    p_regras: regras,
                    p_revisao: atual?.revisao || 0,
                  });
                  await q.refetch();
                }
                setAviso(
                  a.demo
                    ? "Demonstração: nenhuma permissão real foi alterada."
                    : "Permissões atualizadas. As novas operações já respeitam estes limites.",
                );
              } catch (e) {
                setErro(erroEquipe(e));
              } finally {
                setBusy(false);
              }
            })();
          }}
        >
          {Object.entries(modulosAcesso)
            .filter(
              ([k, m]) =>
                (!m.recurso || a.permite(m.recurso)) &&
                (membro.perfil !== "staff" ||
                  ["atendimentos", "arquivos", "agenda", "catalogo"].includes(k)),
            )
            .map(([k, m]) => (
              <label key={k}>
                {m.nome}
                <select
                  name={k}
                  defaultValue={atual?.regras[k] || "padrao"}
                  disabled={busy}
                >
                  <option value="padrao">Padrão do perfil</option>
                  <option value="leitura">Somente consultar</option>
                  <option value="nenhum">Sem acesso</option>
                </select>
              </label>
            ))}
          <button className="botao-primario" disabled={busy}>
            {busy ? "Salvando…" : "Salvar permissões"}
          </button>
        </form>
      )}
      {erro && (
        <p role="alert" className="erro-formulario">
          {erro}
        </p>
      )}
      {aviso && <p role="status">{aviso}</p>}
    </div>
  );
}
