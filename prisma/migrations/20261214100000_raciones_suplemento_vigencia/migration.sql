-- CreateEnum
CREATE TYPE "TipoRacion" AS ENUM ('dieta', 'suplemento');

-- CreateEnum
CREATE TYPE "MotivoExtra" AS ENUM ('enfermedad', 'desnutricion', 'recuperacion', 'tratamiento', 'otro');

-- AlterTable
ALTER TABLE "raciones" ADD COLUMN     "motivo_extra" "MotivoExtra",
ADD COLUMN     "ordenado_por" TEXT,
ADD COLUMN     "tipo" "TipoRacion" NOT NULL DEFAULT 'dieta',
ADD COLUMN     "vigente_desde" TIMESTAMP(3),
ADD COLUMN     "vigente_hasta" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "registros_alimentacion" ADD COLUMN     "motivo_extra" "MotivoExtra",
ADD COLUMN     "ordenado_por" TEXT;

