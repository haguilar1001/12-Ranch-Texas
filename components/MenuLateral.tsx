"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { logout } from "@/lib/auth/actions";
import { enlaceActivo, type SeccionMenu } from "@/lib/menu-activo";

// Barra lateral de la app.
//  · Escritorio (lg+): fija a la izquierda. Se puede COLAPSAR a solo iconos (queda guardado en
//    una cookie, así no "salta" al recargar) para darle ancho a la taquilla.
//  · Celular/tablet: barra superior con el logo y ☰, que abre la misma barra como cajón.
// Menú por NIVELES (sin acordeón ni barra de desplazamiento): primero se ven solo las secciones;
// al tocar una, esa lista se esconde y aparecen las opciones de la sección, con "‹ Menú" para volver.
// Al entrar a una página, el menú muestra de una vez la sección a la que pertenece.

const COOKIE = "menu_colapsado";

export default function MenuLateral({
  secciones,
  usuario,
  colapsadoInicial,
  children,
}: {
  secciones: SeccionMenu[];
  usuario: { nombre: string; rol: string };
  colapsadoInicial: boolean;
  children: ReactNode;
}) {
  const path = usePathname();
  const tab = useSearchParams().get("tab");
  const activo = useMemo(() => enlaceActivo(secciones, path, tab), [secciones, path, tab]);
  const seccionActiva = useMemo(
    () => secciones.find((s) => (s.href ? s.href === activo : s.grupos?.some((g) => g.enlaces.some((e) => e.href === activo))))?.id ?? null,
    [secciones, activo],
  );

  const [colapsado, setColapsado] = useState(colapsadoInicial);
  const [cajon, setCajon] = useState(false); // menú abierto en celular
  // Sección cuyas opciones se están viendo (null = lista de secciones). Solo secciones con opciones.
  const conOpciones = (id: string | null) => (id && secciones.find((s) => s.id === id)?.grupos?.length ? id : null);
  const [vista, setVista] = useState<string | null>(() => conOpciones(seccionActiva));
  const [direccion, setDireccion] = useState<"der" | "izq">("der");

  // Al navegar: se cierra el cajón y el menú muestra la sección de la página nueva.
  useEffect(() => {
    setCajon(false);
    setVista(conOpciones(seccionActiva));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tab, seccionActiva]);

  // Escape cierra el cajón; con el cajón abierto no se desplaza la página de fondo.
  useEffect(() => {
    if (!cajon) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setCajon(false);
    document.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = "";
    };
  }, [cajon]);

  function alternarColapso() {
    const nuevo = !colapsado;
    setColapsado(nuevo);
    document.cookie = `${COOKIE}=${nuevo ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  }

  function entrar(id: string) {
    // Colapsada, tocar un icono expande la barra y entra a esa sección.
    if (colapsado) alternarColapso();
    setDireccion("der");
    setVista(id);
  }
  function volver() {
    setDireccion("izq");
    setVista(null);
  }

  const contenido = (modoCajon: boolean) => {
    const angosto = colapsado && !modoCajon;
    const actual = !angosto && vista ? secciones.find((s) => s.id === vista) : undefined;
    return (
      <div className="flex h-full flex-col">
        {/* Logo + colapsar */}
        <div className={`flex items-center border-b border-white/10 ${modoCajon ? "justify-between px-3 py-3" : `h-12 px-2 ${angosto ? "justify-center" : "justify-end"}`}`}>
          {modoCajon && (
            <Link href="/" className="flex items-center rounded-lg bg-ranch-crema px-2 py-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="Ranch Texas" className="h-8 w-auto" />
            </Link>
          )}
          {modoCajon ? (
            <button onClick={() => setCajon(false)} aria-label="Cerrar menú" className="grid h-10 w-10 place-items-center rounded-lg text-xl text-ranch-crema hover:bg-white/10">✕</button>
          ) : (
            <button
              onClick={alternarColapso}
              aria-label={colapsado ? "Expandir menú" : "Colapsar menú"}
              title={colapsado ? "Expandir menú" : "Colapsar menú"}
              className="grid h-8 w-8 place-items-center rounded-lg text-ranch-crema/60 hover:bg-white/10 hover:text-ranch-crema"
            >
              {colapsado ? "»" : "«"}
            </button>
          )}
        </div>

        <nav className="sin-barra flex-1 overflow-y-auto overscroll-contain px-2 py-2" aria-label="Menú principal">
          {actual ? (
            /* ---------------- NIVEL 2: opciones de la sección elegida */
            <div key={`s-${actual.id}`} className={direccion === "der" ? "menu-entra-der" : "menu-entra-izq"}>
              <button onClick={volver} className="mb-2 flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold uppercase tracking-wider text-ranch-crema/60 hover:bg-white/10 hover:text-ranch-crema">
                <span className="text-base leading-none">‹</span> Menú
              </button>
              <div className="mb-2 flex items-center gap-2.5 rounded-xl bg-white/10 px-3 py-2">
                <span className="text-xl">{actual.icono}</span>
                <span className="text-sm font-black uppercase tracking-wide text-ranch-dorado">{actual.label}</span>
              </div>
              {actual.grupos!.map((g, i) => (
                <div key={g.titulo ?? i} className={i > 0 ? "mt-2" : ""}>
                  {g.titulo && <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-ranch-crema/40">{g.titulo}</p>}
                  {g.enlaces.map((e) => {
                    const aqui = activo === e.href;
                    return (
                      <Link
                        key={e.href}
                        href={e.href}
                        title={e.desc}
                        aria-current={aqui ? "page" : undefined}
                        className={`mb-px flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] transition ${
                          aqui ? "bg-ranch-dorado font-semibold text-ranch-marron-oscuro shadow" : "text-ranch-crema/80 hover:bg-white/10 hover:text-ranch-crema"
                        }`}
                      >
                        <span className="w-5 shrink-0 text-center">{e.icono}</span>
                        <span className="leading-tight">{e.label}</span>
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : (
            /* ---------------- NIVEL 1: solo las secciones */
            <div key="secciones" className={angosto ? "" : direccion === "izq" ? "menu-entra-izq" : ""}>
              {secciones.map((s) => {
                const esActiva = seccionActiva === s.id;
                const clase = `group mb-px flex w-full items-center gap-2.5 rounded-lg py-1.5 text-left transition ${angosto ? "justify-center px-0" : "px-3"} ${
                  esActiva ? "bg-white/10 text-ranch-dorado" : "text-ranch-crema/85 hover:bg-white/10 hover:text-ranch-crema"
                } ${angosto && esActiva ? "ring-1 ring-ranch-dorado/60" : ""}`;
                const cuerpo = (
                  <>
                    <span className="w-6 text-center text-base">{s.icono}</span>
                    {!angosto && (
                      <>
                        <span className="flex-1 whitespace-nowrap text-[12px] font-bold uppercase tracking-wide">{s.label}</span>
                        {!s.href && <span className="text-ranch-crema/30 transition group-hover:translate-x-0.5 group-hover:text-ranch-crema/70">›</span>}
                      </>
                    )}
                  </>
                );
                return s.href ? (
                  <Link key={s.id} href={s.href} title={angosto ? s.label : undefined} className={clase}>{cuerpo}</Link>
                ) : (
                  <button key={s.id} onClick={() => entrar(s.id)} title={angosto ? s.label : undefined} className={clase}>{cuerpo}</button>
                );
              })}
            </div>
          )}
        </nav>

        {/* Usuario + salir (en escritorio va en la barra superior) */}
        {modoCajon && <div className={`flex items-center gap-2 border-t border-white/10 px-3 py-3 ${angosto ? "flex-col" : ""}`}>
          <Link href="/perfil" title="Mi cuenta" className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 hover:bg-white/10 ${angosto ? "justify-center" : ""}`}>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ranch-dorado text-sm font-black text-ranch-marron-oscuro">
              {usuario.nombre.trim().charAt(0)}
            </span>
            {!angosto && (
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-sm font-semibold text-ranch-crema">{usuario.nombre}</span>
                <span className="block text-xs text-ranch-crema/50">{usuario.rol}</span>
              </span>
            )}
          </Link>
          <form action={logout}>
            <button title="Salir" className="rounded-lg border border-white/20 px-2.5 py-1.5 text-xs font-semibold text-ranch-crema hover:bg-white/10">
              {angosto ? "⎋" : "Salir"}
            </button>
          </form>
        </div>}
      </div>
    );
  };

  return (
    <>
      {/* ------------------------------------------------ ESCRITORIO */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden bg-ranch-marron shadow-xl transition-[width] duration-200 print:hidden lg:block ${colapsado ? "w-16" : "w-56"}`}
      >
        {contenido(false)}
      </aside>

      {/* ------------------------------------------------ CELULAR: barra superior + cajón */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b-2 border-ranch-marron/15 bg-ranch-crema/95 px-3 py-2 backdrop-blur print:hidden lg:hidden">
        <Link href="/" className="flex items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Ranch Texas" className="h-9 w-auto" />
        </Link>
        <button
          onClick={() => setCajon(true)}
          aria-label="Abrir menú"
          className="flex h-11 w-11 items-center justify-center rounded-lg border border-ranch-marron/30 text-xl text-ranch-marron hover:bg-ranch-marron/10"
        >
          ☰
        </button>
      </header>

      {cajon && (
        <div className="fixed inset-0 z-40 print:hidden lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/40" onClick={() => setCajon(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-ranch-marron shadow-2xl">{contenido(true)}</aside>
        </div>
      )}

      {/* ------------------------------------------------ CONTENIDO */}
      <div className={`transition-[padding] duration-200 print:pl-0 ${colapsado ? "lg:pl-16" : "lg:pl-56"}`}>
        {/* Barra superior de escritorio: logo a la izquierda, usuario y salir a la derecha. */}
        <header className="sticky top-0 z-20 hidden h-12 items-center justify-between border-b border-ranch-marron/10 bg-ranch-crema/90 px-4 backdrop-blur print:hidden lg:flex">
          <Link href="/" className="flex items-center" title="Inicio">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="Ranch Texas" className="h-9 w-auto" />
          </Link>
          <div className="flex items-center gap-2">
            <Link href="/perfil" title="Mi cuenta" className="flex items-center gap-2 rounded-full py-1 pl-1 pr-3 hover:bg-ranch-marron/10">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-ranch-dorado text-sm font-black text-ranch-marron-oscuro">{usuario.nombre.trim().charAt(0)}</span>
              <span className="leading-tight">
                <span className="block text-sm font-semibold text-ranch-marron">{usuario.nombre}</span>
                <span className="block text-[11px] text-ranch-marron/50">{usuario.rol}</span>
              </span>
            </Link>
            <form action={logout}>
              <button title="Salir" className="rounded-lg border border-ranch-marron/25 px-3 py-1 text-xs font-semibold text-ranch-marron hover:bg-ranch-marron/10">Salir</button>
            </form>
          </div>
        </header>
        {children}
      </div>
    </>
  );
}
