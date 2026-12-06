import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class GrantExtraAttemptDto {
  @ApiPropertyOptional({
    description:
      'Learner user id. Required for group/course assignments; optional for individual student targets.',
  })
  @IsOptional()
  @IsUUID()
  user_id?: string;

  @ApiPropertyOptional({
    description:
      'Student profile id. Resolved to user_id when user_id is omitted.',
  })
  @IsOptional()
  @IsUUID()
  student_id?: string;
}
