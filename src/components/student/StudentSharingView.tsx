import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  Edit3,
  Gift,
  Plus,
  QrCode,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { CampusLocationPicker } from '../location/CampusLocationPicker';
import { OrderStatusBadge } from '../orders/OrderStatusBadge';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import {
  calculateDiscountPercent,
  formatDateTime,
  formatPickupWindow,
  formatRM,
  getListingStatusLabel,
  isSafeImageUrl,
  validateListingInput,
} from '../../lib/replateRules';
import { getLocationsForCampus, UTHM_CAMPUS_LOCATIONS } from '../../lib/uthmLocations';
import { replateService } from '../../services/replateService';
import type {
  Campus,
  CampusLocation,
  EnrichedFoodListing,
  EnrichedOrder,
  FoodCategory,
  ListingSourceType,
  ListingStatus,
  OrderStatus,
  Profile,
} from '../../types/replate';

interface StudentSharingViewProps {
  user: Profile;
  onRefreshMarketplace: () => Promise<void>;
  notify: (type: 'success' | 'error', message: string) => void;
}

const SAMPLE_SHARE_IMAGES = [
  { label: 'Nasi Lemak', url: '/images/food_nasi_lemak_1795588200390.jpg' },
  { label: 'Kampung Fried Rice', url: '/images/food_fried_rice_1795588200940.jpg' },
  { label: 'Mee Goreng Mamak', url: '/images/food_mee_goreng_mamak_1796367681152.jpg' },
  { label: 'Ayam Penyet Set', url: '/images/food_ayam_penyet_rice_1796367681080.jpg' },
  { label: 'Nyonya Kuih Box', url: '/images/food_kuih_ondeh_box_1796367679746.jpg' },
  { label: 'Curry Puff Set', url: '/images/food_curry_puff_1795588204455.jpg' },
  { label: 'Club Sandwich', url: '/images/food_club_sandwich_1795588201633.jpg' },
  { label: 'Croissant Box', url: '/images/food_croissant_pastry_box_1796367681122.jpg' },
  { label: 'Iced Latte & Matcha', url: '/images/food_iced_coffee_matcha_1796367679514.jpg' },
  { label: 'Chicken Chop', url: '/images/food_chicken_chop_1795588201849.jpg' },
];

