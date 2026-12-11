import { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { isPrismaUniqueConstraintError, prisma } from '../../database/prisma.js';

const weeklyScheduleSchema = z.object({
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  slotMinutes: z.literal(30),
  capacity: z.number().int().min(1).max(50),
  timezone: z.literal('Asia/Kolkata'),
}).strict();

type Actor = { userId: string; role: string };
type Schedule = z.infer<typeof weeklyScheduleSchema>;

function indiaDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return { year: Number(get('year')), month: Number(get('month')), day: Number(get('day')) };
}

function addCalendarDays(parts: { year: number; month: number; day: number }, offset: number) {
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offset));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}

function dateKey(p: { year: number; month: number; day: number }) {
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function parseSchedule(raw: string | null): Schedule | null {
  if (!raw) return null;
  try {
    const parsed = weeklyScheduleSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function generateNextSixtyDays(profileId: string, schedule: Schedule) {
  const now = new Date();
  const today = indiaDateParts(now);
  const target = new Map<string, { start: Date; end: Date }>();
  for (let offset = 0; offset < 60; offset += 1) {
    const day = addCalendarDays(today, offset);
    if (!schedule.daysOfWeek.includes(day.weekday)) continue;
    const date = dateKey(day);
    const [startHour, startMinute] = schedule.startTime.split(':').map(Number);
    const [endHour, endMinute] = schedule.endTime.split(':').map(Number);
    const startTotal = startHour * 60 + startMinute;
    const endTotal = endHour * 60 + endMinute;
    for (let minute = startTotal; minute + schedule.slotMinutes <= endTotal; minute += schedule.slotMinutes) {
      const sh = String(Math.floor(minute / 60)).padStart(2, '0');
      const sm = String(minute % 60).padStart(2, '0');
      const end = minute + schedule.slotMinutes;
      const eh = String(Math.floor(end / 60)).padStart(2, '0');
      const em = String(end % 60).padStart(2, '0');
      const slotStart = new Date(`${date}T${sh}:${sm}:00+05:30`);
      const slotEnd = new Date(`${date}T${eh}:${em}:00+05:30`);
      if (slotStart <= now) continue;
      target.set(`${slotStart.toISOString()}|${slotEnd.toISOString()}`, { start: slotStart, end: slotEnd });
    }
  }

  const horizonEnd = new Date(now.getTime() + 61 * 24 * 60 * 60 * 1000);
  const existing = await prisma.partnerAvailabilitySlot.findMany({
    where: { partnerProfileId: profileId, serviceCatalogId: null, slotStartTime: { gte: now, lte: horizonEnd } },
  });
  const byKey = new Map(existing.map((slot) => [`${slot.slotStartTime.toISOString()}|${slot.slotEndTime.toISOString()}`, slot]));
  const createRows: Array<{ partnerProfileId: string; serviceCatalogId: null; slotStartTime: Date; slotEndTime: Date; maxConcurrentCapacity: number; bookedCount: number; isBlocked: boolean }> = [];
  const reopenIds: string[] = [];
  for (const [key, slot] of target) {
    const prior = byKey.get(key);
    if (!prior) {
      createRows.push({ partnerProfileId: profileId, serviceCatalogId: null, slotStartTime: slot.start, slotEndTime: slot.end, maxConcurrentCapacity: schedule.capacity, bookedCount: 0, isBlocked: false });
    } else if (prior.bookedCount === 0 && !prior.isBlocked && prior.maxConcurrentCapacity !== schedule.capacity) {
      reopenIds.push(prior.id);
    }
  }

  const targetKeys = new Set(target.keys());
  const staleIds = existing.filter((slot) =>
    slot.bookedCount === 0 &&
    !targetKeys.has(`${slot.slotStartTime.toISOString()}|${slot.slotEndTime.toISOString()}`) &&
    !slot.isBlocked
  ).map((slot) => slot.id);

  if (staleIds.length) {
    await prisma.partnerAvailabilitySlot.updateMany({ where: { id: { in: staleIds }, bookedCount: 0 }, data: { isBlocked: true } });
  }
  if (reopenIds.length) {
    await prisma.partnerAvailabilitySlot.updateMany({ where: { id: { in: reopenIds }, bookedCount: 0 }, data: { isBlocked: false, maxConcurrentCapacity: schedule.capacity } });
  }
  for (let offset = 0; offset < createRows.length; offset += 25) {
    const batch = createRows.slice(offset, offset + 25);
    await Promise.all(batch.map(async (row) => {
      try {
        await prisma.partnerAvailabilitySlot.create({ data: row });
      } catch (error) {
        if (!isPrismaUniqueConstraintError(error)) throw error;
      }
    }));
  }
  return { generatedSlots: createRows.length + reopenIds.length, horizonDays: 60 };
}

export async function saveLabWeeklySchedule(actor: Actor, rawInput: unknown) {
  const parsed = weeklyScheduleSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(parsed.error.issues[0]?.message || 'Invalid weekly schedule', 422, ErrorCodes.VALIDATION_ERROR);
  }
  const schedule = parsed.data;
  const start = Number(schedule.startTime.slice(0, 2)) * 60 + Number(schedule.startTime.slice(3));
  const end = Number(schedule.endTime.slice(0, 2)) * 60 + Number(schedule.endTime.slice(3));
  if (end <= start || (end - start) % 30 !== 0) {
    throw new AppError('Closing time must be later than opening time and the working window must fit 30-minute slots.', 422, ErrorCodes.VALIDATION_ERROR);
  }
  const profile = await prisma.partnerProfile.findUnique({ where: { userId: actor.userId } });
  if (!profile || profile.partnerCategory !== 'LABORATORY' || profile.verificationStatus !== 'VERIFIED_APPROVED') {
    throw new AppError('Only an approved laboratory partner can configure a weekly schedule.', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
  }
  const approvedServices = await prisma.partnerServiceCatalog.count({
    where: { partnerProfileId: profile.id, approvalStatus: 'APPROVED', isActive: true },
  });
  if (!approvedServices) {
    throw new AppError('Add at least one Admin-approved active lab test before publishing weekly availability.', 422, ErrorCodes.VALIDATION_ERROR);
  }
  await prisma.partnerProfile.update({
    where: { id: profile.id },
    data: { weeklyScheduleJson: JSON.stringify(schedule) },
  });
  return generateNextSixtyDays(profile.id, schedule);
}

export async function ensureLabWeeklyScheduleHorizon(actor: Actor) {
  const profile = await prisma.partnerProfile.findUnique({ where: { userId: actor.userId } });
  if (!profile || profile.partnerCategory !== 'LABORATORY' || profile.verificationStatus !== 'VERIFIED_APPROVED') {
    return { generatedSlots: 0, horizonDays: 60 };
  }
  const schedule = parseSchedule(profile.weeklyScheduleJson);
  if (!schedule) return { generatedSlots: 0, horizonDays: 60 };
  return generateNextSixtyDays(profile.id, schedule);
}
