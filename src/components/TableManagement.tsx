'use client';

import type { Order } from '@/types/order';
import { ZoneType } from '@/types/table';
import { FloorPlan } from './FloorPlan';

interface TableManagementProps {
  zone: ZoneType;
  zoneName?: string;
  orders?: Order[];
  onStartOrder?: (zone: ZoneType, tableNumber: number) => void;
  onOpenCashier?: () => void;
}

export function TableManagement({
  zone,
  zoneName,
  orders,
  onStartOrder,
  onOpenCashier,
}: TableManagementProps) {
  return (
    <FloorPlan
      key={zone}
      zone={zone}
      zoneName={zoneName}
      orders={orders}
      onStartOrder={onStartOrder}
      onOpenCashier={onOpenCashier}
    />
  );
}