-- 005_student_sharing.sql
-- Student-to-Student Food Sharing (Sell or Free Donation) schema, RLS, and RPC updates

-- 1. Extend food_listings for student sharing (sell or free donation)
ALTER TABLE public.food_listings
  ALTER COLUMN vendor_id DROP NOT NULL;

ALTER TABLE public.food_listings
  ADD COLUMN IF NOT EXISTS seller_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS listing_source VARCHAR(25) NOT NULL DEFAULT 'vendor',
  ADD COLUMN IF NOT EXISTS campus_id UUID REFERENCES public.campuses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pickup_location TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS dietary_notes TEXT NOT NULL DEFAULT '';

ALTER TABLE public.food_listings
  DROP CONSTRAINT IF EXISTS food_listings_listing_source_check,
  ADD CONSTRAINT food_listings_listing_source_check
    CHECK (listing_source IN ('vendor', 'student_sale', 'student_donation'));

-- Drop strict vendor-only price constraints and replace with source-aware constraints
ALTER TABLE public.food_listings
  DROP CONSTRAINT IF EXISTS food_listings_original_price_check,
  DROP CONSTRAINT IF EXISTS chk_discounted_lower_than_original,
  DROP CONSTRAINT IF EXISTS chk_food_listing_owner,
  DROP CONSTRAINT IF EXISTS chk_food_listing_pricing_by_source;

ALTER TABLE public.food_listings
  ADD CONSTRAINT chk_food_listing_owner CHECK (
    (listing_source = 'vendor' AND vendor_id IS NOT NULL)
    OR (listing_source IN ('student_sale', 'student_donation') AND seller_id IS NOT NULL)
  ),
  ADD CONSTRAINT chk_food_listing_pricing_by_source CHECK (
    (listing_source = 'vendor' AND original_price > 0 AND discounted_price >= 0 AND discounted_price < original_price)
    OR (listing_source = 'student_sale' AND discounted_price > 0 AND original_price >= 0 AND (original_price = 0 OR discounted_price < original_price))
    OR (listing_source = 'student_donation' AND discounted_price = 0 AND original_price >= 0)
  );

-- 2. Extend orders & reviews for student-to-student handovers
ALTER TABLE public.orders
  ALTER COLUMN vendor_id DROP NOT NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS seller_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS listing_source VARCHAR(25) NOT NULL DEFAULT 'vendor';

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_listing_source_check,
  ADD CONSTRAINT orders_listing_source_check
    CHECK (listing_source IN ('vendor', 'student_sale', 'student_donation'));

ALTER TABLE public.reviews
  ALTER COLUMN vendor_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_listings_seller ON public.food_listings(seller_id);
CREATE INDEX IF NOT EXISTS idx_listings_source ON public.food_listings(listing_source);
CREATE INDEX IF NOT EXISTS idx_orders_seller ON public.orders(seller_id, created_at DESC);

-- 3. Update guard_order_update trigger to support student sharers fulfilling incoming peer orders
CREATE OR REPLACE FUNCTION public.guard_order_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();

  IF v_caller_role = 'admin' THEN
    RETURN NEW;
  END IF;

  IF NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.vendor_id IS DISTINCT FROM OLD.vendor_id
     OR NEW.seller_id IS DISTINCT FROM OLD.seller_id
     OR NEW.listing_source IS DISTINCT FROM OLD.listing_source
     OR NEW.order_number IS DISTINCT FROM OLD.order_number
     OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
     OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
     OR NEW.pickup_code_hash IS DISTINCT FROM OLD.pickup_code_hash THEN
    RAISE EXCEPTION 'Unauthorized: order pricing, ownership, and verification hashes are immutable';
  END IF;

  IF OLD.order_status IN ('picked_up', 'cancelled', 'expired') THEN
    RAISE EXCEPTION 'Completed, cancelled, or expired orders can no longer be modified';
  END IF;

  IF v_caller_role = 'student' AND auth.uid() = OLD.seller_id THEN
    IF NEW.order_status = 'picked_up' OR NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
      RAISE EXCEPTION 'Unauthorized: handover completion must be recorded via verify_pickup_code';
    END IF;
    IF NOT (
      (OLD.order_status = 'pending' AND NEW.order_status IN ('confirmed', 'ready_for_pickup', 'cancelled'))
      OR (OLD.order_status = 'confirmed' AND NEW.order_status IN ('ready_for_pickup', 'cancelled'))
    ) THEN
      RAISE EXCEPTION 'Invalid student sharer order status transition from % to %', OLD.order_status, NEW.order_status;
    END IF;
  ELSIF v_caller_role = 'student' AND auth.uid() = OLD.student_id THEN
    IF NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
      RAISE EXCEPTION 'Unauthorized: students cannot alter payment_status';
    END IF;
    IF NOT (OLD.order_status IN ('pending', 'confirmed') AND NEW.order_status = 'cancelled') THEN
      RAISE EXCEPTION 'Unauthorized: students may only cancel pending or confirmed orders';
    END IF;
  ELSIF v_caller_role = 'vendor' THEN
    IF NEW.order_status = 'picked_up' OR NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
      RAISE EXCEPTION 'Unauthorized: collection and payment must be recorded via verify_pickup_code';
    END IF;
    IF NOT (
      (OLD.order_status = 'pending' AND NEW.order_status IN ('confirmed', 'ready_for_pickup', 'cancelled'))
      OR (OLD.order_status = 'confirmed' AND NEW.order_status IN ('ready_for_pickup', 'cancelled'))
    ) THEN
      RAISE EXCEPTION 'Invalid vendor order status transition from % to %', OLD.order_status, NEW.order_status;
    END IF;
  ELSE
    RAISE EXCEPTION 'Unauthorized order modification';
  END IF;

  RETURN NEW;
