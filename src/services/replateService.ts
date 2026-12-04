import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase/client';
import type {
  ApprovalStatus,
  AccountStatus,
  AuthSession,
  Campus,
  CampusLocation,
  EnrichedFoodListing,
  EnrichedOrder,
  FoodCategory,
  ImpactSummary,
  ListingSourceType,
  ListingStatus,
  OrderStatus,
  Profile,
  Review,
  SystemSettings,
  Vendor,
} from '../types/replate';

let activeToken: string | null = null;

export function setSessionToken(token: string | null): void {
  activeToken = token;
}

export function getSessionToken(): string | null {
  return activeToken;
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Replate-Client', '1');
  if (activeToken) {
    headers.set('Authorization', `Bearer ${activeToken}`);
  }

  const res = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export interface MarketplacePayload {
  campuses: Campus[];
  campusLocations?: CampusLocation[];
  categories: FoodCategory[];
  vendors: Vendor[];
  listings: EnrichedFoodListing[];
  impact: ImpactSummary;
  settings: SystemSettings;
}

export const replateService = {
  isUsingExternalSupabase(): boolean {
    return isSupabaseConfigured();
  },

  async fetchMarketplace(): Promise<MarketplacePayload> {
    return apiRequest<MarketplacePayload>('/api/public/marketplace');
  },

  async fetchListingDetail(id: string): Promise<{ listing: EnrichedFoodListing; reviews: Review[] }> {
    return apiRequest<{ listing: EnrichedFoodListing; reviews: Review[] }>(`/api/listings/${encodeURIComponent(id)}`);
  },

  async restoreSession(): Promise<AuthSession | null> {
    try {
      if (isSupabaseConfigured()) {
        const sb = getSupabaseClient();
        if (sb) {
          const { data } = await sb.auth.getSession();
          if (data.session?.access_token) {
            setSessionToken(data.session.access_token);
          }
        }
      }
      const me = await apiRequest<{ authenticated: boolean; user: Profile | null; vendor: Vendor | null }>(
        '/api/auth/session',
      );
      if (!me.authenticated || !me.user) {
        setSessionToken(null);
        return null;
      }
      return {
        token: activeToken ?? 'cookie-session',
        user: me.user,
        vendor: me.vendor,
      };
    } catch {
      setSessionToken(null);
      return null;
    }
  },

  async registerStudent(payload: {
    full_name: string;
    student_id: string;
    email: string;
    phone_number: string;
    campus_id: string;
    password: string;
  }): Promise<AuthSession> {
    if (isSupabaseConfigured()) {
      const sb = getSupabaseClient()!;
      const { data, error } = await sb.auth.signUp({
        email: payload.email,
        password: payload.password,
        options: {
          data: {
            role: 'student',
            full_name: payload.full_name,
            student_id: payload.student_id,
            phone_number: payload.phone_number,
            campus_id: payload.campus_id,
          },
        },
      });
      if (error) throw new Error(error.message);
      if (data.session && data.user) {
        const { data: profile } = await sb.from('profiles').select('*').eq('id', data.user.id).single();
        if (profile) {
          setSessionToken(data.session.access_token);
          return { token: data.session.access_token, user: profile as Profile, vendor: null };
        }
      } else if (data.user) {
        throw new Error('Account created. Please check your university email to confirm your account before signing in.');
      }
    }

    const res = await apiRequest<AuthSession>('/api/auth/register/student', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setSessionToken(res.token);
    return res;
  },

  async registerVendor(payload: {
    business_name: string;
    full_name: string;
    email: string;
    phone_number: string;
    location: string;
    description: string;
    campus_id: string;
    password: string;
  }): Promise<AuthSession> {
    if (isSupabaseConfigured()) {
      const sb = getSupabaseClient()!;
      const { data, error } = await sb.auth.signUp({
        email: payload.email,
        password: payload.password,
        options: {
          data: {
            role: 'vendor',
            full_name: payload.full_name,
            business_name: payload.business_name,
            phone_number: payload.phone_number,
            location: payload.location,
            description: payload.description,
            campus_id: payload.campus_id,
          },
        },
      });
      if (error) throw new Error(error.message);
      if (data.session && data.user) {
        const { data: profile } = await sb.from('profiles').select('*').eq('id', data.user.id).single();
        const { data: vendor } = await sb.from('vendors').select('*').eq('owner_id', data.user.id).single();
        if (profile) {
          setSessionToken(data.session.access_token);
          return {
            token: data.session.access_token,
            user: profile as Profile,
            vendor: (vendor as Vendor) ?? null,
          };
        }
      } else if (data.user) {
        throw new Error('Vendor application submitted. Please check your university email to confirm your account before signing in.');
      }
    }

    const res = await apiRequest<AuthSession>('/api/auth/register/vendor', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setSessionToken(res.token);
    return res;
  },

  async login(email: string, password: string): Promise<AuthSession> {
    if (isSupabaseConfigured()) {
      const sb = getSupabaseClient()!;
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (!error && data.session && data.user) {
        const { data: profile } = await sb.from('profiles').select('*').eq('id', data.user.id).single();
        const { data: vendor } = await sb.from('vendors').select('*').eq('owner_id', data.user.id).maybeSingle();
        if (profile) {
          if ((profile as Profile).account_status === 'suspended') {
            await sb.auth.signOut();
            throw new Error('Your account has been suspended. Please contact the campus administrator.');
          }
          setSessionToken(data.session.access_token);
          return {
            token: data.session.access_token,
            user: profile as Profile,
            vendor: (vendor as Vendor) ?? null,
          };
        }
      }
      try {
        const localRes = await apiRequest<AuthSession>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setSessionToken(localRes.token);
        return localRes;
      } catch (localErr) {
        const msg = localErr instanceof Error ? localErr.message : '';
        if (msg.toLowerCase().includes('suspended')) {
          throw new Error(msg);
        }
        if (error) throw new Error(error.message);
        throw localErr;
      }
    }

    const res = await apiRequest<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setSessionToken(res.token);
    return res;
  },

  async logout(): Promise<void> {
    if (isSupabaseConfigured()) {
      const sb = getSupabaseClient();
      await sb?.auth.signOut();
    }
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setSessionToken(null);
  },

  async forgotPassword(email: string): Promise<{ message: string; emailConfigured?: boolean }> {
    return apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  async resetPassword(token: string, new_password: string): Promise<{ message: string }> {
    if (!token && isSupabaseConfigured()) {
      const sb = getSupabaseClient();
      if (sb) {
        const { data } = await sb.auth.getSession();
        if (data.session) {
          const { error } = await sb.auth.updateUser({ password: new_password });
          if (error) throw new Error(error.message);
          return { message: 'Password updated successfully. You can now sign in.' };
        }
      }
    }
    return apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, new_password }),
    });
  },

  async updateProfile(payload: {
    full_name: string;
    phone_number: string;
    campus_id?: string | null;
    student_id?: string | null;
  }): Promise<{ user: Profile }> {
    return apiRequest('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async updatePassword(current_password: string, new_password: string): Promise<{ message: string }> {
    return apiRequest('/api/auth/password', {
      method: 'PATCH',
      body: JSON.stringify({ current_password, new_password }),
    });
  },

  async placeOrder(items: Array<{ food_listing_id: string; quantity: number }>): Promise<{ orders: EnrichedOrder[] }> {
    return apiRequest('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  async fetchStudentOrders(): Promise<{ orders: EnrichedOrder[]; impact: ImpactSummary; settings: SystemSettings }> {
    return apiRequest('/api/orders/mine');
  },

  async cancelOrder(orderId: string): Promise<{ order: EnrichedOrder }> {
    return apiRequest(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
    });
  },

  async submitReview(orderId: string, rating: number, comment: string): Promise<{ review: Review }> {
    return apiRequest(`/api/orders/${encodeURIComponent(orderId)}/review`, {
      method: 'POST',
      body: JSON.stringify({ rating, comment }),
    });
  },

  async fetchStudentSharing(): Promise<{
    listings: EnrichedFoodListing[];
    incomingOrders: EnrichedOrder[];
    categories: FoodCategory[];
    campuses: Campus[];
    campusLocations?: CampusLocation[];
    stats: {
      activeShared: number;
      pendingClaims: number;
      completedHandovers: number;
      mealsShared: number;
      earnedRM: number;
    };
    impact: ImpactSummary;
  }> {
    return apiRequest('/api/student/sharing');
  },

  async createStudentListing(payload: {
    listing_source: Exclude<ListingSourceType, 'vendor'>;
    food_name: string;
    description: string;
    dietary_notes?: string;
    category_id: string;
    campus_id: string;
    pickup_location: string;
    image_url: string;
    original_price: number;
    discounted_price: number;
    quantity_available: number;
    pickup_start_at: string;
    pickup_end_at: string;
    status: ListingStatus;
  }): Promise<{ listing: EnrichedFoodListing }> {
    return apiRequest('/api/student/listings', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateStudentListing(
    id: string,
    payload: Partial<{
      listing_source: Exclude<ListingSourceType, 'vendor'>;
      food_name: string;
      description: string;
      dietary_notes: string;
      category_id: string;
      campus_id: string;
      pickup_location: string;
      image_url: string;
      original_price: number;
      discounted_price: number;
      quantity_available: number;
      pickup_start_at: string;
      pickup_end_at: string;
      status: ListingStatus;
    }>,
  ): Promise<{ listing: EnrichedFoodListing }> {
    return apiRequest(`/api/student/listings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async deleteStudentListing(id: string): Promise<void> {
    await apiRequest(`/api/student/listings/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async updateStudentOrderStatus(
    orderId: string,
    next_status: OrderStatus,
  ): Promise<{ order: EnrichedOrder }> {
    return apiRequest(`/api/student/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ next_status }),
    });
  },

  async verifyStudentPickupCode(payload: {
    pickup_code: string;
    order_number?: string;
    method?: 'code' | 'qr';
    confirm: boolean;
  }): Promise<{ verifiedPreview?: boolean; verified?: boolean; order: EnrichedOrder }> {
    return apiRequest('/api/student/verify-pickup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async fetchVendorDashboard(): Promise<{
    vendor: Vendor;
    listings: EnrichedFoodListing[];
    orders: EnrichedOrder[];
    categories: FoodCategory[];
    campuses?: Campus[];
    campusLocations?: CampusLocation[];
    stats: {
      activeListings: number;
      soldOutListings: number;
      totalOrders: number;
      pendingOrders: number;
      readyOrders: number;
      completedPickups: number;
      mealsRescued: number;
      totalSales: number;
      availableUnits: number;
    };
    impact: ImpactSummary;
    settings: SystemSettings;
  }> {
    return apiRequest('/api/vendor/dashboard');
  },

  async uploadFoodImage(dataUrl: string, fileName: string): Promise<{ url: string }> {
    return apiRequest('/api/upload', {
      method: 'POST',
      body: JSON.stringify({ dataUrl, fileName }),
    });
  },

  async suggestListingWithAi(food_name: string, notes: string): Promise<{
    description?: string;
    suggestedOriginalPriceRM?: number;
    suggestedDiscountedPriceRM?: number;
    suggestedCategory?: string;
  }> {
    return apiRequest('/api/ai/suggest-listing', {
      method: 'POST',
      body: JSON.stringify({ food_name, notes }),
    });
  },

  async createVendorListing(payload: {
    food_name: string;
    description: string;
    category_id: string;
    image_url: string;
    original_price: number;
    discounted_price: number;
    quantity_available: number;
    pickup_start_at: string;
    pickup_end_at: string;
    status: ListingStatus;
  }): Promise<{ listing: EnrichedFoodListing }> {
    return apiRequest('/api/vendor/listings', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateVendorListing(
    id: string,
    payload: Partial<{
      food_name: string;
      description: string;
      category_id: string;
      image_url: string;
      original_price: number;
      discounted_price: number;
      quantity_available: number;
      pickup_start_at: string;
      pickup_end_at: string;
      status: ListingStatus;
    }>,
  ): Promise<{ listing: EnrichedFoodListing }> {
    return apiRequest(`/api/vendor/listings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async deleteVendorListing(id: string): Promise<void> {
    await apiRequest(`/api/vendor/listings/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async updateVendorProfile(payload: {
    business_name: string;
    description: string;
    location: string;
    contact_phone: string;
    campus_id?: string;
  }): Promise<{ vendor: Vendor }> {
    return apiRequest('/api/vendor/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async updateVendorOrderStatus(orderId: string, next_status: OrderStatus): Promise<{ order: EnrichedOrder }> {
    return apiRequest(`/api/vendor/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ next_status }),
    });
  },

  async verifyPickupCode(payload: {
    pickup_code: string;
    order_number?: string;
    method?: 'code' | 'qr';
    confirm: boolean;
  }): Promise<{ verifiedPreview?: boolean; verified?: boolean; order: EnrichedOrder }> {
    return apiRequest('/api/vendor/verify-pickup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async fetchAdminDashboard(): Promise<{
    students: Profile[];
    vendors: Array<Vendor & { owner_name: string; owner_email: string; owner_status: AccountStatus }>;
    categories: FoodCategory[];
    campuses: Campus[];
    listings: EnrichedFoodListing[];
    orders: EnrichedOrder[];
    impact: ImpactSummary;
    settings: SystemSettings;
    stats: {
      totalStudents: number;
      totalVendors: number;
      pendingVendorApprovals: number;
      totalListings: number;
      activeListings: number;
      totalOrders: number;
      completedPickups: number;
      totalMealsRescued: number;
      estimatedFoodSavedKg: number;
      totalRevenue: number;
    };
  }> {
    return apiRequest('/api/admin/dashboard');
  },

  async setVendorApproval(vendorId: string, approval_status: ApprovalStatus): Promise<{ vendor: Vendor }> {
    return apiRequest(`/api/admin/vendors/${encodeURIComponent(vendorId)}/approval`, {
      method: 'PATCH',
      body: JSON.stringify({ approval_status }),
    });
  },

  async setUserAccountStatus(userId: string, account_status: AccountStatus): Promise<{ user: Profile }> {
    return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ account_status }),
    });
  },

  async createCategory(category_name: string, description: string): Promise<{ category: FoodCategory }> {
    return apiRequest('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify({ category_name, description }),
    });
  },

  async updateCategory(
    id: string,
    payload: Partial<Pick<FoodCategory, 'category_name' | 'description' | 'is_active'>>,
  ): Promise<{ category: FoodCategory }> {
    return apiRequest(`/api/admin/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async removeAdminListing(id: string): Promise<void> {
    await apiRequest(`/api/admin/listings/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async updateSystemSettings(payload: {
    estimated_kg_per_meal: number;
    estimated_co2_per_kg: number;
    platform_contact_email: string;
  }): Promise<{ settings: SystemSettings }> {
    return apiRequest('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
};
