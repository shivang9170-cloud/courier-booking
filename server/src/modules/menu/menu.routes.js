import { Router } from 'express';
import { asyncHandler } from '../../middleware/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import * as menu from './menu.service.js';

const router = Router();
router.use(requireAuth);

// GET /api/menu -> sidebar tree for the current user
router.get('/', asyncHandler(async (req, res) => res.json(await menu.getMenuForUser(req.user))));

export default router;
