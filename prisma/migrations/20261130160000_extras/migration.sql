-- CreateEnum
CREATE TYPE "VinculoEmpleado" AS ENUM ('fijo', 'extra');

-- CreateEnum
CREATE TYPE "TipoDiaExtra" AS ENUM ('ordinario', 'domingo_festivo');

-- CreateEnum
CREATE TYPE "EstadoLiquidacionExtras" AS ENUM ('cerrada', 'pagada', 'anulada');

-- AlterTable
ALTER TABLE "gastos" ADD COLUMN     "liquidacion_extras_id" TEXT;

-- AlterTable
ALTER TABLE "areas_trabajo" ADD COLUMN     "centro_costo" INTEGER;

-- AlterTable
ALTER TABLE "empleados" ADD COLUMN     "banco_codigo" INTEGER,
ADD COLUMN     "cargo_extra_id" TEXT,
ADD COLUMN     "cuenta_titular" TEXT,
ADD COLUMN     "cuenta_titular_documento" TEXT,
ADD COLUMN     "direccion" TEXT,
ADD COLUMN     "municipio" TEXT,
ADD COLUMN     "numero_cuenta" TEXT,
ADD COLUMN     "tipo_transaccion" INTEGER,
ADD COLUMN     "vinculo" "VinculoEmpleado" NOT NULL DEFAULT 'fijo';

