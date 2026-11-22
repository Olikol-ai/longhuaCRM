import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsOptional,
  IsString,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ExamPartDto, ExamRuleDto } from './create-exam.dto';

export class UpdateExamDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  description?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsDateString()
  available_from?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsDateString()
  available_to?: string | null;

  @ApiPropertyOptional({ type: ExamRuleDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ExamRuleDto)
  rule?: ExamRuleDto;

  /**
   * When provided, fully replaces generation parts (blocks) of a draft exam.
   * Order of the array is the new sort_order. Published exams reject this.
   */
  @ApiPropertyOptional({ type: [ExamPartDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ExamPartDto)
  parts?: ExamPartDto[];
}
