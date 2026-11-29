-- Nueva categoría de insumos de granja: insumos médicos (jeringas, sueros, gasas, vendas, guantes).
ALTER TYPE "CategoriaInsumo" ADD VALUE 'insumo_medico' BEFORE 'otro';
