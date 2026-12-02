/**
 * CPD Session Utility Functions
 */

/**
 * Normalizes session config into an array of session objects
 */
function isTimeRangeString(str) {
  if (!str || typeof str !== 'string') return false;
  const clean = str.trim().toUpperCase();
  if (clean.includes('AM') || clean.includes('PM')) return true;
  if (/\d{1,2}:\d{2}/.test(clean) && (clean.includes('-') || clean.includes('TO'))) return true;
  return false;
}

function isUrlString(str) {
  if (!str || typeof str !== 'string') return false;
  const clean = str.trim().toLowerCase();
  return clean.startsWith('http://') || clean.startsWith('https://');
}

function isStatusString(str) {
  if (!str || typeof str !== 'string') return false;
  const clean = str.trim().toUpperCase();
  return ['SCHEDULE', 'FILLING_FAST', 'SLOT_FULL', 'SESSION_COMPLETED'].includes(clean);
}

function cleanSessionObject(raw, idx, configDefaultOrg) {
  let org   = raw.organiserName || '';
  let name  = raw.sessionName || '';
  let time  = raw.sessionTime || '';
  let link  = raw.tutorialLink || '';
  let status = raw.slotStatus || 'SCHEDULE';
  let teachers = raw.teachersPresent || '';

  // Detect column shift from legacy 7-column layout
  if (isTimeRangeString(name) || isUrlString(time) || isStatusString(link)) {
    const actualName = org;
    const actualTime = name;
    const actualLink = isUrlString(time) ? time : (isUrlString(link) ? link : '');
    const actualStatus = isStatusString(link) ? link : (isStatusString(status) ? status : 'SCHEDULE');

    name = actualName;
    time = actualTime;
    link = actualLink;
    status = actualStatus;
    org = configDefaultOrg || 'Surbhi Tyagi';
  } else if (!org || org === name) {
    org = configDefaultOrg || 'Surbhi Tyagi';
  }

  return {
    id: raw.id || `s_${idx}_${Date.now()}`,
    organiserName: org || 'Surbhi Tyagi',
    sessionName: name || '',
    sessionTime: time || '',
    tutorialLink: link || '',
    slotStatus: status || 'SCHEDULE',
    teachersPresent: teachers || ''
  };
}

export function normalizeSessions(config) {
  if (!config) return [];
  const defaultOrg = config.organiserName || 'Surbhi Tyagi';

  if (Array.isArray(config.sessions) && config.sessions.length > 0) {
    return config.sessions.map((s, idx) => cleanSessionObject(s, idx, defaultOrg));
  }

  if (config.sessionName || config.organiserName) {
    return [cleanSessionObject({
      id: 's_default',
      organiserName: config.organiserName || '',
      sessionName: config.sessionName || '',
      sessionTime: config.sessionTime || '',
      tutorialLink: config.tutorialLink || '',
      slotStatus: config.slotStatus || 'SCHEDULE',
      teachersPresent: config.teachersPresent || ''
    }, 0, defaultOrg)];
  }
  return [];
}

/**
 * Parses time string like "10:00 AM - 11:30 AM" or "02:00 PM" into hours and minutes.
 */
function parseTime12h(timeStr) {
  if (!timeStr) return null;
  const clean = timeStr.trim().toUpperCase();
  const match = clean.match(/(\d{1,2}):?(\d{2})?\s*(AM|PM)?/);
  if (!match) return null;

  let hours = parseInt(match[1], 10);
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const ampm = match[3];

  if (ampm === 'PM' && hours < 12) hours += 12;
  if (ampm === 'AM' && hours === 12) hours = 0;

  return { hours, minutes };
}

/**
 * Checks if a session has automatically ended based on dateStr and sessionTime
 */
export function isSessionExpired(dateStr, sessionTime) {
  if (!dateStr) return false;

  const parts = dateStr.split('-');
  if (parts.length < 3) return false;

  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);

  const now = new Date();
  const todayZero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dateZero = new Date(year, month, day);

  // If the date is strictly in the past, all sessions are expired
  if (dateZero < todayZero) {
    return true;
  }

  // If the date is in the future, sessions are not expired yet
  if (dateZero > todayZero) {
    return false;
  }

  // Same day: check if sessionTime has ended
  if (!sessionTime || !sessionTime.trim()) return false;

  // Extract end time portion if there is a range ("10:00 AM - 11:30 AM" or "10:00 AM to 11:30 AM")
  let endTimeStr = sessionTime;
  if (sessionTime.includes('-')) {
    const rangeParts = sessionTime.split('-');
    endTimeStr = rangeParts[rangeParts.length - 1];
  } else if (sessionTime.toLowerCase().includes('to')) {
    const rangeParts = sessionTime.toLowerCase().split('to');
    endTimeStr = rangeParts[rangeParts.length - 1];
  }

  const parsedTime = parseTime12h(endTimeStr);
  if (!parsedTime) return false;

  const sessionEnd = new Date(year, month, day, parsedTime.hours, parsedTime.minutes, 0);

  return now > sessionEnd;
}

