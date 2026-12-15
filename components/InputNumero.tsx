"use client";

import { useLayoutEffect, useRef, type InputHTMLAttributes } from "react";
import { formatearEntrada } from "@/lib/dinero/numero";

/**
 * Casilla de número con separador de miles mientras se escribe (formato Colombia: "1.000",
 * "1.234,5"). Un `<input type="number">` no puede mostrar el punto de miles; esta es de texto.
 *
 * `value` y `onChange` manejan el TEXTO con formato ("1.234,5"): se interpreta al guardar con
 * `parseNumero` (cantidades) o `parseCOP`/`entero` (enteros). `decimales` = máximo de decimales
 * (0 = solo enteros). La tecla "." escribe la coma decimal, para los teclados que solo la traen.
 */
export default function InputNumero({
  value, onChange, decimales = 0, ...resto
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "inputMode"> & {
  value: string;
  onChange: (valor: string) => void;
  decimales?: number;
}) {
  const ref = useRef<HTMLInputElement>(null);
  // Cuántos dígitos/comas había antes del cursor: al reformatear se devuelve el cursor ahí.
  const cursor = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || cursor.current === null || document.activeElement !== el) return;
    let n = cursor.current;
    let pos = 0;
    while (pos < value.length && n > 0) { if (/[\d,]/.test(value[pos])) n--; pos++; }
    el.setSelectionRange(pos, pos);
    cursor.current = null;
  }, [value]);

  function aplicar(crudo: string, posicion: number | null) {
    cursor.current = posicion === null ? null : crudo.slice(0, posicion).replace(/[^\d,]/g, "").length;
    onChange(formatearEntrada(crudo, decimales));
  }

  return (
    <input
      {...resto}
      ref={ref}
      type="text"
      inputMode={decimales > 0 ? "decimal" : "numeric"}
      autoComplete="off"
      value={value}
      onChange={(e) => aplicar(e.target.value, e.target.selectionStart)}
      onKeyDown={(e) => {
        resto.onKeyDown?.(e);
        if (e.defaultPrevented || e.key !== "." || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        if (decimales <= 0) return;
        const el = e.currentTarget;
        const ini = el.selectionStart ?? el.value.length;
        const fin = el.selectionEnd ?? ini;
        aplicar(`${el.value.slice(0, ini)},${el.value.slice(fin)}`, ini + 1);
      }}
    />
  );
}
