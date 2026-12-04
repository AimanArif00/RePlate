import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Gift,
  Leaf,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  Trash2,
  User,
  Utensils,
} from 'lucide-react';
import { RoleShell, type RoleNavItem } from '../components/layout/RoleShell';
import { FoodCard } from '../components/food/FoodCard';
import { OrderStatusBadge } from '../components/orders/OrderStatusBadge';
import { QrCodeDisplay } from '../components/orders/QrCodeDisplay';
import { StudentSharingView } from '../components/student/StudentSharingView';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import {
  calculateCartTotals,
  canTransitionOrderStatus,
  formatDateTime,
  formatPickupWindow,
  formatRM,
  validatePhoneNumber,
  validateStrongPassword,
} from '../lib/replateRules';
import { replateService, type MarketplacePayload } from '../services/replateService';
import type {
  CartItem,
  EnrichedFoodListing,
  EnrichedOrder,
  ImpactSummary,
  Profile,
} from '../types/replate';

interface StudentPagesProps {
  currentPath: string;
  user: Profile;
  marketplace: MarketplacePayload;
  cart: CartItem[];
  onNavigate: (path: string) => void;
  onLogout: () => void;
  onAddToCart: (listing: EnrichedFoodListing, qty?: number) => void;
  onUpdateCartQty: (listingId: string, qty: number) => void;
  onRemoveCartItem: (listingId: string) => void;
  onClearCart: () => void;
  onRefreshMarketplace: () => Promise<void>;
  onUserUpdated: (user: Profile) => void;
  notify: (type: 'success' | 'error', message: string) => void;
}