/**
 * Returns effective status for a session considering auto-expiration
 */
export function getSessionEffectiveStatus(dateStr, session) {
  if (!session) return 'SCHEDULE';
  if (session.slotStatus === 'SESSION_COMPLETED') return 'SESSION_COMPLETED';
  if (isSessionExpired(dateStr, session.sessionTime)) {
    return 'SESSION_COMPLETED';
  }
  return session.slotStatus || 'SCHEDULE';
}

export const WEEKDAY_OPTIONS = [
  { value: 0, short: 'Sun', full: 'Sunday' },
  { value: 1, short: 'Mon', full: 'Monday' },
  { value: 2, short: 'Tue', full: 'Tuesday' },
  { value: 3, short: 'Wed', full: 'Wednesday' },
  { value: 4, short: 'Thu', full: 'Thursday' },
  { value: 5, short: 'Fri', full: 'Friday' },
  { value: 6, short: 'Sat', full: 'Saturday' }
];

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export function formatDateKey(year, month1Based, day) {
  const m = month1Based < 10 ? '0' + month1Based : '' + month1Based;
  const d = day < 10 ? '0' + day : '' + day;
  return `${year}-${m}-${d}`;
}

/**
 * Returns all dates in a given (year, monthIndex 0-11) matching selected weekdays (0=Sun..6=Sat).
 */
export function getDatesForWeekdaysInMonth(year, monthIndex, weekdays = [], { skipPast = false } = {}) {
  if (!Array.isArray(weekdays) || weekdays.length === 0) return [];

  const totalDays = new Date(year, monthIndex + 1, 0).getDate();
  const now = new Date();
  const todayZero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const shortMonth = MONTH_NAMES[monthIndex].slice(0, 3);
  const results = [];

  for (let day = 1; day <= totalDays; day++) {
    const cellDate = new Date(year, monthIndex, day);
    const weekday = cellDate.getDay();
    if (!weekdays.includes(weekday)) continue;

    const isPast = cellDate < todayZero;
    if (skipPast && isPast) continue;

    const dateStr = formatDateKey(year, monthIndex + 1, day);
    const shortWeekday = WEEKDAY_OPTIONS[weekday].short;

    results.push({
      dateStr,
      day,
      weekday,
      isPast,
      shortLabel: `${shortWeekday}, ${shortMonth} ${day}`
    });
  }

  return results;
}

/**
 * Merges incoming sessions onto an existing date's session config.
 * - mode === 'replace': replaces all sessions on that date with clones of incomingSessions.
 * - mode === 'append': keeps other existing sessions on that date and updates/appends incomingSessions
 *   without creating duplicates (matched by sessionName + sessionTime + organiserName).
 */
export function mergeSessionsForDate(existingConfig, incomingSessions, mode = 'append', dateStr = '') {
  const cleanIncoming = (incomingSessions || []).map((s, idx) => ({
    id: `s_${dateStr || 'd'}_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    organiserName: (s.organiserName || '').trim() || 'Surbhi Tyagi',
    sessionName: (s.sessionName || '').trim() || 'CPD Session',
    sessionTime: (s.sessionTime || '').trim(),
    tutorialLink: (s.tutorialLink || '').trim(),
    slotStatus: s.slotStatus || 'SCHEDULE',
    teachersPresent: s.teachersPresent || ''
  }));

  if (mode === 'replace') {
    return cleanIncoming;
  }

  const existing = normalizeSessions(existingConfig);
  if (existing.length === 0) {
    return cleanIncoming;
  }

  const merged = existing.map(s => ({ ...s }));
  const makeSignature = (s) => [
    (s.organiserName || '').trim().toLowerCase(),
    (s.sessionName || '').trim().toLowerCase(),
    (s.sessionTime || '').trim().toLowerCase()
  ].join('||');

  cleanIncoming.forEach(ns => {
    const sig = makeSignature(ns);
    const existingIdx = merged.findIndex(es => makeSignature(es) === sig);
    if (existingIdx >= 0) {
      merged[existingIdx] = {
        ...merged[existingIdx],
        organiserName: ns.organiserName,
        sessionName: ns.sessionName,
        sessionTime: ns.sessionTime,
        tutorialLink: ns.tutorialLink,
        slotStatus: ns.slotStatus
      };
    } else {
      merged.push(ns);
    }
  });

  return merged;
}
