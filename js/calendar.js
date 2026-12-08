/* Date and calendar helpers for a static GitHub Pages website.
 * All configured concert times are Dutch local time (Europe/Amsterdam).
 * Missing/invalid times are never replaced with an invented starting time.
 */
const CONCERT_TIME_ZONE = 'Europe/Amsterdam';
const amsterdamDateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: CONCERT_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
const concertDateLabel = new Intl.DateTimeFormat('nl-NL', {
  timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
});

function amsterdamParts(date) {
  return Object.fromEntries(amsterdamDateTime.formatToParts(date)
    .filter(part => part.type !== 'literal')
    .map(part => [part.type, Number(part.value)]));
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function todayStr(now = new Date()) {
  const { year, month, day } = amsterdamParts(now);
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function parseDateParts(dateStr) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  return { y, m, d };
}

function parseDateOnly(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return null;
  const date = new Date(`${dateStr}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateStr ? null : date;
}

function isFuture(dateStr, now = new Date()) {
  return !!parseDateOnly(dateStr) && dateStr >= todayStr(now);
}

function formatConcertDate(dateStr) {
  const date = parseDateOnly(dateStr);
  return date ? concertDateLabel.format(date) : '';
}

function parseTime(timeStr) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(timeStr || '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? { hours, minutes } : null;
}

function getConcertStartDateTime(concert) {
  if (!concert) return null;
  const day = parseDateOnly(concert.date);
  const time = parseTime(concert.tijd);
  if (!day || !time) return null;

  // Interpret a wall-clock time in Amsterdam, not in the visitor's timezone.
  // Correct a UTC guess using Intl's actual offset at the candidate instant.
  // Reject nonexistent local times during the spring DST transition.
  const desired = day.getTime() + (time.hours * 60 + time.minutes) * 60000;
  let candidate = desired;
  for (let i = 0; i < 4; i++) {
    const p = amsterdamParts(new Date(candidate));
    const observed = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const correction = desired - observed;
    if (correction === 0) return new Date(candidate);
    candidate += correction;
  }
  return null;
}

function isConcertInLiveWindow(concert, now = new Date()) {
  const start = getConcertStartDateTime(concert);
  if (!start) return false;
  const from = start.getTime() - 60 * 60000;
  const until = start.getTime() + 180 * 60000;
  return now.getTime() >= from && now.getTime() <= until;
}

function escapeIcsText(text = '') {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function icsUtc(date) {
  return date.toISOString().replace(/[-:]|\.\d{3}/g, '');
}

// RFC 5545 lines are folded at 75 UTF-8 octets (not UTF-16 code units).
function foldIcsLine(line) {
  const encoder = new TextEncoder();
  let result = '', length = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (length + bytes > 75) {
      result += '\r\n ';
      length = 1;
    }
    result += char;
    length += bytes;
  }
  return result;
}

function buildCalendarLinks(concert) {
  const day = parseDateOnly(concert.date);
  if (!day) throw new Error('Ongeldige concertdatum');
  const start = getConcertStartDateTime(concert);
  // Keep the existing estimated duration of 90 minutes for timed events.
  const end = start && new Date(start.getTime() + 90 * 60000);
  const nextDay = new Date(day.getTime() + 86400000);
  const dayValue = concert.date.replace(/-/g, '');
  const nextDayValue = nextDay.toISOString().slice(0, 10).replace(/-/g, '');
  const dateRange = start ? `${icsUtc(start)}/${icsUtc(end)}` : `${dayValue}/${nextDayValue}`;
  const title = String(concert.title || 'Concert');
  const uid = `${concert.date}-${escapeIcsText(title).replace(/[^a-zA-Z0-9]/g, '')}@methartenstem-veenendaal.nl`;
  const location = concert.locatie || 'Veenendaal';
  const details = 'Concert van Met Hart en Stem Veenendaal' +
    (start ? '' : '. Aanvangstijd wordt nog bekendgemaakt.') +
    '\nhttps://concerten.methartenstem-veenendaal.nl/';

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Met Hart en Stem//Concert Agenda//NL',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${icsUtc(new Date())}`,
    start ? `DTSTART:${icsUtc(start)}` : `DTSTART;VALUE=DATE:${dayValue}`,
    end ? `DTEND:${icsUtc(end)}` : `DTEND;VALUE=DATE:${nextDayValue}`,
    `SUMMARY:${escapeIcsText(title)}`,
    `LOCATION:${escapeIcsText(location)}`,
    `DESCRIPTION:${escapeIcsText(details)}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].map(foldIcsLine).join('\r\n') + '\r\n';

  const safeTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const query = new URLSearchParams({
    action: 'TEMPLATE', text: title, dates: dateRange, ctz: CONCERT_TIME_ZONE,
    location, details
  });
  return {
    icsHref: `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`,
    fileName: `${concert.date}-${safeTitle || 'concert'}.ics`,
    googleHref: `https://calendar.google.com/calendar/render?${query}`
  };
}
