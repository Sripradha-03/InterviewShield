import { useMemo, useState } from 'react';
import { clearSubjectSelection, filterQuestions, moveSelectedQuestion, toggleQuestion } from '../utils/questionSelection';

const difficultyOptions = ['all', 'easy', 'medium', 'hard'];
const typeOptions = ['all', 'text', 'spoken'];

export default function QuestionPicker({ questions, selected, onChange }) {
  const [subject, setSubject] = useState('');
  const [search, setSearch] = useState('');
  const [difficulty, setDifficulty] = useState('all');
  const [type, setType] = useState('all');
  const subjects = useMemo(() => [...new Set(questions.map(question => question.category))].sort(), [questions]);
  const activeSubject = subject || subjects[0] || '';
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const subjectQuestions = questions.filter(question => question.category === activeSubject);
  const visibleQuestions = filterQuestions(questions, { subject: activeSubject, search, difficulty, type });
  const selectedForSubject = selected.filter(id => subjectQuestions.some(question => question.id === id));

  function toggle(questionId) {
    onChange(toggleQuestion(selected, questionId));
  }
  function remove(questionId) { onChange(selected.filter(id => id !== questionId)); }
  function clearSubject() { onChange(clearSubjectSelection(selected, selectedForSubject)); }
  function move(questionId, direction) {
    onChange(moveSelectedQuestion(selected, questionId, direction));
  }

  return <div className="question-picker">
    <div className="picker-heading"><div><span className="field-label">QUESTION BANK</span><strong>Build your question set</strong></div><span className="picker-total"><b>{selected.length}</b> selected</span></div>
    <div className="subject-browser">
      <div className="subject-list"><div className="subsection-label">Browse subjects</div>{subjects.map(name => { const count = questions.filter(question => question.category === name).length; const chosen = selected.filter(id => questions.some(question => question.id === id && question.category === name)).length; return <button type="button" key={name} className={`subject-tab ${activeSubject === name ? 'active' : ''}`} onClick={() => setSubject(name)}><span>{name}</span><small>{chosen}<i>/</i>{count}</small></button>; })}</div>
      <div className="subject-questions"><div className="section-heading"><div><strong>{activeSubject || 'Question bank'}</strong><small className="muted">{selectedForSubject.length} selected in this subject</small></div><button type="button" className="ghost" disabled={!selectedForSubject.length} onClick={clearSubject}>Clear subject</button></div><div className="picker-filters"><input aria-label="Search questions" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search questions"/><select value={difficulty} onChange={event => setDifficulty(event.target.value)} aria-label="Filter by difficulty">{difficultyOptions.map(option => <option key={option} value={option}>{option === 'all' ? 'All difficulties' : option}</option>)}</select><select value={type} onChange={event => setType(event.target.value)} aria-label="Filter by question type">{typeOptions.map(option => <option key={option} value={option}>{option === 'all' ? 'All types' : option}</option>)}</select></div><div className="question-pick">{visibleQuestions.map(question => <label className="check-row" key={question.id}><input type="checkbox" checked={selectedSet.has(question.id)} onChange={() => toggle(question.id)}/><span>{question.question_text}<small>{question.difficulty} · {question.question_type}</small></span></label>)}{!visibleQuestions.length && <p className="muted">No questions match these filters.</p>}</div></div>
    </div>
    <div className="selection-summary"><div className="section-heading"><strong>Selection order</strong><span className="pill">{selected.length} total</span></div>{!selected.length && <p className="muted">Select one or more approved questions. You can combine subjects and reorder them before creating the interview.</p>}{subjects.map(name => { const items = selected.map(id => questions.find(question => question.id === id)).filter(question => question?.category === name); if (!items.length) return null; return <section className="selected-subject" key={name}><div className="selected-subject-heading"><strong>{name}</strong><small>{items.length} selected</small></div>{items.map(question => <div className="selected-question" key={question.id}><span>{question.question_text}<small>{question.difficulty} · {question.question_type}</small></span><button type="button" className="ghost" onClick={() => move(question.id, -1)} disabled={selected.indexOf(question.id) === 0} aria-label={`Move ${question.question_text} up`}>↑</button><button type="button" className="ghost" onClick={() => move(question.id, 1)} disabled={selected.indexOf(question.id) === selected.length - 1} aria-label={`Move ${question.question_text} down`}>↓</button><button type="button" className="ghost" onClick={() => remove(question.id)}>Remove</button></div>)}</section>; })}</div>
  </div>;
}
