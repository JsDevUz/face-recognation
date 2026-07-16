import { Body, Controller, Headers, Ip, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AdminGuard } from './admin.guard';
import { AuthService } from './auth.service';
import { CreateChallengeDto, CreateEmployeeDto, VerifyChallengeDto } from './dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('employees')
  @UseGuards(AdminGuard)
  createEmployee(@Body() dto: CreateEmployeeDto) { return this.auth.createEmployee(dto); }

  @Post('challenges')
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  createChallenge(@Body() dto: CreateChallengeDto, @Headers('x-admin-key') adminKey?: string) {
    return this.auth.createChallenge(dto, adminKey);
  }

  @Post('verify')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  verify(@Body() dto: VerifyChallengeDto, @Ip() ip: string) { return this.auth.verify(dto, ip); }
}
