-- El código "credito" ya era de TARJETA CRÉDITO: el medio de venta a crédito (cuenta por cobrar)
-- usa su propio código "por_cobrar".
INSERT INTO "medios_pago" ("id", "nombre", "codigo", "es_efectivo", "icono", "afecta_recaudo", "orden", "activo", "creado_por", "actualizado_en")
VALUES (gen_random_uuid()::text, 'CRÉDITO (POR COBRAR)', 'por_cobrar', false, '🧾', false, 90, true, 'migracion', CURRENT_TIMESTAMP)
ON CONFLICT ("codigo") DO NOTHING;
