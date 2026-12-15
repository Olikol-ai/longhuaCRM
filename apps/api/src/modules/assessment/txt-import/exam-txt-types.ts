export type ExamTxtBlockKind =
  | 'single_choice'
  | 'sentence_build'
  | 'error_correction'
  | 'translation'
  | 'reading';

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
  grammarHint?: string | null;
  warnings: string[];
  errors: string[];
};

export type ExamTxtBlock = {
  id: string;
  order: number;
  kind: ExamTxtBlockKind;
  title: string;
  instructions: string | null;
  readingText?: string | null;
  items: ExamTxtItem[];
  warnings: string[];
  errors: string[];
};

export type ExamTxtParseResult = {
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
