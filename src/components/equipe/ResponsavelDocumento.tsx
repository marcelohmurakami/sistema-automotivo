import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAcesso } from "../../auth/contexto";
import { Dialogo } from "../Dialogo";
import { rpc } from "../../lib/rpc";
import { erroEquipe } from "../../services/equipe";

export function ResponsavelDocumento({
  id,
  revisao,
  usuario,
}: {
  id: string;
  revisao: number;
  usuario?: string | null;
}) {
  const a = useAcesso(),
    qc = useQueryClient();
  const [aberto, setAberto] = useState(false),
    [ocupado, setOcupado] = useState(false),
    [erro, setErro] = useState("");
  const q = useQuery({
    queryKey: ["vinculos-equipe", a.usuario, a.oficina?.id],
    enabled: aberto && !a.demo,
    queryFn: ({ signal }) =>
      rpc<{ membros: { usuario_id: string; nome: string }[] }>(
        "consultar_vinculos_equipe",
        { p_oficina: a.oficina!.id },
        signal,
      ),
  });
  if (a.oficina?.perfil === "staff" || a.oficina?.modulos?.atendimentos === "leitura")
    return null;
  return (
    <>
      <button
        type="button"
        className="botao-secundario"
        onClick={() => setAberto(true)}
      >
        Definir responsável
      </button>
      <Dialogo
        aberto={aberto}
        fechar={() => !ocupado && setAberto(false)}
        titulo="Responsável pelo atendimento"
      >
        <p>O funcionário escolhido poderá consultar e executar este atendimento.</p>
        {q.isPending && !a.demo ? (
          <p role="status">Carregando equipe…</p>
        ) : q.isError ? (
          <p role="alert">{erroEquipe(q.error)}</p>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (ocupado) return;
              const escolhido = String(
                new FormData(e.currentTarget).get("usuario") || "",
              );
              setOcupado(true);
              setErro("");
              try {
                if (a.demo) {
                  setErro("Entre na conta da empresa para atribuir um acesso real.");
                  return;
                }
                await rpc("atribuir_responsavel_documento", {
                  p_oficina: a.oficina!.id,
                  p_documento: id,
                  p_usuario: escolhido || null,
                  p_revisao: revisao,
                });
                await qc.invalidateQueries({
                  predicate: (q) =>
                    [
                      "os-detalhe",
                      "os",
                      "mapa-oficina",
                      "detalhes-atendimento",
                      "servicos",
                    ].includes(String(q.queryKey[0])),
                });
                setAberto(false);
              } catch (e) {
                setErro(erroEquipe(e));
              } finally {
                setOcupado(false);
              }
            }}
          >
            <label>
              Funcionário
              <select name="usuario" defaultValue={usuario || ""} disabled={ocupado}>
                <option value="">Sem responsável</option>
                {q.data?.membros.map((m) => (
                  <option value={m.usuario_id} key={m.usuario_id}>
                    {m.nome}
                  </option>
                ))}
              </select>
            </label>
            {erro && <p role="alert">{erro}</p>}
            <button className="botao-primario" disabled={ocupado}>
              {ocupado ? "Salvando…" : "Salvar responsável"}
            </button>
          </form>
        )}
      </Dialogo>
    </>
  );
}
