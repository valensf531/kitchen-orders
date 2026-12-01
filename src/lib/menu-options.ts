/* Variantes y modificadores de un producto del menú.
   Se guardan como JSONB en menu_items.option_groups y viajan en el pedido
   como selecciones { [groupId]: optionId[] }. */

export interface MenuOption {
  id: string;
  name: string;
  priceDelta: number;
}

export interface MenuOptionGroup {
  id: string;
  name: string;
  selection: 'single' | 'multiple';
  required: boolean;
  maxSelections: number;
  options: MenuOption[];
}

export type MenuOptionSelections = Record<string, string[]>;

export interface OrderItemModifier {
  groupId: string;
  groupName: string;
  optionId: string;
  optionName: string;
  priceDelta: number;
}

export interface ValidatedSelections {
  modifiers: OrderItemModifier[];
  totalDelta: number;
}

export const MAX_OPTION_GROUPS = 20;
export const MAX_OPTIONS_PER_GROUP = 30;
export const MAX_OPTION_NAME = 80;
export const MAX_OPTION_PRICE = 1_000_000;

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function readArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/* Normaliza lo que viene de la base o del editor para que el resto del
   sistema siempre reciba una estructura consistente. */
export function parseOptionGroups(raw: unknown): MenuOptionGroup[] {
  const groups: MenuOptionGroup[] = [];
  const groupIds = new Set<string>();

  for (const entry of readArray(raw).slice(0, MAX_OPTION_GROUPS)) {
    if (!entry || typeof entry !== 'object') continue;
    const value = entry as Record<string, unknown>;
    const name =
      typeof value.name === 'string' ? value.name.trim().slice(0, MAX_OPTION_NAME) : '';
    if (!name) continue;

    const rawOptions = readArray(value.options).slice(0, MAX_OPTIONS_PER_GROUP);
    const optionNames = new Set<string>();
    const options: MenuOption[] = [];
    for (const rawOption of rawOptions) {
      if (!rawOption || typeof rawOption !== 'object') continue;
      const option = rawOption as Record<string, unknown>;
      const optionName =
        typeof option.name === 'string'
          ? option.name.trim().slice(0, MAX_OPTION_NAME)
          : '';
      if (!optionName || optionNames.has(optionName.toLowerCase())) continue;
      optionNames.add(optionName.toLowerCase());
      const delta = Number(option.priceDelta);
      const priceDelta =
        Number.isFinite(delta) && delta >= 0
          ? Math.min(MAX_OPTION_PRICE, Math.round(delta * 100) / 100)
          : 0;
      const optionId =
        typeof option.id === 'string' && option.id.trim() ? option.id.trim() : newId('opt');
      options.push({ id: optionId, name: optionName, priceDelta });
    }
    if (options.length === 0) continue;

    const selection = value.selection === 'multiple' ? 'multiple' : 'single';
    const maxRaw = Math.floor(Number(value.maxSelections));
    const maxSelections =
      selection === 'multiple'
        ? Math.max(1, Math.min(options.length, Number.isFinite(maxRaw) && maxRaw > 0 ? maxRaw : options.length))
        : 1;

    let groupId =
      typeof value.id === 'string' && value.id.trim() ? value.id.trim() : newId('grp');
    if (groupIds.has(groupId)) groupId = newId('grp');
    groupIds.add(groupId);

    groups.push({
      id: groupId,
      name,
      selection,
      required: value.required === true,
      maxSelections,
      options,
    });
  }

  return groups;
}

/* Validación estricta para la API del menú. */
export function validateOptionGroups(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) return 'Variantes inválidas';
  if (raw.length > MAX_OPTION_GROUPS) {
    return `Máximo ${MAX_OPTION_GROUPS} grupos de opciones por producto`;
  }

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') return 'Grupo de opciones inválido';
    const group = entry as Record<string, unknown>;
    const name = typeof group.name === 'string' ? group.name.trim() : '';
    if (!name) return 'Cada grupo de opciones necesita un nombre';
    if (group.selection !== 'single' && group.selection !== 'multiple') {
      return `Tipo de selección inválido en "${name}"`;
    }
    if (typeof group.required !== 'boolean') {
      return `Obligatorio inválido en "${name}"`;
    }
    if (!Array.isArray(group.options) || group.options.length === 0) {
      return `"${name}" necesita al menos una opción`;
    }
    if (group.options.length > MAX_OPTIONS_PER_GROUP) {
      return `"${name}" admite hasta ${MAX_OPTIONS_PER_GROUP} opciones`;
    }
    if (group.maxSelections !== undefined) {
      const max = Number(group.maxSelections);
      if (
        !Number.isInteger(max) ||
        max < 1 ||
        max > group.options.length ||
        (group.selection === 'single' && max !== 1)
      ) {
        return `Máximo de selecciones inválido en "${name}"`;
      }
    }

    const optionNames = new Set<string>();
    for (const rawOption of group.options) {
      if (!rawOption || typeof rawOption !== 'object') return `Opción inválida en "${name}"`;
      const option = rawOption as Record<string, unknown>;
      const optionName = typeof option.name === 'string' ? option.name.trim() : '';
      if (!optionName) return `Cada opción de "${name}" necesita un nombre`;
      if (optionNames.has(optionName.toLowerCase())) {
        return `Hay opciones repetidas en "${name}"`;
      }
      optionNames.add(optionName.toLowerCase());
      const delta = Number(option.priceDelta);
      if (!Number.isFinite(delta) || delta < 0 || delta > MAX_OPTION_PRICE) {
        return `Precio extra inválido en "${optionName}"`;
      }
    }
  }

  return null;
}

