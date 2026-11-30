import { BadRequestException } from '@nestjs/common';
import { isIsoDate } from './time';

export function requireIsoDate(value: string | undefined, field: string): string {
  if (!value || !isIsoDate(value)) throw new BadRequestException(`${field} musí být datum ve formátu RRRR-MM-DD`);
  return value;
}

export function optionalIsoDate(value: string | undefined, field: string): string | undefined {
  return value === undefined ? undefined : requireIsoDate(value, field);
}
