-- CreateEnum
CREATE TYPE "EstadoEntregaBono" AS ENUM ('activa', 'anulada');

-- AlterEnum
ALTER TYPE "OrigenCuentaCobrar" ADD VALUE 'bonos';

-- AlterTable
ALTER TABLE "cuentas_cobrar" ADD COLUMN     "entrega_bono_id" TEXT;

-- CreateTable
CREATE TABLE "paquetes_bono" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "paquetes_bono_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paquetes_bono_valores" (
    "id" TEXT NOT NULL,
    "paquete_id" TEXT NOT NULL,
    "valor_parque" INTEGER NOT NULL,
    "valor_restaurante" INTEGER NOT NULL,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "motivo_cambio" TEXT,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "paquetes_bono_valores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lotes_bono" (
    "id" TEXT NOT NULL,
    "anio" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "cliente_id" TEXT NOT NULL,
    "observaciones" TEXT,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "lotes_bono_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entregas_bono" (
    "id" TEXT NOT NULL,
    "numero" SERIAL NOT NULL,
    "lote_id" TEXT NOT NULL,
    "fecha_entrega" DATE NOT NULL,
    "vence" DATE NOT NULL,
    "motivo_vence" TEXT,
    "observaciones" TEXT,
    "cantidad_total" INTEGER NOT NULL DEFAULT 0,
    "total_parque" INTEGER NOT NULL DEFAULT 0,
    "total_restaurante" INTEGER NOT NULL DEFAULT 0,
    "estado" "EstadoEntregaBono" NOT NULL DEFAULT 'activa',
    "motivo_anulacion" TEXT,
    "anulado_por" TEXT,
    "anulado_en" TIMESTAMP(3),
    "cerrada_en" TIMESTAMP(3),
    "cerrada_por" TEXT,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "entregas_bono_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entregas_bono_detalle" (
    "id" TEXT NOT NULL,
    "entrega_id" TEXT NOT NULL,
    "paquete_id" TEXT NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "valor_parque" INTEGER NOT NULL,
    "valor_restaurante" INTEGER NOT NULL,
    "descripcion" TEXT,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "entregas_bono_detalle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "redenciones_bono" (
    "id" TEXT NOT NULL,
    "detalle_id" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "valor_parque" INTEGER NOT NULL,
    "valor_restaurante" INTEGER NOT NULL,
    "venta_id" TEXT,
    "venta_detalle_id" TEXT,
    "anulada" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "anulado_por" TEXT,
    "anulado_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "redenciones_bono_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vencimientos_bono" (
    "id" TEXT NOT NULL,
    "detalle_id" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "valor_parque" INTEGER NOT NULL,
    "valor_restaurante" INTEGER NOT NULL,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "vencimientos_bono_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "paquetes_bono_nombre_key" ON "paquetes_bono"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "paquetes_bono_valores_paquete_id_vigente_desde_key" ON "paquetes_bono_valores"("paquete_id", "vigente_desde");

-- CreateIndex
CREATE INDEX "lotes_bono_cliente_id_idx" ON "lotes_bono"("cliente_id");

-- CreateIndex
CREATE UNIQUE INDEX "lotes_bono_anio_numero_key" ON "lotes_bono"("anio", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "entregas_bono_numero_key" ON "entregas_bono"("numero");

-- CreateIndex
CREATE INDEX "entregas_bono_lote_id_idx" ON "entregas_bono"("lote_id");

-- CreateIndex
CREATE INDEX "entregas_bono_vence_idx" ON "entregas_bono"("vence");

-- CreateIndex
CREATE INDEX "entregas_bono_detalle_entrega_id_idx" ON "entregas_bono_detalle"("entrega_id");

-- CreateIndex
CREATE INDEX "entregas_bono_detalle_paquete_id_idx" ON "entregas_bono_detalle"("paquete_id");

-- CreateIndex
CREATE INDEX "redenciones_bono_detalle_id_idx" ON "redenciones_bono"("detalle_id");

-- CreateIndex
CREATE INDEX "redenciones_bono_fecha_idx" ON "redenciones_bono"("fecha");

-- CreateIndex
CREATE INDEX "redenciones_bono_venta_id_idx" ON "redenciones_bono"("venta_id");

-- CreateIndex
CREATE UNIQUE INDEX "vencimientos_bono_detalle_id_key" ON "vencimientos_bono"("detalle_id");

-- CreateIndex
CREATE INDEX "vencimientos_bono_fecha_idx" ON "vencimientos_bono"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "cuentas_cobrar_entrega_bono_id_key" ON "cuentas_cobrar"("entrega_bono_id");

-- AddForeignKey
ALTER TABLE "cuentas_cobrar" ADD CONSTRAINT "cuentas_cobrar_entrega_bono_id_fkey" FOREIGN KEY ("entrega_bono_id") REFERENCES "entregas_bono"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paquetes_bono_valores" ADD CONSTRAINT "paquetes_bono_valores_paquete_id_fkey" FOREIGN KEY ("paquete_id") REFERENCES "paquetes_bono"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lotes_bono" ADD CONSTRAINT "lotes_bono_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes_credito"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entregas_bono" ADD CONSTRAINT "entregas_bono_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lotes_bono"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entregas_bono_detalle" ADD CONSTRAINT "entregas_bono_detalle_entrega_id_fkey" FOREIGN KEY ("entrega_id") REFERENCES "entregas_bono"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entregas_bono_detalle" ADD CONSTRAINT "entregas_bono_detalle_paquete_id_fkey" FOREIGN KEY ("paquete_id") REFERENCES "paquetes_bono"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redenciones_bono" ADD CONSTRAINT "redenciones_bono_detalle_id_fkey" FOREIGN KEY ("detalle_id") REFERENCES "entregas_bono_detalle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redenciones_bono" ADD CONSTRAINT "redenciones_bono_venta_id_fkey" FOREIGN KEY ("venta_id") REFERENCES "ventas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redenciones_bono" ADD CONSTRAINT "redenciones_bono_venta_detalle_id_fkey" FOREIGN KEY ("venta_detalle_id") REFERENCES "venta_detalle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vencimientos_bono" ADD CONSTRAINT "vencimientos_bono_detalle_id_fkey" FOREIGN KEY ("detalle_id") REFERENCES "entregas_bono_detalle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

