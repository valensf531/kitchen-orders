import { describe, expect, it } from 'vitest';
import {
  cartLineId,
  getOptionUnitPrice,
  initialSelections,
  optionPriceWithSelections,
  parseOptionGroups,
  validateOptionGroups,
  validateOptionSelections,
  type MenuOptionGroup,
} from '@/lib/menu-options';

const groups: MenuOptionGroup[] = [
  {
    id: 'size',
    name: 'Tamaño',
    selection: 'single',
    required: true,
    maxSelections: 1,
    options: [
      { id: 'small', name: 'Chico', priceDelta: 0 },
      { id: 'large', name: 'Grande', priceDelta: 2 },
    ],
  },
  {
    id: 'extras',
    name: 'Extras',
    selection: 'multiple',
    required: false,
    maxSelections: 2,
    options: [
      { id: 'cheese', name: 'Queso extra', priceDelta: 1.5 },
      { id: 'bacon', name: 'Bacon', priceDelta: 2.5 },
      { id: 'egg', name: 'Huevo', priceDelta: 1 },
    ],
  },
];

describe('parseOptionGroups', () => {
  it('normaliza IDs, límites y precios', () => {
    const parsed = parseOptionGroups([
      {
        name: 'Tamaño',
        selection: 'multiple',
        required: false,
        maxSelections: 99,
        options: [
          { name: 'Chico', priceDelta: 0 },
          { name: 'Grande', priceDelta: 2.567 },
        ],
      },
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].id).toBeTruthy();
    expect(parsed[0].options[0].id).toBeTruthy();
    expect(parsed[0].maxSelections).toBe(2);
    expect(parsed[0].options[1].priceDelta).toBe(2.57);
  });

  it('descarta grupos sin nombre u opciones', () => {
    expect(parseOptionGroups([{ name: '', options: [{ name: 'X' }] }])).toEqual([]);
    expect(parseOptionGroups([{ name: 'Tamaño', options: [] }])).toEqual([]);
  });
});

describe('validateOptionGroups', () => {
  it('acepta grupos válidos y null', () => {
    expect(validateOptionGroups(null)).toBeNull();
    expect(validateOptionGroups(groups)).toBeNull();
  });

  it('rechaza estructuras inválidas', () => {
    expect(validateOptionGroups([{ name: '', options: [] }])).toContain('nombre');
    expect(
      validateOptionGroups([
        { name: 'Tamaño', selection: 'single', required: true, options: [] },
      ]),
    ).toContain('al menos una opción');
    expect(
      validateOptionGroups([
        {
          name: 'Tamaño',
          selection: 'single',
          required: true,
          options: [{ name: 'Chico', priceDelta: -1 }],
        },
      ]),
    ).toContain('Precio extra');
  });
});

describe('validateOptionSelections', () => {
  it('exige grupos obligatorios', () => {
    const result = validateOptionSelections(groups, {});
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toContain('Tamaño');
  });

  it('acepta una opción única y calcula extras', () => {
    const result = validateOptionSelections(groups, {
      size: ['large'],
      extras: ['cheese', 'egg'],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.totalDelta).toBe(4.5);
      expect(result.modifiers.map((modifier) => modifier.optionName)).toEqual([
        'Grande',
        'Queso extra',
        'Huevo',
      ]);
    }
  });

  it('respeta el máximo de opciones múltiples', () => {
    const result = validateOptionSelections(groups, {
      size: ['small'],
      extras: ['cheese', 'bacon', 'egg'],
    });
    expect(result.ok).toBe(false);
  });

  it('rechaza opciones desconocidas', () => {
    const result = validateOptionSelections(groups, {
      size: ['small'],
      extras: ['inventado'],
    });
    expect(result.ok).toBe(false);
  });
});

describe('precio y claves de carrito', () => {
  it('suma los extras al precio unitario', () => {
    expect(
      optionPriceWithSelections(10, groups, { size: ['large'], extras: ['cheese'] }),
    ).toBe(13.5);
    expect(getOptionUnitPrice(10, groups, { size: ['large'], extras: ['cheese'] })).toBe(13.5);
  });

  it('preselecciona grupos de una sola opción', () => {
    const single: MenuOptionGroup[] = [
      {
        id: 's',
        name: 'Solo',
        selection: 'single',
        required: true,
        maxSelections: 1,
        options: [{ id: 'only', name: 'Única', priceDelta: 0 }],
      },
    ];
    expect(initialSelections(single)).toEqual({ s: ['only'] });
  });

  it('agrupa por producto y opciones en cualquier orden', () => {
    const first = cartLineId('item-1', { extras: ['bacon', 'cheese'], size: ['large'] });
    const second = cartLineId('item-1', { size: ['large'], extras: ['cheese', 'bacon'] });
    expect(first).toBe(second);
    expect(cartLineId('item-1', {})).toBe('item-1');
    expect(first).not.toBe(cartLineId('item-1', { size: ['small'] }));
  });
});
