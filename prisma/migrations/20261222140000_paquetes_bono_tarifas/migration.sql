-- Vender en bonos las tarifas de taquilla: el paquete queda ligado al tipo de visitante y su valor de
-- parque sale de la tarifa vigente en la fecha de entrega (no tiene filas en paquetes_bono_valores).
ALTER TABLE "paquetes_bono" ADD COLUMN     "tipo_visitante_id" TEXT;

CREATE UNIQUE INDEX "paquetes_bono_tipo_visitante_id_key" ON "paquetes_bono"("tipo_visitante_id");

ALTER TABLE "paquetes_bono" ADD CONSTRAINT "paquetes_bono_tipo_visitante_id_fkey" FOREIGN KEY ("tipo_visitante_id") REFERENCES "tipos_visitante"("id") ON DELETE SET NULL ON UPDATE CASCADE;
