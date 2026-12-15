import { IsArray, IsOptional, IsUUID } from 'class-validator';

export class AckNotificationsDto {
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  awardIds?: string[];
}
