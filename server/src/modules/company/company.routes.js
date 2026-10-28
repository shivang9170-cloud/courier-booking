// Company Master REST API (company.service.js).
//
//   GET    /api/company/:id/logo     the logo image (public: the login screen shows it before anyone signs in)
//   GET    /api/company/current      the company of the division the user logged in to (menu header, prints)
//   GET    /api/company              all companies, with the divisions linked to each        (admin)
//   GET    /api/company/:id                                                                  (admin)
//   POST   /api/company              add; logo as base64 (PNG / JPG / WebP / GIF, ≤ 500 KB)    (admin)
//   PUT    /api/company/:id          edit; logo: a new file replaces it, removeLogo clears it  (admin)
//   DELETE /api/company/:id          refused while a division, branch or employee uses it      (admin)
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, notFound } from '../../middleware/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as svc from './company.service.js';

const router = Router();

router.get('/:id(\\d+)/logo', asyncHandler(async (req, res) => {
  const img = await svc.logo(req.params.id);
  if (!img) throw notFound('No logo');
  res.set('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300');
  res.type(img.type).send(img.data);
}));

router.use(requireAuth);
router.get('/current', asyncHandler(async (req, res) => res.json(await svc.companyForDivision(req.user.divCode))));

const admin = requireRole('admin');
const up = (max) => z.string().trim().max(max).optional().default('').transform((v) => v.toUpperCase());
const text = (max) => z.string().trim().max(max).optional().default('');
const id = validate({ params: z.object({ id: z.coerce.number().int().positive() }) });

const companySchema = z.object({
  name: z.string().trim().min(2, 'Enter the company name').max(200).transform((v) => v.toUpperCase()),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,20}$/, 'Code: 2–20 letters / digits'),
  shortName: up(60),
  address: up(500),
  city: up(100),
  state: up(100),
  pinCode: z.string().trim().max(10).optional().default('').refine((v) => !v || /^\d{6}$/.test(v), 'PIN code: 6 digits'),
  phone: text(50),
  email: z.string().trim().max(100).optional().default('').refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Invalid e-mail'),
  website: text(100),
  gstin: z.string().trim().toUpperCase().max(15).optional().default('')
    .refine((v) => !v || /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(v), 'GSTIN: 15 characters, e.g. 07AAACR1234A1Z5'),
  pan: z.string().trim().toUpperCase().max(10).optional().default('').refine((v) => !v || /^[A-Z]{5}\d{4}[A-Z]$/.test(v), 'PAN: 10 characters, e.g. AAACR1234A'),
  cin: up(25),
  logo: z.string().max(Math.ceil(svc.LOGO_MAX_BYTES * 1.4) + 100, 'The logo must be at most 500 KB').optional(),  // base64
  removeLogo: z.boolean().optional().default(false),
}).refine((b) => !b.gstin || !b.pan || b.gstin.slice(2, 12) === b.pan, { path: ['pan'], message: 'PAN does not match the GSTIN (characters 3–12)' });

router.get('/', admin, asyncHandler(async (req, res) => res.json(await svc.list())));
router.get('/:id', admin, id, asyncHandler(async (req, res) => res.json(await svc.get(req.params.id))));
router.post('/', admin, validate({ body: companySchema }), asyncHandler(async (req, res) => res.status(201).json(await svc.create(req.body, req.user))));
router.put('/:id', admin, id, validate({ body: companySchema }), asyncHandler(async (req, res) => res.json(await svc.update(req.params.id, req.body, req.user))));
router.delete('/:id', admin, id, asyncHandler(async (req, res) => res.json(await svc.remove(req.params.id))));

export default router;
