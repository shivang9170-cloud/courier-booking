// Courier rate master API (COURIER → Rates → Rate Master; page right Courier/Rate_Master.aspx, pageRights 'courier-rates').
// The screen reads the Excel itself and sends its rows — a card of thousands of lanes, so this router parses its own
// (larger) body.
//   GET  /api/courier-rates/options          booking modes, zones in use, clients, franchises, the active cards
//   GET  /api/courier-rates/cards/:id        one card with its lanes
//   POST /api/courier-rates/cards            { rateFor, partyCode, partyName, basis, codPct … odaKg, fileName, lanes[] } → replaces the active one
//   POST /api/courier-rates/cards/:id/off    switch a card off
//   GET  /api/courier-rates/zones            the PIN → zone list
//   POST /api/courier-rates/zones            { rows: [{ row, pin, zone }], replace }
//   GET  /api/courier-rates/quote?…          what a booking would be charged (Check Rate)
import express, { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as rates from './rates.service.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'employee'), express.json({ limit: '20mb' }));

const amt = z.coerce.number().min(0).max(10000000).optional().default(0);
const cell = z.union([z.string(), z.number(), z.null()]).optional();
const cardSchema = z.object({
  rateFor: z.enum(['GENERAL', 'CLIENT', 'FRANCHISE']),
  partyCode: z.string().trim().max(30).optional().default(''),
  partyName: z.string().trim().max(150).optional().default(''),
  basis: z.enum(['ZONE', 'STATE', 'CITY', 'LOCATION', 'PIN']),
  codPct: amt, codMin: amt, fovPct: amt, fovMin: amt, odaAwb: amt, odaKg: amt,
  fileName: z.string().trim().max(200).optional().default(''),
  lanes: z.array(z.object({
    row: z.coerce.number().int().optional(), service: cell, content: cell, from: cell, to: cell,
    slabs: z.array(z.object({ upto: z.coerce.number(), rate: cell })).max(50),
    addPer: cell, addRate: cell, minCharge: cell,
  })).min(1, 'The file has no rate lines').max(20000),
});
const zoneSchema = z.object({
  rows: z.array(z.object({ row: z.coerce.number().int().optional(), pin: cell, zone: cell })).min(1).max(200000),
  replace: z.boolean().optional().default(false),
});
const id = (req) => Number(req.params.id) || 0;

router.get('/options', asyncHandler(async (req, res) => res.json(await rates.options(req.user))));
router.get('/cards/:id', asyncHandler(async (req, res) => res.json(await rates.getCard(id(req)))));
router.post('/cards', validate({ body: cardSchema }), asyncHandler(async (req, res) => res.json(await rates.saveCard(req.user, req.body))));
router.post('/cards/:id/off', asyncHandler(async (req, res) => res.json(await rates.removeCard(id(req)))));
router.get('/zones', asyncHandler(async (req, res) => res.json(await rates.zoneList())));
router.post('/zones', validate({ body: zoneSchema }), asyncHandler(async (req, res) => res.json(await rates.saveZones(req.user, req.body))));
router.get('/quote', asyncHandler(async (req, res) => res.json(await rates.quote(req.user, req.query))));

export default router;
