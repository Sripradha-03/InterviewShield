USE interviewshield;
INSERT IGNORE INTO question_categories (name) VALUES
('DBMS'), ('SQL'), ('Operating Systems'), ('Computer Networks'), ('OOP'), ('Cloud Computing');

INSERT INTO questions (category_id, question_text, question_type, difficulty, expected_answer, marks)
SELECT c.id, 'What is the difference between a primary key and a foreign key?', 'text', 'easy', 'A primary key uniquely identifies a row in its table. A foreign key references a key in another or the same table and enforces referential integrity.', 5 FROM question_categories c WHERE c.name='DBMS'
AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.question_text='What is the difference between a primary key and a foreign key?');
INSERT INTO questions (category_id, question_text, question_type, difficulty, expected_answer, marks)
SELECT c.id, 'Explain the difference between DELETE, TRUNCATE and DROP.', 'text', 'medium', 'DELETE removes selected rows; TRUNCATE removes all rows while retaining the table; DROP removes the table structure and its data.', 5 FROM question_categories c WHERE c.name='SQL'
AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.question_text='Explain the difference between DELETE, TRUNCATE and DROP.');
INSERT INTO questions (category_id, question_text, question_type, difficulty, expected_answer, marks)
SELECT c.id, 'What is the difference between a process and a thread?', 'text', 'easy', 'A process is an executing program with its own address space; threads are execution units within a process and share process resources.', 5 FROM question_categories c WHERE c.name='Operating Systems'
AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.question_text='What is the difference between a process and a thread?');
INSERT INTO questions (category_id, question_text, question_type, difficulty, expected_answer, marks)
SELECT c.id, 'Explain the four main principles of object-oriented programming.', 'spoken', 'medium', 'Encapsulation, abstraction, inheritance and polymorphism; explain how each organizes data and behavior or supports reuse.', 5 FROM question_categories c WHERE c.name='OOP'
AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.question_text='Explain the four main principles of object-oriented programming.');
INSERT INTO questions (category_id, question_text, question_type, difficulty, expected_answer, marks)
SELECT c.id, 'What happens when you enter a URL into a browser?', 'spoken', 'medium', 'The browser resolves the domain using DNS, establishes a connection, negotiates TLS for HTTPS, sends an HTTP request, receives a response and renders the page.', 5 FROM question_categories c WHERE c.name='Computer Networks'
AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.question_text='What happens when you enter a URL into a browser?');

INSERT IGNORE INTO question_keywords (question_id, keyword, weight)
SELECT q.id, k.keyword, 1.0 FROM questions q JOIN (
  SELECT 'primary key' keyword UNION ALL SELECT 'unique' UNION ALL SELECT 'foreign key' UNION ALL SELECT 'referential integrity'
) k ON q.question_text='What is the difference between a primary key and a foreign key?';
INSERT IGNORE INTO question_keywords (question_id, keyword, weight)
SELECT q.id, k.keyword, 1.0 FROM questions q JOIN (
  SELECT 'delete' keyword UNION ALL SELECT 'truncate' UNION ALL SELECT 'drop' UNION ALL SELECT 'table structure'
) k ON q.question_text='Explain the difference between DELETE, TRUNCATE and DROP.';
