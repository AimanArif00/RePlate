import { CheckCircle2, Clock, PackageCheck, XCircle, AlertTriangle } from 'lucide-react';
import { getOrderStatusLabel } from '../../lib/replateRules';
import type { OrderStatus } from '../../types/replate';

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const label = getOrderStatusLabel(status);

  switch (status) {
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#795548] whitespace-nowrap">
          <Clock className="h-3.5 w-3.5 text-[#795548]" />
          {label}
        </span>
      );
    case 'confirmed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#556347] whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 text-[#667653]" />
          {label}
        </span>
      );
    case 'ready_for_pickup':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#667653] whitespace-nowrap">
          <PackageCheck className="h-3.5 w-3.5 text-[#667653]" />
          {label}
        </span>
      );
    case 'picked_up':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#292D25] whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 text-[#667653]" />
          {label}
        </span>
      );
    case 'cancelled':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#78766D] whitespace-nowrap">
          <XCircle className="h-3.5 w-3.5 text-[#78766D]" />
          {label}
        </span>
      );
    case 'expired':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#991B1B] whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5 text-[#991B1B]" />
          {label}
        </span>
      );
  }
}