function toLocalDateTimeInput(iso?: string, offsetHours = 0): string {
  const date = iso ? new Date(iso) : new Date(Date.now() + offsetHours * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function StudentSharingView({
  user,
  onRefreshMarketplace,
  notify,
}: StudentSharingViewProps) {
  const [listings, setListings] = useState<EnrichedFoodListing[]>([]);
  const [incomingOrders, setIncomingOrders] = useState<EnrichedOrder[]>([]);
  const [categories, setCategories] = useState<FoodCategory[]>([]);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [campusLocations, setCampusLocations] = useState<CampusLocation[]>(UTHM_CAMPUS_LOCATIONS);
  const [stats, setStats] = useState({
    activeShared: 0,
    pendingClaims: 0,
    completedHandovers: 0,
    mealsShared: 0,
    earnedRM: 0,
  });
  const [loading, setLoading] = useState(true);

  // Create / Edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [shareMode, setShareMode] = useState<Exclude<ListingSourceType, 'vendor'>>('student_donation');
  const [foodName, setFoodName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [campusId, setCampusId] = useState(user.campus_id ?? '');
  const [pickupLocation, setPickupLocation] = useState('');
  const [description, setDescription] = useState('');
  const [dietaryNotes, setDietaryNotes] = useState('');
  const [originalPrice, setOriginalPrice] = useState('0.00');
  const [sellingPrice, setSellingPrice] = useState('0.00');
  const [quantityAvailable, setQuantityAvailable] = useState('3');
  const [pickupStart, setPickupStart] = useState(() => toLocalDateTimeInput(undefined, 0));
  const [pickupEnd, setPickupEnd] = useState(() => toLocalDateTimeInput(undefined, 4));
  const [listingStatus, setListingStatus] = useState<ListingStatus>('published');
  const [imageUrl, setImageUrl] = useState(SAMPLE_SHARE_IMAGES[0].url);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [savingListing, setSavingListing] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<EnrichedFoodListing | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Peer pickup verification
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyOrderNumber, setVerifyOrderNumber] = useState('');
  const [verifyPreview, setVerifyPreview] = useState<EnrichedOrder | null>(null);
  const [verifying, setVerifying] = useState(false);

  const loadSharingData = async () => {
    setLoading(true);
    try {
      const data = await replateService.fetchStudentSharing();
      setListings(data.listings);
      setIncomingOrders(data.incomingOrders);
      setCategories(data.categories);
      setCampuses(data.campuses);
      if (data.campusLocations && data.campusLocations.length > 0) {
        setCampusLocations(data.campusLocations);
      }
      setStats(data.stats);
      setCategoryId((prev) => prev || data.categories[0]?.id || '');
      setCampusId((prev) => prev || user.campus_id || data.campuses[0]?.id || '');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load student food sharing.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSharingData();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setShareMode('student_donation');
    setFoodName('');
    setCategoryId(categories[0]?.id ?? '');
    const defaultCampus = user.campus_id ?? campuses[0]?.id ?? '';
    setCampusId(defaultCampus);
    setPickupLocation(getLocationsForCampus(campusLocations, defaultCampus)[0]?.name ?? '');
    setDescription('');
    setDietaryNotes('');
    setOriginalPrice('0.00');
    setSellingPrice('0.00');
    setQuantityAvailable('3');
    setPickupStart(toLocalDateTimeInput(undefined, 0));
    setPickupEnd(toLocalDateTimeInput(undefined, 4));
    setListingStatus('published');
    setImageUrl(SAMPLE_SHARE_IMAGES[0].url);
  };

  const openNewForm = (mode: Exclude<ListingSourceType, 'vendor'>) => {
    resetForm();
    setShareMode(mode);
    if (mode === 'student_sale') {
      setOriginalPrice('8.00');
      setSellingPrice('4.00');
    } else {
      setOriginalPrice('0.00');
      setSellingPrice('0.00');
    }
    setShowForm(true);
  };

  const openEditForm = (item: EnrichedFoodListing) => {
    setEditingId(item.id);
    const mode: Exclude<ListingSourceType, 'vendor'> =
      item.listing_source === 'student_donation' ? 'student_donation' : 'student_sale';
    setShareMode(mode);
    setFoodName(item.food_name);
    setCategoryId(item.category_id);
    setCampusId(item.campus_id ?? user.campus_id ?? campuses[0]?.id ?? '');
    setPickupLocation(item.pickup_location || item.vendor_location);
    setDescription(item.description);
    setDietaryNotes(item.dietary_notes || '');
    setOriginalPrice(item.original_price.toFixed(2));
    setSellingPrice(mode === 'student_donation' ? '0.00' : item.discounted_price.toFixed(2));
    setQuantityAvailable(String(item.quantity_available));
    setPickupStart(toLocalDateTimeInput(item.pickup_start_at));
    setPickupEnd(toLocalDateTimeInput(item.pickup_end_at));
    setListingStatus(item.status === 'draft' ? 'draft' : 'published');
    setImageUrl(item.image_url);
    setShowForm(true);
  };

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      notify('error', 'Please upload a JPEG, PNG, or WebP food photo.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify('error', 'Image size must be 5MB or smaller.');
      return;
    }
    setUploadingImage(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const res = await replateService.uploadFoodImage(dataUrl, file.name);
      setImageUrl(res.url);
      notify('success', 'Food photo uploaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSaveListing = async (e: FormEvent) => {
    e.preventDefault();
    const effectivePrice = shareMode === 'student_donation' ? 0 : Number(sellingPrice);
    const input = {
      listing_source: shareMode,
      food_name: foodName.trim(),
      description: description.trim(),
      category_id: categoryId || categories[0]?.id || '',
      original_price: Number(originalPrice || 0),
      discounted_price: effectivePrice,
      quantity_available: Number(quantityAvailable),
      pickup_start_at: new Date(pickupStart).toISOString(),
      pickup_end_at: new Date(pickupEnd).toISOString(),
      pickup_location: pickupLocation.trim(),
    };

    const errMsg = validateListingInput(input);
    if (errMsg) {
      notify('error', errMsg);
      return;
    }
    if (!isSafeImageUrl(imageUrl)) {
      notify('error', 'Please select or upload a valid JPEG, PNG, or WebP image.');
      return;
    }

    setSavingListing(true);
    try {
      const payload = {
        listing_source: shareMode,
        food_name: input.food_name,
        description: input.description,
        dietary_notes: dietaryNotes.trim(),
        category_id: input.category_id,
        campus_id: campusId || campuses[0]?.id || '',
        pickup_location: input.pickup_location,
        image_url: imageUrl,
        original_price: input.original_price,
        discounted_price: input.discounted_price,
        quantity_available: input.quantity_available,
        pickup_start_at: input.pickup_start_at,
        pickup_end_at: input.pickup_end_at,
        status: listingStatus,
      };
      if (editingId) {
        await replateService.updateStudentListing(editingId, payload);
        notify('success', 'Shared food listing updated.');
      } else {
        await replateService.createStudentListing(payload);
        notify(
          'success',
          listingStatus === 'published'
            ? 'Your food is now live on Browse Food!'
            : 'Saved as a draft in your sharing list.',
        );
      }
      setShowForm(false);
      resetForm();
      await Promise.all([loadSharingData(), onRefreshMarketplace()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save food listing.');
    } finally {
      setSavingListing(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await replateService.deleteStudentListing(deleteTarget.id);
      setDeleteTarget(null);
      await Promise.all([loadSharingData(), onRefreshMarketplace()]);
      notify('success', 'Shared food listing removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove listing.');
    } finally {
      setDeleting(false);
    }
  };

  const handleOrderStatus = async (orderId: string, nextStatus: OrderStatus) => {
    try {
      await replateService.updateStudentOrderStatus(orderId, nextStatus);
      await Promise.all([loadSharingData(), onRefreshMarketplace()]);
      notify('success', `Order marked ${nextStatus.replace(/_/g, ' ')}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update order status.');
    }
  };

  const handleVerifyLookup = async (e: FormEvent) => {
    e.preventDefault();
    setVerifying(true);
    setVerifyPreview(null);
    try {
      const res = await replateService.verifyStudentPickupCode({
        pickup_code: verifyCode.trim(),
        order_number: verifyOrderNumber.trim() || undefined,
        confirm: false,
      });
      setVerifyPreview(res.order);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to find matching order.');
    } finally {
      setVerifying(false);
    }
  };

  const handleVerifyConfirm = async () => {
    if (!verifyPreview) return;
    setVerifying(true);
    try {
      await replateService.verifyStudentPickupCode({
        pickup_code: verifyCode.trim(),
        order_number: verifyPreview.order_number,
        confirm: true,
      });
      setVerifyPreview(null);
      setVerifyCode('');
      setVerifyOrderNumber('');
      await Promise.all([loadSharingData(), onRefreshMarketplace()]);
      notify('success', 'Handover verified! Order completed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to confirm handover.');
    } finally {
      setVerifying(false);
    }
  };

  const discountPct =
    shareMode === 'student_sale'
      ? calculateDiscountPercent(Number(originalPrice), Number(sellingPrice))
      : 0;

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-[#292D25]">Share or Sell Extra Food</h1>
          <p className="mt-1 text-sm text-[#78766D]">
            Publish surplus homemade meals or event leftovers for fellow students. Listings go live
            immediately with platform moderation.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 self-start">
          <button
            type="button"
            onClick={() => openNewForm('student_donation')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#667653] px-4 py-2 text-sm font-semibold text-white hover:bg-[#556344] transition-colors whitespace-nowrap"
          >
            <Gift className="h-4 w-4" />
            Donate Free Food
          </button>
          <button
            type="button"
            onClick={() => openNewForm('student_sale')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#795548] bg-white px-4 py-2 text-sm font-semibold text-[#795548] hover:bg-[#E8DCC8]/40 transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Sell Extra Food
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-lg border border-[#E6E1D8] bg-white p-4">
          <p className="text-xs text-[#78766D]">Active Shared</p>
          <p className="mt-1 text-2xl font-bold text-[#292D25] tabular-nums">{stats.activeShared}</p>
        </div>
        <div className="rounded-lg border border-[#E6E1D8] bg-white p-4">
          <p className="text-xs text-[#78766D]">Pending Claims</p>
          <p className="mt-1 text-2xl font-bold text-[#795548] tabular-nums">{stats.pendingClaims}</p>
        </div>
        <div className="rounded-lg border border-[#E6E1D8] bg-white p-4">
          <p className="text-xs text-[#78766D]">Completed Handovers</p>
          <p className="mt-1 text-2xl font-bold text-[#667653] tabular-nums">
            {stats.completedHandovers}
          </p>
        </div>
        <div className="rounded-lg border border-[#E6E1D8] bg-white p-4">
          <p className="text-xs text-[#78766D]">Meals Shared</p>
          <p className="mt-1 text-2xl font-bold text-[#667653] tabular-nums">{stats.mealsShared}</p>
          <span className="mt-1.5 inline-block h-1 w-6 rounded-full bg-[#A7B39A]" />
        </div>
        <div className="rounded-lg border border-[#E6E1D8] bg-[#E8DCC8]/45 p-4">
          <p className="text-xs font-medium text-[#795548]">Collected Sales</p>
          <p className="mt-1 text-2xl font-bold text-[#292D25] tabular-nums">
            {formatRM(stats.earnedRM)}
          </p>
        </div>
      </div>

      {/* Create / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSaveListing}
          className="space-y-5 rounded-lg border border-[#E6E1D8] bg-white p-6 shadow-[0_1px_2px_rgba(41,45,37,0.04)]"
        >
          <div className="flex flex-col justify-between gap-3 border-b border-[#E6E1D8] pb-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-bold text-[#292D25]">
                {editingId ? 'Edit Shared Food Listing' : 'Post Extra Food to Campus Marketplace'}
              </h2>
              <p className="text-xs text-[#78766D]">
                Free donations are automatically capped at 2 portions per receiving student.
              </p>
            </div>
            <div className="flex gap-1 rounded-lg bg-[#E8DCC8]/65 p-1 w-fit">
              <button
                type="button"
                onClick={() => {
                  setShareMode('student_donation');
                  setSellingPrice('0.00');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  shareMode === 'student_donation'
                    ? 'bg-white text-[#667653] shadow-xs'
                    : 'text-[#78766D] hover:text-[#292D25]'
                }`}
              >
                <Gift className="h-3.5 w-3.5" />
                Donate (Free)
              </button>
              <button
                type="button"
                onClick={() => {
                  setShareMode('student_sale');
                  if (Number(sellingPrice) <= 0) setSellingPrice('4.00');
                  if (Number(originalPrice) <= 0) setOriginalPrice('8.00');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  shareMode === 'student_sale'
                    ? 'bg-white text-[#795548] shadow-xs'
                    : 'text-[#78766D] hover:text-[#292D25]'
                }`}
              >
                <Tag className="h-3.5 w-3.5" />
                Sell Extra Food
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="share-food-name" className="block text-sm font-medium text-[#292D25]">
                Food Name
              </label>
              <input
                id="share-food-name"
                type="text"
                required
                value={foodName}
                onChange={(e) => setFoodName(e.target.value)}
                placeholder="e.g. Extra Event Nasi Briyani Packs"
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="share-cat" className="block text-sm font-medium text-[#292D25]">
                Category
              </label>
              <select
                id="share-cat"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.category_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <CampusLocationPicker
            mode="student"
            idPrefix="share"
            campuses={campuses}
            locations={campusLocations}
            campusId={campusId}
            onCampusChange={setCampusId}
            location={pickupLocation}
            onLocationChange={setPickupLocation}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="share-desc" className="block text-sm font-medium text-[#292D25]">
                Description &amp; Portion Details
              </label>
              <textarea
                id="share-desc"
                rows={2}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe portion size, packaging, and when it was prepared..."
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="share-dietary" className="block text-sm font-medium text-[#292D25]">
                Dietary &amp; Freshness Note (Optional)
              </label>
              <textarea
                id="share-dietary"
                rows={2}
                value={dietaryNotes}
                onChange={(e) => setDietaryNotes(e.target.value)}
                placeholder="e.g. Halal, vegetarian-friendly, unopened sealed pack"
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label htmlFor="share-orig" className="block text-sm font-medium text-[#292D25]">
                Original Value (RM, Optional)
              </label>
              <input
                id="share-orig"
                type="number"
                step="0.50"
                min="0"
                value={originalPrice}
                onChange={(e) => setOriginalPrice(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm tabular-nums focus:border-[#667653] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="share-price" className="block text-sm font-medium text-[#292D25]">
                {shareMode === 'student_donation' ? 'Price (Free)' : 'Selling Price (RM)'}
              </label>
              <input
                id="share-price"
                type="number"
                step="0.50"
                min={shareMode === 'student_donation' ? '0' : '0.50'}
                disabled={shareMode === 'student_donation'}
                required
                value={shareMode === 'student_donation' ? '0.00' : sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm tabular-nums disabled:bg-[#F9F6EF] disabled:text-[#667653] disabled:font-semibold focus:border-[#667653] focus:outline-none"
              />
            </div>
            <div>
              <p className="block text-sm font-medium text-[#292D25]">Listing Mode</p>
              <div className="mt-1 rounded-lg border border-[#E6E1D8] bg-[#E8DCC8]/55 px-3 py-2 text-sm font-semibold text-[#795548] tabular-nums">
                {shareMode === 'student_donation'
                  ? 'Free · Max 2/student'
                  : discountPct > 0
                    ? `${discountPct}% off value`
                    : 'Student Sale'}
              </div>
            </div>
            <div>
              <label htmlFor="share-qty" className="block text-sm font-medium text-[#292D25]">
                Portions Available
              </label>
              <input
                id="share-qty"
                type="number"
                min="0"
                step="1"
                required
                value={quantityAvailable}
                onChange={(e) => setQuantityAvailable(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm tabular-nums focus:border-[#667653] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="share-start" className="block text-sm font-medium text-[#292D25]">
                Pickup Start
              </label>
              <input
                id="share-start"
                type="datetime-local"
                required
                value={pickupStart}
                onChange={(e) => setPickupStart(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="share-end" className="block text-sm font-medium text-[#292D25]">
                Pickup Deadline
              </label>
              <input
                id="share-end"
                type="datetime-local"
                required
                value={pickupEnd}
                onChange={(e) => setPickupEnd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="share-status" className="block text-sm font-medium text-[#292D25]">
                Visibility
              </label>
              <select
                id="share-status"
                value={listingStatus}
                onChange={(e) => setListingStatus(e.target.value as ListingStatus)}
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm focus:border-[#667653] focus:outline-none"
              >
                <option value="published">Publish Immediately</option>
                <option value="draft">Save as Draft</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-medium text-[#292D25]">Food Photo</label>
            <div className="flex flex-wrap items-center gap-4">
              <img
                src={imageUrl}
                alt="Food preview"
                referrerPolicy="no-referrer"
                className="h-20 w-28 rounded-lg border border-[#E6E1D8] object-cover"
              />
              <div className="space-y-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#795548]/40 bg-white px-3.5 py-2 text-xs font-semibold text-[#795548] hover:bg-[#F9F6EF]">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingImage ? 'Uploading...' : 'Upload Photo (JPEG/PNG/WebP)'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_SHARE_IMAGES.map((sample) => (
                    <button
                      key={sample.url}
                      type="button"
                      onClick={() => setImageUrl(sample.url)}
                      className={`rounded border px-2 py-1 text-[11px] font-medium ${
                        imageUrl === sample.url
                          ? 'border-[#667653] bg-[#E8DCC8]/65 text-[#292D25] font-semibold'
                          : 'border-[#E6E1D8] text-[#78766D] hover:bg-[#F9F6EF]'
                      }`}
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-[#E6E1D8] pt-4">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-lg border border-[#E6E1D8] bg-white px-4 py-2 text-sm font-semibold text-[#292D25] hover:bg-[#F9F6EF]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingListing}
              className="rounded-lg bg-[#667653] px-5 py-2 text-sm font-semibold text-white hover:bg-[#556344] disabled:opacity-50"
            >
              {savingListing ? 'Saving...' : editingId ? 'Update Shared Food' : 'Publish Food'}
            </button>
          </div>
        </form>
      )}

      {/* My Shared Listings */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-[#292D25]">My Shared Food Listings</h2>
        {loading ? (
          <div className="h-36 animate-pulse rounded-lg border border-[#E6E1D8] bg-white" />
        ) : listings.length === 0 ? (
          <EmptyState
            title="You have not shared any extra food yet"
            description="Donate extra event meals for free or sell extra home-cooked portions to reduce campus food waste."
            actionLabel="Share Extra Food"
            onAction={() => openNewForm('student_donation')}
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#E6E1D8] bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E6E1D8] bg-[#F9F6EF] text-xs font-semibold text-[#78766D]">
                <tr>
                  <th className="px-4 py-3">Food</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Pickup Spot</th>
                  <th className="px-4 py-3 text-right">Price</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3">Window</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E1D8]">
                {listings.map((item) => {
                  const isFree = item.listing_source === 'student_donation';
                  return (
                    <tr key={item.id} className="hover:bg-[#F9F6EF]/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <img
                            src={item.image_url}
                            alt={item.food_name}
                            referrerPolicy="no-referrer"
                            className="h-10 w-10 rounded object-cover bg-[#E8DCC8]/40"
                          />
                          <div>
                            <p className="font-semibold text-[#292D25]">{item.food_name}</p>
                            <p className="text-xs text-[#78766D]">{item.category_name}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span className={isFree ? 'text-[#667653]' : 'text-[#795548]'}>
                          {isFree ? 'Free Donation' : 'Student Sale'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#78766D]">{item.vendor_location}</td>
                      <td className="px-4 py-3 text-right font-semibold text-[#667653] tabular-nums">
                        {isFree ? 'Free (RM0.00)' : formatRM(item.discounted_price)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-[#292D25] tabular-nums">
                        {item.quantity_available}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#78766D] tabular-nums">
                        {formatPickupWindow(item.pickup_start_at, item.pickup_end_at)}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-[#292D25]">
                        {getListingStatusLabel(item.effective_status)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Edit ${item.food_name}`}
                            onClick={() => openEditForm(item)}
                            className="rounded p-1.5 text-[#78766D] hover:bg-[#F9F6EF] hover:text-[#667653]"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${item.food_name}`}
                            onClick={() => setDeleteTarget(item)}
                            className="rounded p-1.5 text-[#78766D] hover:bg-red-50 hover:text-[#991B1B]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Incoming Claims & Handover Verification */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="space-y-4 rounded-lg border border-[#E6E1D8] bg-white p-5 lg:col-span-5">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-[#667653]" />
            <h2 className="text-base font-bold text-[#292D25]">Verify Peer Pickup Code</h2>
          </div>
          <p className="text-xs text-[#78766D]">
            When a fellow student meets you to collect their food, verify their 6-character code or
            QR payload before handover.
          </p>

          <form onSubmit={handleVerifyLookup} className="space-y-3">
            <div>
              <label htmlFor="s-verify-code" className="block text-xs font-medium text-[#292D25]">
                Pickup Code or QR Payload
              </label>
              <input
                id="s-verify-code"
                type="text"
                required
                value={verifyCode}
                onChange={(e) => setVerifyCode(e.target.value)}
                placeholder="e.g. A7K92P"
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 font-mono text-sm uppercase focus:border-[#667653] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="s-verify-ord" className="block text-xs font-medium text-[#292D25]">
                Order Number (Optional)
              </label>
              <input
                id="s-verify-ord"
                type="text"
                value={verifyOrderNumber}
                onChange={(e) => setVerifyOrderNumber(e.target.value)}
                placeholder="RP-2026..."
                className="mt-1 w-full rounded-lg border border-[#E6E1D8] px-3 py-2 font-mono text-sm uppercase focus:border-[#667653] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={verifying}
              className="w-full rounded-lg bg-[#667653] px-4 py-2 text-sm font-semibold text-white hover:bg-[#556344] disabled:opacity-50"
            >
              {verifying ? 'Checking...' : 'Check Pickup Code'}
            </button>
          </form>

          {verifyPreview && (
            <div className="space-y-3 rounded-lg border border-[#667653]/35 bg-[#E8DCC8]/40 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-[#667653]">CLAIM VERIFIED</p>
                  <p className="text-sm font-bold text-[#292D25]">{verifyPreview.student_name}</p>
                  <p className="text-xs text-[#78766D]">
                    {verifyPreview.order_number} · {verifyPreview.student_phone}
                  </p>
                </div>
                <OrderStatusBadge status={verifyPreview.order_status} />
              </div>
              <ul className="space-y-1 border-y border-[#E6E1D8] py-2 text-xs text-[#292D25]">
                {verifyPreview.items.map((i) => (
                  <li key={i.id} className="flex justify-between tabular-nums">
                    <span>
                      {i.quantity} × {i.food_name_snapshot}
                    </span>
                    <span className="font-semibold">
                      {i.subtotal === 0 ? 'Free' : formatRM(i.subtotal)}
                    </span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                disabled={verifying}
                onClick={handleVerifyConfirm}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#667653] px-4 py-2 text-xs font-semibold text-white hover:bg-[#556344]"
              >
                <CheckCircle2 className="h-4 w-4" />
                {verifying ? 'Confirming...' : 'Confirm Handover Complete'}
              </button>
            </div>
          )}
        </section>

        <section className="space-y-3 lg:col-span-7">
          <h2 className="text-base font-bold text-[#292D25]">Incoming Claims &amp; Orders</h2>
          {incomingOrders.length === 0 ? (
            <EmptyState
              title="No incoming claims yet"
              description="When fellow students claim or reserve your shared meals, you can confirm pickup readiness here."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#E6E1D8] bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E6E1D8] bg-[#F9F6EF] text-xs font-semibold text-[#78766D]">
                  <tr>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Items</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E1D8]">
                  {incomingOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-[#F9F6EF]/60">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-[#292D25] whitespace-nowrap">
                          {order.order_number}
                        </p>
                        <p className="text-xs text-[#78766D]">{formatDateTime(order.created_at)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#292D25]">{order.student_name}</p>
                        <p className="text-xs text-[#78766D]">{order.student_phone}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#292D25]">
                        {order.items.map((i) => `${i.quantity}× ${i.food_name_snapshot}`).join(', ')}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#667653] tabular-nums">
                        {order.total_amount === 0 ? 'Free' : formatRM(order.total_amount)}
                      </td>
                      <td className="px-4 py-3">
                        <OrderStatusBadge status={order.order_status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {order.order_status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleOrderStatus(order.id, 'confirmed')}
                              className="rounded bg-[#667653] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#556344]"
                            >
                              Accept
                            </button>
                          )}
                          {(order.order_status === 'pending' ||
                            order.order_status === 'confirmed') && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOrderStatus(order.id, 'ready_for_pickup')}
                                className="rounded border border-[#795548] px-2.5 py-1 text-xs font-semibold text-[#795548] hover:bg-[#E8DCC8]/35"
                              >
                                Ready
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOrderStatus(order.id, 'cancelled')}
                                className="rounded border border-red-200 px-2 py-1 text-xs font-semibold text-[#991B1B] hover:bg-red-50"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                          {order.order_status === 'ready_for_pickup' && (
                            <button
                              type="button"
                              onClick={() => setVerifyOrderNumber(order.order_number)}
                              className="rounded bg-[#667653] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#556344]"
                            >
                              Verify Code
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove this shared listing?"
        description={
          deleteTarget
            ? `"${deleteTarget.food_name}" will be removed from the student marketplace.`
            : ''
        }
        confirmLabel="Remove Listing"
        confirmTone="danger"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
