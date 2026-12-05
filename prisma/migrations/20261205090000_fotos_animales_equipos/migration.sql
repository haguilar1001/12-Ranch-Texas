-- AlterTable
ALTER TABLE "fotos_granja" ADD COLUMN     "movimiento_animal_id" TEXT;

-- CreateTable
CREATE TABLE "fotos_equipo" (
    "id" TEXT NOT NULL,
    "equipo_id" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "contenido" BYTEA NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "motivo_baja" TEXT,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "fotos_equipo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fotos_equipo_equipo_id_idx" ON "fotos_equipo"("equipo_id");

-- CreateIndex
CREATE INDEX "fotos_granja_movimiento_animal_id_idx" ON "fotos_granja"("movimiento_animal_id");

-- AddForeignKey
ALTER TABLE "fotos_equipo" ADD CONSTRAINT "fotos_equipo_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fotos_granja" ADD CONSTRAINT "fotos_granja_movimiento_animal_id_fkey" FOREIGN KEY ("movimiento_animal_id") REFERENCES "movimientos_animal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

