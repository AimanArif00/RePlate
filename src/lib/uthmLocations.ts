import type { Campus, CampusLocation } from '../types/replate';

export const UTHM_MAIN_CAMPUS_ID = '11111111-1111-1111-1111-111111111101';
export const UTHM_PAGOH_CAMPUS_ID = '11111111-1111-1111-1111-111111111102';

export const UTHM_CAMPUS_LOCATIONS: CampusLocation[] = [
  // UTHM Main Campus (Parit Raja) — Central & Academic
  {
    id: '33333333-3333-3333-3333-333333333301',
    campus_id: UTHM_MAIN_CAMPUS_ID,
    zone: 'Central & Academic',
    name: 'Kafeteria Pejabat Hal Ehwal Pelajar (PHEP / HEP)',
  },
  {
    id: '33333333-3333-3333-3333-333333333302',
    campus_id: UTHM_MAIN_CAMPUS_ID,
    zone: 'Central & Academic',
    name: 'Kafeteria Restu',
  },
  {
    id: '33333333-3333-3333-3333-333333333303',
    campus_id: UTHM_MAIN_CAMPUS_ID,
    zone: 'Central & Academic',
    name: 'PTTA Library Café & GoBook Coffee Corner',
  },
  {
    id: '33333333-3333-3333-3333-333333333304',
    campus_id: UTHM_MAIN_CAMPUS_ID,
    zone: 'Central & Academic',
    name: 'He & She Coffee Outlets',
  },
  {
    id: '33333333-3333-3333-3333-333333333305',
    campus_id: UTHM_MAIN_CAMPUS_ID,
    zone: 'Central & Academic',
    name: 'Faculty Cafeterias (FKMP, FKEE, FKAAB, FPTV)',
  },
  // UTHM Main Campus (Parit Raja) — Residential Colleges
  {
    id: '33333333-3333-3333-3333-333333333306',
    campus_id: UTHM_MAIN_CAMPUS_ID,
    zone: 'Residential Colleges',
    name: 'Arked Matahari (KKTSN)',
  },
  {
    id: '33333333-3333-3333-3333-333333333307',
    campus_id: UTHM_MAIN_CAMPUS_ID,
    zone: 'Residential Colleges',
    name: 'Kafeteria Kolej Kediaman Tun Fatimah (KKTF)',
  },
  {
    id: '33333333-3333-3333-3333-333333333308',
    campus_id: UTHM_MAIN_CAMPUS_ID,
    zone: 'Residential Colleges',
    name: 'Kafeteria Kolej Kediaman Tun Dr. Ismail (KKTDI)',
  },
  // UTHM Main Campus (Parit Raja) — Off-Campus Colleges
  {
    id: '33333333-3333-3333-3333-333333333309',
    campus_id: UTHM_MAIN_CAMPUS_ID,
    zone: 'Off-Campus Colleges',
    name: 'Taman Universiti Shoplots (KK Bestari, KK Perwira, KKTU)',
  },
  // UTHM Pagoh Branch Campus
  {
    id: '33333333-3333-3333-3333-333333333310',
    campus_id: UTHM_PAGOH_CAMPUS_ID,
    zone: 'Academic Zone',
    name: 'Cafeteria Kampus',
  },
  {
    id: '33333333-3333-3333-3333-333333333311',
    campus_id: UTHM_PAGOH_CAMPUS_ID,
    zone: 'Residential Zone',
    name: 'Cafeteria Kolej (Kolej Kediaman Pagoh)',
  },
  {
    id: '33333333-3333-3333-3333-333333333312',
    campus_id: UTHM_PAGOH_CAMPUS_ID,
    zone: 'Edu Hub Shared Zone',
    name: 'Shared Facilities Food Courts & Kiosks',
  },
];

export interface RoomPrefixOption {
  label: string;
  campusId: string;
  zone: string;
}

export const ROOM_COLLEGE_PREFIXES: RoomPrefixOption[] = [
  { label: 'KKTDI', campusId: UTHM_MAIN_CAMPUS_ID, zone: 'Residential Colleges' },
  { label: 'KKTF', campusId: UTHM_MAIN_CAMPUS_ID, zone: 'Residential Colleges' },
  { label: 'KKTSN', campusId: UTHM_MAIN_CAMPUS_ID, zone: 'Residential Colleges' },
  { label: 'KK Bestari', campusId: UTHM_MAIN_CAMPUS_ID, zone: 'Off-Campus Colleges' },
  { label: 'KK Perwira', campusId: UTHM_MAIN_CAMPUS_ID, zone: 'Off-Campus Colleges' },
  { label: 'KKTU', campusId: UTHM_MAIN_CAMPUS_ID, zone: 'Off-Campus Colleges' },
  { label: 'Kolej Pagoh', campusId: UTHM_PAGOH_CAMPUS_ID, zone: 'Residential Zone' },
];

