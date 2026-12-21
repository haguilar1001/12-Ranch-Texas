-- Opción nueva del menú (Bonos empresariales): queda marcada en los perfiles que ya tenían Cuentas por cobrar.
UPDATE "perfiles" SET "opciones" = array_append("opciones", '/admin/bonos') WHERE '/admin/cxc' = ANY("opciones") AND NOT ('/admin/bonos' = ANY("opciones"));
