-- Bonos empresariales (parte 2): redención en taquilla.
--
-- Las líneas de venta de una redención necesitan un tipo de visitante (venta_detalle y manillas
-- lo exigen). Este tipo NO sale como botón en la taquilla (la pantalla lo filtra por código) ni
-- tiene tarifa: su precio es el valor de PARQUE de la línea de entrega del bono, bajo bloqueo.
-- Es prepagado (la empresa ya pagó): la taquilla lo sugiere con el medio PREPAGADO.
--
-- Solo inserta una fila (idempotente por el código único): sin bloqueos largos sobre producción.
INSERT INTO "tipos_visitante" (
  "id", "nombre", "codigo", "requiere_pago", "orden", "activo", "icono",
  "requiere_carnet", "requiere_escaneo", "permite_descuento", "disponible_dias", "solo_administrador", "es_prepagado",
  "creado_en", "actualizado_en"
)
SELECT gen_random_uuid()::text, 'BONO EMPRESARIAL', 'bono_empresarial', true, 900, true, '🎟️',
       false, false, false, 'todos', false, true,
       NOW(), NOW()
ON CONFLICT ("codigo") DO NOTHING;
