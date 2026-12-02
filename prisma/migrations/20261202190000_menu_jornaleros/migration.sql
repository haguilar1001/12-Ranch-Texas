-- Opción nueva del menú (Jornaleros): queda marcada en los perfiles que ya tenían la semana de jornales.
UPDATE "perfiles" SET "opciones" = array_append("opciones", '/admin/personal/jornales/jornaleros') WHERE '/admin/personal/jornales' = ANY("opciones") AND NOT ('/admin/personal/jornales/jornaleros' = ANY("opciones"));
