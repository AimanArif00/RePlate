import { useEffect, useState } from 'react';
import { Clock, MapPin, Plus, Utensils } from 'lucide-react';
import { formatPickupWindow, formatRM, getListingStatusLabel } from '../../lib/replateRules';
import type { EnrichedFoodListing } from '../../types/replate';

interface FoodCardProps {
  listing: EnrichedFoodListing;
  onViewDetails: (id: string) => void;
  onAddToCart: (listing: EnrichedFoodListing) => void;
  disableAdd?: boolean;
  currentUserId?: string | null;
}

export function FoodCard({
  listing,
  onViewDetails,
  onAddToCart,
  disableAdd = false,
  currentUserId,
}: FoodCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [listing.image_url]);
  const isAvailable = listing.effective_status === 'published' && listing.quantity_available > 0;
  const isDonation = listing.listing_source === 'student_donation' || listing.discounted_price === 0;
  const isStudentSale = listing.listing_source === 'student_sale';
  const isOwnListing = Boolean(currentUserId && listing.seller_id && listing.seller_id === currentUserId);

  const cornerBadge = isDonation
    ? { label: 'Free · Donation', cls: 'bg-[#667653] text-white' }
    : isStudentSale
      ? { label: 'Student Sale', cls: 'bg-[#795548] text-white' }
      : listing.discount_percentage > 0
        ? { label: `-${listing.discount_percentage}% OFF`, cls: 'bg-[#795548] text-white' }
        : null;

  return (
    <article className="group flex flex-col overflow-hidden rounded-lg border border-[#E6E1D8] bg-white shadow-[0_1px_2px_rgba(41,45,37,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_8px_20px_rgba(41,45,37,0.07)]">
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#E8DCC8]/40">
        {!imgFailed && listing.image_url ? (
          <img
            src={listing.image_url}
            alt={listing.food_name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-[#E8DCC8]/40 px-4 text-center text-[#667653]">
            <Utensils className="h-8 w-8 opacity-70" />
            <span className="mt-2 text-xs font-medium text-[#78766D]">{listing.food_name}</span>
          </div>
        )}
        {isAvailable && cornerBadge && (
          <span
            className={`absolute top-3 left-3 rounded px-2 py-0.5 text-xs font-semibold tabular-nums shadow-xs ${cornerBadge.cls}`}
          >
            {cornerBadge.label}
          </span>
        )}
        {!isAvailable && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#292D25]/50">
            <span className="rounded-md bg-white px-3 py-1 text-xs font-semibold text-[#292D25]">
              {getListingStatusLabel(listing.effective_status)}
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <p className="text-xs font-medium truncate">
          <span className="font-semibold text-[#795548]">{listing.category_name}</span>
          <span aria-hidden="true" className="text-[#78766D]"> · </span>
          <span className="text-[#78766D]">{listing.vendor_name}</span>
        </p>

        <h3 className="mt-1.5 text-base font-semibold text-[#292D25] line-clamp-1">
          {listing.food_name}
        </h3>

        <div className="mt-2 flex flex-wrap items-baseline gap-2.5 tabular-nums">
          <span className="text-lg font-bold text-[#667653]">
            {isDonation ? 'Free (RM0.00)' : formatRM(listing.discounted_price)}
          </span>
          {listing.original_price > listing.discounted_price && (
            <span className="text-sm text-[#78766D] line-through">
              {formatRM(listing.original_price)}
            </span>
          )}
          {isDonation ? (
            <span className="rounded bg-[#E8DCC8] px-1.5 py-0.5 text-xs font-semibold text-[#667653]">
              Max 2 per student
            </span>
          ) : (
            listing.discount_percentage > 0 && (
              <span className="rounded bg-[#E8DCC8] px-1.5 py-0.5 text-xs font-semibold text-[#795548]">
                Save {listing.discount_percentage}%
              </span>
            )
          )}
        </div>

        <div className="mt-3 space-y-1.5 text-xs text-[#78766D]">
          <div className="flex items-center gap-1.5 truncate">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#795548]" />
            <span className="truncate">
              {listing.vendor_location}
              {listing.listing_source !== 'vendor' && listing.campus_name
                ? ` · ${listing.campus_name}`
                : ''}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 truncate">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[#78766D]" />
              <span className="truncate">
                {formatPickupWindow(listing.pickup_start_at, listing.pickup_end_at)}
              </span>
            </span>
            <span className="shrink-0 font-semibold text-[#292D25] tabular-nums">
              {listing.quantity_available} left
            </span>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2 pt-3 border-t border-[#E6E1D8]">
          <button
            type="button"
            onClick={() => onViewDetails(listing.id)}
            className="flex-1 rounded-lg border border-[#795548]/35 bg-white px-3 py-2 text-xs font-semibold text-[#795548] hover:bg-[#F9F6EF] transition-colors whitespace-nowrap shrink-0"
          >
            View Details
          </button>
          <button
            type="button"
            disabled={!isAvailable || disableAdd || isOwnListing}
            onClick={() => onAddToCart(listing)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#667653] px-3 py-2 text-xs font-semibold text-white hover:bg-[#556344] disabled:cursor-not-allowed disabled:bg-[#E6E1D8] disabled:text-[#78766D] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            {isOwnListing
              ? 'Your Listing'
              : !isAvailable
                ? getListingStatusLabel(listing.effective_status)
                : isDonation
                  ? 'Claim Free'
                  : 'Add to Cart'}
          </button>
        </div>
      </div>
    </article>
  );
}
