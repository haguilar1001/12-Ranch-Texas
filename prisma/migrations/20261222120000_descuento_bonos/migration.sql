-- Descuento por bono en la entrega (solo parte de parque). valor_parque sigue siendo el valor NETO
-- que se cobra y se redime; el de lista = valor_parque + descuento_parque.
ALTER TABLE "entregas_bono_detalle" ADD COLUMN     "descuento_parque" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "descuento_porcentaje" DOUBLE PRECISION;
