-- Egresos de caja: qué son (recaudo, gasto, devolución, otro) y el rubro de los que son gasto.
CREATE TYPE "ClaseEgresoCaja" AS ENUM ('recaudo', 'gasto', 'devolucion', 'otro');
ALTER TABLE "movimientos_caja" ADD COLUMN     "clase_egreso" "ClaseEgresoCaja",
ADD COLUMN     "clasificado_en" TIMESTAMP(3),
ADD COLUMN     "clasificado_por" TEXT,
ADD COLUMN     "rubro_gasto_id" TEXT;
ALTER TABLE "movimientos_caja" ADD CONSTRAINT "movimientos_caja_rubro_gasto_id_fkey" FOREIGN KEY ("rubro_gasto_id") REFERENCES "rubros_gasto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Clasificación automática de los egresos que ya existen, por su concepto (lo mismo que hace
-- lib/caja/clase-egreso.ts). Lo que no encaja queda sin clasificar para revisarlo a mano.
UPDATE "movimientos_caja" SET "clase_egreso" = 'devolucion', "clasificado_por" = 'clasificacion-automatica', "clasificado_en" = CURRENT_TIMESTAMP
 WHERE "tipo" = 'egreso' AND "concepto" ~* '(devoluci|debolucio)';
UPDATE "movimientos_caja" SET "clase_egreso" = 'recaudo', "clasificado_por" = 'clasificacion-automatica', "clasificado_en" = CURRENT_TIMESTAMP
 WHERE "tipo" = 'egreso' AND "clase_egreso" IS NULL
   AND "concepto" ~* '(recaud|recuad|reacud|recuard|reczud|recogida|monto mara|cierre|efectivo entregad|entrego efectivo|en efectivo entrega|trasferencia|transferencia)';
