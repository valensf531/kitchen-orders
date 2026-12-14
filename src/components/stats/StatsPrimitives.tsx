'use client';

import { BarChart3, TrendingDown, TrendingUp } from 'lucide-react';
import { formatCurrency as baseFormatCurrency } from '@/lib/stats-format';

/* Primitivas visuales de Estadísticas: tarjetas y gráfico de barras en CSS
   puro. Separadas del dashboard para que el archivo principal se concentre
   en datos y pestañas. */

export function Card({
  title,
  icon: Icon,
  children,
  action,
}: {
  title: string;
  icon?: typeof BarChart3;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="bg-surface rounded-xl border border-line p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2 text-ink">
          {Icon && <Icon className="w-4 h-4 text-ink-muted" />}
          <h3 className="text-sm font-bold">{title}</h3>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function KpiCard({
  icon: Icon,
  label,
  value,
  delta,
}: {
  icon: typeof BarChart3;
  label: string;
  value: string;
  delta?: number | null;
}) {
  return (
    <div className="bg-surface rounded-xl border border-line p-4 sm:p-5">
      <div className="flex items-center gap-2 text-ink-muted mb-3">
        <Icon className="w-4 h-4" />
        <span className="text-sm font-medium">{label}</span>
      </div>
      <p className="text-2xl sm:text-3xl font-black text-ink break-words tabular-nums" title={value}>
        {value}
      </p>
      {delta !== undefined && delta !== null && Number.isFinite(delta) && (
        <p
          className={`text-xs font-semibold mt-1.5 flex items-center gap-1 ${
            delta >= 0 ? 'text-emerald-600' : 'text-rose-600'
          }`}
        >
          {delta >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
          {delta >= 0 ? '+' : ''}
          {delta.toFixed(1)}% vs período anterior
        </p>
      )}
    </div>
  );
}

/* Tarjeta compacta para el perfil de un trabajador. */
export function StatBox({
  label,
  value,
  hint,
  icon: Icon,
  iconClass = 'bg-canvas-deep text-ink-muted',
}: {
  label: string;
  value: string;
  hint?: string;
  icon: typeof BarChart3;
  iconClass?: string;
}) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3.5">
      <div className="flex items-center gap-2">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${iconClass}`}>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{label}</p>
      </div>
      <p className="mt-2 text-lg font-bold text-ink break-words tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-ink-muted">{hint}</p>}
    </div>
  );
}

/* Gráfico de barras en CSS puro (labels cada N columnas para no saturar).
   Muestra el valor exacto sobre cada barra etiquetada: nada se simplifica. */
export function BarChart({
  data,
  colorClass,
  every = 1,
  formatValue = (value: number) => baseFormatCurrency(value),
  footer,
}: {
  data: { label: string; value: number; hint?: string }[];
  colorClass: string;
  every?: number;
  formatValue?: (value: number) => string;
  footer?: string;
}) {
  if (data.length === 0) {
    return <p className="text-sm text-ink-muted py-8 text-center">Sin datos en este período</p>;
  }
  const max = Math.max(...data.map((entry) => entry.value), 1);
  return (
    <div>
      <div className="flex items-stretch gap-1" role="img" aria-label="Gráfico de barras">
        {data.map((entry, index) => {
          const labeled = index % every === 0 || index === data.length - 1;
          return (
            <div
              key={`${entry.label}-${index}`}
              className="flex-1 min-w-0 flex flex-col items-center gap-1"
              title={`${entry.hint ?? entry.label}: ${formatValue(entry.value)}`}
            >
              <div className="w-full h-36 flex flex-col justify-end">
                {labeled && entry.value > 0 && (
                  <span className="text-[9px] font-semibold text-ink-muted text-center leading-tight mb-0.5 tabular-nums">
                    {formatValue(entry.value)}
                  </span>
                )}
                <div
                  className={`w-full rounded-t ${colorClass}`}
                  style={{ height: `${Math.max(2, (entry.value / max) * 100)}%` }}
                />
              </div>
              <span className="text-[10px] text-ink-muted truncate max-w-full text-center">
                {labeled ? entry.label : ''}
              </span>
            </div>
          );
        })}
      </div>
      {footer && <p className="text-xs text-ink-muted mt-2 text-center tabular-nums">{footer}</p>}
    </div>
  );
}

export function EmptyState() {
  return (
    <div className="bg-surface rounded-xl border border-line p-8 sm:p-12 text-center">
      <BarChart3 className="w-12 h-12 text-line mx-auto mb-3" />
      <p className="text-ink-muted font-medium">Todavía no hay datos en este período</p>
      <p className="text-sm text-ink-muted mt-1">Las estadísticas aparecen a medida que entran pedidos.</p>
    </div>
  );
}
