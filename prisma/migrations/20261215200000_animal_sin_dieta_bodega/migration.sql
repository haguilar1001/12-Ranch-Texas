-- Animales que no comen de la bodega (p. ej. faisanes, pavos, tortugas): no salen en la alerta "sin dieta".
ALTER TABLE "animales" ADD COLUMN "sin_dieta_bodega" BOOLEAN NOT NULL DEFAULT false;
