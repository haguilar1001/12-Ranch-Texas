// Correo de las 5 a. m. con el despacho de alimentos del día (GitHub Actions, ver
// .github/workflows/despacho-correo.yml). Destinatarios en DESPACHO_CORREOS (separados por coma).
import "dotenv/config";
import { prisma } from "../lib/db";
import { fechaBogota } from "../lib/tiempo";
import { racionesParaPlanilla } from "../lib/animales/planilla-bd";
import { armarDespacho } from "../lib/animales/despacho";
import { despachoHtml, fechaLargaDespacho } from "../lib/animales/despacho-html";
import { enviarCorreo } from "../lib/correo/brevo";

async function main() {
  const fecha = process.argv[2] || fechaBogota();
  const d = armarDespacho(await racionesParaPlanilla(fecha), fecha);
  const enlace = `${process.env.APP_URL || "https://ranch-texas.up.railway.app"}/admin/reportes/inventarios?r=despacho&fecha=${fecha}`;
  const faltan = d.alimentos.filter((a) => a.falta).length;
  const r = await enviarCorreo({
    para: (process.env.DESPACHO_CORREOS ?? "").split(","),
    asunto: `Despacho de alimentos ${fechaLargaDespacho(fecha)}${faltan ? ` · ⚠ ${faltan} no alcanza${faltan === 1 ? "" : "n"}` : ""}`,
    html: despachoHtml(d, enlace),
  });
  if (!r.ok) throw new Error(r.error);
  console.log(`Despacho ${fecha} enviado (${d.alimentos.length} alimentos).`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
