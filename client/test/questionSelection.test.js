import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSubjectSelection, filterQuestions, moveSelectedQuestion, toggleQuestion } from '../src/utils/questionSelection.js';
import { mergeMonitoringEvents } from '../src/utils/monitoring.js';

test('question selection toggles without duplicates and preserves order', () => {
  assert.deepEqual(toggleQuestion([], 4), [4]);
  assert.deepEqual(toggleQuestion([4, 9], 4), [9]);
  assert.deepEqual(moveSelectedQuestion([4, 9, 12], 12, -1), [4, 12, 9]);
  assert.deepEqual(moveSelectedQuestion([4, 9, 12], 4, -1), [4, 9, 12]);
});

test('question selection clears only the active subject and filters approved questions', () => {
  const questions = [
    { id: 1, category: 'Java', question_text: 'Explain threads', difficulty: 'medium', question_type: 'text' },
    { id: 2, category: 'Python', question_text: 'Explain lists', difficulty: 'easy', question_type: 'spoken' },
    { id: 3, category: 'Java', question_text: 'Explain JVM memory', difficulty: 'hard', question_type: 'text' },
  ];
  assert.deepEqual(clearSubjectSelection([1, 2, 3], [1, 3]), [2]);
  assert.deepEqual(filterQuestions(questions, { subject: 'Java', search: 'jvm', difficulty: 'hard', type: 'text' }).map(q => q.id), [3]);
});

test('historical and live events merge newest-first without duplicate delivery', () => {
  const history = [{ id: 1, eventType: 'face_absent', occurredAt: '2026-01-01T10:00:00Z' }];
  const live = [
    { id: 1, eventType: 'face_absent', occurredAt: '2026-01-01T10:00:00Z' },
    { id: 2, eventType: 'multiple_faces', occurredAt: '2026-01-01T10:01:00Z' },
  ];
  assert.deepEqual(mergeMonitoringEvents(history, live).map(event => event.id), [2, 1]);
});
