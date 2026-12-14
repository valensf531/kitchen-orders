import { describe, expect, it } from 'vitest';
import {
  canCreateOrders,
  canOperateTables,
  canPerformOrderAction,
  canSetOrderStatus,
  canTransitionOrder,
} from '@/lib/permissions';

describe('permisos de cocina', () => {
  it('cocinero no crea pedidos ni opera mesas', () => {
    expect(canCreateOrders('kitchen')).toBe(false);
    expect(canOperateTables('kitchen')).toBe(false);
  });

  it('admin y vendedor sí', () => {
    expect(canCreateOrders('admin')).toBe(true);
    expect(canCreateOrders('staff')).toBe(true);
    expect(canOperateTables('admin')).toBe(true);
    expect(canOperateTables('staff')).toBe(true);
  });

  it('cocina solo avanza estados y marca entregas', () => {
    expect(canPerformOrderAction('kitchen', 'advance-status')).toBe(true);
    expect(canPerformOrderAction('kitchen', 'deliver-item')).toBe(true);
    expect(canPerformOrderAction('kitchen', 'cancel-order')).toBe(false);
    expect(canPerformOrderAction('kitchen', 'cancel-item')).toBe(false);
    expect(canPerformOrderAction('kitchen', 'pay')).toBe(false);
    expect(canPerformOrderAction('kitchen', 'delete')).toBe(false);
  });

  it('staff y admin pueden cancelar, cobrar y borrar', () => {
    for (const role of ['admin', 'staff'] as const) {
      expect(canPerformOrderAction(role, 'cancel-order')).toBe(true);
      expect(canPerformOrderAction(role, 'cancel-item')).toBe(true);
      expect(canPerformOrderAction(role, 'pay')).toBe(true);
      expect(canPerformOrderAction(role, 'delete')).toBe(true);
    }
  });
});

describe('máquina de estados de pedidos', () => {
  it('transiciones válidas', () => {
    expect(canTransitionOrder('received', 'processing')).toBe(true);
    expect(canTransitionOrder('received', 'finished')).toBe(true);
    expect(canTransitionOrder('processing', 'finished')).toBe(true);
    expect(canTransitionOrder('finished', 'canceled')).toBe(true);
    expect(canTransitionOrder('received', 'canceled')).toBe(true);
  });

  it('transiciones inválidas', () => {
    expect(canTransitionOrder('finished', 'processing')).toBe(false);
    expect(canTransitionOrder('processing', 'received')).toBe(false);
    expect(canTransitionOrder('canceled', 'received')).toBe(false);
    expect(canTransitionOrder('canceled', 'finished')).toBe(false);
  });

  it('cocina no cancela ni retrocede estados', () => {
    expect(canSetOrderStatus('kitchen', 'received', 'processing')).toBe(true);
    expect(canSetOrderStatus('kitchen', 'processing', 'finished')).toBe(true);
    expect(canSetOrderStatus('kitchen', 'received', 'canceled')).toBe(false);
    expect(canSetOrderStatus('kitchen', 'finished', 'processing')).toBe(false);
  });

  it('staff/admin cancelan respetando la máquina', () => {
    expect(canSetOrderStatus('staff', 'received', 'canceled')).toBe(true);
    expect(canSetOrderStatus('admin', 'finished', 'canceled')).toBe(true);
    expect(canSetOrderStatus('staff', 'canceled', 'received')).toBe(false);
  });

  it('mismo estado es idempotente', () => {
    expect(canSetOrderStatus('kitchen', 'processing', 'processing')).toBe(true);
    expect(canSetOrderStatus('staff', 'canceled', 'canceled')).toBe(true);
  });
});
