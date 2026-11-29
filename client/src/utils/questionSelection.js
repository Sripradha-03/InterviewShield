export function toggleQuestion(selected, questionId) {
  return selected.includes(questionId)
    ? selected.filter(id => id !== questionId)
    : [...selected, questionId];
}

export function clearSubjectSelection(selected, subjectQuestionIds) {
  const subjectIds = new Set(subjectQuestionIds);
  return selected.filter(id => !subjectIds.has(id));
}

export function moveSelectedQuestion(selected, questionId, direction) {
  const index = selected.indexOf(questionId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= selected.length) return selected;
  const next = [...selected];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function filterQuestions(questions, { subject = '', search = '', difficulty = 'all', type = 'all' } = {}) {
  const normalizedSearch = search.trim().toLowerCase();
  return questions.filter(question => {
    const haystack = `${question.question_text} ${question.category}`.toLowerCase();
    return (!subject || question.category === subject)
      && (!normalizedSearch || haystack.includes(normalizedSearch))
      && (difficulty === 'all' || question.difficulty === difficulty)
      && (type === 'all' || question.question_type === type);
  });
}
