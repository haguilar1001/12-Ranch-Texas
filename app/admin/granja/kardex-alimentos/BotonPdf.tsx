"use client";

/**
 * Exporta el kardex a PDF con la impresión del navegador ("Guardar como PDF").
 * Sin `alimentoId`: el resumen y el detalle de TODOS los alimentos. Con `alimentoId`: solo ese
 * alimento. Abre los <details> que van al papel, marca el <body> para que el CSS de impresión
 * oculte lo demás y, al cerrar la ventana de impresión, deja la pantalla como estaba.
 */
export default function BotonPdf({ alimentoId, etiqueta = "📄 PDF", className }: { alimentoId?: string; etiqueta?: string; className?: string }) {
  const exportar = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const detalles = [...document.querySelectorAll<HTMLDetailsElement>("details[data-kardex]")];
    const antes = detalles.map((d) => d.open);
    for (const d of detalles) if (!alimentoId || d.dataset.kardex === alimentoId) d.open = true;
    if (alimentoId) {
      document.body.dataset.kardexSolo = alimentoId;
      detalles.find((d) => d.dataset.kardex === alimentoId)?.setAttribute("data-pdf-sel", "");
    }
    const restaurar = () => {
      detalles.forEach((d, i) => (d.open = antes[i]));
      delete document.body.dataset.kardexSolo;
      for (const d of detalles) d.removeAttribute("data-pdf-sel");
      window.removeEventListener("afterprint", restaurar);
    };
    window.addEventListener("afterprint", restaurar);
    window.print();
  };
  return (
    <button
      type="button"
      onClick={exportar}
      className={className ?? "rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema hover:bg-ranch-marron-oscuro"}
    >
      {etiqueta}
    </button>
  );
}
