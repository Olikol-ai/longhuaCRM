/**
 * Helpers for student Assessment UI: status, flattening snapshots, answer payloads.
 */

export const EXAM_UI_STATUS = {
  NOT_STARTED: 'not_started',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
};

export const EXAM_UI_STATUS_LABEL = {
  [EXAM_UI_STATUS.NOT_STARTED]: 'Не начат',
  [EXAM_UI_STATUS.IN_PROGRESS]: 'В процессе',
  [EXAM_UI_STATUS.COMPLETED]: 'Завершён',
};

/** Slots from the exam rule plus teacher-granted extras on this assignment. */
export function resolveAttemptAllowance(ruleMaxAttempts, extraAttempts = 0) {
  const base = Math.max(1, Number(ruleMaxAttempts) || 1);
  const extra = Math.max(0, Number(extraAttempts) || 0);
  return base + extra;
}

export function countConsumingAttempts(attemptsForAssignment = []) {
  return attemptsForAssignment.filter(
    (attempt) =>
      attempt &&
      (attempt.status === 'created' ||
        attempt.status === 'started' ||
        attempt.status === 'submitted'),
  ).length;
}

/** A new independent attempt can be started without reopening a submitted one. */
export function canStartAnotherAttempt(attemptsForAssignment = [], allowed = 1) {
  if (attemptsForAssignment.some((attempt) => attempt?.status === 'started')) {
    return false;
  }
  return countConsumingAttempts(attemptsForAssignment) < Math.max(1, Number(allowed) || 1);
}

export function unwrapItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  return [];
}

export function resolveExamCardStatus(attemptsForExam = []) {
  const hasStarted = attemptsForExam.some((a) => a.status === 'started');
  if (hasStarted) return EXAM_UI_STATUS.IN_PROGRESS;
  const hasSubmitted = attemptsForExam.some((a) => a.status === 'submitted');
  if (hasSubmitted) return EXAM_UI_STATUS.COMPLETED;
  return EXAM_UI_STATUS.NOT_STARTED;
}

export function findLiveAttempt(attemptsForExam = []) {
  return attemptsForExam.find((a) => a.status === 'started') || null;
}

export function findLatestSubmittedAttempt(attemptsForExam = []) {
  const submitted = attemptsForExam.filter((a) => a.status === 'submitted');
  if (submitted.length === 0) return null;
  return [...submitted].sort((a, b) => {
    const ta = new Date(a.submitted_at || a.updated_at || 0).getTime();
    const tb = new Date(b.submitted_at || b.updated_at || 0).getTime();
    return tb - ta;
  })[0];
}

/** Flatten AttemptState sections into ordered questions. */
export function flattenAttemptQuestions(state) {
  const sections = Array.isArray(state?.sections) ? state.sections : [];
  const questions = [];
  sections.forEach((section) => {
    const sectionKey = section.section_key || section.sectionKey || null;
    const sectionTitle = section.title || section.section_title || null;
    const sectionDescription =
      section.description || section.section_description || null;
    (section.questions || []).forEach((q) => {
      questions.push({
        ...q,
        section_key: sectionKey,
        section_title: sectionTitle,
        section_description: sectionDescription,
      });
    });
  });
  return questions;
}

/**
 * Group flattened learner questions into consecutive sections for block headers.
 * Title/description are taken from the first question in each run.
 */
export function groupQuestionsBySection(questions = []) {
  const list = Array.isArray(questions) ? questions : [];
  const sections = [];
  list.forEach((question, index) => {
    const sectionKey =
      question?.section_key || question?.sectionKey || `__idx_${index}`;
    const last = sections[sections.length - 1];
    if (last && last.sectionKey === sectionKey) {
      last.questions.push(question);
      return;
    }
    const title = String(
      question?.section_title || question?.sectionTitle || '',
    ).trim();
    const description = String(
      question?.section_description || question?.sectionDescription || '',
    ).trim();
    sections.push({
      sectionKey,
      title: title || null,
      description: description || null,
      startIndex: index,
      questions: [question],
    });
  });
  return sections;
}

export function isQuestionAnswered(localAnswer) {
  if (!localAnswer) return false;
  const selected = localAnswer.selected_answer_snapshot_ids || [];
  const text = (localAnswer.text || '').trim();
  const hasAudio = Boolean(localAnswer.has_audio || localAnswer.audio_url);
  return selected.length > 0 || text.length > 0 || hasAudio;
}

export function buildAutosavePayload(questionSnapshotId, localAnswer) {
  return {
    question_snapshot_id: questionSnapshotId,
    selected_answer_snapshot_ids: localAnswer?.selected_answer_snapshot_ids || [],
    text: localAnswer?.text ?? null,
  };
}

export function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function resultStatusLabel(result) {
  if (!result) return null;
  if (result.status === 'pending_review' || result.status === 'processing') {
    return 'pending_review';
  }
  if (result.passed === true || result.status === 'passed') return 'passed';
  if (result.passed === false || result.status === 'failed') return 'failed';
  return result.status;
}

/** True when the attempt has a finalized score (passed/failed) and feedback is useful. */
export function isExamResultReviewed(result) {
  const kind = resultStatusLabel(result);
  return kind === 'passed' || kind === 'failed';
}
