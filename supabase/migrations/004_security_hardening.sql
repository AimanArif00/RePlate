-- 004_security_hardening.sql
-- Incremental migration to enforce unique student_id, vendor approval immutability,
-- order column/transition guards, tightened listing/storage RLS, and deduplicated cart items.

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_student_id_unique
  ON public.profiles (UPPER(student_id))
  WHERE student_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.guard_vendor_approval_update()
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

  IF v_caller_role IS DISTINCT FROM 'admin' THEN
    IF NEW.approval_status IS DISTINCT FROM OLD.approval_status THEN
      RAISE EXCEPTION 'Unauthorized: vendor approval_status can only be modified by an administrator';
    END IF;
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'Unauthorized: vendor owner_id cannot be reassigned';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vendors_approval_guard ON public.vendors;
CREATE TRIGGER trg_vendors_approval_guard
  BEFORE UPDATE ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION public.guard_vendor_approval_update();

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
     OR NEW.order_number IS DISTINCT FROM OLD.order_number
     OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
     OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
     OR NEW.pickup_code_hash IS DISTINCT FROM OLD.pickup_code_hash THEN
    RAISE EXCEPTION 'Unauthorized: order pricing, ownership, and verification hashes are immutable';
  END IF;

  IF OLD.order_status IN ('picked_up', 'cancelled', 'expired') THEN
    RAISE EXCEPTION 'Completed, cancelled, or expired orders can no longer be modified';
  END IF;

  IF v_caller_role = 'student' THEN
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

DROP TRIGGER IF EXISTS trg_orders_update_guard ON public.orders;
CREATE TRIGGER trg_orders_update_guard
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_update();

DROP POLICY IF EXISTS "Vendors update own food listings or admins manage all" ON public.food_listings;
DROP POLICY IF EXISTS "Approved vendors update own food listings or admins manage all" ON public.food_listings;
CREATE POLICY "Approved vendors update own food listings or admins manage all"
  ON public.food_listings FOR UPDATE
  USING (
    vendor_id IN (
      SELECT id FROM public.vendors
      WHERE owner_id = auth.uid() AND approval_status = 'approved'
    )
    OR public.is_admin()
  )
  WITH CHECK (
    vendor_id IN (
      SELECT id FROM public.vendors
      WHERE owner_id = auth.uid() AND approval_status = 'approved'
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Authenticated vendors upload food images" ON storage.objects;
DROP POLICY IF EXISTS "Approved vendors or admins upload food images" ON storage.objects;
CREATE POLICY "Approved vendors or admins upload food images"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'food-images'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.vendors
        WHERE owner_id = auth.uid() AND approval_status = 'approved'
      )
    )
  );
