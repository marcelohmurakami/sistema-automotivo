export function Paginacao({
  pagina,
  total,
  mudar,
}: {
  pagina: number;
  total: number;
  mudar: (p: number) => void;
}) {
  const ultima = (pagina + 1) * 30 >= total;
  if (pagina === 0 && ultima) return null;
  return (
    <div className="compra-paginacao">
      <span>
        {total} registros · Página {pagina + 1}
      </span>
      <button
        type="button"
        className="botao-secundario"
        disabled={!pagina}
        onClick={() => mudar(pagina - 1)}
      >
        Anterior
      </button>
      <button
        type="button"
        className="botao-secundario"
        disabled={ultima}
        onClick={() => mudar(pagina + 1)}
      >
        Próxima
      </button>
    </div>
  );
}
