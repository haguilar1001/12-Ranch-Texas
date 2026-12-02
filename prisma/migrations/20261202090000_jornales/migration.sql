-- AlterTable
ALTER TABLE "gastos" ADD COLUMN     "liquidacion_jornales_id" TEXT;

-- CreateTable
CREATE TABLE "jornales" (
    "id" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "nombre" TEXT NOT NULL,
    "documento" TEXT,
    "valor" INTEGER NOT NULL,
    "descripcion" TEXT NOT NULL,
    "unidad" TEXT NOT NULL,
    "liquidacion_id" TEXT,
    "anulado" BOOLEAN NOT NULL DEFAULT false,
    "motivo_anulacion" TEXT,
    "anulado_por" TEXT,
    "anulado_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "jornales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "liquidaciones_jornales" (
    "id" TEXT NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "estado" "EstadoLiquidacionExtras" NOT NULL DEFAULT 'cerrada',
    "total" INTEGER NOT NULL,
    "personas" INTEGER NOT NULL,
    "jornales" INTEGER NOT NULL,
    "pagada_en" DATE,
    "motivo_anulacion" TEXT,
    "anulado_por" TEXT,
    "anulado_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "liquidaciones_jornales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "jornales_fecha_idx" ON "jornales"("fecha");

-- CreateIndex
CREATE INDEX "jornales_nombre_idx" ON "jornales"("nombre");

-- CreateIndex
CREATE INDEX "liquidaciones_jornales_desde_idx" ON "liquidaciones_jornales"("desde");

-- AddForeignKey
ALTER TABLE "gastos" ADD CONSTRAINT "gastos_liquidacion_jornales_id_fkey" FOREIGN KEY ("liquidacion_jornales_id") REFERENCES "liquidaciones_jornales"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jornales" ADD CONSTRAINT "jornales_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidaciones_jornales"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- La opción nueva del menú queda marcada en los perfiles que ya tenían la semana de extras.
UPDATE "perfiles" SET "opciones" = array_append("opciones", '/admin/personal/jornales') WHERE '/admin/personal/extras' = ANY("opciones") AND NOT ('/admin/personal/jornales' = ANY("opciones"));
