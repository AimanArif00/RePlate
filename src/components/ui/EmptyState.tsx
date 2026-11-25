import type { ReactNode } from 'react';
import { Utensils } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ReactNode;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  icon,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-[#E6E1D8] bg-white px-6 py-12 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#E8DCC8]/65 text-[#667653]">
        {icon ?? <Utensils className="h-5 w-5" />}
      </div>
      <h3 className="mt-4 text-base font-semibold text-[#292D25]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-[#78766D]">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 rounded-lg bg-[#667653] px-4 py-2 text-sm font-semibold text-white hover:bg-[#556344] transition-colors whitespace-nowrap shrink-0"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
