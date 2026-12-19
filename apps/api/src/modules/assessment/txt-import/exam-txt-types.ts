export type ExamTxtBlockKind =
  | 'single_choice'
  | 'sentence_build'
  | 'error_correction'
  | 'translation'
  | 'reading';

export type ExamTxtFormat = 'legacy' | 'crm_blocks';

export type ExamTxtChoice = {
  label: string;
  text: string;
  isCorrect: boolean;
};

export type ExamTxtItem = {
  id: string;
  order: number;
  stem: string;
  choices?: ExamTxtChoice[];
  answerKey?: string | null;
  answerAlternatives?: string[];
  grammarHint?: string | null;
  notes?: string | null;
  parts?: string[];
  sourceLine?: number;
  warnings: string[];
  errors: string[];
};

export type ExamTxtReadingPassage = {
  id: string;
  order: number;
  title: string;
  titleZh: string | null;
  titleRu: string | null;
  text: string;
  sourceLine?: number;
  items: ExamTxtItem[];
  warnings: string[];
  errors: string[];
};

export type ExamTxtBlock = {
  id: string;
  order: number;
  kind: ExamTxtBlockKind;
  title: string;
  instructions: string | null;
  answerType?: string | null;
  blockTypeLabel?: string | null;
  readingText?: string | null;
  readingPassages?: ExamTxtReadingPassage[];
  sourceLine?: number;
  items: ExamTxtItem[];
  warnings: string[];
  errors: string[];
};

export type ExamTxtParseResult = {
  format?: ExamTxtFormat;
  examTitle: string;
  examDescription: string | null;
  blocks: ExamTxtBlock[];
  warnings: string[];
  errors: string[];
  stats: {
    blockCount: number;
    itemCount: number;
    singleChoiceCount: number;
    freeTextCount: number;
    readingQuestionCount: number;
    readingPassageCount?: number;
  };
};

export type ExamTxtCommitBlock = ExamTxtBlock;

export type ExamTxtCommitPayload = {
  examTitle: string;
  examDescription?: string | null;
  durationMinutes?: number;
  passScorePercent?: number;
  maxAttempts?: number;
  blocks: ExamTxtCommitBlock[];
};
