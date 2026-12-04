import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRoomPrefix,
  getCollegePrefixesForCampus,
  getLocationsForCampus,
  groupLocationsByZone,
  inferLocationZone,
  isOfficialCampusLocation,
  UTHM_CAMPUS_LOCATIONS,
  UTHM_MAIN_CAMPUS_ID,
  UTHM_PAGOH_CAMPUS_ID,
} from './uthmLocations';

test('UTHM directory contains 9 Parit Raja locations and 3 Pagoh locations with KKTU included', () => {
  assert.equal(UTHM_CAMPUS_LOCATIONS.length, 12);
  const mainLocs = getLocationsForCampus(UTHM_CAMPUS_LOCATIONS, UTHM_MAIN_CAMPUS_ID);
  const pagohLocs = getLocationsForCampus(UTHM_CAMPUS_LOCATIONS, UTHM_PAGOH_CAMPUS_ID);
  assert.equal(mainLocs.length, 9);
  assert.equal(pagohLocs.length, 3);
  assert.ok(
    mainLocs.some((l) => l.name.includes('KK Bestari, KK Perwira, KKTU')),
    'Expected Taman Universiti Shoplots entry to include KKTU',
  );

  const mainGroups = groupLocationsByZone(mainLocs);
  assert.deepEqual(
    mainGroups.map((g) => g.zone),
    ['Central & Academic', 'Residential Colleges', 'Off-Campus Colleges'],
  );

  const pagohGroups = groupLocationsByZone(pagohLocs);
  assert.deepEqual(
    pagohGroups.map((g) => g.zone),
    ['Academic Zone', 'Residential Zone', 'Edu Hub Shared Zone'],
  );
});

test('getCollegePrefixesForCampus includes KKTU for Parit Raja and Kolej Pagoh for Pagoh', () => {
  const mainPrefixes = getCollegePrefixesForCampus(UTHM_MAIN_CAMPUS_ID);
  assert.ok(mainPrefixes.includes('KKTDI'));
  assert.ok(mainPrefixes.includes('KKTF'));
  assert.ok(mainPrefixes.includes('KKTSN'));
  assert.ok(mainPrefixes.includes('KK Bestari'));
  assert.ok(mainPrefixes.includes('KK Perwira'));
  assert.ok(mainPrefixes.includes('KKTU'));

  const pagohPrefixes = getCollegePrefixesForCampus(UTHM_PAGOH_CAMPUS_ID);
  assert.deepEqual(pagohPrefixes, ['Kolej Pagoh']);
});

test('inferLocationZone identifies both official locations and custom college room pickups', () => {
  assert.equal(
    inferLocationZone('Kafeteria Restu', UTHM_MAIN_CAMPUS_ID),
    'Central & Academic',
  );
  assert.equal(
    inferLocationZone('KKTU Block B, Room B-204', UTHM_MAIN_CAMPUS_ID),
    'Off-Campus Colleges',
  );
  assert.equal(
    inferLocationZone('KKTDI Block C-108', UTHM_MAIN_CAMPUS_ID),
    'Residential Colleges',
  );
  assert.equal(
    inferLocationZone('Kolej Pagoh Block A-302', UTHM_PAGOH_CAMPUS_ID),
    'Residential Zone',
  );
  assert.equal(
    isOfficialCampusLocation('Arked Matahari (KKTSN)', UTHM_MAIN_CAMPUS_ID)?.zone,
    'Residential Colleges',
  );
  assert.equal(
    isOfficialCampusLocation('KKTU Block B, Room B-204', UTHM_MAIN_CAMPUS_ID),
    null,
  );
});

test('applyRoomPrefix cleanly prepends or swaps college prefixes without duplicating', () => {
  assert.equal(applyRoomPrefix('', 'KKTU'), 'KKTU ');
  assert.equal(applyRoomPrefix('Block B, Room 204', 'KKTU'), 'KKTU Block B, Room 204');
  assert.equal(applyRoomPrefix('KKTDI Block B, Room 204', 'KKTU'), 'KKTU Block B, Room 204');
  assert.equal(applyRoomPrefix('KK Bestari Block 2', 'KKTU'), 'KKTU Block 2');
});