END;
$$;

-- 4. Update create_replate_order to support student sellers/donations, block self-orders, and cap free donations at 2 portions per student
CREATE OR REPLACE FUNCTION public.create_replate_order(
  p_vendor_id UUID,
  p_items JSONB,
  p_seller_id UUID DEFAULT NULL,
  p_listing_source VARCHAR DEFAULT 'vendor'
)
RETURNS TABLE (
  order_id UUID,
  order_number VARCHAR,
  pickup_code TEXT,
  total_amount NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id UUID := auth.uid();
  v_student_role TEXT;
  v_student_status TEXT;
  v_item JSONB;
  v_listing public.food_listings%ROWTYPE;
  v_qty INTEGER;
  v_existing_claimed INTEGER;
  v_subtotal NUMERIC(10, 2) := 0;
  v_earliest_deadline TIMESTAMPTZ := NULL;
  v_order_id UUID := gen_random_uuid();
  v_order_num VARCHAR(50);
  v_plain_code TEXT;
  v_code_hash TEXT;
BEGIN
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT role, account_status INTO v_student_role, v_student_status
  FROM public.profiles WHERE id = v_student_id;

  IF v_student_role <> 'student' OR v_student_status <> 'active' THEN
    RAISE EXCEPTION 'Active student account required to place orders';
  END IF;

  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart cannot be empty';
  END IF;

  FOR v_item IN
    SELECT
      (elem->>'food_listing_id')::UUID AS listing_id,
      SUM((elem->>'quantity')::INTEGER)::INTEGER AS total_qty
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY (elem->>'food_listing_id')::UUID
    ORDER BY (elem->>'food_listing_id')::UUID
  LOOP
    v_qty := v_item.total_qty;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Invalid item quantity';
    END IF;

    SELECT * INTO v_listing
    FROM public.food_listings
    WHERE id = v_item.listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Food listing not found';
    END IF;

    IF v_listing.listing_source <> p_listing_source THEN
      RAISE EXCEPTION 'All items in one order must share the same listing source';
    END IF;

    IF p_listing_source = 'vendor' AND v_listing.vendor_id IS DISTINCT FROM p_vendor_id THEN
      RAISE EXCEPTION 'All items in one order must belong to the same vendor';
    END IF;

    IF p_listing_source <> 'vendor' AND v_listing.seller_id IS DISTINCT FROM p_seller_id THEN
      RAISE EXCEPTION 'All items in one order must belong to the same student sharer';
    END IF;

    IF v_listing.seller_id IS NOT NULL AND v_listing.seller_id = v_student_id THEN
      RAISE EXCEPTION 'You cannot reserve or claim your own food listing';
    END IF;

    IF v_listing.status <> 'published' OR v_listing.pickup_end_at <= NOW() THEN
      RAISE EXCEPTION 'Listing "%" is no longer available for pickup', v_listing.food_name;
    END IF;

    IF v_listing.listing_source = 'student_donation' THEN
      SELECT COALESCE(SUM(oi.quantity), 0)::INTEGER INTO v_existing_claimed
      FROM public.order_items oi
      JOIN public.orders o ON o.id = oi.order_id
      WHERE o.student_id = v_student_id
        AND oi.food_listing_id = v_listing.id
        AND o.order_status NOT IN ('cancelled', 'expired');

      IF v_existing_claimed + v_qty > 2 THEN
        RAISE EXCEPTION 'Free donations are limited to 2 portions per student for "%"', v_listing.food_name;
      END IF;
    END IF;

    IF v_listing.quantity_available < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for "%": only % remaining', v_listing.food_name, v_listing.quantity_available;
    END IF;

    v_subtotal := v_subtotal + (v_listing.discounted_price * v_qty);
    IF v_earliest_deadline IS NULL OR v_listing.pickup_end_at < v_earliest_deadline THEN
      v_earliest_deadline := v_listing.pickup_end_at;
    END IF;
  END LOOP;

  v_order_num := 'RP-' || TO_CHAR(NOW(), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));
  v_plain_code := UPPER(SUBSTRING(ENCODE(gen_random_bytes(4), 'hex'), 1, 6));
  v_code_hash := ENCODE(DIGEST(v_plain_code, 'sha256'), 'hex');

  INSERT INTO public.orders (
    id, order_number, student_id, vendor_id, seller_id, listing_source, subtotal, total_amount,
    order_status, payment_method, payment_status, pickup_code_hash, pickup_deadline
  ) VALUES (
    v_order_id, v_order_num, v_student_id,
    CASE WHEN p_listing_source = 'vendor' THEN p_vendor_id ELSE NULL END,
    CASE WHEN p_listing_source = 'vendor' THEN NULL ELSE p_seller_id END,
    p_listing_source,
    v_subtotal, v_subtotal,
    'pending', 'pay_at_pickup', 'pending', v_code_hash, v_earliest_deadline
  );

  FOR v_item IN
    SELECT
      (elem->>'food_listing_id')::UUID AS listing_id,
      SUM((elem->>'quantity')::INTEGER)::INTEGER AS total_qty
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY (elem->>'food_listing_id')::UUID
    ORDER BY (elem->>'food_listing_id')::UUID
  LOOP
    v_qty := v_item.total_qty;
    SELECT * INTO v_listing FROM public.food_listings WHERE id = v_item.listing_id;

    INSERT INTO public.order_items (
      order_id, food_listing_id, food_name_snapshot, unit_price, quantity, subtotal
    ) VALUES (
      v_order_id, v_listing.id, v_listing.food_name, v_listing.discounted_price, v_qty, v_listing.discounted_price * v_qty
    );

    UPDATE public.food_listings
    SET
      quantity_available = quantity_available - v_qty,
      status = CASE WHEN quantity_available - v_qty = 0 THEN 'sold_out' ELSE status END
    WHERE id = v_listing.id;
  END LOOP;

  RETURN QUERY SELECT v_order_id, v_order_num, v_plain_code, v_subtotal;
