-- 006_uthm_locations.sql
-- Official UTHM Campus & Cafeteria Directory + Zone metadata

UPDATE public.campuses
SET campus_name = 'UTHM Main Campus (Parit Raja)',
    location = 'Parit Raja, Batu Pahat, Johor'
WHERE id = '11111111-1111-1111-1111-111111111101';

UPDATE public.campuses
SET campus_name = 'UTHM Pagoh Branch Campus',
    location = 'Pagoh Higher Education Hub, Muar, Johor'
WHERE id = '11111111-1111-1111-1111-111111111102';

INSERT INTO public.campuses (id, campus_name, location)
VALUES
  ('11111111-1111-1111-1111-111111111101', 'UTHM Main Campus (Parit Raja)', 'Parit Raja, Batu Pahat, Johor'),
  ('11111111-1111-1111-1111-111111111102', 'UTHM Pagoh Branch Campus', 'Pagoh Higher Education Hub, Muar, Johor')
ON CONFLICT (id) DO UPDATE
SET campus_name = EXCLUDED.campus_name,
    location = EXCLUDED.location;

CREATE TABLE IF NOT EXISTS public.campus_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_id UUID NOT NULL REFERENCES public.campuses(id) ON DELETE CASCADE,
  zone TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (campus_id, name)
);

ALTER TABLE public.campus_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Campus locations readable by everyone" ON public.campus_locations;
CREATE POLICY "Campus locations readable by everyone"
  ON public.campus_locations FOR SELECT
  USING (true);

INSERT INTO public.campus_locations (id, campus_id, zone, name, sort_order)
VALUES
  ('33333333-3333-3333-3333-333333333301', '11111111-1111-1111-1111-111111111101', 'Central & Academic', 'Kafeteria Pejabat Hal Ehwal Pelajar (PHEP / HEP)', 1),
  ('33333333-3333-3333-3333-333333333302', '11111111-1111-1111-1111-111111111101', 'Central & Academic', 'Kafeteria Restu', 2),
  ('33333333-3333-3333-3333-333333333303', '11111111-1111-1111-1111-111111111101', 'Central & Academic', 'PTTA Library Café & GoBook Coffee Corner', 3),
  ('33333333-3333-3333-3333-333333333304', '11111111-1111-1111-1111-111111111101', 'Central & Academic', 'He & She Coffee Outlets', 4),
  ('33333333-3333-3333-3333-333333333305', '11111111-1111-1111-1111-111111111101', 'Central & Academic', 'Faculty Cafeterias (FKMP, FKEE, FKAAB, FPTV)', 5),
  ('33333333-3333-3333-3333-333333333306', '11111111-1111-1111-1111-111111111101', 'Residential Colleges', 'Arked Matahari (KKTSN)', 6),
  ('33333333-3333-3333-3333-333333333307', '11111111-1111-1111-1111-111111111101', 'Residential Colleges', 'Kafeteria Kolej Kediaman Tun Fatimah (KKTF)', 7),
  ('33333333-3333-3333-3333-333333333308', '11111111-1111-1111-1111-111111111101', 'Residential Colleges', 'Kafeteria Kolej Kediaman Tun Dr. Ismail (KKTDI)', 8),
  ('33333333-3333-3333-3333-333333333309', '11111111-1111-1111-1111-111111111101', 'Off-Campus Colleges', 'Taman Universiti Shoplots (KK Bestari, KK Perwira, KKTU)', 9),
  ('33333333-3333-3333-3333-333333333310', '11111111-1111-1111-1111-111111111102', 'Academic Zone', 'Cafeteria Kampus', 10),
  ('33333333-3333-3333-3333-333333333311', '11111111-1111-1111-1111-111111111102', 'Residential Zone', 'Cafeteria Kolej (Kolej Kediaman Pagoh)', 11),
  ('33333333-3333-3333-3333-333333333312', '11111111-1111-1111-1111-111111111102', 'Edu Hub Shared Zone', 'Shared Facilities Food Courts & Kiosks', 12)
ON CONFLICT (id) DO UPDATE
SET campus_id = EXCLUDED.campus_id,
    zone = EXCLUDED.zone,
    name = EXCLUDED.name,
    sort_order = EXCLUDED.sort_order;
