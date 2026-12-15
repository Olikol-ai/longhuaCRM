import { BadRequestException, Injectable } from '@nestjs/common';
import { JwtPayload } from '../../auth/auth.service';
import { QuestionType } from '../enums';
import { ExamService } from '../services/exam.service';
import { QuestionAuthoringService } from '../services/question-authoring.service';
import { ReadingTaskService } from '../services/reading-task.service';
import { parseExamTxt, validateExamTxtDraft } from './exam-txt-parser';
import {
  ExamTxtCommitPayload,
  ExamTxtParseResult,
} from './exam-txt-types';

@Injectable()
export class ExamTxtImportService {
  constructor(
    private readonly questions: QuestionAuthoringService,
    private readonly readingTasks: ReadingTaskService,
    private readonly exams: ExamService,
  ) {}

  parse(rawText: string): ExamTxtParseResult {
    return parseExamTxt(rawText);
  }

  async commit(actor: JwtPayload, payload: ExamTxtCommitPayload) {
    const draft: ExamTxtParseResult = {
      examTitle: payload.examTitle,
      examDescription: payload.examDescription ?? null,
      blocks: payload.blocks || [],
      warnings: [],
      errors: [],
      stats: {
        blockCount: payload.blocks?.length || 0,
        itemCount: 0,
        singleChoiceCount: 0,
        freeTextCount: 0,
        readingQuestionCount: 0,
      },
    };
    // Re-run finalize via parse? Use validate on provided structure.
    for (const block of draft.blocks) {
      const items = Array.isArray(block.items) ? block.items : [];
      block.items = items;
      draft.stats.itemCount += items.length;
      if (block.kind === 'single_choice') {
        draft.stats.singleChoiceCount += items.length;
      } else if (block.kind === 'reading') {
        draft.stats.readingQuestionCount += items.length;
      } else {
        draft.stats.freeTextCount += items.length;
      }
      for (const item of items) {
        if (block.kind === 'single_choice') {
          const correct = (item.choices || []).filter((c) => c.isCorrect);
          if (correct.length !== 1) {
            draft.errors.push(
              `Блок «${block.title}», задание ${item.order}: нужен ровно один правильный ответ`,
            );
          }
        } else if (!item.answerKey?.trim()) {
          draft.errors.push(
            `Блок «${block.title}», задание ${item.order}: нет ключа проверки`,
          );
        }
      }
      if (block.kind === 'reading' && !block.readingText?.trim()) {
        draft.errors.push(`Блок «${block.title}»: нет текста для чтения`);
      }
    }

    const critical = validateExamTxtDraft(draft);
    if (critical.length) {
      throw new BadRequestException({
        message: 'Нельзя создать экзамен: есть критические ошибки',
        errors: critical,
      });
    }

    const parts: Array<{
      partKind: 'test' | 'reading';
      title: string;
      description: string | null;
      selectCount: number;
      pool: Array<{ questionId?: string; readingTaskId?: string }>;
    }> = [];

    for (const block of payload.blocks) {
      if (block.kind === 'reading') {
        const created = await this.readingTasks.create(actor, {
          title: block.title || 'Чтение',
          textContent: block.readingText || '',
          instructions: block.instructions,
          questions: block.items.map((item) => ({
            type: item.choices?.length
              ? QuestionType.SingleChoice
              : QuestionType.ShortText,
            stem: item.stem,
            points: 1,
            explanation: item.answerKey || null,
            answers: item.choices?.length
              ? item.choices.map((c, idx) => ({
                  text: c.text || c.label,
                  isCorrect: c.isCorrect,
                  sortOrder: idx,
                }))
              : item.answerKey
                ? [{ text: item.answerKey, isCorrect: true, sortOrder: 0 }]
                : [],
          })),
        });
        const published = await this.readingTasks.publish(actor, created.id);
        parts.push({
          partKind: 'reading',
          title: block.title,
          description: block.instructions,
          selectCount: 1,
          pool: [{ readingTaskId: published.id }],
        });
        continue;
      }

      const questionIds: string[] = [];
      for (const item of block.items) {
        const type =
          block.kind === 'single_choice'
            ? QuestionType.SingleChoice
            : block.kind === 'translation'
              ? QuestionType.Translation
              : QuestionType.ShortText;

        const stem =
          item.grammarHint && block.kind === 'translation'
            ? `${item.stem}\n(использовать: ${item.grammarHint})`
            : item.stem;

        const created = await this.questions.create(actor, {
          type,
          stem,
          points: 1,
          difficulty: 1,
          explanation: item.answerKey || null,
          answers:
            type === QuestionType.SingleChoice
              ? (item.choices || []).map((c, idx) => ({
                  text: c.text || c.label,
                  isCorrect: c.isCorrect,
                  sortOrder: idx,
                }))
              : item.answerKey
                ? [{ text: item.answerKey, isCorrect: true, sortOrder: 0 }]
                : [],
        });
        const published = await this.questions.publish(actor, created.id);
        questionIds.push(published.id);
      }

      parts.push({
        partKind: 'test',
        title: block.title,
        description: block.instructions,
        selectCount: questionIds.length,
        pool: questionIds.map((questionId) => ({ questionId })),
      });
    }

    const exam = await this.exams.create(
      {
        name: payload.examTitle.trim(),
        description: payload.examDescription ?? null,
        parts,
        rule: {
          durationMinutes: payload.durationMinutes ?? 60,
          maxAttempts: payload.maxAttempts ?? 1,
          allowRetake: false,
          allowReview: true,
          showResultAfterSubmit: true,
          autoSubmitOnTimeout: true,
          allowPause: false,
          randomizeQuestions: false,
          randomizeAnswers: false,
          passScorePercent: payload.passScorePercent ?? 60,
          allowNavigation: true,
        },
        createdByUserId: actor.sub,
      },
      actor,
    );

    return {
      examId: exam.id,
      examName: exam.name,
      partsCount: parts.length,
      questionCount: parts
        .filter((p) => p.partKind === 'test')
        .reduce((sum, p) => sum + p.pool.length, 0),
      readingTaskCount: parts.filter((p) => p.partKind === 'reading').length,
    };
  }
}
