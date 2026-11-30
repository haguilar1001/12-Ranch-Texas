-- CreateEnum
CREATE TYPE "TipoClienteCredito" AS ENUM ('caja_compensacion', 'empresa', 'colegio', 'plataforma', 'arrendatario', 'persona', 'otro');

-- CreateEnum
CREATE TYPE "OrigenCuentaCobrar" AS ENUM ('taquilla', 'arriendo', 'manual');

-- CreateEnum
CREATE TYPE "EstadoCuentaCobrar" AS ENUM ('pendiente', 'pagada', 'anulada');

-- CreateTable
CREATE TABLE "clientes_credito" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "nit" TEXT,
    "tipo" "TipoClienteCredito" NOT NULL DEFAULT 'empresa',
    "plazo_dias" INTEGER NOT NULL DEFAULT 30,
    "contacto" TEXT,
    "telefono" TEXT,
    "email" TEXT,
    "observaciones" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "clientes_credito_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contratos_arriendo" (
    "id" TEXT NOT NULL,
    "cliente_id" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,
    "cuota" INTEGER NOT NULL,
    "dia_cobro" INTEGER NOT NULL DEFAULT 1,
    "desde" DATE NOT NULL,
    "hasta" DATE,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "contratos_arriendo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cuentas_cobrar" (
    "id" TEXT NOT NULL,
    "numero" SERIAL NOT NULL,
    "cliente_id" TEXT NOT NULL,
    "origen" "OrigenCuentaCobrar" NOT NULL,
    "venta_id" TEXT,
    "venta_otra_id" TEXT,
    "contrato_id" TEXT,
    "periodo" TEXT,
    "fecha" DATE NOT NULL,
    "vence" DATE NOT NULL,
    "concepto" TEXT NOT NULL,
    "valor" INTEGER NOT NULL,
    "estado" "EstadoCuentaCobrar" NOT NULL DEFAULT 'pendiente',
    "motivo_anulacion" TEXT,
    "anulado_por" TEXT,
    "anulado_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "cuentas_cobrar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "abonos_clientes" (
    "id" TEXT NOT NULL,
    "cliente_id" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "valor" INTEGER NOT NULL,
    "cuenta_tesoreria_id" TEXT,
    "movimiento_tesoreria_id" TEXT,
    "referencia" TEXT,
    "observacion" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "anulado_por" TEXT,
    "anulado_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "abonos_clientes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aplicaciones_abono" (
    "id" TEXT NOT NULL,
    "abono_id" TEXT NOT NULL,
    "cuenta_cobrar_id" TEXT NOT NULL,
    "valor" INTEGER NOT NULL,
    "anulada" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "aplicaciones_abono_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "clientes_credito_nit_key" ON "clientes_credito"("nit");

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_cobrar_numero_key" ON "cuentas_cobrar"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_cobrar_venta_id_key" ON "cuentas_cobrar"("venta_id");

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_cobrar_venta_otra_id_key" ON "cuentas_cobrar"("venta_otra_id");

-- CreateIndex
CREATE INDEX "cuentas_cobrar_cliente_id_estado_idx" ON "cuentas_cobrar"("cliente_id", "estado");

-- CreateIndex
CREATE INDEX "cuentas_cobrar_vence_idx" ON "cuentas_cobrar"("vence");

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_cobrar_contrato_id_periodo_key" ON "cuentas_cobrar"("contrato_id", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "abonos_clientes_movimiento_tesoreria_id_key" ON "abonos_clientes"("movimiento_tesoreria_id");

-- CreateIndex
CREATE INDEX "abonos_clientes_cliente_id_idx" ON "abonos_clientes"("cliente_id");

-- CreateIndex
CREATE INDEX "aplicaciones_abono_abono_id_idx" ON "aplicaciones_abono"("abono_id");

-- CreateIndex
CREATE INDEX "aplicaciones_abono_cuenta_cobrar_id_idx" ON "aplicaciones_abono"("cuenta_cobrar_id");

-- AddForeignKey
ALTER TABLE "contratos_arriendo" ADD CONSTRAINT "contratos_arriendo_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes_credito"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuentas_cobrar" ADD CONSTRAINT "cuentas_cobrar_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes_credito"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuentas_cobrar" ADD CONSTRAINT "cuentas_cobrar_venta_id_fkey" FOREIGN KEY ("venta_id") REFERENCES "ventas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuentas_cobrar" ADD CONSTRAINT "cuentas_cobrar_venta_otra_id_fkey" FOREIGN KEY ("venta_otra_id") REFERENCES "ventas_otras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cuentas_cobrar" ADD CONSTRAINT "cuentas_cobrar_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "contratos_arriendo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "abonos_clientes" ADD CONSTRAINT "abonos_clientes_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes_credito"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "abonos_clientes" ADD CONSTRAINT "abonos_clientes_cuenta_tesoreria_id_fkey" FOREIGN KEY ("cuenta_tesoreria_id") REFERENCES "cuentas_tesoreria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "abonos_clientes" ADD CONSTRAINT "abonos_clientes_movimiento_tesoreria_id_fkey" FOREIGN KEY ("movimiento_tesoreria_id") REFERENCES "movimientos_tesoreria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aplicaciones_abono" ADD CONSTRAINT "aplicaciones_abono_abono_id_fkey" FOREIGN KEY ("abono_id") REFERENCES "abonos_clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aplicaciones_abono" ADD CONSTRAINT "aplicaciones_abono_cuenta_cobrar_id_fkey" FOREIGN KEY ("cuenta_cobrar_id") REFERENCES "cuentas_cobrar"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Medio de pago para ventas de taquilla a crédito: no entra plata ese día (no afecta el recaudo);
-- la venta queda en cartera a nombre de la empresa (razón social y NIT obligatorios).
INSERT INTO "medios_pago" ("id", "nombre", "codigo", "es_efectivo", "icono", "afecta_recaudo", "orden", "activo", "creado_por", "actualizado_en")
VALUES (gen_random_uuid()::text, 'CRÉDITO (POR COBRAR)', 'credito', false, '🧾', false, 90, true, 'migracion', CURRENT_TIMESTAMP)
ON CONFLICT ("codigo") DO NOTHING;
