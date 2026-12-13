import { Router } from 'express';
import { HomeService } from '../services/home';
import { normalizeNewWordLimit } from '../../src/learning/studyQueue';
import { normalizeTimeZone } from '../../src/learning/activityCalendar';

const router = Router();

// GET /api/home/summary (and /api/dashboard/summary)
router.get('/summary', (req, res) => {
  try {
    const newLimit = normalizeNewWordLimit(req.query.newLimit as string | undefined);
    const rawTz = typeof req.query.tz === 'string' ? req.query.tz : undefined;
    const timeZone = normalizeTimeZone(rawTz);
    const summary = HomeService.getHomeSummary(newLimit, timeZone);
    res.json(summary);
  } catch (error) {
    console.error('Error fetching home summary:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/home/detailed (and /api/dashboard/detailed)
router.get('/detailed', (_req, res) => {
  try {
    const stats = HomeService.getDetailedStats();
    res.json(stats);
  } catch (error) {
    console.error('Error fetching detailed stats:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
