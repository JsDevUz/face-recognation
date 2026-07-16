import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsNotEmpty, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export const ACTIONS = ['TURN_LEFT', 'TURN_RIGHT', 'BLINK', 'SMILE'] as const;
export type FaceAction = typeof ACTIONS[number];

export class CreateEmployeeDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{2,64}$/) employeeCode!: string;
  @IsString() @IsNotEmpty() @MaxLength(160) displayName!: string;
}

export class CreateChallengeDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{2,64}$/) employeeCode!: string;
  @IsIn(['enroll', 'login']) kind!: 'enroll' | 'login';
}

export class EvidenceStepDto {
  @IsIn(ACTIONS) action!: FaceAction;
  @IsArray() @ArrayMinSize(4) @ArrayMaxSize(10)
  @IsString({ each: true }) @MaxLength(400_000, { each: true }) frames!: string[];
}

export class VerifyChallengeDto {
  @IsUUID() challengeId!: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{32,128}$/) nonce!: string;
  @IsArray() @ArrayMinSize(3) @ArrayMaxSize(4)
  @ValidateNested({ each: true }) @Type(() => EvidenceStepDto) steps!: EvidenceStepDto[];
}
