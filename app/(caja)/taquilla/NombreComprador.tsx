"use client";

import { useEffect, useState } from "react";
import { buscarClientesPorNombre, type ClienteSugerido } from "./actions";
import { enmascararCelular, enmascararDocumento, palabrasBusqueda } from "@/lib/clientes/busqueda";

/** Pausa al teclear antes de ir a buscar. */
const ESPERA_BUSQUEDA_MS = 300;

/**
 * Campo "Nombre" del comprador con la lista de clientes ya registrados. Elegir uno es la
 * confirmación del cajero (ver Cliente en el schema); si no elige, sigue siendo nuevo.
 */
export default function NombreComprador({
  value, onChange, onElegir, className,
}: {
  value: string;
  onChange: (nombre: string) => void;
  onElegir: (cliente: ClienteSugerido) => void;
  className: string;
}) {
  // Solo se abre cuando el cajero teclea: un nombre puesto por la app (corrección,
  // sugerencia por celular) no despliega la lista.
  const [abierto, setAbierto] = useState(false);
  const [opciones, setOpciones] = useState<ClienteSugerido[]>([]);
  /** -1 = ninguna marcada: un Enter suelto no elige a nadie. */
  const [marcada, setMarcada] = useState(-1);

  useEffect(() => {
    setMarcada(-1);
    if (!abierto || palabrasBusqueda(value).length === 0) {
      setOpciones([]);
      return;
    }
    let vigente = true;
    const t = setTimeout(async () => {
      // Sin internet no hay lista, y ya: el cajero sigue digitando.
      const r = await buscarClientesPorNombre(value).catch(() => []);
      if (!vigente) return; // Ya se tecleó otra cosa: esta respuesta no aplica.
      setOpciones(r);
      setMarcada(-1);
    }, ESPERA_BUSQUEDA_MS);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [value, abierto]);

  const visible = abierto && opciones.length > 0;

  function elegir(c: ClienteSugerido) {
    setAbierto(false);
    onElegir(c);
  }

  function alTeclear(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!visible) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const paso = e.key === "ArrowDown" ? 1 : -1;
      setMarcada((m) => (m < 0 && paso < 0 ? opciones.length - 1 : (m + paso + opciones.length) % opciones.length));
    } else if (e.key === "Enter" && marcada >= 0) {
      e.preventDefault();
      elegir(opciones[marcada]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setAbierto(false);
    }
  }

  return (
    <div className="relative">
      <input
        value={value}
        onChange={(e) => {
          setAbierto(true);
          onChange(e.target.value);
        }}
        onBlur={() => setAbierto(false)}
        onKeyDown={alTeclear}
        placeholder="Nombre *"
        autoComplete="off"
        role="combobox"
        aria-expanded={visible}
        aria-controls="lista-compradores"
        aria-activedescendant={visible && marcada >= 0 ? `comprador-${opciones[marcada]?.id}` : undefined}
        className={`w-full ${className}`}
      />
      {visible && (
        <ul
          id="lista-compradores"
          role="listbox"
          aria-label="Clientes ya registrados"
          className="absolute left-0 top-full z-30 mt-1 w-full min-w-[min(20rem,90vw)] overflow-hidden rounded-lg border border-ranch-marron/25 bg-white shadow-lg"
        >
          {opciones.map((c, i) => (
            <li
              key={c.id}
              id={`comprador-${c.id}`}
              role="option"
              aria-selected={i === marcada}
              // Sin esto el campo pierde el foco y la lista se cierra antes del clic.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setMarcada(i)}
              onClick={() => elegir(c)}
              className={`cursor-pointer border-b border-ranch-marron/10 px-3 py-2.5 last:border-b-0 ${i === marcada ? "bg-ranch-dorado/15" : ""}`}
            >
              <span className="block text-sm font-semibold text-ranch-marron">{c.nombre}</span>
              <span className="block text-xs text-ranch-marron/60">
                📱 {enmascararCelular(c.celular)}
                {c.documento && ` · Doc. ${enmascararDocumento(c.documento)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
