import type { AppRole } from './roles';
import type { OrderStatus } from '@/types/order';

/* Matriz explícita de permisos por rol. La cocina solo opera pedidos
   existentes (avanzar estados y marcar entregas); nunca cobra, cancela,
   crea pedidos ni toca mesas. Staff y admin comparten la operación completa;
   lo que distingue al admin son Configuración, Estadísticas y personal
   (eso se valida con requireAdmin en cada ruta). */
export type OrderAction =
  | 'create'
  | 'advance-status'
  | 'cancel-order'
  | 'cancel-item'
  | 'deliver-item'
  | 'pay'
  | 'delete';

const ORDER_ACTIONS: Record<AppRole, ReadonlySet<OrderAction>> = {
  admin: new Set<OrderAction>([
    'create',
    'advance-status',
    'cancel-order',
    'cancel-item',
    'deliver-item',
    'pay',
    'delete',
  ]),
  staff: new Set<OrderAction>([
    'create',
    'advance-status',
    'cancel-order',
    'cancel-item',
    'deliver-item',
    'pay',
    'delete',
  ]),
  kitchen: new Set<OrderAction>(['advance-status', 'deliver-item']),
};

export function canPerformOrderAction(role: AppRole, action: OrderAction): boolean {
  return ORDER_ACTIONS[role].has(action);
}

/* Transiciones válidas de la máquina de estados. cancelado es terminal. */
const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  received: ['processing', 'finished', 'canceled'],
  processing: ['finished', 'canceled'],
  finished: ['canceled'],
  canceled: [],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

/* ¿Este rol puede mover el pedido de `from` a `to`? */
export function canSetOrderStatus(
  role: AppRole,
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  if (from === to) return true;
  if (!canTransitionOrder(from, to)) return false;
  return to === 'canceled'
    ? canPerformOrderAction(role, 'cancel-order')
    : canPerformOrderAction(role, 'advance-status');
}

/* Helpers históricos (se mantienen para no tocar todas las rutas y tests). */
export function canCreateOrders(role: AppRole): boolean {
  return canPerformOrderAction(role, 'create');
}

export function canOperateTables(role: AppRole): boolean {
  return canPerformOrderAction(role, 'pay');
}
