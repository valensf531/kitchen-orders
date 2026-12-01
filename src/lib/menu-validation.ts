import { validateOptionGroups } from '@/lib/menu-options';
import { validateMenuSchedule } from '@/lib/menu-schedule';

/* Validaciones compartidas por las rutas de items del menú. */
export function validateItemFields(body: {
  description?: unknown;
  ingredients?: unknown;
  tags?: unknown;
  featured?: unknown;
  stock?: unknown;
  optionGroups?: unknown;
  schedule?: unknown;
}) {
  if (body.description !== undefined && typeof body.description !== 'string') {
    return 'Invalid description';
  }
  if (body.ingredients !== undefined && typeof body.ingredients !== 'string') {
    return 'Invalid ingredients';
  }
  if (body.tags !== undefined && (!Array.isArray(body.tags) || body.tags.some((tag) => typeof tag !== 'string'))) {
    return 'Invalid tags';
  }
  if (body.featured !== undefined && typeof body.featured !== 'boolean') {
    return 'Invalid featured';
  }
  if (body.stock !== undefined && body.stock !== null) {
    if (
      typeof body.stock !== 'number' ||
      !Number.isInteger(body.stock) ||
      body.stock < 0
    ) {
      return 'Stock inválido';
    }
  }
  const optionError = validateOptionGroups(body.optionGroups);
  if (optionError) return optionError;
  const scheduleError = validateMenuSchedule(body.schedule);
  if (scheduleError) return scheduleError;
  return null;
}
