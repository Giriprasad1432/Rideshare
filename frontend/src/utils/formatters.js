export function formatTime(dateInput) {
  if (!dateInput) return '--';
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(dateInput) {
  if (!dateInput) return '--';
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDistance(meters) {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return null;
  if (meters < 1000) return `${Math.round(meters)} m away`;
  return `${(meters / 1000).toFixed(1)} km away`;
}

export function getDefaultStartTimeInput(minutesAhead = 30) {
  const now = new Date();
  const target = new Date(now.getTime() + minutesAhead * 60 * 1000);
  // Same-day rideshare: clamp to 23:59 if +minutesAhead crosses midnight
  if (
    target.getFullYear() !== now.getFullYear() ||
    target.getMonth() !== now.getMonth() ||
    target.getDate() !== now.getDate()
  ) {
    return '23:59';
  }
  const hh = String(target.getHours()).padStart(2, '0');
  const mm = String(target.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function buildSameDayStartIso(timeStr) {
  const [rawH, rawM] = String(timeStr || '').split(':');
  const hours = Number(rawH);
  const minutes = Number(rawM);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toISOString();
}

export function isSameDayTimeInPast(timeStr, graceMinutes = 5) {
  const iso = buildSameDayStartIso(timeStr);
  if (!iso) return false;
  return new Date(iso).getTime() < Date.now() - graceMinutes * 60 * 1000;
}

export function toLocalDateTimeInput(dateInput) {
  const date = dateInput ? new Date(dateInput) : new Date();
  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60000);
  return local.toISOString().slice(0, 16);
}

export function getDefaultDepartureInput(minutesAhead = 30) {
  return toLocalDateTimeInput(new Date(Date.now() + minutesAhead * 60 * 1000));
}

