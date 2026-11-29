import { Router } from 'express';
import { pool } from '../config/db.js';
import { authRequired } from '../middleware/auth.js';
const router = Router();

router.get('/', authRequired, async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT q.id, q.question_text, q.question_type, q.difficulty, q.marks, c.name AS category FROM questions q JOIN question_categories c ON c.id=q.category_id WHERE q.is_active=1 ORDER BY c.name, q.id'
    );
    res.json({ questions: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not load questions.' });
  }
});
export default router;
