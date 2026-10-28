// Client bill REST API — replaces Invoice/Client_Bill_GST.aspx, Client_Bill.aspx, Client_Bill_Cancel.aspx and the bill
// views / prints (Client_Bill_PrintGST, Client_Bill_Print, client_bill_ReportGST, client_bill_Report).
// Courier booking copy: a bill is finalized as it is generated (no submission / finalize screens, no Paid / To Pay bills).
//
//   GET  /api/client-bills/clients?q                the division's clients
//   GET  /api/client-bills/pending-dockets?clientCode&from&to&dockets   the client's unbilled courier AWBs (Cash and Credit)
//   POST /api/client-bills                          { clientCode, billDate, dueDate?, from, to, address?, remarks?, dockets[] }
//   GET  /api/client-bills?from&to&status&search    the bills of the login year
//   GET  /api/client-bills/:billNo                  header, client, branch, AWBs (view / print)
//   POST /api/client-bills/:billNo/cancel           { remarks }   only while nothing is received against it
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as svc from './clientbill.service.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'employee'));

const date = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const opt = (max) => z.string().trim().max(max).optional().default('');
const list = z.string().trim().max(4000).optional().default('').transform((v) => v.split(/[\s,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean));

router.get('/clients', validate({ query: z.object({ q: z.string().trim().min(1).max(60) }) }),
  asyncHandler(async (req, res) => res.json(await svc.searchClients(req.user, req.query.q))));

router.get('/pending-dockets', validate({
  query: z.object({ clientCode: z.string().trim().min(1, 'Select the client').max(30), from: date, to: date, dockets: list })
    .refine((q) => q.from <= q.to, { path: ['to'], message: 'From date must not be after to date' }),
}), asyncHandler(async (req, res) => res.json(await svc.pendingDockets(req.user, req.query))));

router.post('/', validate({
  body: z.object({
    clientCode: z.string().trim().min(1, 'Select the client').max(30),
    billDate: date, dueDate: z.union([date, z.literal('')]).optional().default(''),
    from: date, to: date, address: opt(500), remarks: opt(500),
    dockets: z.array(z.string().trim().min(1).max(30)).min(1, 'Select at least one AWB').max(2000),
  }).refine((b) => b.from <= b.to, { path: ['to'], message: 'From date must not be after to date' }),
}), asyncHandler(async (req, res) => res.status(201).json(await svc.createBill(req.user, req.body))));

router.get('/', validate({
  query: z.object({ from: date, to: date, status: z.enum(['active', 'cancelled']).default('active'), search: opt(60) }),
}), asyncHandler(async (req, res) => res.json(await svc.listBills(req.user, req.query))));

router.get('/:billNo', asyncHandler(async (req, res) => res.json(await svc.getBill(req.user, req.params.billNo))));
router.post('/:billNo/cancel', validate({ body: z.object({ remarks: z.string().trim().min(3, 'Give a reason for cancelling').max(500) }) }),
  asyncHandler(async (req, res) => res.json(await svc.cancelBill(req.user, req.params.billNo, req.body.remarks))));

export default router;
