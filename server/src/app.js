import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import compression from 'compression';
import { config } from './config.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { apiLimiters, corsOptions, csrfGuard, redactUrl } from './middleware/security.js';
import { guardModule } from './middleware/pageRights.js';
import authRoutes from './modules/auth/auth.routes.js';
import menuRoutes from './modules/menu/menu.routes.js';
import masterRoutes from './modules/masters/masters.routes.js';
import docketRoutes from './modules/docket/docket.routes.js';
import reportRoutes from './modules/reports/reports.routes.js';
import clientRoutes from './modules/clients/clients.routes.js';
import employeeRoutes from './modules/employees/employees.routes.js';
import odaRoutes from './modules/oda/oda.routes.js';
import clientBillRoutes from './modules/clientbill/clientbill.routes.js';
import billReceiptRoutes from './modules/billreceive/billreceive.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import companyRoutes from './modules/company/company.routes.js';
import businessRoutes from './modules/business/business.routes.js';
import courierRoutes from './modules/courier/courier.routes.js';
import courierRateRoutes from './modules/courier/rates.routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // the app is also opened over plain http (the Windows package on the office LAN: http://<PC's IP>:<port>), where
  // upgrade-insecure-requests would make the browser fetch its own scripts over https and show a blank page
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  // gzip responses (the React bundle shrinks to about a third — matters over slow or tunnelled links)
  app.use(compression());
  app.use(cors(corsOptions));
  // never log a password / token that sits in a query string
  morgan.token('safe-url', (req) => redactUrl(req.originalUrl));
  if (config.env !== 'test') {
    app.use(morgan(config.isProd
      ? ':remote-addr - :remote-user [:date[clf]] ":method :safe-url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent"'
      : ':method :safe-url :status :response-time ms - :res[content-length]'));
  }
  // rate limits + cross-site (CSRF) guard for the whole API
  const limiters = apiLimiters();
  if (limiters.length) app.use('/api', ...limiters);
  app.use('/api', csrfGuard);
  // the courier rate master (a rate card of thousands of lanes) parses its own, larger body — courier/rates.routes.js
  const json = express.json({ limit: '2mb' });
  const ownParser = (p) => p.startsWith('/api/courier-rates');
  app.use((req, res, next) => (ownParser(req.path) ? next() : json(req, res, next)));

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.use('/api/auth', authRoutes);
  app.use('/api/menu', menuRoutes);
  app.use('/api/masters', masterRoutes);
  app.use('/api/business', businessRoutes);
  app.use('/api/dockets', guardModule('dockets', { open: (req) => req.method === 'GET' }), docketRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/courier', guardModule('courier'), courierRoutes);
  app.use('/api/courier-rates', guardModule('courier-rates'), courierRateRoutes);
  app.use('/api/clients', guardModule('clients'), clientRoutes);
  app.use('/api/employees', guardModule('employees'), employeeRoutes);
  app.use('/api/oda-charges', guardModule('oda-charges'), odaRoutes);
  // Invoice folder: client billing
  app.use('/api/client-bills', guardModule('client-bills'), clientBillRoutes);
  app.use('/api/bill-receipts', guardModule('bill-receipts'), billReceiptRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/company', companyRoutes);

  app.use('/api', notFoundHandler);

  // Optional: serve the built React app from the same server (one process to
  // deploy behind IIS/nginx). Set CLIENT_DIST to client/dist.
  if (config.clientDist && fs.existsSync(config.clientDist)) {
    // never hand out source maps (they would show the app's source code) even if a build left some behind
    app.use((req, res, next) => (/\.map$/i.test(req.path) ? res.status(404).end() : next()));
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h', dotfiles: 'deny' }));
    app.get('*', (req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
