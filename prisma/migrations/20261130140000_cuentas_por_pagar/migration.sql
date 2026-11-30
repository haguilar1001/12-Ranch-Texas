warn The configuration property `package.json#prisma` is deprecated and will be removed in Prisma 7. Please migrate to a Prisma config file (e.g., `prisma.config.ts`).
For more information, see: https://pris.ly/prisma-config

-- CreateEnum
CREATE TYPE "TipoRetencion" AS ENUM ('retefuente', 'reteica');

-- AlterTable
ALTER TABLE "proveedores" ADD COLUMN     "concepto_retencion_id" TEXT;

-- AlterTable
ALTER TABLE "gastos" ADD COLUMN     "concepto_retefuente_id" TEXT,
ADD COLUMN     "concepto_reteica_id" TEXT,
ADD COLUMN     "cuenta_programada_id" TEXT,
ADD COLUMN     "fecha_programada" DATE,
ADD COLUMN     "fecha_vencimiento" DATE,
ADD COLUMN     "numero_factura" TEXT;

-- CreateTable
CREATE TABLE "conceptos_retencion" (
    "id" TEXT NOT NULL,
    "tipo" "TipoRetencion" NOT NULL,
    "nombre" TEXT NOT NULL,
    "tarifa_pbs" INTEGER NOT NULL,
    "base_minima_uvt" INTEGER NOT NULL DEFAULT 0,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "conceptos_retencion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parametros" (
    "clave" TEXT NOT NULL,
    "valor" TEXT NOT NULL,
    "descripcion" TEXT,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "parametros_pkey" PRIMARY KEY ("clave")
);

-- CreateTable
CREATE TABLE "pagos_proveedor" (
    "id" TEXT NOT NULL,
    "gasto_id" TEXT NOT NULL,
    "cuenta_id" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "valor" INTEGER NOT NULL,
    "referencia" TEXT,
    "movimiento_tesoreria_id" TEXT NOT NULL,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "anulado_por" TEXT,
    "anulado_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "pagos_proveedor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pagos_proveedor_movimiento_tesoreria_id_key" ON "pagos_proveedor"("movimiento_tesoreria_id");

-- CreateIndex
CREATE INDEX "pagos_proveedor_gasto_id_idx" ON "pagos_proveedor"("gasto_id");

-- CreateIndex
CREATE INDEX "gastos_fecha_vencimiento_idx" ON "gastos"("fecha_vencimiento");

-- AddForeignKey
ALTER TABLE "proveedores" ADD CONSTRAINT "proveedores_concepto_retencion_id_fkey" FOREIGN KEY ("concepto_retencion_id") REFERENCES "conceptos_retencion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos" ADD CONSTRAINT "gastos_cuenta_programada_id_fkey" FOREIGN KEY ("cuenta_programada_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos" ADD CONSTRAINT "gastos_concepto_retefuente_id_fkey" FOREIGN KEY ("concepto_retefuente_id") REFERENCES "conceptos_retencion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos" ADD CONSTRAINT "gastos_concepto_reteica_id_fkey" FOREIGN KEY ("concepto_reteica_id") REFERENCES "conceptos_retencion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_proveedor" ADD CONSTRAINT "pagos_proveedor_gasto_id_fkey" FOREIGN KEY ("gasto_id") REFERENCES "gastos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_proveedor" ADD CONSTRAINT "pagos_proveedor_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_proveedor" ADD CONSTRAINT "pagos_proveedor_movimiento_tesoreria_id_fkey" FOREIGN KEY ("movimiento_tesoreria_id") REFERENCES "movimientos_tesoreria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------- Datos iniciales
-- UVT del año (la fija la DIAN cada año; se cambia en Tesorería → Retenciones).
INSERT INTO "parametros" ("clave", "valor", "descripcion", "creado_por", "actualizado_en")
VALUES ('uvt_2026', '52374', 'Valor de la UVT 2026 (verificar con contabilidad)', 'migracion', CURRENT_TIMESTAMP);

-- Conceptos de retención en la fuente más usados (tarifa en puntos básicos: 1% = 100; base en UVT).
-- VERIFICAR con contabilidad: las bases y tarifas cambian por decreto.
INSERT INTO "conceptos_retencion" ("id", "tipo", "nombre", "tarifa_pbs", "base_minima_uvt", "orden", "creado_por", "actualizado_en") VALUES
  (gen_random_uuid()::text, 'retefuente', 'COMPRAS GENERALES (DECLARANTE)', 250, 10, 1, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'COMPRAS GENERALES (NO DECLARANTE)', 350, 10, 2, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'COMPRA DE PRODUCTOS AGRÍCOLAS O PECUARIOS SIN PROCESAR', 150, 70, 3, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'SERVICIOS GENERALES (DECLARANTE)', 400, 2, 4, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'SERVICIOS GENERALES (NO DECLARANTE)', 600, 2, 5, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'SERVICIOS DE ASEO Y VIGILANCIA', 200, 2, 6, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'TRANSPORTE DE CARGA', 100, 2, 7, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'RESTAURANTE, HOTEL Y HOSPEDAJE', 350, 2, 8, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'ARRENDAMIENTO DE INMUEBLES', 350, 10, 9, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'ARRENDAMIENTO DE MUEBLES Y EQUIPOS', 400, 0, 10, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'HONORARIOS Y COMISIONES (PERSONA JURÍDICA)', 1100, 0, 11, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'retefuente', 'HONORARIOS Y COMISIONES (PERSONA NATURAL)', 1000, 0, 12, 'migracion', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'reteica', 'RETEICA BARANOA (CONFIGURAR TARIFA)', 0, 0, 1, 'migracion', CURRENT_TIMESTAMP);

-- Facturas pendientes que ya existían: vencen según las condiciones del proveedor (contado = el mismo día).
UPDATE "gastos" g SET "fecha_vencimiento" = (g."fecha_gasto" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Bogota')::date + COALESCE(
  (SELECT CASE p."condiciones_pago" WHEN 'credito_15' THEN 15 WHEN 'credito_30' THEN 30 WHEN 'credito_60' THEN 60 ELSE 0 END
     FROM "proveedores" p WHERE p."id" = g."proveedor_id"), 0)
WHERE g."estado" = 'pendiente';
