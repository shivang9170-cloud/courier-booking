// Reports API (reports.service.js; the list of reports: shared/reportCatalog.js).
//   GET /api/reports                 -> { categories, reports } this user may open
//   GET /api/reports/:key            -> filters (with their lists), columns, KPI cards, chart — to build the screen
//   GET /api/reports/:key/run?...    -> { rows, columns, filtersApplied, scope, truncated, … }
import { Router } from 'express';
import { asyncHandler } from '../../middleware/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import * as svc from './reports.service.js';

const router = Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => res.json(await svc.listReports(req.user))));
router.get('/:key', asyncHandler(async (req, res) => res.json(await svc.describe(req.params.key, req.user))));
router.get('/:key/run', asyncHandler(async (req, res) => res.json(await svc.runReport(req.params.key, req.query, req.user))));

export default router;
