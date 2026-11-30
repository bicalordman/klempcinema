import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, IsPositive } from 'class-validator';
import { AuthUser, CurrentUser } from '../common/decorators';
import { SettingsService } from './settings.service';

export class UpdateSettingsDto {
  @IsOptional() @IsString() @MaxLength(64) timezone?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() @Max(1_000_000_000) accountBalance?: number;
  @IsOptional() @IsString() @Matches(/^[A-Za-z]{3}$/) currency?: string;
  @IsOptional() @IsNumber() @IsIn([1, 2, 3]) @Min(1) @Max(3) maxTradesPerDay?: number;
  @IsOptional() @IsString() @MaxLength(64) telegramChatId?: string;
  @IsOptional() @IsString() @MaxLength(300) discordWebhookUrl?: string;
  @IsOptional() @IsBoolean() notifyReports?: boolean;
}

@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.settings.get(user.id);
  }

  @Put()
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateSettingsDto) {
    return this.settings.update(user.id, dto);
  }

  @Post('tradingview-token')
  async rotate(@CurrentUser() user: AuthUser) {
    const token = await this.settings.rotateTradingViewToken(user.id);
    return { token, webhookPath: `/integrations/tradingview/webhook/${token}`, note: 'Token se zobrazí pouze jednou.' };
  }
}