/* Valida las opciones elegidas por el cliente y devuelve los modificadores
   con nombre y precio para guardar en el pedido. */
export function validateOptionSelections(
  groups: MenuOptionGroup[],
  rawSelections: unknown,
): { ok: true } & ValidatedSelections | { ok: false; error: string } {
  const selections =
    rawSelections && typeof rawSelections === 'object'
      ? (rawSelections as Record<string, unknown>)
      : {};
  const modifiers: OrderItemModifier[] = [];
  let totalDelta = 0;

  for (const group of groups) {
    const raw = selections[group.id];
    const requested = Array.isArray(raw)
      ? Array.from(new Set(raw.filter((value): value is string => typeof value === 'string')))
      : [];

    if (group.selection === 'single' && requested.length > 1) {
      return { ok: false, error: `Elegí una sola opción en ${group.name}` };
    }
    if (requested.length === 0) {
      if (group.required) return { ok: false, error: `Elegí una opción en ${group.name}` };
      continue;
    }
    if (group.selection === 'multiple' && requested.length > group.maxSelections) {
      return {
        ok: false,
        error: `Elegí hasta ${group.maxSelections} opciones en ${group.name}`,
      };
    }

    for (const optionId of requested) {
      const option = group.options.find((entry) => entry.id === optionId);
      if (!option) return { ok: false, error: `Opción inválida en ${group.name}` };
      modifiers.push({
        groupId: group.id,
        groupName: group.name,
        optionId: option.id,
        optionName: option.name,
        priceDelta: option.priceDelta,
      });
      totalDelta += option.priceDelta;
    }
  }

  return {
    ok: true,
    modifiers,
    totalDelta: Math.round(totalDelta * 100) / 100,
  };
}

export function getOptionUnitPrice(
  basePrice: number,
  groups: MenuOptionGroup[],
  selections: unknown,
): number {
  const result = validateOptionSelections(groups, selections);
  const base = Math.round((Number(basePrice) || 0) * 100) / 100;
  return result.ok ? Math.round((base + result.totalDelta) * 100) / 100 : base;
}

/* Selección inicial razonable: si un grupo de opción única tiene una sola
   opción, se preselecciona para no obligar a un clic extra. */
export function initialSelections(groups: MenuOptionGroup[]): MenuOptionSelections {
  const selections: MenuOptionSelections = {};
  for (const group of groups) {
    if (group.selection === 'single' && group.options.length === 1) {
      selections[group.id] = [group.options[0].id];
    }
  }
  return selections;
}

/* Precio mientras el cliente arma el pedido: suma solo lo seleccionado,
   aunque falten grupos obligatorios. La validación final se hace aparte. */
export function optionPriceWithSelections(
  basePrice: number,
  groups: MenuOptionGroup[],
  selections: MenuOptionSelections,
): number {
  let total = Number(basePrice) || 0;
  for (const group of groups) {
    for (const optionId of selections[group.id] ?? []) {
      total += group.options.find((option) => option.id === optionId)?.priceDelta ?? 0;
    }
  }
  return Math.round(total * 100) / 100;
}

/* Clave estable para agrupar líneas del carrito: mismo producto + mismas
   opciones = misma línea; distinta combinación = línea aparte. */
export function cartLineId(itemId: string, selections: MenuOptionSelections): string {
  const parts = Object.keys(selections)
    .sort()
    .map((groupId) => `${groupId}:${[...selections[groupId]].sort().join(',')}`)
    .filter((part) => !part.endsWith(':'));
  return parts.length > 0 ? `${itemId}::${parts.join('|')}` : itemId;
}

export function summarizeModifiers(modifiers: OrderItemModifier[] | undefined): string {
  return (modifiers ?? []).map((modifier) => modifier.optionName).join(' · ');
}
