"use client";

import { useEffect, useRef, useState } from "react";
import { leerBonoQr } from "./actions";
import type { BonoQrTiquete } from "@/lib/bonos/taquilla";

type Detector = { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> };

/** Lector del navegador si existe; si no, el mismo de la pantalla de Escaneo (servido desde la app). */
async function crearDetector(): Promise<Detector> {
  const Nativo = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
  if (Nativo) return new Nativo({ formats: ["qr_code"] });
  const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
  prepareZXingModule({ overrides: { locateFile: (ruta: string, prefijo: string) => (ruta.endsWith(".wasm") ? "/vendor/zxing_reader.wasm" : prefijo + ruta) } });
  return new BarcodeDetector({ formats: ["qr_code"] });
}

/**
 * Casilla para escanear el QR de un bono con lector USB (escribe el código y Enter) o con la cámara.
 * El servidor dice si sirve; aquí solo se evita repetirlo en el mismo tiquete.
 */
export default function EscanearBono({ enTiquete, corrigeVentaId, onLeido }: {
  enTiquete: BonoQrTiquete[]; corrigeVentaId: string | null; onLeido: (b: BonoQrTiquete) => void;
}) {
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [camara, setCamara] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cola = useRef<Promise<void>>(Promise.resolve());
  const ultimo = useRef({ codigo: "", t: 0 });
  // La cámara y la cola leen siempre el tiquete actual, no el de cuando arrancaron.
  const vistos = useRef(new Set<string>());
  vistos.current = new Set(enTiquete.map((b) => b.id));

  async function leer(codigo: string) {
    try {
      const r = await leerBonoQr(codigo, corrigeVentaId);
      if (!r.ok) { setMsg({ ok: false, t: r.error }); return; }
      if (vistos.current.has(r.bono.id)) { setMsg({ ok: true, t: `✓ ${r.bono.codigo} ya está en este tiquete; no se suma dos veces.` }); return; }
      vistos.current.add(r.bono.id);
      onLeido(r.bono);
      setMsg({ ok: true, t: `✓ ${r.bono.codigo} · ${r.bono.paquete} · ${r.bono.cliente}` });
    } catch {
      setMsg({ ok: false, t: "No hay conexión con el servidor. Para redimir bonos se necesita internet." });
    }
  }
  /** En fila: con lector USB se pueden pasar varios seguidos sin perder ninguno. */
  function procesar(texto: string) {
    const codigo = texto.trim();
    if (!codigo) return;
    const ahora = Date.now();
    // Mientras la cámara siga viendo el mismo QR no se vuelve a preguntar por él.
    if (codigo === ultimo.current.codigo && ahora - ultimo.current.t < 2500) { ultimo.current.t = ahora; return; }
    ultimo.current = { codigo, t: ahora };
    cola.current = cola.current.then(() => leer(codigo));
  }
  const procesarRef = useRef(procesar);
  procesarRef.current = procesar;

  useEffect(() => {
    if (!camara) return;
    let cancelado = false;
    let stream: MediaStream | null = null;
    let espera: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      try {
        const detector = await crearDetector();
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("el navegador no permite usar la cámara");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (cancelado) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = stream;
        await v.play();
        const ciclo = async () => {
          if (cancelado) return;
          try {
            const c = v.readyState >= 2 ? await detector.detect(v) : [];
            if (c[0]?.rawValue && !cancelado) procesarRef.current(c[0].rawValue);
          } catch { /* un cuadro suelto puede fallar: se sigue con el siguiente */ }
          if (!cancelado) espera = setTimeout(ciclo, 150);
        };
        void ciclo();
      } catch (e) {
        if (cancelado) return;
        setMsg({ ok: false, t: `No se pudo usar la cámara (${e instanceof Error ? e.message : "error"}). Usa el lector.` });
        setCamara(false);
      }
    })();
    return () => { cancelado = true; clearTimeout(espera); stream?.getTracks().forEach((t) => t.stop()); };
  }, [camara]);

  return (
    <div className="mb-2">
      <div className="flex gap-2">
        <input
          ref={inputRef} aria-label="Escanear QR del bono" placeholder="Clic aquí y escanea el QR del bono" autoComplete="off"
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const v = e.currentTarget.value;
            e.currentTarget.value = "";
            procesar(v);
          }}
          className="min-h-[3rem] min-w-0 flex-1 rounded-xl border-2 border-ranch-marron/25 px-3 text-base focus:border-ranch-dorado focus:outline-none"
        />
        <button type="button" onClick={() => setCamara((c) => !c)} className="min-h-[3rem] shrink-0 rounded-xl border-2 border-ranch-marron/25 px-3 font-semibold text-ranch-marron">{camara ? "Apagar cámara" : "📷 Cámara"}</button>
      </div>
      {camara && <video ref={videoRef} muted playsInline autoPlay className="mt-2 max-h-64 w-full rounded-lg bg-black" />}
      {msg && <p role="status" className={`mt-2 rounded-lg px-3 py-2 text-sm font-semibold ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-100 text-red-800"}`}>{msg.t}</p>}
    </div>
  );
}