export function StudentPages({
  currentPath,
  user,
  marketplace,
  cart,
  onNavigate,
  onLogout,
  onAddToCart,
  onUpdateCartQty,
  onRemoveCartItem,
  onClearCart,
  onRefreshMarketplace,
  onUserUpdated,
  notify,
}: StudentPagesProps) {
  const [orders, setOrders] = useState<EnrichedOrder[]>([]);
  const [impact, setImpact] = useState<ImpactSummary | null>(null);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [confirmedOrders, setConfirmedOrders] = useState<EnrichedOrder[]>([]);
  const [cancelTarget, setCancelTarget] = useState<EnrichedOrder | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reviewOrderId, setReviewOrderId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Profile form state
  const [fullName, setFullName] = useState(user.full_name);
  const [studentId, setStudentId] = useState(user.student_id ?? '');
  const [phone, setPhone] = useState(user.phone_number);
  const [campusId, setCampusId] = useState(user.campus_id ?? marketplace.campuses[0]?.id ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const loadStudentOrders = async () => {
    setLoadingOrders(true);
    try {
      const data = await replateService.fetchStudentOrders();
      setOrders(data.orders);
      setImpact(data.impact);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load your orders.');
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    loadStudentOrders();
  }, []);

  useEffect(() => {
    if (currentPath === '/student/cart' || currentPath === '/student/checkout') {
      onRefreshMarketplace();
    }
  }, [currentPath, onRefreshMarketplace]);

  useEffect(() => {
    setFullName(user.full_name);
    setStudentId(user.student_id ?? '');
    setPhone(user.phone_number);
    setCampusId(user.campus_id ?? marketplace.campuses[0]?.id ?? '');
  }, [user, marketplace.campuses]);

  const listingsMap = useMemo(() => {
    const map: Record<string, EnrichedFoodListing> = {};
    for (const l of marketplace.listings) {
      map[l.id] = l;
    }
    return map;
  }, [marketplace.listings]);

  const cartTotals = useMemo(
    () => calculateCartTotals(cart, listingsMap),
    [cart, listingsMap],
  );

  const distinctCartVendors = useMemo(() => {
    const names = new Set<string>();
    for (const item of cart) {
      const listing = listingsMap[item.listingId];
      if (listing) names.add(listing.vendor_name);
    }
    return Array.from(names);
  }, [cart, listingsMap]);

  const activeOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.order_status === 'pending' ||
          o.order_status === 'confirmed' ||
          o.order_status === 'ready_for_pickup',
      ),
    [orders],
  );

  const availableListings = useMemo(
    () =>
      marketplace.listings.filter(
        (l) => l.effective_status === 'published' && l.quantity_available > 0,
      ),
    [marketplace.listings],
  );

  const navItems: RoleNavItem[] = [
    { label: 'Dashboard', path: '/student', icon: <Utensils className="h-4 w-4" /> },
    { label: 'Share / Sell Food', path: '/student/share', icon: <Gift className="h-4 w-4" /> },
    {
      label: 'Shopping Cart',
      path: '/student/cart',
      icon: <ShoppingBag className="h-4 w-4" />,
      badge: cartTotals.totalQuantity,
    },
    {
      label: 'My Orders',
      path: '/student/orders',
      icon: <ClipboardList className="h-4 w-4" />,
      badge: activeOrders.length,
    },
    { label: 'My Profile', path: '/student/profile', icon: <User className="h-4 w-4" /> },
  ];

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setPlacingOrder(true);
    try {
      const payload = cart.map((c) => ({
        food_listing_id: c.listingId,
        quantity: c.quantity,
      }));
      const res = await replateService.placeOrder(payload);
      setConfirmedOrders(res.orders);
      onClearCart();
      await Promise.all([loadStudentOrders(), onRefreshMarketplace()]);
      notify('success', 'Order placed! Show your pickup code at the cafeteria counter.');
      onNavigate('/student/confirmation');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await replateService.cancelOrder(cancelTarget.id);
      setCancelTarget(null);
      await Promise.all([loadStudentOrders(), onRefreshMarketplace()]);
      notify('success', 'Order cancelled and stock restored.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to cancel order.');
    } finally {
      setCancelling(false);
    }
  };

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewOrderId) return;
    setSubmittingReview(true);
    try {
      await replateService.submitReview(reviewOrderId, reviewRating, reviewComment);
      setReviewOrderId(null);
      setReviewComment('');
      setReviewRating(5);
      await loadStudentOrders();
      notify('success', 'Thank you for rating this campus vendor.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      notify('error', 'Full name must be at least 2 characters.');
      return;
    }
    if (studentId.trim().length < 3) {
      notify('error', 'Please enter a valid student ID.');
      return;
    }
    const phoneErr = validatePhoneNumber(phone);
    if (phoneErr) {
      notify('error', phoneErr);
      return;
    }
    setSavingProfile(true);
    try {
      const res = await replateService.updateProfile({
        full_name: fullName.trim(),
        student_id: studentId.trim(),
        phone_number: phone.trim(),
        campus_id: campusId,
      });
      onUserUpdated(res.user);
      notify('success', 'Student profile updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: FormEvent) => {
    e.preventDefault();
    const passErr = validateStrongPassword(newPassword);
    if (passErr) {
      notify('error', passErr);
      return;
    }
    setSavingPassword(true);
    try {
      await replateService.updatePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      notify('success', 'Password changed successfully.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const orderDetailMatch = /^\/student\/orders\/([^/]+)$/.exec(currentPath);
  const selectedOrder = orderDetailMatch
    ? orders.find((o) => o.id === orderDetailMatch[1]) ?? null
    : null;

  const isSharingRoute = currentPath === '/student/share' || currentPath.startsWith('/student/share/');

  const breadcrumb =
    isSharingRoute
      ? 'Student / Share & Sell Food'
      : currentPath === '/student/cart'
        ? 'Student / Shopping Cart'
        : currentPath === '/student/checkout'
          ? 'Student / Checkout'
          : currentPath === '/student/confirmation'
            ? 'Student / Order Confirmation'
            : currentPath === '/student/orders'
              ? 'Student / My Orders'
              : orderDetailMatch
                ? `Student / Order ${selectedOrder?.order_number ?? 'Details'}`
                : currentPath === '/student/profile'
                  ? 'Student / My Profile'
                  : 'Student / Dashboard';

  return (
    <RoleShell
      roleLabel="Student Portal"
      breadcrumb={breadcrumb}
      user={user}
      currentPath={currentPath}
      navItems={navItems}
      cartCount={cartTotals.totalQuantity}
      onNavigate={onNavigate}
      onLogout={onLogout}
    >
      {/* 1. STUDENT DASHBOARD */}
      {currentPath === '/student' && (
        <div className="space-y-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h1 className="text-2xl font-bold text-[#292D25]">
                Welcome back, {user.full_name}
              </h1>
              <p className="mt-1 text-sm text-[#78766D]">
                Student ID: <span className="font-mono font-medium text-[#292D25]">{user.student_id || '—'}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 self-start">
              <button
                type="button"
                onClick={() => onNavigate('/student/share')}
                className="rounded-lg border border-[#795548] bg-white px-4 py-2.5 text-sm font-semibold text-[#795548] hover:bg-[#E8DCC8]/40 transition-colors whitespace-nowrap"
              >
                Share / Sell Food
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/browse')}
                className="rounded-lg bg-[#667653] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#556344] transition-colors whitespace-nowrap"
              >
                Browse Surplus Meals
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-5">
              <p className="text-xs font-medium text-[#78766D]">Active Orders</p>
              <p className="mt-1.5 text-2xl font-bold text-[#795548] tabular-nums">
                {activeOrders.length}
              </p>
              <span className="mt-2 inline-block h-1 w-8 rounded-full bg-[#E8DCC8]" />
            </div>
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-5">
              <p className="text-xs font-medium text-[#78766D]">Meals Rescued (Picked Up)</p>
              <p className="mt-1.5 text-2xl font-bold text-[#667653] tabular-nums">
                {impact?.totalMealsRescued ?? 0}
              </p>
              <span className="mt-2 inline-block h-1 w-8 rounded-full bg-[#A7B39A]" />
            </div>
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-5">
              <p className="text-xs font-medium text-[#78766D]">Est. Food Saved</p>
              <p className="mt-1.5 text-2xl font-bold text-[#292D25] tabular-nums">
                {(impact?.estimatedFoodSavedKg ?? 0).toFixed(2)} kg
              </p>
              <span className="mt-2 inline-block h-1 w-8 rounded-full bg-[#A7B39A]" />
            </div>
            <div className="rounded-lg border border-[#E6E1D8] bg-white p-5">
              <p className="text-xs font-medium text-[#78766D]">Est. CO₂e Avoided</p>
              <p className="mt-1.5 text-2xl font-bold text-[#292D25] tabular-nums">
                {(impact?.estimatedCo2AvoidedKg ?? 0).toFixed(2)} kg
              </p>
              <span className="mt-2 inline-block h-1 w-8 rounded-full bg-[#A7B39A]" />
            </div>
          </div>

          <div className="flex items-center gap-2.5 rounded-lg border border-[#E6E1D8] bg-[#E8DCC8]/45 px-4 py-3 text-xs text-[#292D25]">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#A7B39A]/35 text-[#667653]">
              <Leaf className="h-3.5 w-3.5" />
            </span>
            <p className="text-[#78766D]">
              Environmental impact figures are estimates based on completed pickups (assumed{' '}
              <span className="font-medium text-[#292D25]">
                {impact?.assumedKgPerMeal.toFixed(2) ?? '0.45'} kg
              </span>{' '}
              food and{' '}
              <span className="font-medium text-[#292D25]">
                {impact?.assumedCo2PerKg.toFixed(2) ?? '2.50'} kg
              </span>{' '}
              CO₂e/kg).
            </p>
          </div>

          {/* Active Orders Section */}
          <section>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#292D25]">Active Pickup Passes</h2>
              <button
                type="button"
                onClick={() => onNavigate('/student/orders')}
                className="text-sm font-semibold text-[#667653] hover:text-[#556344] hover:underline"
              >
                View all orders
              </button>
            </div>
            {loadingOrders ? (
              <div className="mt-4 h-32 animate-pulse rounded-lg border border-[#E6E1D8] bg-white" />
            ) : activeOrders.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No active pickup orders"
                  description="Add discounted campus meals to your cart and place a Pay-at-Pickup order."
                  actionLabel="Explore Available Food"
                  onAction={() => onNavigate('/browse')}
                />
              </div>
            ) : (
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {activeOrders.map((order) => (
                  <div
                    key={order.id}
                    className="flex items-center justify-between gap-4 rounded-lg border border-[#E6E1D8] bg-white p-5"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-[#78766D]">{order.order_number}</p>
                      <h3 className="mt-1 truncate text-base font-semibold text-[#292D25]">
                        {order.vendor_name}
                      </h3>
                      <p className="mt-1 text-xs text-[#78766D]">{order.vendor_location}</p>
                      <div className="mt-2.5 flex items-center gap-3">
                        <OrderStatusBadge status={order.order_status} />
                        <span className="text-sm font-bold text-[#667653] tabular-nums">
                          {formatRM(order.total_amount)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/student/orders/${order.id}`)}
                        className="mt-3 text-xs font-semibold text-[#667653] hover:underline"
                      >
                        Open Pickup QR & Details
                      </button>
                    </div>
                    {order.pickup_code && (
                      <div className="shrink-0 rounded-lg border border-[#E6E1D8] bg-[#E8DCC8]/60 px-3.5 py-2.5 text-center">
                        <p className="text-[11px] font-medium text-[#795548]">Code</p>
                        <p className="font-mono text-lg font-bold tracking-wider text-[#292D25]">
                          {order.pickup_code}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Available Meals Quick Grid */}
          <section>
            <h2 className="text-lg font-bold text-[#292D25]">Available Right Now</h2>
            <div className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {availableListings.slice(0, 3).map((listing) => (
                <FoodCard
                  key={listing.id}
                  listing={listing}
                  currentUserId={user.id}
                  onViewDetails={(id) => onNavigate(`/food/${id}`)}
                  onAddToCart={(item) => onAddToCart(item, 1)}
                />
              ))}
            </div>
          </section>
        </div>
      )}

      {/* 1B. STUDENT FOOD SHARING (SELL OR DONATE) */}
      {isSharingRoute && (
        <StudentSharingView
          user={user}
          onRefreshMarketplace={onRefreshMarketplace}
          notify={notify}
        />
      )}

      {/* 2. SHOPPING CART & CHECKOUT */}
      {(currentPath === '/student/cart' || currentPath === '/student/checkout') && (
        <div className="mx-auto max-w-4xl space-y-6">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold text-[#292D25]">
              {currentPath === '/student/checkout' ? 'Checkout — Pay at Pickup' : 'Shopping Cart'}
            </h1>
            <button
              type="button"
              onClick={() => onNavigate('/browse')}
              className="text-sm font-semibold text-[#667653] hover:underline"
            >
              Continue browsing
            </button>
          </div>

          {cart.length === 0 ? (
            <EmptyState
              title="Your cart is empty"
              description="Browse discounted meals from campus cafeterias and add items to your cart."
              actionLabel="Browse Food"
              onAction={() => onNavigate('/browse')}
              icon={<ShoppingBag className="h-5 w-5" />}
            />
          ) : (
            <div className="space-y-4">
              {distinctCartVendors.length > 1 && (
                <div className="rounded-lg border border-[#795548]/30 bg-[#E8DCC8]/55 px-4 py-3 text-xs text-[#292D25]">
                  <strong className="font-semibold text-[#795548]">Separate Pickup Orders Notice:</strong>{' '}
                  Items from {distinctCartVendors.length} providers ({distinctCartVendors.join(', ')}) will create separate pickup orders, each with its own verification code.
                </div>
              )}
              <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-7">
                {cart.map((item) => {
                  const listing = listingsMap[item.listingId];
                  if (!listing) return null;
                  const isDonation = listing.listing_source === 'student_donation' || listing.discounted_price === 0;
                  const maxAllowed = Math.min(
                    listing.quantity_available,
                    listing.max_portions_per_student ?? listing.quantity_available,
                  );
                  return (
                    <div
                      key={item.listingId}
                      className="flex items-center justify-between gap-4 rounded-lg border border-[#E6E1D8] bg-white p-4"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={listing.image_url}
                          alt={listing.food_name}
                          referrerPolicy="no-referrer"
                          className="h-16 w-16 shrink-0 rounded-lg object-cover bg-[#E8DCC8]/40"
                        />
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-[#292D25]">
                            {listing.food_name}
                          </h3>
                          <p className="truncate text-xs text-[#78766D]">
                            {listing.vendor_name} · {listing.quantity_available} in stock
                            {isDonation ? ' · Max 2 per student' : ''}
                          </p>
                          <p className="mt-1 text-sm font-bold text-[#667653] tabular-nums">
                            {isDonation ? 'Free (RM0.00)' : `${formatRM(listing.discounted_price)} each`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="flex items-center rounded-lg border border-[#E6E1D8]">
                          <button
                            type="button"
                            aria-label={`Decrease quantity for ${listing.food_name}`}
                            onClick={() =>
                              item.quantity <= 1
                                ? onRemoveCartItem(item.listingId)
                                : onUpdateCartQty(item.listingId, item.quantity - 1)
                            }
                            className="p-1.5 text-[#292D25] hover:bg-[#F9F6EF]"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-8 text-center text-sm font-semibold text-[#292D25] tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase quantity for ${listing.food_name}`}
                            disabled={item.quantity >= maxAllowed}
                            onClick={() => onUpdateCartQty(item.listingId, item.quantity + 1)}
                            className="p-1.5 text-[#292D25] hover:bg-[#F9F6EF] disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${listing.food_name}`}
                          onClick={() => onRemoveCartItem(item.listingId)}
                          className="rounded p-1.5 text-[#78766D] hover:bg-red-50 hover:text-[#991B1B]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="lg:col-span-5">
                <div className="rounded-lg border border-[#E6E1D8] bg-white p-5">
                  <h2 className="text-base font-bold text-[#292D25]">Order Summary</h2>
                  <dl className="mt-4 space-y-2 text-sm border-b border-[#E6E1D8] pb-4">
                    <div className="flex justify-between">
                      <dt className="text-[#78766D]">Student Name</dt>
                      <dd className="font-medium text-[#292D25]">{user.full_name}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#78766D]">Student ID</dt>
                      <dd className="font-mono text-xs font-medium text-[#292D25]">
                        {user.student_id || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#78766D]">Payment Method</dt>
                      <dd className="font-medium text-[#292D25]">Pay at Pickup</dd>
                    </div>
                  </dl>

                  <dl className="mt-4 space-y-2 text-sm tabular-nums">
                    <div className="flex justify-between text-[#78766D]">
                      <dt>Original Value</dt>
                      <dd className="line-through">{formatRM(cartTotals.originalTotal)}</dd>
                    </div>
                    <div className="flex justify-between text-[#795548]">
                      <dt>You Save</dt>
                      <dd className="font-semibold">-{formatRM(cartTotals.savings)}</dd>
                    </div>
                    <div className="flex justify-between border-t border-[#E6E1D8] pt-2 text-base font-bold text-[#292D25]">
                      <dt>Total Due at Pickup</dt>
                      <dd className="text-[#667653]">{formatRM(cartTotals.subtotal)}</dd>
                    </div>
                  </dl>

                  {currentPath === '/student/cart' ? (
                    <button
                      type="button"
                      onClick={() => onNavigate('/student/checkout')}
                      className="mt-5 w-full rounded-lg bg-[#667653] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#556344] transition-colors"
                    >
                      Proceed to Checkout
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={placingOrder}
                      onClick={handleCheckout}
                      className="mt-5 w-full rounded-lg bg-[#667653] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#556344] disabled:opacity-50 transition-colors"
                    >
                      {placingOrder ? 'Confirming Order...' : 'Confirm Pay-at-Pickup Order'}
                    </button>
                  )}
                </div>
              </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. ORDER CONFIRMATION */}
      {currentPath === '/student/confirmation' && (
        <div className="mx-auto max-w-3xl space-y-6">
          <div className="rounded-lg border border-[#667653]/30 bg-[#E8DCC8]/50 p-6">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-7 w-7 text-[#667653]" />
              <div>
                <h1 className="text-xl font-bold text-[#292D25]">Order Confirmed</h1>
                <p className="text-sm text-[#78766D]">
                  Present your pickup code or QR code at the cafeteria counter during the pickup
                  window.
                </p>
              </div>
            </div>
          </div>

          {(confirmedOrders.length > 0 ? confirmedOrders : activeOrders.slice(0, 1)).map(
            (order) => (
              <div
                key={order.id}
                className="grid gap-6 rounded-lg border border-[#E6E1D8] bg-white p-6 md:grid-cols-12"
              >
                <div className="space-y-3 md:col-span-7">
                  <p className="font-mono text-xs text-[#78766D]">{order.order_number}</p>
                  <h2 className="text-lg font-bold text-[#292D25]">{order.vendor_name}</h2>
                  <p className="text-sm text-[#78766D]">{order.vendor_location}</p>
                  <p className="text-xs text-[#795548] font-medium">
                    Collect before: {formatDateTime(order.pickup_deadline)}
                  </p>
                  <ul className="space-y-1 border-t border-[#E6E1D8] pt-3 text-sm">
                    {order.items.map((item) => (
                      <li key={item.id} className="flex justify-between tabular-nums text-[#292D25]">
                        <span>
                          {item.quantity} × {item.food_name_snapshot}
                        </span>
                        <span className="font-medium">{formatRM(item.subtotal)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex justify-between border-t border-[#E6E1D8] pt-2 text-base font-bold tabular-nums text-[#292D25]">
                    <span>Total (Pay at Pickup)</span>
                    <span className="text-[#667653]">{formatRM(order.total_amount)}</span>
                  </div>
                </div>
                <div className="md:col-span-5">
                  {order.pickup_code && (
                    <QrCodeDisplay
                      orderNumber={order.order_number}
                      pickupCode={order.pickup_code}
                    />
                  )}
                </div>
              </div>
            ),
          )}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/student/orders')}
              className="rounded-lg bg-[#667653] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#556344]"
            >
              View My Orders
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/browse')}
              className="rounded-lg border border-[#795548]/40 bg-white px-4 py-2.5 text-sm font-semibold text-[#795548] hover:bg-[#E8DCC8]/35"
            >
              Browse More Food
            </button>
          </div>
        </div>
      )}

      {/* 4. MY ORDERS */}
      {currentPath === '/student/orders' && (
        <div className="space-y-6">
          <h1 className="text-2xl font-bold text-[#292D25]">My Orders</h1>

          {loadingOrders ? (
            <div className="h-48 animate-pulse rounded-lg border border-[#E6E1D8] bg-white" />
          ) : orders.length === 0 ? (
            <EmptyState
              title="No orders placed yet"
              description="When you reserve discounted food from campus cafeterias, your orders and pickup codes will appear here."
              actionLabel="Browse Food"
              onAction={() => onNavigate('/browse')}
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#E6E1D8] bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E6E1D8] bg-[#F9F6EF] text-xs font-semibold text-[#78766D]">
                  <tr>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Vendor</th>
                    <th className="px-4 py-3">Items</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Pickup Code</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E1D8]">
                  {orders.map((order) => (
                    <tr key={order.id} className="hover:bg-[#F9F6EF]/60">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-[#292D25] whitespace-nowrap">
                          {order.order_number}
                        </p>
                        <p className="text-xs text-[#78766D]">{formatDateTime(order.created_at)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#292D25]">{order.vendor_name}</p>
                        <p className="text-xs text-[#78766D]">{order.vendor_location}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#292D25]">
                        {order.items.map((i) => `${i.quantity}× ${i.food_name_snapshot}`).join(', ')}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#667653] tabular-nums">
                        {formatRM(order.total_amount)}
                      </td>
                      <td className="px-4 py-3">
                        <OrderStatusBadge status={order.order_status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-sm font-bold text-[#795548]">
                        {order.pickup_code || '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/student/orders/${order.id}`)}
                          className="text-xs font-semibold text-[#667653] hover:underline whitespace-nowrap"
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 5. ORDER DETAILS */}
      {orderDetailMatch && (
        <div className="mx-auto max-w-4xl space-y-6">
          <button
            type="button"
            onClick={() => onNavigate('/student/orders')}
            className="text-sm font-medium text-[#667653] hover:underline"
          >
            ← Back to My Orders
          </button>

          {!selectedOrder ? (
            <EmptyState
              title="Order not found"
              description="We could not find this order in your account."
              actionLabel="Back to My Orders"
              onAction={() => onNavigate('/student/orders')}
            />
          ) : (
            <div className="grid gap-6 md:grid-cols-12">
              <div className="space-y-5 rounded-lg border border-[#E6E1D8] bg-white p-6 md:col-span-7">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-mono text-xs text-[#78766D]">{selectedOrder.order_number}</p>
                    <h1 className="mt-1 text-xl font-bold text-[#292D25]">
                      {selectedOrder.vendor_name}
                    </h1>
                    <p className="text-sm text-[#78766D]">{selectedOrder.vendor_location}</p>
                  </div>
                  <OrderStatusBadge status={selectedOrder.order_status} />
                </div>

                <dl className="grid gap-2 border-y border-[#E6E1D8] py-4 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-[#78766D]">Order Placed</dt>
                    <dd className="tabular-nums text-[#292D25]">{formatDateTime(selectedOrder.created_at)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#78766D]">Pickup Deadline</dt>
                    <dd className="font-medium tabular-nums text-[#292D25]">
                      {formatDateTime(selectedOrder.pickup_deadline)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#78766D]">Handover / Payment</dt>
                    <dd className="text-[#292D25]">
                      {selectedOrder.listing_source === 'student_donation'
                        ? 'Free Donation (RM0.00)'
                        : `Pay at Pickup (${selectedOrder.payment_status})`}
                    </dd>
                  </div>
                  {selectedOrder.seller_phone && (
                    <div className="flex justify-between">
                      <dt className="text-[#78766D]">Student Sharer Contact</dt>
                      <dd className="font-medium text-[#292D25]">{selectedOrder.seller_phone}</dd>
                    </div>
                  )}
                </dl>

                <ul className="space-y-2 text-sm text-[#292D25]">
                  {selectedOrder.items.map((item) => (
                    <li key={item.id} className="flex justify-between tabular-nums">
                      <span>
                        {item.quantity} × {item.food_name_snapshot}
                      </span>
                      <span className="font-medium">{formatRM(item.subtotal)}</span>
                    </li>
                  ))}
                </ul>

                <div className="flex justify-between border-t border-[#E6E1D8] pt-3 text-base font-bold tabular-nums text-[#292D25]">
                  <span>Total Amount</span>
                  <span className="text-[#667653]">{formatRM(selectedOrder.total_amount)}</span>
                </div>

                <div className="flex flex-wrap gap-3 pt-2">
                  {canTransitionOrderStatus(selectedOrder.order_status, 'cancelled', 'student') && (
                    <button
                      type="button"
                      onClick={() => setCancelTarget(selectedOrder)}
                      className="rounded-lg border border-red-300 bg-white px-4 py-2 text-xs font-semibold text-[#991B1B] hover:bg-red-50"
                    >
                      Cancel Order
                    </button>
                  )}

                  {selectedOrder.order_status === 'picked_up' &&
                    selectedOrder.vendor_id &&
                    !selectedOrder.review && (
                    <button
                      type="button"
                      onClick={() => setReviewOrderId(selectedOrder.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#667653] px-4 py-2 text-xs font-semibold text-white hover:bg-[#556344]"
                    >
                      <Star className="h-3.5 w-3.5" />
                      Leave Vendor Review
                    </button>
                  )}
                </div>

                {reviewOrderId === selectedOrder.id && (
                  <form
                    onSubmit={handleSubmitReview}
                    className="space-y-3 rounded-lg border border-[#E6E1D8] bg-[#F9F6EF] p-4"
                  >
                    <h3 className="text-sm font-semibold text-[#292D25]">Rate your pickup</h3>
                    <div>
                      <label htmlFor="rev-rating" className="block text-xs font-medium text-[#78766D]">
                        Rating
                      </label>
                      <select
                        id="rev-rating"
                        value={reviewRating}
                        onChange={(e) => setReviewRating(Number(e.target.value))}
                        className="mt-1 rounded-lg border border-[#E6E1D8] bg-white px-3 py-1.5 text-sm"
                      >
                        <option value={5}>5 — Excellent</option>
                        <option value={4}>4 — Good</option>
                        <option value={3}>3 — Fair</option>
                        <option value={2}>2 — Poor</option>
                        <option value={1}>1 — Very Poor</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="rev-comment" className="block text-xs font-medium text-[#78766D]">
                        Comment
                      </label>
                      <textarea
                        id="rev-comment"
                        rows={2}
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="Share feedback on food quality and pickup speed..."
                        className="mt-1 w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={submittingReview}
                        className="rounded-lg bg-[#667653] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#556344]"
                      >
                        {submittingReview ? 'Submitting...' : 'Submit Review'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setReviewOrderId(null)}
                        className="rounded-lg border border-[#E6E1D8] bg-white px-3.5 py-1.5 text-xs font-medium text-[#292D25]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {selectedOrder.review && (
                  <div className="rounded-lg border border-[#E6E1D8] bg-[#E8DCC8]/40 p-4">
                    <p className="text-xs font-semibold text-[#795548]">
                      Your Review · {selectedOrder.review.rating}/5
                    </p>
                    <p className="mt-1 text-sm text-[#292D25]">{selectedOrder.review.comment}</p>
                  </div>
                )}
              </div>

              <div className="md:col-span-5">
                {selectedOrder.pickup_code ? (
                  <QrCodeDisplay
                    orderNumber={selectedOrder.order_number}
                    pickupCode={selectedOrder.pickup_code}
                  />
                ) : (
                  <div className="rounded-lg border border-[#E6E1D8] bg-white p-6 text-center text-sm text-[#78766D]">
                    {selectedOrder.order_status === 'picked_up'
                      ? `Collected on ${formatDateTime(
                          selectedOrder.verification?.verified_at ?? selectedOrder.updated_at,
                        )}. Pickup code is no longer active.`
                      : 'Pickup code is no longer active for this order.'}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. MY PROFILE */}
      {currentPath === '/student/profile' && (
        <div className="mx-auto max-w-3xl space-y-6">
          <h1 className="text-2xl font-bold text-[#292D25]">My Student Profile</h1>

          <form
            onSubmit={handleSaveProfile}
            className="space-y-4 rounded-lg border border-[#E6E1D8] bg-white p-6"
          >
            <h2 className="text-base font-bold text-[#292D25]">Personal Details</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="prof-name" className="block text-sm font-medium text-[#292D25]">
                  Full Name
                </label>
                <input
                  id="prof-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="prof-sid" className="block text-sm font-medium text-[#292D25]">
                  Student ID
                </label>
                <input
                  id="prof-sid"
                  type="text"
                  required
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="prof-phone" className="block text-sm font-medium text-[#292D25]">
                  Phone Number
                </label>
                <input
                  id="prof-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="prof-campus" className="block text-sm font-medium text-[#292D25]">
                  Campus
                </label>
                <select
                  id="prof-campus"
                  value={campusId}
                  onChange={(e) => setCampusId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
                >
                  {marketplace.campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.campus_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="rounded-lg bg-[#667653] px-4 py-2 text-sm font-semibold text-white hover:bg-[#556344] disabled:opacity-50"
            >
              {savingProfile ? 'Saving...' : 'Save Changes'}
            </button>
          </form>

          <form
            onSubmit={handleSavePassword}
            className="space-y-4 rounded-lg border border-[#E6E1D8] bg-white p-6"
          >
            <h2 className="text-base font-bold text-[#292D25]">Change Password</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="curr-pass" className="block text-sm font-medium text-[#292D25]">
                  Current Password
                </label>
                <input
                  id="curr-pass"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="new-pass" className="block text-sm font-medium text-[#292D25]">
                  New Password (8+ chars)
                </label>
                <input
                  id="new-pass"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingPassword}
              className="rounded-lg border border-[#795548]/40 bg-white px-4 py-2 text-sm font-semibold text-[#795548] hover:bg-[#E8DCC8]/35 disabled:opacity-50"
            >
              {savingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel this order?"
        description={
          cancelTarget
            ? `Order ${cancelTarget.order_number} will be cancelled and its reserved portions will return to campus stock.`
            : ''
        }
        confirmLabel="Cancel Order"
        confirmTone="danger"
        loading={cancelling}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </RoleShell>
  );
}
