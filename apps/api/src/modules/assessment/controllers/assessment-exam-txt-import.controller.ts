import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { IsArray, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { JwtPayload } from '../../auth/auth.service';
import { ExamTxtImportService } from '../txt-import/exam-txt-import.service';
import type { ExamTxtBlock } from '../txt-import/exam-txt-types';

class ParseTxtDto {
  @IsString()
  text!: string;
}

/**
 * Nested block/item trees are validated in ExamTxtImportService.
 * Do not use @ValidateNested/@Type(() => Object) here: global whitelist
 * would strip undeclared nested fields (items, choices, answerKey, …).
 */
class CommitTxtDto {
  @IsString()
  examTitle!: string;

  @IsOptional()
  @IsString()
  examDescription?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  durationMinutes?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  passScorePercent?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxAttempts?: number;

  @IsArray()
  blocks!: ExamTxtBlock[];
}

@Controller('assessment/exams/import-txt')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'teacher')
export class AssessmentExamTxtImportController {
  constructor(private readonly importService: ExamTxtImportService) {}

  @Post('parse')
  parse(@Body() body: ParseTxtDto) {
    return this.importService.parse(body.text ?? '');
  }

  @Post('commit')
  commit(@CurrentUser() user: JwtPayload, @Body() body: CommitTxtDto) {
    return this.importService.commit(user, {
      examTitle: body.examTitle,
      examDescription: body.examDescription,
      durationMinutes: body.durationMinutes,
      passScorePercent: body.passScorePercent,
      maxAttempts: body.maxAttempts,
      blocks: body.blocks,
    });
  }
}
