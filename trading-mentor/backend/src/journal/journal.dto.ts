import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString,
  Max, MaxLength, Min, MinLength,
} from 'class-validator';

export class CreateTradeDto {
  @IsString() @MinLength(1) @MaxLength(32) instrument!: string;
  @IsIn(['LONG', 'SHORT']) direction!: 'LONG' | 'SHORT';
  @IsOptional() @IsString() @MaxLength(64) setup?: string;
  @Type(() => Date) @IsDate() openedAt!: Date;
  @IsOptional() @Type(() => Date) @IsDate() closedAt?: Date;
  @IsNumber({ maxDecimalPlaces: 6 }) @IsPositive() entryPrice!: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 6 }) @IsPositive() exitPrice?: number;
  @IsNumber({ maxDecimalPlaces: 6 }) @IsPositive() size!: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) fees?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) pnl?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() riskAmount?: number;
  @IsOptional() @IsString() @MaxLength(32) emotionBefore?: string;
  @IsOptional() @IsString() @MaxLength(32) emotionAfter?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) confidence?: number;
  @IsOptional() @IsBoolean() followedPlan?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(32, { each: true }) tags?: string[];
  @IsOptional() @IsString() @MaxLength(4000) notes?: string;
  @IsOptional() @IsBoolean() acknowledgeOverLimit?: boolean;
}

export class UpdateTradeDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(32) instrument?: string;
  @IsOptional() @IsIn(['LONG', 'SHORT']) direction?: 'LONG' | 'SHORT';
  @IsOptional() @IsString() @MaxLength(64) setup?: string;
  @IsOptional() @Type(() => Date) @IsDate() openedAt?: Date;
  @IsOptional() @Type(() => Date) @IsDate() closedAt?: Date;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 6 }) @IsPositive() entryPrice?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 6 }) @IsPositive() exitPrice?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 6 }) @IsPositive() size?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) fees?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) pnl?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() riskAmount?: number;
  @IsOptional() @IsString() @MaxLength(32) emotionBefore?: string;
  @IsOptional() @IsString() @MaxLength(32) emotionAfter?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) confidence?: number;
  @IsOptional() @IsBoolean() followedPlan?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(32, { each: true }) tags?: string[];
  @IsOptional() @IsString() @MaxLength(4000) notes?: string;
}

export class UpsertJournalEntryDto {
  @IsOptional() @IsString() @MaxLength(8000) preMarketPlan?: string;
  @IsOptional() @IsString() @MaxLength(8000) postMarketReview?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) mood?: number;
  @IsOptional() @IsString() @MaxLength(4000) lessons?: string;
}

export class ImportTradesDto {
  @IsString() @MaxLength(64) plugin!: string;
  @IsString() @MinLength(1) @MaxLength(1_000_000) content!: string;
}
