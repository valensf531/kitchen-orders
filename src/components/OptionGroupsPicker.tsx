'use client';

import { Check } from 'lucide-react';
import type {
  MenuOptionGroup,
  MenuOptionSelections,
} from '@/lib/menu-options';

function formatDelta(value: number, currencySymbol: string): string {
  return `${value >= 0 ? '+' : '-'}${currencySymbol}${Math.abs(value).toFixed(2)}`;
}

export function OptionGroupsPicker({
  groups,
  selections,
  onChange,
  currencySymbol = '$',
}: {
  groups: MenuOptionGroup[];
  selections: MenuOptionSelections;
  onChange: (next: MenuOptionSelections) => void;
  currencySymbol?: string;
}) {
  if (groups.length === 0) return null;

  const toggle = (group: MenuOptionGroup, optionId: string) => {
    const current = selections[group.id] ?? [];
    let next: string[];
    if (group.selection === 'single') {
      next = current.includes(optionId) && !group.required ? [] : [optionId];
    } else if (current.includes(optionId)) {
      next = current.filter((id) => id !== optionId);
    } else {
      if (current.length >= group.maxSelections) return;
      next = [...current, optionId];
    }
    onChange({ ...selections, [group.id]: next });
  };

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const selectedIds = selections[group.id] ?? [];
        return (
          <fieldset key={group.id}>
            <legend className="mb-2 flex w-full flex-wrap items-center gap-1.5 text-sm font-bold text-[var(--menu-text)]">
              {group.name}
              {group.required ? (
                <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--menu-accent)]">
                  Obligatorio
                </span>
              ) : (
                <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--menu-muted)]">
                  Opcional
                </span>
              )}
              {group.selection === 'multiple' && (
                <span className="text-[10px] font-medium text-[var(--menu-muted)]">
                  · hasta {group.maxSelections}
                </span>
              )}
            </legend>
            <div className="grid gap-2">
              {group.options.map((option) => {
                const selected = selectedIds.includes(option.id);
                const atLimit =
                  group.selection === 'multiple' &&
                  !selected &&
                  selectedIds.length >= group.maxSelections;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => toggle(group, option.id)}
                    aria-pressed={selected}
                    disabled={atLimit}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      selected
                        ? 'border-[var(--menu-primary)] bg-[var(--menu-primary-soft)] text-[var(--menu-text)]'
                        : 'border-[var(--menu-line)] bg-[var(--menu-surface)] text-[var(--menu-text)] hover:border-[var(--menu-primary)] hover:bg-[var(--menu-primary-soft)]'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
                        group.selection === 'single' ? 'rounded-full' : 'rounded'
                      } ${
                        selected
                          ? 'border-[var(--menu-primary)] bg-[var(--menu-primary)] text-[var(--menu-on-primary)]'
                          : 'border-[var(--menu-line)] bg-[var(--menu-surface)] text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      <Check className="h-3 w-3" />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{option.name}</span>
                    {option.priceDelta > 0 && (
                      <span className="shrink-0 text-xs font-semibold text-[var(--menu-muted)]">
                        {formatDelta(option.priceDelta, currencySymbol)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
