-- CreateEnum
CREATE TYPE "TipoCuentaTesoreria" AS ENUM ('caja_general', 'banco', 'billetera', 'caja_menor');

-- CreateEnum
CREATE TYPE "TipoMovTesoreria" AS ENUM ('ingreso', 'egreso');

-- CreateEnum
CREATE TYPE "CategoriaMovTesoreria" AS ENUM ('recaudo_taquilla', 'venta_electronica', 'comision_bancaria', 'venta_otra', 'abono_cliente', 'pago_proveedor', 'gasto', 'traslado', 'aporte_socio', 'ajuste', 'otro');

-- AlterTable
ALTER TABLE "medios_pago" ADD COLUMN     "cuenta_tesoreria_id" TEXT;

-- CreateTable
CREATE TABLE "cuentas_tesoreria" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "tipo" "TipoCuentaTesoreria" NOT NULL,
    "entidad" TEXT,
    "numero" TEXT,
    "saldo_inicial" INTEGER NOT NULL DEFAULT 0,
    "fecha_inicial" DATE NOT NULL,
    "fondo_fijo" INTEGER,
    "observaciones" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "cuentas_tesoreria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimientos_tesoreria" (
    "id" TEXT NOT NULL,
    "cuenta_id" TEXT NOT NULL,
    "tipo" "TipoMovTesoreria" NOT NULL,
    "categoria" "CategoriaMovTesoreria" NOT NULL,
    "fecha" DATE NOT NULL,
    "valor" INTEGER NOT NULL,
    "concepto" TEXT NOT NULL,
    "tercero" TEXT,
    "referencia" TEXT,
    "traslado_id" TEXT,
    "movimiento_caja_id" TEXT,
    "medio_pago_id" TEXT,
    "dia_venta" DATE,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "anulado_por" TEXT,
    "anulado_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "movimientos_tesoreria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "movimientos_tesoreria_cuenta_id_fecha_idx" ON "movimientos_tesoreria"("cuenta_id", "fecha");

-- CreateIndex
CREATE INDEX "movimientos_tesoreria_traslado_id_idx" ON "movimientos_tesoreria"("traslado_id");

-- CreateIndex
CREATE INDEX "movimientos_tesoreria_movimiento_caja_id_idx" ON "movimientos_tesoreria"("movimiento_caja_id");

-- CreateIndex
CREATE INDEX "movimientos_tesoreria_medio_pago_id_dia_venta_idx" ON "movimientos_tesoreria"("medio_pago_id", "dia_venta");

-- AddForeignKey
ALTER TABLE "medios_pago" ADD CONSTRAINT "medios_pago_cuenta_tesoreria_id_fkey" FOREIGN KEY ("cuenta_tesoreria_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_tesoreria" ADD CONSTRAINT "movimientos_tesoreria_cuenta_id_fkey" FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_tesoreria" ADD CONSTRAINT "movimientos_tesoreria_medio_pago_id_fkey" FOREIGN KEY ("medio_pago_id") REFERENCES "medios_pago"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Un recaudo de taquilla o una venta electrónica (medio + día) se recibe UNA sola vez (sin contar anulados).
CREATE UNIQUE INDEX "movimientos_tesoreria_recaudo_unico" ON "movimientos_tesoreria"("movimiento_caja_id") WHERE "anulado" = false AND "movimiento_caja_id" IS NOT NULL;
CREATE UNIQUE INDEX "movimientos_tesoreria_venta_unica" ON "movimientos_tesoreria"("medio_pago_id", "dia_venta", "categoria") WHERE "anulado" = false AND "dia_venta" IS NOT NULL;
