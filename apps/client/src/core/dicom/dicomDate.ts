/** A DICOM date (YYYYMMDD) as YYYY-MM-DD, or undefined when it is missing or not a real calendar date. */
export function formatStudyDate(date: string | undefined): string | undefined {
  if (!date || !/^\d{8}$/.test(date)) return undefined;
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(4, 6));
  const day = Number(date.slice(6, 8));
  const check = new Date(Date.UTC(year, month - 1, day));
  const real =
    year >= 1 &&
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day;
  return real ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}` : undefined;
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/** An instant as DICOM date and time in local time, as PS3.3 C.12.1.1.8 has them, with the offset from UTC. */
export function dicomLocalDateTime(at: Date): { date: string; time: string; offsetFromUTC: string } {
  const offset = -at.getTimezoneOffset();
  return {
    date: `${pad(at.getFullYear(), 4)}${pad(at.getMonth() + 1)}${pad(at.getDate())}`,
    time: `${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`,
    offsetFromUTC: `${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}${pad(Math.abs(offset) % 60)}`,
  };
}

/**
 * A DICOM date and time given at an offset from UTC (±HHMM), as local time here. Unchanged when the offset is
 * not known, which means local time, or when there is no complete date and time to convert.
 */
export function toLocalDicomDateTime(date: string, time: string, offsetFromUTC: string | undefined): { date: string; time: string } {
  const offset = /^([+-])(\d{2})(\d{2})$/.exec(offsetFromUTC?.trim() ?? '');
  const day = formatStudyDate(date.trim());
  const clock = /^(\d{2})(\d{2})(\d{2})?/.exec(time.trim());
  if (!offset || !day || !clock) return { date, time };
  const at = new Date(`${day}T${clock[1]}:${clock[2]}:${clock[3] ?? '00'}${offset[1]}${offset[2]}:${offset[3]}`);
  if (Number.isNaN(at.getTime())) return { date, time };
  const local = dicomLocalDateTime(at);
  return { date: local.date, time: local.time };
}
