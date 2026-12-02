-- AlterEnum
ALTER TYPE "VinculoEmpleado" ADD VALUE 'jornal';

-- DropIndex
DROP INDEX "jornales_nombre_idx";

-- AlterTable
ALTER TABLE "jornales" DROP COLUMN "documento",
DROP COLUMN "nombre",
ADD COLUMN     "empleado_id" TEXT NOT NULL;

-- CreateIndex
CREATE INDEX "jornales_empleado_id_idx" ON "jornales"("empleado_id");

-- AddForeignKey
ALTER TABLE "jornales" ADD CONSTRAINT "jornales_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

