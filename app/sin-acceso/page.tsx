import Link from "next/link";
import { redirect } from "next/navigation";
import { obtenerSesion } from "@/lib/auth/sesion";
import AppShell from "@/components/AppShell";

export const dynamic = "force-dynamic";

// A donde llega quien abre una opción que su perfil no tiene marcada.
export default async function SinAccesoPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  return (
    <AppShell>
      <main className="mx-auto max-w-lg p-6">
        <div className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-6 text-center">
          <p className="mb-2 text-4xl">🔒</p>
          <h1 className="mb-2 text-xl font-black text-ranch-marron">Esta opción no está en tu perfil</h1>
          <p className="mb-4 text-sm text-ranch-marron/60">Si la necesitas, pídele al administrador que la marque en tu perfil (Configuración → Perfiles).</p>
          <Link href="/" className="inline-block rounded-xl bg-ranch-marron px-5 py-2 font-semibold text-ranch-crema">Ir al inicio</Link>
        </div>
      </main>
    </AppShell>
  );
}
