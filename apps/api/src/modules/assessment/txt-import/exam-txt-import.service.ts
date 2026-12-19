import { BadRequestException, Injectable } from '@nestjs/common';
import { JwtPayload } from '../../auth/auth.service';
import { QuestionType } from '../enums';
import { ExamService } from '../services/exam.service';
import { QuestionAuthoringService } from '../services/question-authoring.service';
import { ReadingTaskService } from '../services/reading-task.service';
import { parseExamTxt, splitAnswerAlternatives, validateExamTxtDraft } from './exam-txt-parser';
import {
  ExamTxtBlock,
  ExamTxtCommitPayload,
  ExamTxtItem,
  ExamTxtParseResult,
  ExamTxtReadingPassage,
} from './exam-txt-types';

function alternativesOf(item: ExamTxtItem): string[] {
  if (item.answerAlternatives?.length) {
    return item.answerAlternatives.map((value) => value.trim()).filter(Boolean);
  }
  if (item.answerKey?.trim()) {
    return splitAnswerAlternatives(item.answerKey);
  }
  return [];
}

function freeTextAnswers(item: ExamTxtItem) {
  return alternativesOf(item).map((text, sortOrder) => ({
    text,
    isCorrect: true,
    sortOrder,
  }));
}

function translationStem(item: ExamTxtItem): string {
  if (!item.grammarHint) return item.stem;
  if (item.stem.includes(item.grammarHint)) return item.stem;
  return `${item.stem}\n(использовать: ${item.grammarHint})`;
}

function readingPassagesOf(block: ExamTxtBlock): ExamTxtReadingPassage[] {
  if (block.readingPassages?.length) return block.readingPassages;
  return [
    {
      id: `${block.id || 'block'}_text_1`,
      order: 1,
      title: block.title || 'Чтение',
      titleZh: null,
      titleRu: null,
      text: block.readingText || '',
      items: block.items || [],
      warnings: [],
      errors: [],
    },
  ];
}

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
        readingPassageCount: 0,
      },
    };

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

      if (block.kind === 'reading') {
        const passages = readingPassagesOf(block);
        draft.stats.readingPassageCount =
          (draft.stats.readingPassageCount || 0) + passages.length;
        for (const passage of passages) {
          if (!passage.text?.trim()) {
            draft.errors.push(
              `Блок «${block.title}», текст ${passage.order}: нет текста для чтения`,
            );
          }
          const passageItems = Array.isArray(passage.items) ? passage.items : [];
          if (!passageItems.length) {
            draft.errors.push(
              `Блок «${block.title}», текст ${passage.order}: нет вопросов`,
            );
          }
          for (const item of passageItems) {
            if (!alternativesOf(item).length && !item.choices?.length) {
              draft.errors.push(
                `Блок «${block.title}», текст ${passage.order}, задание ${item.order}: нет ключа проверки`,
              );
            }
          }
        }
        continue;
      }

      for (const item of items) {
        if (block.kind === 'single_choice') {
          const correct = (item.choices || []).filter((choice) => choice.isCorrect);
          if (correct.length !== 1) {
            draft.errors.push(
              `Блок «${block.title}», задание ${item.order}: нужен ровно один правильный ответ`,
            );
          }
        } else if (!alternativesOf(item).length) {
          draft.errors.push(
            `Блок «${block.title}», задание ${item.order}: нет ключа проверки`,
          );
        }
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
        for (const passage of readingPassagesOf(block)) {
          const created = await this.readingTasks.create(actor, {
            title: passage.title || block.title || 'Чтение',
            textContent: passage.text || '',
            instructions: block.instructions || block.title,
            questions: (passage.items || []).map((item) => ({
              type: item.choices?.length
                ? QuestionType.SingleChoice
                : QuestionType.ShortText,
              stem: item.stem,
              points: 1,
              explanation: item.answerKey || null,
              answers: item.choices?.length
                ? item.choices.map((choice, idx) => ({
                    text: choice.text || choice.label,
                    isCorrect: choice.isCorrect,
                    sortOrder: idx,
                  }))
                : freeTextAnswers(item),
            })),
          });
          const published = await this.readingTasks.publish(actor, created.id);
          parts.push({
            partKind: 'reading',
            title: passage.title || block.title,
            description: block.instructions,
            selectCount: 1,
            pool: [{ readingTaskId: published.id }],
          });
        }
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

        const created = await this.questions.create(actor, {
          type,
          stem: block.kind === 'translation' ? translationStem(item) : item.stem,
          points: 1,
          difficulty: 1,
          explanation: item.answerKey || item.notes || null,
          answers:
            type === QuestionType.SingleChoice
              ? (item.choices || []).map((choice, idx) => ({
                  text: choice.text || choice.label,
                  isCorrect: choice.isCorrect,
                  sortOrder: idx,
                }))
              : freeTextAnswers(item),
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
        .filter((part) => part.partKind === 'test')
        .reduce((sum, part) => sum + part.pool.length, 0),
      readingTaskCount: parts.filter((part) => part.partKind === 'reading').length,
    };
  }
}