END;
$$;

-- 5. Update verify_pickup_code to authorize either approved vendor OR owning student sharer
CREATE OR REPLACE FUNCTION public.verify_pickup_code(
  p_order_number VARCHAR,
  p_pickup_code TEXT,
  p_method VARCHAR DEFAULT 'code'
)
RETURNS TABLE (
  verified_order_id UUID,
  order_number VARCHAR,
  total_amount NUMERIC,
  verified_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff_id UUID := auth.uid();
  v_vendor_id UUID;
  v_order public.orders%ROWTYPE;
  v_hash TEXT;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF v_staff_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT id INTO v_vendor_id
  FROM public.vendors
  WHERE owner_id = v_staff_id AND approval_status = 'approved';

  SELECT * INTO v_order
  FROM public.orders
  WHERE orders.order_number = p_order_number
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF NOT (
    (v_vendor_id IS NOT NULL AND v_order.vendor_id = v_vendor_id)
    OR (v_order.seller_id IS NOT NULL AND v_order.seller_id = v_staff_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: this order does not belong to your vendor or sharing account';
  END IF;

  IF v_order.order_status = 'picked_up' THEN
    RAISE EXCEPTION 'Duplicate collection blocked: this order has already been picked up';
  END IF;

  IF v_order.order_status IN ('cancelled', 'expired') THEN
    RAISE EXCEPTION 'Order cannot be collected because its status is %', v_order.order_status;
  END IF;

  v_hash := ENCODE(DIGEST(UPPER(TRIM(p_pickup_code)), 'sha256'), 'hex');
  IF v_hash <> v_order.pickup_code_hash THEN
    RAISE EXCEPTION 'Invalid pickup verification code';
  END IF;

  UPDATE public.orders
  SET order_status = 'picked_up', payment_status = 'paid'
  WHERE id = v_order.id;

  INSERT INTO public.pickup_verifications (order_id, verified_by, verification_method, verified_at)
  VALUES (v_order.id, v_staff_id, p_method, v_now);

  RETURN QUERY SELECT v_order.id, v_order.order_number, v_order.total_amount, v_now;
END;
$$;

-- 6. RLS Policies for student-to-student food sharing
DROP POLICY IF EXISTS "Published non-removed listings readable by everyone, vendors see own, admins see all" ON public.food_listings;
CREATE POLICY "Published non-removed listings readable by everyone, owners and admins see own/all"
  ON public.food_listings FOR SELECT
  USING (
    status IN ('published', 'sold_out', 'expired')
    OR seller_id = auth.uid()
    OR vendor_id IN (SELECT id FROM public.vendors WHERE owner_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Approved vendors insert own food listings" ON public.food_listings;
CREATE POLICY "Approved vendors or active students insert own food listings"
  ON public.food_listings FOR INSERT
  WITH CHECK (
    (
      listing_source = 'vendor'
      AND vendor_id IN (
        SELECT id FROM public.vendors
        WHERE owner_id = auth.uid() AND approval_status = 'approved'
      )
    )
    OR (
      listing_source IN ('student_sale', 'student_donation')
      AND vendor_id IS NULL
      AND seller_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid() AND role = 'student' AND account_status = 'active'
      )
    )
  );

DROP POLICY IF EXISTS "Approved vendors update own food listings or admins manage all" ON public.food_listings;
CREATE POLICY "Approved vendors or owning students update own listings or admins manage all"
  ON public.food_listings FOR UPDATE
  USING (
    vendor_id IN (
      SELECT id FROM public.vendors
      WHERE owner_id = auth.uid() AND approval_status = 'approved'
    )
    OR (
      listing_source IN ('student_sale', 'student_donation')
      AND seller_id = auth.uid()
    )
    OR public.is_admin()
  )
  WITH CHECK (
    vendor_id IN (
      SELECT id FROM public.vendors
      WHERE owner_id = auth.uid() AND approval_status = 'approved'
    )
    OR (
      listing_source IN ('student_sale', 'student_donation')
      AND seller_id = auth.uid()
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Vendors delete own food listings or admins delete all" ON public.food_listings;
CREATE POLICY "Vendors or owning students delete own food listings or admins delete all"
  ON public.food_listings FOR DELETE
  USING (
    seller_id = auth.uid()
    OR vendor_id IN (SELECT id FROM public.vendors WHERE owner_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Students read own orders, vendors read own vendor orders, admins read all" ON public.orders;
CREATE POLICY "Students, student sharers, vendors read own orders, admins read all"
  ON public.orders FOR SELECT
  USING (
    student_id = auth.uid()
    OR seller_id = auth.uid()
    OR vendor_id IN (SELECT id FROM public.vendors WHERE owner_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Vendors update valid order statuses or students cancel pending" ON public.orders;
CREATE POLICY "Vendors, student sharers update statuses or students cancel pending"
  ON public.orders FOR UPDATE
  USING (
    student_id = auth.uid()
    OR seller_id = auth.uid()
    OR vendor_id IN (SELECT id FROM public.vendors WHERE owner_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Order items follow parent order access" ON public.order_items;
CREATE POLICY "Order items follow parent order access"
  ON public.order_items FOR SELECT
  USING (
    order_id IN (
      SELECT id FROM public.orders
      WHERE student_id = auth.uid()
        OR seller_id = auth.uid()
        OR vendor_id IN (SELECT id FROM public.vendors WHERE owner_id = auth.uid())
        OR public.is_admin()
    )
  );

DROP POLICY IF EXISTS "Pickup verifications visible to owning student, vendor, and admin" ON public.pickup_verifications;
CREATE POLICY "Pickup verifications visible to student, sharer, vendor, and admin"
  ON public.pickup_verifications FOR SELECT
  USING (
    order_id IN (
      SELECT id FROM public.orders
      WHERE student_id = auth.uid()
        OR seller_id = auth.uid()
        OR vendor_id IN (SELECT id FROM public.vendors WHERE owner_id = auth.uid())
        OR public.is_admin()
    )
  );

DROP POLICY IF EXISTS "Approved vendors or admins upload food images" ON storage.objects;
CREATE POLICY "Active students, approved vendors, or admins upload food images"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'food-images'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.vendors
        WHERE owner_id = auth.uid() AND approval_status = 'approved'
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid() AND role = 'student' AND account_status = 'active'
      )
    )
  );
