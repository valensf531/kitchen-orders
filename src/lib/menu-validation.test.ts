import { describe, expect, it } from 'vitest';
import { validateItemFields } from '@/lib/menu-validation';

describe('validateItemFields', () => {
  it('acepta cuerpos válidos', () => {
    expect(validateItemFields({})).toBeNull();
    expect(
      validateItemFields({
        description: 'Salsa de tomate y albahaca',
        ingredients: 'Tomate, albahaca. Contiene gluten.',
        tags: ['vegano'],
        featured: true,
        stock: 10,
        optionGroups: [
          {
            id: 'size',
            name: 'Tamaño',
            selection: 'single',
            required: true,
            options: [{ id: 'small', name: 'Chico', priceDelta: 0 }],
          },
        ],
        schedule: { days: [1, 2], from: '08:00', to: '12:00' },
      }),
    ).toBeNull();
  });

  it('rechaza stock inválido', () => {
    expect(validateItemFields({ stock: -1 })).toBe('Stock inválido');
    expect(validateItemFields({ stock: 1.5 })).toBe('Stock inválido');
    expect(validateItemFields({ stock: '5' })).toBe('Stock inválido');
  });

  it('rechaza variantes inválidas', () => {
    expect(validateItemFields({ optionGroups: 'size' })).toBe('Variantes inválidas');
    expect(
      validateItemFields({
        optionGroups: [{ name: '', selection: 'single', required: true, options: [] }],
      }),
    ).toContain('nombre');
  });

  it('rechaza horarios inválidos', () => {
    expect(validateItemFields({ schedule: { days: [9] } })).toBe('Días inválidos');
    expect(validateItemFields({ schedule: { from: '08:00' } })).toBe(
      'Completá la hora desde y hasta',
    );
  });

  it('rechaza description no string', () => {
    expect(validateItemFields({ description: 123 })).toBe('Invalid description');
  });

  it('rechaza ingredients no string', () => {
    expect(validateItemFields({ ingredients: ['tomate'] })).toBe('Invalid ingredients');
  });

  it('rechaza tags que no son array de strings', () => {
    expect(validateItemFields({ tags: 'vegano' })).toBe('Invalid tags');
    expect(validateItemFields({ tags: ['vegano', 1] })).toBe('Invalid tags');
  });

  it('rechaza featured no boolean', () => {
    expect(validateItemFields({ featured: 'si' })).toBe('Invalid featured');
  });
});
