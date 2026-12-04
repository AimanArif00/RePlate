import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Leaf,
  MapPin,
  Search,
  ShoppingBag,
  Star,
  Store,
  Utensils,
} from 'lucide-react';
import { FoodCard } from '../components/food/FoodCard';
import { EmptyState } from '../components/ui/EmptyState';
import {
  formatDateTime,
  formatPickupWindow,
  formatRM,
  getListingStatusLabel,
} from '../lib/replateRules';
import {
  getLocationsForCampus,
  groupLocationsByZone,
  UTHM_CAMPUS_LOCATIONS,
} from '../lib/uthmLocations';
import heroCafeteriaImg from '../assets/images/hero_campus_cafeteria_1795588201868.jpg';
import { replateService, type MarketplacePayload } from '../services/replateService';
import type { EnrichedFoodListing, Review } from '../types/replate';

interface PublicPageProps {
  marketplace: MarketplacePayload;
  loading: boolean;
  currentUserId?: string | null;
  onNavigate: (path: string) => void;
  onAddToCart: (listing: EnrichedFoodListing, quantity?: number) => void;
}

export function LandingPage({
  marketplace,
  loading,
  currentUserId,
  onNavigate,
  onAddToCart,
}: PublicPageProps) {
  const featured = useMemo(
    () =>
      marketplace.listings
        .filter((l) => l.effective_status === 'published' && l.quantity_available > 0)
        .slice(0, 3),
    [marketplace.listings],
  );

  const { impact } = marketplace;

  return (
    <div className="bg-[#F9F6EF]">
      {/* 1. Hero Section */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          <div className="flex flex-col justify-center lg:col-span-6">
            <p className="text-xs font-semibold tracking-wider uppercase text-[#795548]">
              Save Food · Save Money · Save Our Planet
            </p>
            <h1 className="mt-3 text-4xl font-bold tracking-tight text-[#292D25] sm:text-5xl leading-[1.1] [text-wrap:balance]">
              Good Food Deserves a Second Chance.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-[#78766D]">
              Discover affordable meals from your campus cafes while helping reduce food waste.
              Save money, rescue food, and make a difference with RePlate Campus.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/browse')}
                className="rounded-lg bg-[#667653] px-5 py-3 text-sm font-semibold text-white hover:bg-[#556344] transition-colors whitespace-nowrap shrink-0"
              >
                Explore Available Food
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/register/vendor')}
                className="rounded-lg border border-[#795548] bg-white px-5 py-3 text-sm font-semibold text-[#795548] hover:bg-[#E8DCC8]/45 transition-colors whitespace-nowrap shrink-0"
              >
                Join as a Vendor
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[280px] overflow-hidden rounded-lg border border-[#E6E1D8] bg-[#E8DCC8]/40 shadow-[0_4px_16px_rgba(41,45,37,0.06)]">
              <img
                src={heroCafeteriaImg}
                alt="University campus cafeteria counter displaying freshly packed meal boxes"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* 4-Column Impact & Marketplace Strip */}
        <div className="mt-10 grid grid-cols-2 gap-4 rounded-lg border border-[#E6E1D8] bg-white px-6 py-6 shadow-[0_1px_2px_rgba(41,45,37,0.04)] lg:grid-cols-4">
          <div className="border-r border-transparent lg:border-[#E6E1D8] lg:pr-4">
            <p className="text-xs font-medium text-[#78766D]">Meals Rescued (Completed)</p>
            <p className="mt-1 text-2xl font-bold text-[#667653] tabular-nums">
              {impact.totalMealsRescued}
            </p>
            <span className="mt-1.5 inline-block h-1 w-8 rounded-full bg-[#A7B39A]" />
          </div>
          <div className="border-r border-transparent lg:border-[#E6E1D8] lg:pr-4">
            <p className="text-xs font-medium text-[#78766D]">Est. Food Waste Avoided</p>
            <p className="mt-1 text-2xl font-bold text-[#292D25] tabular-nums">
              {impact.estimatedFoodSavedKg.toFixed(2)} kg
            </p>
            <span className="mt-1.5 inline-block h-1 w-8 rounded-full bg-[#A7B39A]" />
          </div>
          <div className="border-r border-transparent lg:border-[#E6E1D8] lg:pr-4">
            <p className="text-xs font-medium text-[#78766D]">Est. CO₂e Prevented</p>
            <p className="mt-1 text-2xl font-bold text-[#292D25] tabular-nums">
              {impact.estimatedCo2AvoidedKg.toFixed(2)} kg
            </p>
            <span className="mt-1.5 inline-block h-1 w-8 rounded-full bg-[#A7B39A]" />
          </div>
          <div>
            <p className="text-xs font-medium text-[#78766D]">Active Campus Vendors</p>
            <p className="mt-1 text-2xl font-bold text-[#795548] tabular-nums">
              {marketplace.vendors.length}
            </p>
            <span className="mt-1.5 inline-block h-1 w-8 rounded-full bg-[#E8DCC8]" />
          </div>
        </div>
      </section>

      {/* 2. Featured Discounted Meals */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-[#292D25]">
              Featured Discounted Meals
            </h2>
            <p className="mt-1 text-sm text-[#78766D]">
              Live surplus trays posted by approved campus cafeterias before closing hours.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/browse')}
            className="text-sm font-semibold text-[#667653] hover:text-[#556344] hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            View all listings
          </button>
        </div>

        <div className="mt-6">
          {loading ? (
            <div className="grid gap-6 md:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-80 animate-pulse rounded-lg border border-[#E6E1D8] bg-white"
                />
              ))}
            </div>
          ) : featured.length === 0 ? (
            <EmptyState
              title="No active surplus meals right now"
              description="Campus vendors post discounted meals closer to closing hours. Check back soon or browse all categories."
              actionLabel="Browse All Listings"
              onAction={() => onNavigate('/browse')}
            />
          ) : (
            <div className="grid gap-6 md:grid-cols-3">
              {featured.map((listing) => (
                <FoodCard
                  key={listing.id}
                  listing={listing}
                  currentUserId={currentUserId}
                  onViewDetails={(id) => onNavigate(`/food/${id}`)}
                  onAddToCart={(item) => onAddToCart(item, 1)}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 3. How RePlate Works */}
      <section className="border-y border-[#E6E1D8] bg-[#E8DCC8]/45 py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-[#292D25]">How RePlate Works</h2>
            <p className="mt-2 text-sm text-[#78766D]">
              Reserve discounted campus meals in three straightforward steps and pay directly at
              pickup.
            </p>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-6">
              <p className="font-mono text-xs font-semibold text-[#795548]">01. DISCOVER</p>
              <h3 className="mt-2 text-lg font-semibold text-[#292D25]">Discover</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#78766D]">
                Browse leftover food from participating campus cafeterias and cafes with clear
                discounted prices and pickup deadlines.
              </p>
            </div>
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-6">
              <p className="font-mono text-xs font-semibold text-[#795548]">02. ORDER</p>
              <h3 className="mt-2 text-lg font-semibold text-[#292D25]">Order</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#78766D]">
                Choose your favourite discounted meals, confirm your Pay-at-Pickup order online, and
                receive a unique pickup verification code.
              </p>
            </div>
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-6">
              <p className="font-mono text-xs font-semibold text-[#795548]">03. COLLECT</p>
              <h3 className="mt-2 text-lg font-semibold text-[#292D25]">Collect</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#78766D]">
                Visit the vendor during the pickup window and verify your order using your pickup
                code or QR pass at the counter.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4. About RePlate, Why Choose RePlate & SDG 12 */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <h2 className="text-2xl font-bold tracking-tight text-[#292D25]">
              About RePlate Campus & SDG 12
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#78766D]">
              Every day, university cafeterias prepare fresh meals that go unsold at closing hours.
              RePlate Campus bridges the gap between food vendors and students in direct support of{' '}
              <strong className="font-semibold text-[#292D25]">
                UN Sustainable Development Goal 12: Responsible Consumption and Production
              </strong>
              .
            </p>
            <p className="mt-3 text-sm leading-relaxed text-[#78766D]">
              Vendors recover ingredient costs instead of discarding edible meals, while students
              access nutritious campus food at 40% to 55% savings. Environmental estimates shown on
              this platform assume{' '}
              <span className="font-medium text-[#292D25] tabular-nums">
                {impact.assumedKgPerMeal.toFixed(2)} kg
              </span>{' '}
              per completed meal pickup and{' '}
              <span className="font-medium text-[#292D25] tabular-nums">
                {impact.assumedCo2PerKg.toFixed(2)} kg CO₂e
              </span>{' '}
              per kg of food rescued, configurable by campus administrators.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-6">
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-5">
              <div className="inline-flex rounded-md bg-[#A7B39A]/25 p-2 text-[#667653]">
                <Leaf className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-base font-semibold text-[#292D25]">Measurable Campus Impact</h3>
              <p className="mt-1 text-sm text-[#78766D]">
                Rescue counts reflect verified completed pickups rather than uncollected bookings.
              </p>
            </div>
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-5">
              <div className="inline-flex rounded-md bg-[#E8DCC8]/70 p-2 text-[#795548]">
                <Store className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-base font-semibold text-[#292D25]">Approved Campus Vendors</h3>
              <p className="mt-1 text-sm text-[#78766D]">
                Every cafeteria operator is reviewed and approved by campus administration before
                publishing meals.
              </p>
            </div>
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-5">
              <div className="inline-flex rounded-md bg-[#E8DCC8]/70 p-2 text-[#795548]">
                <Clock className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-base font-semibold text-[#292D25]">Strict Pickup Windows</h3>
              <p className="mt-1 text-sm text-[#78766D]">
                Listings expire automatically after closing time to maintain food quality and
                safety.
              </p>
            </div>
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-5">
              <div className="inline-flex rounded-md bg-[#A7B39A]/25 p-2 text-[#667653]">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-base font-semibold text-[#292D25]">Verified Counter Pickup</h3>
              <p className="mt-1 text-sm text-[#78766D]">
                Unique one-time pickup codes prevent duplicate claims and keep counter handoff fast.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Final CTA */}
      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-6 rounded-lg bg-[#667653] px-8 py-10 text-white md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Ready to rescue today&apos;s campus surplus?
            </h2>
            <p className="mt-1.5 text-sm text-[#F9F6EF]/90">
              Create a student account to reserve meals or register your cafeteria stall.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/register/student')}
              className="rounded-lg bg-[#E8DCC8] px-5 py-2.5 text-sm font-bold text-[#292D25] hover:bg-[#DDD0B8] transition-colors whitespace-nowrap"
            >
              Register as Student
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/register/vendor')}
              className="rounded-lg border border-white/35 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap"
            >
              Register as Vendor
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export function AboutPage({
  marketplace,
  onNavigate,
}: {
  marketplace: MarketplacePayload;
  onNavigate: (path: string) => void;
}) {
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold tracking-tight text-[#292D25]">About RePlate Campus</h1>
      <p className="mt-4 text-base leading-relaxed text-[#78766D]">
        RePlate Campus is a university sustainability platform built to eliminate avoidable
        end-of-day food waste across campus cafeterias, student union stalls, and faculty cafes.
      </p>

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <div className="rounded-lg border border-[#E6E1D8] bg-white p-6">
          <h2 className="text-lg font-semibold text-[#292D25]">Alignment with UN SDG 12</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#78766D]">
            Target 12.3 calls for halving per-capita global food waste at retail and consumer levels.
            By giving campus food vendors a fast digital channel to discount unsold trays before
            closing, RePlate turns end-of-day surplus into affordable student meals.
          </p>
        </div>
        <div className="rounded-lg border border-[#E6E1D8] bg-[#E8DCC8]/40 p-6">
          <h2 className="text-lg font-semibold text-[#292D25]">Transparent Impact Estimates</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#78766D]">
            Our platform currently tracks{' '}
            <strong className="font-semibold text-[#292D25] tabular-nums">
              {marketplace.impact.totalMealsRescued}
            </strong>{' '}
            meals rescued across{' '}
            <strong className="font-semibold text-[#292D25] tabular-nums">
              {marketplace.impact.completedPickupsCount}
            </strong>{' '}
            verified pickups, representing an estimated{' '}
            <strong className="font-semibold text-[#667653] tabular-nums">
              {marketplace.impact.estimatedFoodSavedKg.toFixed(2)} kg
            </strong>{' '}
            of food kept out of landfill.
          </p>
        </div>
      </div>

      <div className="mt-8">
        <button
          type="button"
          onClick={() => onNavigate('/browse')}
          className="rounded-lg bg-[#667653] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#556344] transition-colors"
        >
          Explore Available Meals
        </button>
      </div>
    </div>
  );
}

export function HowItWorksPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold tracking-tight text-[#292D25]">How RePlate Campus Works</h1>
      <p className="mt-3 max-w-2xl text-base text-[#78766D]">
        A single workflow connecting students, cafeteria vendors, and campus administrators.
      </p>

      <div className="mt-10 grid gap-6 md:grid-cols-3">
        <div className="rounded-lg border border-[#E6E1D8] bg-white p-6">
          <p className="font-mono text-xs font-semibold text-[#795548]">FOR STUDENTS</p>
          <h2 className="mt-2 text-lg font-semibold text-[#292D25]">1. Browse & Reserve</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#78766D]">
            Search active discounted meals by cafeteria or category, add items to your cart, and
            place a Pay-at-Pickup order to receive a 6-character pickup code and QR pass.
          </p>
        </div>
        <div className="rounded-lg border border-[#E6E1D8] bg-white p-6">
          <p className="font-mono text-xs font-semibold text-[#795548]">FOR VENDORS</p>
          <h2 className="mt-2 text-lg font-semibold text-[#292D25]">2. List & Verify</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#78766D]">
            Publish surplus portions with discounted RM pricing and pickup windows, confirm incoming
            orders, and verify student pickup codes at the counter.
          </p>
        </div>
        <div className="rounded-lg border border-[#E6E1D8] bg-white p-6">
          <p className="font-mono text-xs font-semibold text-[#795548]">FOR CAMPUS ADMINS</p>
          <h2 className="mt-2 text-lg font-semibold text-[#292D25]">3. Govern & Measure</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#78766D]">
            Approve cafeteria vendors, manage food categories, oversee order activity, and monitor
            verified meal rescue statistics across campus.
          </p>
        </div>
      </div>

      <div className="mt-10 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/register/student')}
          className="rounded-lg bg-[#667653] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#556344] transition-colors"
        >
          Student Registration
        </button>
        <button
          type="button"
          onClick={() => onNavigate('/register/vendor')}
          className="rounded-lg border border-[#795548] bg-white px-5 py-2.5 text-sm font-semibold text-[#795548] hover:bg-[#E8DCC8]/40 transition-colors"
        >
          Vendor Registration
        </button>
      </div>
    </div>
  );
}

type BrowseSourceTab = 'all' | 'vendor' | 'student_sale' | 'student_donation';

export function BrowseFoodPage({
  marketplace,
  loading,
  currentUserId,
  onNavigate,
  onAddToCart,
}: PublicPageProps) {
  const [sourceTab, setSourceTab] = useState<BrowseSourceTab>('all');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedVendor, setSelectedVendor] = useState('all');
  const [selectedCampus, setSelectedCampus] = useState('all');
  const [selectedLocationFilter, setSelectedLocationFilter] = useState('all');
  const [minPrice, setMinPrice] = useState<string>('all');
  const [maxPrice, setMaxPrice] = useState<string>('all');
  const [sortBy, setSortBy] = useState<
    'recommended' | 'lowest_price' | 'highest_price' | 'highest_discount'
  >('recommended');
  const [onlyAvailable, setOnlyAvailable] = useState(true);

  const availableLocations = useMemo(
    () =>
      getLocationsForCampus(
        marketplace.campusLocations ?? UTHM_CAMPUS_LOCATIONS,
        selectedCampus === 'all' ? null : selectedCampus,
      ),
    [marketplace.campusLocations, selectedCampus],
  );

  const groupedLocationFilters = useMemo(
    () => groupLocationsByZone(availableLocations),
    [availableLocations],
  );

  const sourceCounts = useMemo(() => {
    const pool = onlyAvailable
      ? marketplace.listings.filter((l) => l.effective_status === 'published' && l.quantity_available > 0)
      : marketplace.listings;
    return {
      all: pool.length,
      vendor: pool.filter((l) => l.listing_source === 'vendor').length,
      student_sale: pool.filter((l) => l.listing_source === 'student_sale').length,
      student_donation: pool.filter((l) => l.listing_source === 'student_donation').length,
    };
  }, [marketplace.listings, onlyAvailable]);

  const filtered = useMemo(() => {
    let items = [...marketplace.listings];

    if (onlyAvailable) {
      items = items.filter((l) => l.effective_status === 'published' && l.quantity_available > 0);
    }
    if (sourceTab !== 'all') {
      items = items.filter((l) => l.listing_source === sourceTab);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      items = items.filter(
        (l) =>
          l.food_name.toLowerCase().includes(q) ||
          l.vendor_name.toLowerCase().includes(q) ||
          l.vendor_location.toLowerCase().includes(q) ||
          (l.campus_name ?? '').toLowerCase().includes(q) ||
          (l.location_zone ?? '').toLowerCase().includes(q) ||
          l.description.toLowerCase().includes(q),
      );
    }
    if (selectedCategory !== 'all') {
      items = items.filter((l) => l.category_id === selectedCategory);
    }
    if (selectedCampus !== 'all') {
      items = items.filter((l) => l.campus_id === selectedCampus);
    }
    if (selectedLocationFilter !== 'all') {
      if (selectedLocationFilter.startsWith('zone:')) {
        const targetZone = selectedLocationFilter.slice(5);
        items = items.filter((l) => (l.location_zone ?? '') === targetZone);
      } else if (selectedLocationFilter === 'custom_room') {
        const officialNames = new Set(
          (marketplace.campusLocations ?? UTHM_CAMPUS_LOCATIONS).map((loc) =>
            loc.name.toLowerCase(),
          ),
        );
        items = items.filter(
          (l) => !officialNames.has(l.vendor_location.trim().toLowerCase()),
        );
      } else {
        const targetName = selectedLocationFilter.toLowerCase();
        items = items.filter(
          (l) => l.vendor_location.trim().toLowerCase() === targetName,
        );
      }
    }
    if (selectedVendor !== 'all') {
      items = items.filter((l) => l.vendor_id === selectedVendor);
    }
    if (minPrice !== 'all') {
      const floor = Number(minPrice);
      items = items.filter((l) => l.discounted_price >= floor);
    }
    if (maxPrice !== 'all') {
      const cap = Number(maxPrice);
      items = items.filter((l) => l.discounted_price <= cap);
    }

    if (sortBy === 'lowest_price') {
      items.sort((a, b) => a.discounted_price - b.discounted_price);
    } else if (sortBy === 'highest_price') {
      items.sort((a, b) => b.discounted_price - a.discounted_price);
    } else if (sortBy === 'highest_discount') {
      items.sort((a, b) => b.discount_percentage - a.discount_percentage);
    }

    return items;
  }, [
    marketplace.listings,
    marketplace.campusLocations,
    onlyAvailable,
    sourceTab,
    search,
    selectedCategory,
    selectedCampus,
    selectedLocationFilter,
    selectedVendor,
    minPrice,
    maxPrice,
    sortBy,
  ]);

  const resetFilters = () => {
    setSourceTab('all');
    setSearch('');
    setSelectedCategory('all');
    setSelectedCampus('all');
    setSelectedLocationFilter('all');
    setSelectedVendor('all');
    setMinPrice('all');
    setMaxPrice('all');
    setSortBy('recommended');
    setOnlyAvailable(false);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E6E1D8] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#292D25] sm:text-3xl">
            Browse Surplus Campus Food
          </h1>
          <p className="mt-1 text-sm text-[#78766D]">
            Showing {filtered.length} meal listing{filtered.length === 1 ? '' : 's'} across campus cafeterias and student shares.
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[#292D25]">
          <input
            type="checkbox"
            checked={onlyAvailable}
            onChange={(e) => setOnlyAvailable(e.target.checked)}
            className="h-4 w-4 rounded border-[#E6E1D8] accent-[#667653]"
          />
          Show only available food
        </label>
      </div>

      {/* Source Filter Tabs */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter food source"
          className="flex flex-wrap gap-1 rounded-lg bg-[#E8DCC8]/65 p-1 w-fit"
        >
          {(
            [
              ['all', `All (${sourceCounts.all})`],
              ['vendor', `Cafeteria Vendors (${sourceCounts.vendor})`],
              ['student_sale', `Student Sell (${sourceCounts.student_sale})`],
              ['student_donation', `Free Donations (${sourceCounts.student_donation})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={sourceTab === key}
              onClick={() => {
                setSourceTab(key);
                if (key === 'student_sale' || key === 'student_donation') {
                  setSelectedVendor('all');
                }
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                sourceTab === key
                  ? 'bg-white text-[#292D25] shadow-xs'
                  : 'text-[#78766D] hover:text-[#292D25]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {sourceTab === 'student_donation' && (
          <p className="text-xs font-medium text-[#667653]">
            Free campus donations are capped at 2 portions per student.
          </p>
        )}
      </div>

      {/* Filter Bar */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-12 rounded-lg border border-[#E6E1D8] bg-white p-4 shadow-[0_1px_2px_rgba(41,45,37,0.03)]">
        <div className="relative sm:col-span-2 lg:col-span-4">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78766D]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search food, KKTU, Restu, room..."
            aria-label="Search food by name"
            className="w-full rounded-lg border border-[#E6E1D8] bg-[#F9F6EF]/50 py-2 pl-9 pr-3 text-sm text-[#292D25] placeholder:text-[#78766D] focus:border-[#667653] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="lg:col-span-4">
          <select
            aria-label="Filter by campus"
            value={selectedCampus}
            onChange={(e) => {
              setSelectedCampus(e.target.value);
              setSelectedLocationFilter('all');
            }}
            className="w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm text-[#292D25] focus:border-[#667653] focus:outline-none"
          >
            <option value="all">All UTHM Campuses</option>
            {marketplace.campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.campus_name}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-4">
          <select
            aria-label="Filter by cafeteria or zone"
            value={selectedLocationFilter}
            onChange={(e) => setSelectedLocationFilter(e.target.value)}
            className="w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm text-[#292D25] focus:border-[#667653] focus:outline-none"
          >
            <option value="all">All Cafeterias &amp; Rooms</option>
            <option value="custom_room">Custom / Room Pickups</option>
            {groupedLocationFilters.map((group) => (
              <optgroup key={group.zone} label={group.zone}>
                <option value={`zone:${group.zone}`}>All {group.zone}</option>
                {group.items.map((loc) => (
                  <option key={loc.id} value={loc.name}>
                    {loc.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        <div className="lg:col-span-3">
          <select
            aria-label="Filter by food category"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm text-[#292D25] focus:border-[#667653] focus:outline-none"
          >
            <option value="all">All Categories</option>
            {marketplace.categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.category_name}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-3">
          <select
            aria-label="Filter by vendor"
            value={selectedVendor}
            disabled={sourceTab === 'student_sale' || sourceTab === 'student_donation'}
            onChange={(e) => setSelectedVendor(e.target.value)}
            className="w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm text-[#292D25] disabled:bg-[#F9F6EF] disabled:text-[#78766D] focus:border-[#667653] focus:outline-none"
          >
            <option value="all">All Vendors</option>
            {marketplace.vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.business_name}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <select
            aria-label="Filter by min price"
            value={minPrice}
            onChange={(e) => setMinPrice(e.target.value)}
            className="w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm text-[#292D25] focus:border-[#667653] focus:outline-none"
          >
            <option value="all">Min RM</option>
            <option value="0">RM0.00+</option>
            <option value="3">RM3.00+</option>
            <option value="5">RM5.00+</option>
            <option value="8">RM8.00+</option>
          </select>
        </div>

        <div className="lg:col-span-2">
          <select
            aria-label="Filter by max price"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            className="w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm text-[#292D25] focus:border-[#667653] focus:outline-none"
          >
            <option value="all">Max RM</option>
            <option value="0">Free Only</option>
            <option value="4">≤ RM4.00</option>
            <option value="6">≤ RM6.00</option>
            <option value="10">≤ RM10.00</option>
          </select>
        </div>

        <div className="sm:col-span-2 lg:col-span-2">
          <select
            aria-label="Sort food listings"
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as 'recommended' | 'lowest_price' | 'highest_price' | 'highest_discount',
              )
            }
            className="w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm text-[#292D25] focus:border-[#667653] focus:outline-none"
          >
            <option value="recommended">Featured</option>
            <option value="lowest_price">Lowest RM</option>
            <option value="highest_price">Highest RM</option>
            <option value="highest_discount">Best % Off</option>
          </select>
        </div>
      </div>

      {/* Results Grid */}
      <div className="mt-6">
        {loading ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div
                key={n}
                className="h-80 animate-pulse rounded-lg border border-[#E6E1D8] bg-white"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No food matches your current filters"
            description="Try clearing your search term, switching source tabs, or including sold-out items."
            actionLabel="Reset Filters"
            onAction={resetFilters}
          />
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((listing) => (
              <FoodCard
                key={listing.id}
                listing={listing}
                currentUserId={currentUserId}
                onViewDetails={(id) => onNavigate(`/food/${id}`)}
                onAddToCart={(item) => onAddToCart(item, 1)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function FoodDetailPage({
  listingId,
  currentUserId,
  onNavigate,
  onAddToCart,
}: {
  listingId: string;
  currentUserId?: string | null;
  onNavigate: (path: string) => void;
  onAddToCart: (listing: EnrichedFoodListing, quantity: number) => void;
}) {
  const [listing, setListing] = useState<EnrichedFoodListing | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [qty, setQty] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setImgFailed(false);
    replateService
      .fetchListingDetail(listingId)
      .then((res) => {
        if (!active) return;
        setListing(res.listing);
        setReviews(res.reviews);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load food listing.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [listingId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12">
        <div className="h-96 animate-pulse rounded-lg border border-[#E6E1D8] bg-white" />
      </div>
    );
  }

  if (error || !listing) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <EmptyState
          title="Food listing unavailable"
          description={error || 'This listing may have been removed or expired.'}
          actionLabel="Back to Browse"
          onAction={() => onNavigate('/browse')}
        />
      </div>
    );
  }

  const isAvailable = listing.effective_status === 'published' && listing.quantity_available > 0;
  const isDonation = listing.listing_source === 'student_donation' || listing.discounted_price === 0;
  const isStudentShare = listing.listing_source !== 'vendor';
  const isOwnListing = Boolean(currentUserId && listing.seller_id && listing.seller_id === currentUserId);
  const maxAllowed = Math.max(
    1,
    Math.min(listing.quantity_available, listing.max_portions_per_student ?? listing.quantity_available),
  );

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={() => onNavigate('/browse')}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#78766D] hover:text-[#667653]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Available Food
      </button>

      <div className="mt-6 grid gap-8 lg:grid-cols-12">
        {/* Left Image */}
        <div className="lg:col-span-6">
          <div className="overflow-hidden rounded-lg border border-[#E6E1D8] bg-[#E8DCC8]/40 aspect-[4/3]">
            {!imgFailed && listing.image_url ? (
              <img
                src={listing.image_url}
                alt={listing.food_name}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[#667653]">
                <Utensils className="h-10 w-10 opacity-60" />
              </div>
            )}
          </div>
        </div>

        {/* Right Contiguous Purchase Module */}
        <div className="lg:col-span-6">
          <div className="rounded-lg border border-[#E6E1D8] bg-white p-6 shadow-[0_1px_2px_rgba(41,45,37,0.04)]">
            <p className="text-xs font-medium">
              <span className="font-semibold text-[#795548]">{listing.category_name}</span>
              <span className="text-[#78766D]"> · {listing.vendor_name}</span>
            </p>
            <h1 className="mt-1.5 text-2xl font-bold text-[#292D25]">{listing.food_name}</h1>
            <p className="mt-3 text-sm leading-relaxed text-[#78766D]">{listing.description}</p>
            {listing.dietary_notes && (
              <p className="mt-2 rounded-md border border-[#E6E1D8] bg-[#F9F6EF] px-3 py-2 text-xs text-[#292D25]">
                <span className="font-semibold text-[#795548]">Freshness &amp; Dietary Note:</span>{' '}
                {listing.dietary_notes}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-baseline gap-3 tabular-nums">
              <span className="text-3xl font-bold text-[#667653]">
                {isDonation ? 'Free (RM0.00)' : formatRM(listing.discounted_price)}
              </span>
              {listing.original_price > listing.discounted_price && (
                <span className="text-base text-[#78766D] line-through">
                  {formatRM(listing.original_price)}
                </span>
              )}
              {isDonation ? (
                <span className="rounded bg-[#E8DCC8] px-2 py-0.5 text-xs font-bold text-[#667653]">
                  Free Donation · Max 2 portions per student
                </span>
              ) : (
                listing.discount_percentage > 0 && (
                  <span className="rounded bg-[#E8DCC8] px-2 py-0.5 text-xs font-bold text-[#795548]">
                    Save {listing.discount_percentage}%
                  </span>
                )
              )}
            </div>

            <dl className="mt-5 space-y-2.5 border-y border-[#E6E1D8] py-4 text-sm">
              <div className="flex items-start justify-between gap-4">
                <dt className="flex items-center gap-2 text-[#78766D] shrink-0">
                  <MapPin className="h-4 w-4 text-[#795548]" /> Pickup Location
                </dt>
                <dd className="font-medium text-[#292D25] text-right">
                  <span>{listing.vendor_location}</span>
                  {(listing.location_zone || listing.campus_name) && (
                    <span className="block text-xs font-normal text-[#78766D]">
                      {[listing.location_zone, listing.campus_name].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-[#78766D]">
                  <Clock className="h-4 w-4" /> Pickup Window
                </dt>
                <dd className="font-medium text-[#292D25] tabular-nums">
                  {formatPickupWindow(listing.pickup_start_at, listing.pickup_end_at)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#78766D]">Status & Stock</dt>
                <dd className="font-semibold text-[#667653] tabular-nums">
                  {getListingStatusLabel(listing.effective_status)} ({listing.quantity_available} left)
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#78766D]">Handover Mode</dt>
                <dd className="font-medium text-[#292D25]">
                  {isDonation
                    ? 'Free Campus Donation (Pickup Code)'
                    : isStudentShare
                      ? 'Student Sale · Pay at Pickup'
                      : 'Pay at Pickup'}
                </dd>
              </div>
            </dl>

            <div className="mt-5 flex items-center gap-3">
              <div className="flex items-center rounded-lg border border-[#E6E1D8] bg-white">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={!isAvailable || isOwnListing || qty <= 1}
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="px-3 py-2 text-sm font-semibold text-[#292D25] disabled:opacity-40"
                >
                  -
                </button>
                <span className="w-10 text-center text-sm font-semibold text-[#292D25] tabular-nums">{qty}</span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={!isAvailable || isOwnListing || qty >= maxAllowed}
                  onClick={() => setQty((q) => Math.min(maxAllowed, q + 1))}
                  className="px-3 py-2 text-sm font-semibold text-[#292D25] disabled:opacity-40"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                disabled={!isAvailable || isOwnListing}
                onClick={() => onAddToCart(listing, qty)}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#667653] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#556344] disabled:cursor-not-allowed disabled:bg-[#E6E1D8] disabled:text-[#78766D] transition-colors"
              >
                <ShoppingBag className="h-4 w-4" />
                {isOwnListing
                  ? 'Your Own Listing'
                  : !isAvailable
                    ? getListingStatusLabel(listing.effective_status)
                    : isDonation
                      ? `Claim Free (${qty} portion${qty > 1 ? 's' : ''})`
                      : `Add to Cart · ${formatRM(listing.discounted_price * qty)}`}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Vendor Reviews or Student Sharing Info */}
      <section className="mt-10 border-t border-[#E6E1D8] pt-8">
        {isStudentShare ? (
          <div className="rounded-lg border border-[#E6E1D8] bg-[#E8DCC8]/40 p-5">
            <h2 className="text-base font-bold text-[#292D25]">
              Campus Peer Food Sharing Guidelines
            </h2>
            <p className="mt-1.5 text-sm text-[#78766D]">
              This meal is shared directly by a fellow campus student ({listing.vendor_name}). Meet at
              the listed campus spot during the pickup window and show your 6-character pickup code
              to confirm handover.
            </p>
          </div>
        ) : (
          <>
            <h2 className="text-lg font-bold text-[#292D25]">
              Student Feedback for {listing.vendor_name}
            </h2>
            {reviews.length === 0 ? (
              <p className="mt-2 text-sm text-[#78766D]">
                No student reviews submitted for this vendor yet.
              </p>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {reviews.map((rev) => (
                  <div key={rev.id} className="rounded-lg border border-[#E6E1D8] bg-white p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[#292D25]">
                        {rev.student_name ?? 'Campus Student'}
                      </p>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#795548] tabular-nums">
                        <Star className="h-3.5 w-3.5 fill-[#795548] text-[#795548]" />
                        {rev.rating}/5
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-[#78766D]">{rev.comment}</p>
                    <p className="mt-2 text-xs text-[#78766D]/80">{formatDateTime(rev.created_at)}</p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
