-- CreateTable
CREATE TABLE "facturas_archivo" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "contenido" BYTEA NOT NULL,
    "fuente" TEXT NOT NULL,
    "proveedor_nit" TEXT,
    "numero" TEXT,
    "total" INTEGER,
    "datos" JSONB NOT NULL,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "facturas_archivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equivalencias_factura" (
    "id" TEXT NOT NULL,
    "proveedor_nit" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,
    "alimento_id" TEXT,
    "factor" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "excluir" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por" TEXT,
    "actualizado_en" TIMESTAMP(3) NOT NULL,
    "actualizado_por" TEXT,

    CONSTRAINT "equivalencias_factura_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "facturas_archivo_proveedor_nit_numero_idx" ON "facturas_archivo"("proveedor_nit", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "equivalencias_factura_proveedor_nit_descripcion_key" ON "equivalencias_factura"("proveedor_nit", "descripcion");