-- CreateTable
CREATE TABLE "cargos_extra" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "cargos_extra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tarifas_cargo_extra" (
    "id" TEXT NOT NULL,
    "cargo_extra_id" TEXT NOT NULL,
    "ordinario" INTEGER NOT NULL,
    "domingo_festivo" INTEGER NOT NULL,
    "vigente_desde" DATE NOT NULL,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "tarifas_cargo_extra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jornadas_extra" (
    "id" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "empleado_id" TEXT NOT NULL,
    "cargo_extra_id" TEXT NOT NULL,
    "area_id" TEXT,
    "tipo_dia" "TipoDiaExtra" NOT NULL,
    "valor" INTEGER NOT NULL,
    "observacion" TEXT,
    "liquidacion_id" TEXT,
    "origen" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "anulado_por" TEXT,
    "anulado_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "jornadas_extra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "liquidaciones_extras" (
    "id" TEXT NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "estado" "EstadoLiquidacionExtras" NOT NULL DEFAULT 'cerrada',
    "total" INTEGER NOT NULL,
    "personas" INTEGER NOT NULL,
    "jornadas" INTEGER NOT NULL,
    "numero_p3" INTEGER,
    "numero_l15" INTEGER,
    "pagada_en" DATE,
    "origen" TEXT,
    "motivo_anulacion" TEXT,
    "anulado_por" TEXT,
    "anulado_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "liquidaciones_extras_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cargos_extra_nombre_key" ON "cargos_extra"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "tarifas_cargo_extra_cargo_extra_id_vigente_desde_key" ON "tarifas_cargo_extra"("cargo_extra_id", "vigente_desde");

-- CreateIndex
CREATE INDEX "jornadas_extra_fecha_idx" ON "jornadas_extra"("fecha");

-- CreateIndex
CREATE INDEX "jornadas_extra_empleado_id_fecha_idx" ON "jornadas_extra"("empleado_id", "fecha");

-- CreateIndex
CREATE INDEX "jornadas_extra_liquidacion_id_idx" ON "jornadas_extra"("liquidacion_id");

-- CreateIndex
CREATE INDEX "liquidaciones_extras_desde_idx" ON "liquidaciones_extras"("desde");

-- AddForeignKey
ALTER TABLE "gastos" ADD CONSTRAINT "gastos_liquidacion_extras_id_fkey" FOREIGN KEY ("liquidacion_extras_id") REFERENCES "liquidaciones_extras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleados" ADD CONSTRAINT "empleados_cargo_extra_id_fkey" FOREIGN KEY ("cargo_extra_id") REFERENCES "cargos_extra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarifas_cargo_extra" ADD CONSTRAINT "tarifas_cargo_extra_cargo_extra_id_fkey" FOREIGN KEY ("cargo_extra_id") REFERENCES "cargos_extra"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jornadas_extra" ADD CONSTRAINT "jornadas_extra_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jornadas_extra" ADD CONSTRAINT "jornadas_extra_cargo_extra_id_fkey" FOREIGN KEY ("cargo_extra_id") REFERENCES "cargos_extra"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jornadas_extra" ADD CONSTRAINT "jornadas_extra_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "areas_trabajo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jornadas_extra" ADD CONSTRAINT "jornadas_extra_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidaciones_extras"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Una sola liquidación vigente por semana.
CREATE UNIQUE INDEX "liquidaciones_extras_semana_unica" ON "liquidaciones_extras"("desde") WHERE "estado" <> 'anulada';

-- Cargos de extras y sus tarifas (del Excel de turnos). FESTIVO queda inactivo: ahora el festivo
-- lo pone el calendario y paga la tarifa de domingo/festivo de cada cargo.
INSERT INTO "cargos_extra" ("id", "nombre", "orden", "activo", "creado_por", "actualizado_en")
SELECT gen_random_uuid()::text, c.nombre, c.orden, c.activo, 'migracion', CURRENT_TIMESTAMP
FROM (VALUES
  ('OPERARIOS', 1, true), ('DINOSAURIOS', 2, true), ('ASEORM', 3, true), ('SALVAVIDAS', 4, true),
  ('TAQUILLA PRINCIPAL', 5, true), ('OTRAS TAQUILLAS', 6, true), ('TAQUILLAS', 7, true),
  ('RECREACIONISTA', 8, true), ('LIDER', 9, true), ('BRIGADA', 10, true), ('LABORATORIO', 11, true),
  ('VIGILANTE', 12, true), ('LOCUTOR', 13, true), ('BAILARINA', 14, true), ('DESFILE', 15, true),
  ('DESFILE LIDERES', 16, true), ('DESFILE TAQUILLAS', 17, false), ('JINETE', 18, true), ('MINI HORSES', 19, true),
  ('ENTRENADOR PERROS', 20, true), ('BOSTON', 21, true), ('MEDIO TIEMPO', 22, true), ('TEATRO DINO', 23, true),
  ('FESTIVO', 90, false)
) AS c(nombre, orden, activo);

INSERT INTO "tarifas_cargo_extra" ("id", "cargo_extra_id", "ordinario", "domingo_festivo", "vigente_desde", "creado_por", "actualizado_en")
SELECT gen_random_uuid()::text, ce."id", t.ord, t.dom, DATE '2024-01-01', 'migracion', CURRENT_TIMESTAMP
FROM (VALUES
  ('OPERARIOS', 50000, 60000), ('DINOSAURIOS', 50000, 60000), ('ASEORM', 50000, 60000), ('SALVAVIDAS', 50000, 60000),
  ('TAQUILLA PRINCIPAL', 80000, 80000), ('OTRAS TAQUILLAS', 50000, 60000), ('TAQUILLAS', 70000, 70000),
  ('RECREACIONISTA', 100000, 100000), ('LIDER', 100000, 100000), ('BRIGADA', 100000, 100000), ('LABORATORIO', 100000, 100000),
  ('VIGILANTE', 70000, 70000), ('LOCUTOR', 130000, 130000), ('BAILARINA', 80000, 80000), ('DESFILE', 65000, 75000),
  ('DESFILE LIDERES', 115000, 115000), ('DESFILE TAQUILLAS', 65000, 75000), ('JINETE', 60000, 70000), ('MINI HORSES', 50000, 50000),
  ('ENTRENADOR PERROS', 60000, 60000), ('BOSTON', 70000, 70000), ('MEDIO TIEMPO', 25000, 25000), ('TEATRO DINO', 0, 0),
  ('FESTIVO', 60000, 60000)
) AS t(nombre, ord, dom)
JOIN "cargos_extra" ce ON ce."nombre" = t.nombre;

-- Parámetros de pago y contabilidad de extras (del Excel; se cambian en Extras › Configuración).
INSERT INTO "parametros" ("clave", "valor", "descripcion", "creado_por", "actualizado_en") VALUES
  ('extras_nit_pagador', '900603928', 'NIT pagador en el archivo PAB de Bancolombia', 'migracion', CURRENT_TIMESTAMP),
  ('extras_tipo_pago', '238', 'Tipo de pago PAB (238 = pago a terceros)', 'migracion', CURRENT_TIMESTAMP),
  ('extras_cuenta_debito', '', 'Cuenta Bancolombia de la que salen los pagos (la escribe el administrador)', 'migracion', CURRENT_TIMESTAMP),
  ('extras_tipo_cuenta_debito', 'D', 'Tipo de la cuenta a debitar (S ahorros, D corriente)', 'migracion', CURRENT_TIMESTAMP),
  ('extras_empresa', 'INVERSIONES GASTRONOMICAS AR S.A.S', 'Empresa en los planos contables', 'migracion', CURRENT_TIMESTAMP),
  ('extras_consecutivo_p3', '8084', 'Siguiente número del comprobante P-3 (causado)', 'migracion', CURRENT_TIMESTAMP),
  ('extras_consecutivo_l15', '3525', 'Siguiente número del comprobante L-15 (pago)', 'migracion', CURRENT_TIMESTAMP),
  ('extras_cuenta_gasto', '5135100201', 'Cuenta contable del gasto (débito del P-3)', 'migracion', CURRENT_TIMESTAMP),
  ('extras_cuenta_pasivo', '2335950000', 'Cuenta por pagar (crédito P-3 / débito L-15)', 'migracion', CURRENT_TIMESTAMP),
  ('extras_cuenta_banco', '1110050200', 'Cuenta del banco (crédito del L-15)', 'migracion', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
