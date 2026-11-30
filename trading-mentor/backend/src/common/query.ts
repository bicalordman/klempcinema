import { BadRequestException } from '@nestjs/common';
import { optionalIsoDate } from './dto';
import { addDays, diffDays } from './time';

export const MAX_RANGE_DAYS = 800;

export function resolveRange(from: string | undefined, to: string | undefined, today: string, defaultDays = 30): { from: string; to: string } {
  const end = optionalIsoDate(to, 'to') ?? today;
  const start = optionalIsoDate(from, 'from') ?? addDays(end, -(defaultDays - 1));
  if (start > end) throw new BadRequestException('from nesmí být po to');
  if (diffDays(start, end) > MAX_RANGE_DAYS) throw new BadRequestException(`Rozsah je omezen na ${MAX_RANGE_DAYS} dní`);
  return { from: start, to: end };
}
