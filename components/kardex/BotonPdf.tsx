"use client";

/**
 * Exporta un kardex a PDF con la impresión del navegador ("Guardar como PDF").
 * Sin `itemId`: el resumen y el detalle de TODOS. Con `itemId`: solo ese alimento o insumo.
 * Abre los <details> que van al papel, marca el <body> para que el CSS de impresión oculte lo
 * demás y pone `nombreArchivo` como título de la página, que es el nombre que el navegador
 * propone para el PDF. Al cerrar la ventana de impresión deja la pantalla como estaba.
 */
export default function BotonPdf({ itemId, nombreArchivo, etiqueta = "📄 PDF", className }: { itemId?: string; nombreArchivo: string; etiqueta?: string; className?: string }) {
  const exportar = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const detalles = [...document.querySelectorAll<HTMLDetailsElement>("details[data-kardex]")];
    const antes = detalles.map((d) => d.open);
    const tituloAntes = document.title;
    for (const d of detalles) if (!itemId || d.dataset.kardex === itemId) d.open = true;
    if (itemId) {
      document.body.dataset.kardexSolo = itemId;
      detalles.find((d) => d.dataset.kardex === itemId)?.setAttribute("data-pdf-sel", "");
    }
    // Los navegadores no aceptan "/" ni ":" en el nombre del archivo.
    document.title = nombreArchivo.replace(/[\\/:*?"<>|]+/g, "-").trim();
    const restaurar = () => {
      detalles.forEach((d, i) => (d.open = antes[i]));
      delete document.body.dataset.kardexSolo;
      for (const d of detalles) d.removeAttribute("data-pdf-sel");
      document.title = tituloAntes;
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
