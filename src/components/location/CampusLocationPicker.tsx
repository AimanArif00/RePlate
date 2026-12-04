import { useEffect, useMemo, useRef, useState } from 'react';
import {
  applyRoomPrefix,
  getCollegePrefixesForCampus,
  getLocationsForCampus,
  groupLocationsByZone,
  isOfficialCampusLocation,
  UTHM_CAMPUS_LOCATIONS,
} from '../../lib/uthmLocations';
import type { Campus, CampusLocation } from '../../types/replate';

interface CampusLocationPickerProps {
  mode: 'vendor' | 'student';
  campuses: Campus[];
  locations?: CampusLocation[];
  campusId: string;
  onCampusChange: (campusId: string) => void;
  location: string;
  onLocationChange: (location: string) => void;
  idPrefix: string;
}

const CUSTOM_SENTINEL = '__custom__';

export function CampusLocationPicker({
  mode,
  campuses,
  locations = UTHM_CAMPUS_LOCATIONS,
  campusId,
  onCampusChange,
  location,
  onLocationChange,
  idPrefix,
}: CampusLocationPickerProps) {
  const effectiveCampusId = campusId || campuses[0]?.id || '';
  const campusLocations = useMemo(
    () => getLocationsForCampus(locations, effectiveCampusId),
    [locations, effectiveCampusId],
  );
  const groupedLocations = useMemo(
    () => groupLocationsByZone(campusLocations),
    [campusLocations],
  );
  const officialMatch = useMemo(
    () => isOfficialCampusLocation(location, effectiveCampusId, locations),
    [location, effectiveCampusId, locations],
  );
  const collegePrefixes = useMemo(
    () => getCollegePrefixesForCampus(effectiveCampusId, campuses),
    [effectiveCampusId, campuses],
  );

  const [useCustomMode, setUseCustomMode] = useState<boolean>(() =>
    Boolean(location.trim() && !isOfficialCampusLocation(location, effectiveCampusId, locations)),
  );
  const customInputRef = useRef<HTMLInputElement>(null);

  // Sync custom mode when external value changes (e.g., opening Edit modal or loading saved profile)
  useEffect(() => {
    if (officialMatch) {
      setUseCustomMode(false);
    } else if (location.trim().length > 0) {
      setUseCustomMode(true);
    }
  }, [officialMatch, location]);

  const selectValue = useCustomMode
    ? CUSTOM_SENTINEL
    : officialMatch
      ? officialMatch.name
      : '';

  const handleCampusSelect = (nextCampusId: string) => {
    onCampusChange(nextCampusId);
    const nextLocations = getLocationsForCampus(locations, nextCampusId);
    if (!useCustomMode) {
      // Clear or pick default preset belonging to the newly selected campus
      const stillValid = isOfficialCampusLocation(location, nextCampusId, locations);
      if (!stillValid) {
        onLocationChange(nextLocations[0]?.name ?? '');
      }
    }
  };

  const handleLocationSelect = (val: string) => {
    if (val === CUSTOM_SENTINEL) {
      setUseCustomMode(true);
      if (officialMatch) {
        onLocationChange('');
      }
      setTimeout(() => customInputRef.current?.focus(), 0);
      return;
    }
    setUseCustomMode(false);
    onLocationChange(val);
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-12">
        <div className="sm:col-span-5">
          <label
            htmlFor={`${idPrefix}-campus`}
            className="block text-sm font-medium text-[#292D25]"
          >
            UTHM Campus
          </label>
          <select
            id={`${idPrefix}-campus`}
            value={effectiveCampusId}
            onChange={(e) => handleCampusSelect(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm text-[#292D25] focus:border-[#667653] focus:outline-none"
          >
            {campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.campus_name}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-7">
          <label
            htmlFor={`${idPrefix}-loc-preset`}
            className="block text-sm font-medium text-[#292D25]"
          >
            {mode === 'vendor'
              ? 'Cafeteria / Dining Location'
              : 'Pickup Cafeteria or Custom Spot'}
          </label>
          <select
            id={`${idPrefix}-loc-preset`}
            value={selectValue}
            required={!useCustomMode}
            onChange={(e) => handleLocationSelect(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm text-[#292D25] focus:border-[#667653] focus:outline-none"
          >
            <option value="" disabled>
              Select UTHM location or custom spot...
            </option>
            {groupedLocations.map((group) => (
              <optgroup key={group.zone} label={group.zone}>
                {group.items.map((item) => (
                  <option key={item.id} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value={CUSTOM_SENTINEL}>
              {mode === 'student'
                ? 'Custom Location / Hostel Room (Type exact room or spot)'
                : 'Custom Stall / Cafe Location (Type exact spot)'}
            </option>
          </select>
        </div>
      </div>

      {useCustomMode && (
        <div className="rounded-lg border border-[#E6E1D8] bg-[#F9F6EF] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={`${idPrefix}-loc-custom`}
              className="block text-sm font-medium text-[#292D25]"
            >
              {mode === 'student'
                ? 'Custom Pickup Location or Dorm Room'
                : 'Custom Stall / Dining Location'}
            </label>
            <button
              type="button"
              onClick={() => {
                setUseCustomMode(false);
                onLocationChange(campusLocations[0]?.name ?? '');
              }}
              className="text-xs font-medium text-[#667653] hover:underline whitespace-nowrap shrink-0"
            >
              Choose from UTHM directory instead
            </button>
          </div>

          {mode === 'student' && (
            <div className="space-y-1.5">
              <p className="text-xs text-[#78766D]">
                Quick residential college prefix (tap then add block &amp; room):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {collegePrefixes.map((prefix) => {
                  const isActive = location
                    .trim()
                    .toLowerCase()
                    .startsWith(prefix.toLowerCase());
                  return (
                    <button
                      key={prefix}
                      type="button"
                      onClick={() => {
                        onLocationChange(applyRoomPrefix(location, prefix));
                        customInputRef.current?.focus();
                      }}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'border-[#667653] bg-[#667653] text-white'
                          : 'border-[#E6E1D8] bg-white text-[#292D25] hover:border-[#667653] hover:bg-[#E8DCC8]/40'
                      }`}
                    >
                      {prefix}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <input
            ref={customInputRef}
            id={`${idPrefix}-loc-custom`}
            type="text"
            required
            value={location}
            onChange={(e) => onLocationChange(e.target.value)}
            placeholder={
              mode === 'student'
                ? 'e.g. KKTU Block B, Room B-204 or KKTDI Block C Lobby'
                : 'e.g. Kafeteria PHEP, Stall 4 or He & She FKEE Kiosk'
            }
            className="w-full rounded-lg border border-[#E6E1D8] bg-white px-3 py-2 text-sm text-[#292D25] focus:border-[#667653] focus:outline-none"
          />
          <p className="text-xs text-[#78766D]">
            {mode === 'student'
              ? 'If you are in your hostel room, enter your college, block, and room number so claimers know exactly where to come.'
              : 'Shown on all your food listings so students know where to collect their orders.'}
          </p>
        </div>
      )}
    </div>
  );
}
