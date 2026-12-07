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