export const ALL_PREFIX_LABELS = ROOM_COLLEGE_PREFIXES.map((p) => p.label);

export function getCollegePrefixesForCampus(
  campusId: string | null | undefined,
  campuses: Pick<Campus, 'id' | 'campus_name'>[] = [],
): string[] {
  if (!campusId) return ALL_PREFIX_LABELS;
  const matched = ROOM_COLLEGE_PREFIXES.filter((p) => p.campusId === campusId);
  if (matched.length > 0) return matched.map((p) => p.label);

  const campusName =
    campuses.find((c) => c.id === campusId)?.campus_name.toLowerCase() ?? '';
  if (campusName.includes('pagoh')) {
    return ['Kolej Pagoh'];
  }
  if (campusName.includes('parit raja') || campusName.includes('main')) {
    return ROOM_COLLEGE_PREFIXES.filter((p) => p.campusId === UTHM_MAIN_CAMPUS_ID).map(
      (p) => p.label,
    );
  }
  return ALL_PREFIX_LABELS;
}

export function getLocationsForCampus(
  locations: CampusLocation[],
  campusId: string | null | undefined,
): CampusLocation[] {
  const pool = locations.length > 0 ? locations : UTHM_CAMPUS_LOCATIONS;
  if (!campusId || campusId === 'all') return pool;
  return pool.filter((loc) => loc.campus_id === campusId);
}

export function groupLocationsByZone(
  locations: CampusLocation[],
): Array<{ zone: string; items: CampusLocation[] }> {
  const map = new Map<string, CampusLocation[]>();
  for (const loc of locations) {
    const existing = map.get(loc.zone);
    if (existing) {
      existing.push(loc);
    } else {
      map.set(loc.zone, [loc]);
    }
  }
  return Array.from(map.entries()).map(([zone, items]) => ({ zone, items }));
}

export function isOfficialCampusLocation(
  locationName: string,
  campusId?: string | null,
  locations: CampusLocation[] = UTHM_CAMPUS_LOCATIONS,
): CampusLocation | null {
  const normalized = locationName.trim().toLowerCase();
  if (!normalized) return null;
  const pool = getLocationsForCampus(locations, campusId);
  return pool.find((loc) => loc.name.toLowerCase() === normalized) ?? null;
}

export function inferLocationZone(
  locationText: string,
  campusId?: string | null,
  locations: CampusLocation[] = UTHM_CAMPUS_LOCATIONS,
): string {
  const normalized = locationText.trim().toLowerCase();
  if (!normalized) return '';

  const pool = getLocationsForCampus(locations, campusId);
  const exact = pool.find((loc) => loc.name.toLowerCase() === normalized);
  if (exact) return exact.zone;

  const startsWithMatch = pool.find((loc) => normalized.startsWith(loc.name.toLowerCase()));
  if (startsWithMatch) return startsWithMatch.zone;

  for (const prefix of ROOM_COLLEGE_PREFIXES) {
    if (normalized.includes(prefix.label.toLowerCase())) {
      return prefix.zone;
    }
  }
  if (normalized.includes('phep') || normalized.includes('hep') || normalized.includes('restu') || normalized.includes('ptta') || normalized.includes('gobook') || normalized.includes('he & she') || normalized.includes('fkmp') || normalized.includes('fkee') || normalized.includes('fkaab') || normalized.includes('fptv')) {
    return 'Central & Academic';
  }
  if (normalized.includes('taman universiti')) {
    return 'Off-Campus Colleges';
  }
  if (normalized.includes('ark') || normalized.includes('matahari')) {
    return 'Residential Colleges';
  }
  if (normalized.includes('edu hub') || normalized.includes('shared facilities')) {
    return 'Edu Hub Shared Zone';
  }
  return '';
}

export function applyRoomPrefix(currentLocation: string, prefix: string): string {
  const trimmed = currentLocation.trim();
  if (!trimmed) {
    return `${prefix} `;
  }
  const sortedPrefixes = [...ALL_PREFIX_LABELS].sort((a, b) => b.length - a.length);
  for (const existing of sortedPrefixes) {
    const regex = new RegExp(`^${existing.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+|\\b)`, 'i');
    if (regex.test(trimmed)) {
      const remainder = trimmed.replace(regex, '').trim();
      return remainder ? `${prefix} ${remainder}` : `${prefix} `;
    }
  }
  return `${prefix} ${trimmed}`;
}
