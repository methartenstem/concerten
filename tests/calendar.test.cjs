// Run with Node.js 18+: node --test tests/calendar.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const code = fs.readFileSync(path.join(__dirname, '../js/calendar.js'), 'utf8');
const ctx = vm.createContext({ Date, Intl, TextEncoder, URLSearchParams });
vm.runInContext(code, ctx);
const { getConcertStartDateTime, isConcertInLiveWindow, buildCalendarLinks, todayStr, parseTime, parseDateOnly } = ctx;
const winter = { date: '2026-12-12', tijd: '19:30', title: 'Kerstconcert', locatie: 'Adventkerk Veenendaal' };
const summer = { date: '2027-06-05', tijd: '19:30', title: 'Slotconcert' };
const untimed = { date: '2027-05-29', title: 'Slotconcert' };
const readIcs = links => decodeURIComponent(links.icsHref.split(',').slice(1).join(',')).replace(/\r\n /g, '');

test('Wintertime is interpreted as CET, independent of visitor timezone', () => {
  assert.equal(getConcertStartDateTime(winter).toISOString(), '2026-12-12T18:30:00.000Z');
});
test('Summertime is interpreted as CEST', () => {
  assert.equal(getConcertStartDateTime(summer).toISOString(), '2027-06-05T17:30:00.000Z');
});
test('Dutch date is used even around UTC midnight', () => {
  assert.equal(todayStr(new Date('2026-12-11T23:30:00Z')), '2026-12-12');
});
test('Absent or invalid starting time cannot activate the live window', () => {
  assert.equal(parseTime(''), null);
  assert.equal(parseTime('24:00'), null);
  assert.equal(parseTime('19:60'), null);
  assert.equal(getConcertStartDateTime(untimed), null);
  assert.equal(isConcertInLiveWindow(untimed, new Date('2027-05-29T18:30:00Z')), false);
});
test('Invalid dates and nonexistent DST times are rejected', () => {
  assert.equal(parseDateOnly('2027-02-29'), null);
  assert.equal(getConcertStartDateTime({ date: '2027-03-28', tijd: '02:30' }), null);
});
test('Live window begins 60 minutes before and ends 180 minutes after start', () => {
  assert.equal(isConcertInLiveWindow(winter, new Date('2026-12-12T17:29:59Z')), false);
  assert.equal(isConcertInLiveWindow(winter, new Date('2026-12-12T17:30:00Z')), true);
  assert.equal(isConcertInLiveWindow(winter, new Date('2026-12-12T21:30:00Z')), true);
  assert.equal(isConcertInLiveWindow(winter, new Date('2026-12-12T21:30:01Z')), false);
});
test('Timed ICS and Google Agenda use absolute UTC instants', () => {
  const links = buildCalendarLinks(winter);
  const ics = readIcs(links);
  assert.match(ics, /DTSTART:20261212T183000Z\r\n/);
  assert.match(ics, /DTEND:20261212T200000Z\r\n/);
  assert.match(ics, /DTSTAMP:\d{8}T\d{6}Z\r\n/);
  assert.equal(new URL(links.googleHref).searchParams.get('dates'), '20261212T183000Z/20261212T200000Z');
});
test('Unknown start time is an all-day placeholder with exclusive end date', () => {
  const links = buildCalendarLinks(untimed);
  const ics = readIcs(links);
  assert.match(ics, /DTSTART;VALUE=DATE:20270529\r\n/);
  assert.match(ics, /DTEND;VALUE=DATE:20270530\r\n/);
  assert.match(ics, /Aanvangstijd wordt nog bekendgemaakt/);
  assert.equal(new URL(links.googleHref).searchParams.get('dates'), '20270529/20270530');
});
test('ICS special characters and UTF-8 line folding are preserved', () => {
  const title = 'Een concert, met muziek; tekst en éénen'.repeat(6);
  const links = buildCalendarLinks({ ...winter, title });
  const raw = decodeURIComponent(links.icsHref.split(',').slice(1).join(','));
  assert.ok(raw.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  assert.ok(readIcs(links).includes('SUMMARY:' + title.replace(/,/g, '\\,').replace(/;/g, '\\;')));
});
