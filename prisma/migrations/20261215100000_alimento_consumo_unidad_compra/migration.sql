-- AlterTable
ALTER TABLE "alimentos" ADD COLUMN     "consumo_en_unidad_compra" BOOLEAN NOT NULL DEFAULT false;


-- El heno se compra y se consume por paca; los demás alimentos se consumen en gramos.
UPDATE "alimentos" SET "consumo_en_unidad_compra" = true WHERE UPPER(TRIM("nombre")) = 'HENO';

-- Turnos por ración: vacío = los de la categoría (como hasta ahora).
ALTER TABLE "raciones" ADD COLUMN     "franjas" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- En EQUINOS el heno se da UNA sola vez al día, a las 4 p. m., con toda la ración del día.
UPDATE "raciones" r SET "franjas" = ARRAY['16:00'] FROM "alimentos" a WHERE r."alimento_id" = a."id" AND UPPER(TRIM(a."nombre")) = 'HENO' AND (r."animal_id" IN (SELECT an."id" FROM "animales" an JOIN "categorias_animal" c ON c."id" = an."categoria_id" WHERE UPPER(TRIM(c."nombre")) = 'EQUINOS') OR r."categoria_animal_id" IN (SELECT "id" FROM "categorias_animal" WHERE UPPER(TRIM("nombre")) = 'EQUINOS'));
