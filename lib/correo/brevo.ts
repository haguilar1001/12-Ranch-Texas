// Correo por la API HTTP de Brevo (Railway y GitHub bloquean SMTP). Sin clave no envía y lo dice.
export async function enviarCorreo(e: { para: string[]; asunto: string; html: string; adjuntos?: { nombre: string; contenido: Uint8Array }[] }): Promise<{ ok: boolean; error?: string }> {
  const clave = process.env.BREVO_API_KEY?.trim();
  if (!clave) return { ok: false, error: "Falta BREVO_API_KEY." };
  const para = e.para.map((x) => x.trim()).filter(Boolean);
  if (para.length === 0) return { ok: false, error: "No hay destinatarios." };
  const remitente = (process.env.BREVO_SENDER_EMAIL || para[0]).trim();
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": clave, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: process.env.BREVO_SENDER_NAME?.trim() || "Parque Ranch Texas", email: remitente },
      to: para.map((email) => ({ email })),
      subject: e.asunto,
      htmlContent: e.html,
      ...(e.adjuntos?.length ? { attachment: e.adjuntos.map((a) => ({ name: a.nombre, content: Buffer.from(a.contenido).toString("base64") })) } : {}),
    }),
  });
  if (res.ok) return { ok: true };
  return { ok: false, error: `Brevo ${res.status}: ${(await res.text()).slice(0, 200)}` };
}
