import { HomeCareShiftType } from '@prisma/client';

export interface ShiftTimeWindow {
  startDateTime: Date;
  endDateTime: Date;
  serviceDate: Date;
  durationHours: number;
  istDisplayStart: string;
  istDisplayEnd: string;
}

/**
 * Platform operational timezone for all Indian healthcare scheduling
 */
export const OPERATIONAL_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns today's calendar date string in Asia/Kolkata timezone (YYYY-MM-DD)
 */
export function getTodayDateStringIST(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: OPERATIONAL_TIMEZONE });
  return formatter.format(new Date());
}

/**
 * Validates if the given YYYY-MM-DD date is today or in the future in IST.
 */
export function isFutureOrTodayIST(dateString: string): boolean {
  const todayIST = getTodayDateStringIST();
  return dateString >= todayIST;
}

/**
 * Calculates startDateTime and endDateTime for a given service date and shift in Asia/Kolkata.
 * Handles midnight-crossing for NIGHT shift (20:00 IST to 08:00 IST next day).
 */
export function calculateShiftWindow(serviceDateStr: string, shiftType: HomeCareShiftType): ShiftTimeWindow {
  const parts = serviceDateStr.split('-');
  if (parts.length !== 3) {
    throw new Error('Invalid service date format. Expected YYYY-MM-DD');
  }

  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);

  // UTC representation of the service date (00:00:00 UTC)
  const serviceDate = new Date(Date.UTC(year, month - 1, day));

  let startIsoStr = '';
  let endIsoStr = '';
  let durationHours = 6;
  let istDisplayStart = '';
  let istDisplayEnd = '';

  const pad = (n: number) => n.toString().padStart(2, '0');

  switch (shiftType) {
    case HomeCareShiftType.MORNING:
      // 08:00 - 14:00 IST (6 hours)
      startIsoStr = `${year}-${pad(month)}-${pad(day)}T08:00:00+05:30`;
      endIsoStr = `${year}-${pad(month)}-${pad(day)}T14:00:00+05:30`;
      durationHours = 6;
      istDisplayStart = '08:00 AM';
      istDisplayEnd = '02:00 PM';
      break;

    case HomeCareShiftType.EVENING:
      // 14:00 - 20:00 IST (6 hours)
      startIsoStr = `${year}-${pad(month)}-${pad(day)}T14:00:00+05:30`;
      endIsoStr = `${year}-${pad(month)}-${pad(day)}T20:00:00+05:30`;
      durationHours = 6;
      istDisplayStart = '02:00 PM';
      istDisplayEnd = '08:00 PM';
      break;

    case HomeCareShiftType.NIGHT: {
      // 20:00 IST to 08:00 IST next calendar day (12 hours)
      startIsoStr = `${year}-${pad(month)}-${pad(day)}T20:00:00+05:30`;

      // Next calendar day in IST
      const nextDayUtc = new Date(Date.UTC(year, month - 1, day + 1));
      const nextYear = nextDayUtc.getUTCFullYear();
      const nextMonth = nextDayUtc.getUTCMonth() + 1;
      const nextDay = nextDayUtc.getUTCDate();

      endIsoStr = `${nextYear}-${pad(nextMonth)}-${pad(nextDay)}T08:00:00+05:30`;
      durationHours = 12;
      istDisplayStart = '08:00 PM';
      istDisplayEnd = '08:00 AM (Next Day)';
      break;
    }
  }

  const startDateTime = new Date(startIsoStr);
  const endDateTime = new Date(endIsoStr);

  return {
    startDateTime,
    endDateTime,
    serviceDate,
    durationHours,
    istDisplayStart,
    istDisplayEnd,
  };
}
