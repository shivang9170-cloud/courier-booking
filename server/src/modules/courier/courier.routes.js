// Courier API of the booking copy (the scan screens are not in this copy).
//   GET    /api/courier/rates/quote?clientCode&service&content&pin&city&originLocation&weight&codAmount&invoiceValue
//                                                     a booking's freight from the Rate Master (found: false → none);
//                                                     the destination by PIN, else by city (code)
//   GET    /api/courier/cities?q=                     sender / receiver city search (city master)
//   GET    /api/courier/cities/:code                  a city, its state and serving branch
//   GET    /api/courier/temp-clients?q=               temporary clients by name or mobile (booking.service.js)
//   GET    /api/courier/temp-clients/by-mobile/:mobile
//   GET    /api/courier/manifests/options               next no., forwarders, modes, pending bookings
//   GET    /api/courier/manifests/pending               bookings on no manifest yet (manifest.service.js)
//   GET    /api/courier/manifests/awb/:no?manifestNo=   an AWB scanned on a manifest (refused: not Forward / cancelled / on another)
//   GET    /api/courier/manifests/:no
//   POST   /api/courier/manifests                       { manifestDate, forwarder, destination (city code), mode, items: [{ docketNo, dispPcs, dispWeight }] }
//   PUT    /api/courier/manifests/:no
//   POST   /api/courier/manifests/:no/items             { docketNo, dispPcs, dispWeight } one AWB onto a saved manifest
//   DELETE /api/courier/manifests/:no/items/:awb        one AWB off it (pending again)
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { quote } from './rates.service.js';
import { cityInfo, searchCities, searchTempClients, tempClientByMobile } from './booking.service.js';
import * as manifest from './manifest.service.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'employee', 'franchisee'));
const text = z.string().trim().max(100);

router.get('/rates/quote', asyncHandler(async (req, res) => res.json(await quote(req.user, req.query))));
router.get('/cities', validate({ query: z.object({ q: text.optional().default('') }) }),
  asyncHandler(async (req, res) => res.json(await searchCities(req.query.q))));
router.get('/cities/:code', validate({ params: z.object({ code: z.string().trim().min(1).max(20) }) }),
  asyncHandler(async (req, res) => res.json(await cityInfo(req.user, req.params.code))));
router.get('/temp-clients', validate({ query: z.object({ q: text.min(2) }) }),
  asyncHandler(async (req, res) => res.json(await searchTempClients(req.query.q))));
router.get('/temp-clients/by-mobile/:mobile', validate({ params: z.object({ mobile: z.string().trim().regex(/^\d{10}$/, '10 digit mobile') }) }),
  asyncHandler(async (req, res) => res.json(await tempClientByMobile(req.params.mobile))));

// ---- manifest (bookings handed to a forwarder)
const manifestNo = z.object({ no: z.coerce.number().int().positive() });
const manifestItem = z.object({
  docketNo: z.string().trim().min(1).max(50),
  dispPcs: z.number().int().min(0).max(100000).nullable().optional(),
  dispWeight: z.number().min(0).max(1000000).nullable().optional(),
});
const manifestBody = z.object({
  manifestDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the manifest date'),
  forwarder: z.string().trim().min(1, 'Select the forwarder').max(20),
  destination: z.string().trim().min(1, 'Select the destination').max(20),
  mode: z.string().trim().min(1, 'Select the mode').max(20),
  items: z.array(manifestItem).min(1, 'Add at least one AWB').max(2000),
});
router.get('/manifests/options', asyncHandler(async (req, res) => res.json(await manifest.options(req.user))));
router.get('/manifests/pending', asyncHandler(async (req, res) => res.json(await manifest.pendingBookings(req.user))));
router.get('/manifests/awb/:no', validate({ query: z.object({ manifestNo: z.coerce.number().int().min(0).optional().default(0) }) }),
  asyncHandler(async (req, res) => res.json(await manifest.awbForManifest(req.user, req.params.no, req.query.manifestNo))));
router.get('/manifests/:no', validate({ params: manifestNo }), asyncHandler(async (req, res) => res.json(await manifest.getManifest(req.user, req.params.no))));
router.post('/manifests', validate({ body: manifestBody }), asyncHandler(async (req, res) => res.status(201).json(await manifest.createManifest(req.user, req.body))));
router.put('/manifests/:no', validate({ params: manifestNo, body: manifestBody }),
  asyncHandler(async (req, res) => res.json(await manifest.updateManifest(req.user, req.params.no, req.body))));
// a saved manifest: one AWB on / off at once
router.post('/manifests/:no/items', validate({ params: manifestNo, body: manifestItem }),
  asyncHandler(async (req, res) => res.status(201).json(await manifest.addItem(req.user, req.params.no, req.body))));
router.delete('/manifests/:no/items/:awb', validate({ params: manifestNo.extend({ awb: z.string().trim().min(1).max(50) }) }),
  asyncHandler(async (req, res) => res.json(await manifest.removeItem(req.user, req.params.no, req.params.awb))));

export default router;
