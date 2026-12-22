-- QR por bono: cada fila es un bono con su código. Está usado si tiene una redención sin anular.
CREATE TABLE "bonos_qr" (
    "id" TEXT NOT NULL,
    "lote_id" TEXT NOT NULL,
    "detalle_id" TEXT NOT NULL,
    "consecutivo" INTEGER NOT NULL,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "bonos_qr_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "bonos_qr_lote_id_consecutivo_key" ON "bonos_qr"("lote_id", "consecutivo");
CREATE INDEX "bonos_qr_detalle_id_idx" ON "bonos_qr"("detalle_id");
ALTER TABLE "bonos_qr" ADD CONSTRAINT "bonos_qr_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lotes_bono"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bonos_qr" ADD CONSTRAINT "bonos_qr_detalle_id_fkey" FOREIGN KEY ("detalle_id") REFERENCES "entregas_bono_detalle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "redenciones_bono" ADD COLUMN     "bono_qr_id" TEXT;
CREATE INDEX "redenciones_bono_bono_qr_id_idx" ON "redenciones_bono"("bono_qr_id");
ALTER TABLE "redenciones_bono" ADD CONSTRAINT "redenciones_bono_bono_qr_id_fkey" FOREIGN KEY ("bono_qr_id") REFERENCES "bonos_qr"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- La base garantiza que un QR no se redime dos veces (al anular la venta queda libre otra vez).
CREATE UNIQUE INDEX "redenciones_bono_qr_unico" ON "redenciones_bono"("bono_qr_id") WHERE "anulada" = false AND "bono_qr_id" IS NOT NULL;

ALTER TABLE "entregas_bono" ADD COLUMN     "qr_enviado_a" TEXT,
ADD COLUMN     "qr_enviado_en" TIMESTAMP(3);
