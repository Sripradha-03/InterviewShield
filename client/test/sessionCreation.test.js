import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSessionCreationPayload, confirmsQuestionPersistence, confirmsSessionDetailQuestions, normalizeQuestionIds } from '../src/utils/sessionCreation.js';

test('session payload preserves selected question order and removes duplicates', () => {
  assert.deepEqual(buildSessionCreationPayload({ title: 'Test', durationMinutes: 30, questionIds: [30, 10, 30, 20] }), { title: 'Test', durationMinutes: 30, questionIds: [30, 10, 20] });
});

test('selection clears only after the backend confirms persisted order', () => {
  assert.equal(confirmsQuestionPersistence({ interview: { questionIds: [30, 10] } }, [30, 10]), true);
  assert.equal(confirmsQuestionPersistence({ interview: { questionIds: [10, 30] } }, [30, 10]), false);
  assert.equal(confirmsQuestionPersistence({ ok: true }, [30, 10]), false);
  assert.equal(confirmsSessionDetailQuestions({ questions: [{ questionId: 30 }, { questionId: 10 }] }, [30, 10]), true);
  assert.equal(confirmsSessionDetailQuestions({ questions: [{ questionId: 10 }, { questionId: 30 }] }, [30, 10]), false);
  assert.deepEqual(normalizeQuestionIds([30, '10', 30, 0, 'bad']), [30, 10]);
});
