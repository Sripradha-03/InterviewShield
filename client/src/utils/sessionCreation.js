export function normalizeQuestionIds(questionIds) {
  return [...new Set((Array.isArray(questionIds) ? questionIds : []).map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
}

export function buildSessionCreationPayload({ title, durationMinutes, questionIds }) {
  return { title, durationMinutes, questionIds: normalizeQuestionIds(questionIds) };
}

export function confirmsQuestionPersistence(response, selectedQuestionIds) {
  const selected = normalizeQuestionIds(selectedQuestionIds);
  const persisted = normalizeQuestionIds(response?.interview?.questionIds || response?.questionIds);
  return selected.length > 0 && selected.length === persisted.length && selected.every((id, index) => id === persisted[index]);
}

export function confirmsSessionDetailQuestions(detail, selectedQuestionIds) {
  const selected = normalizeQuestionIds(selectedQuestionIds);
  const persisted = normalizeQuestionIds((Array.isArray(detail?.questions) ? detail.questions : []).map(question => question.questionId));
  return selected.length > 0 && selected.length === persisted.length && selected.every((id, index) => id === persisted[index]);
}
