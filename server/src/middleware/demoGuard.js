import { createHash } from 'node:crypto';
import { networkInterfaces, hostname, userInfo } from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEMO_DAYS = 7;

function getMachineFingerprint() {
  const nets = networkInterfaces();
  const macs = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (!net.internal && net.mac && net.mac !== '00:00:00:00:00:00') {
        macs.push(net.mac);
      }
    }
  }
  macs.sort();
  const raw = `${hostname()}|${userInfo().username}|${macs.join(',')}`;
  return createHash('sha256').update(raw).digest('hex');
}

function getLockFile() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.join(here, '..', '..', 'data', '.demo-lock');
}

export function checkDemoLicense() {
  const lockPath = getLockFile();
  const fingerprint = getMachineFingerprint();

  if (fs.existsSync(lockPath)) {
    let lock;
    try { lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')); } catch { return { valid: false, reason: 'Corrupt license file. Delete data/.demo-lock and restart.' }; }
    if (lock.fingerprint !== fingerprint) {
      return { valid: false, reason: 'This demo is locked to another machine.' };
    }
    const activatedAt = new Date(lock.activatedAt);
    const days = lock.demodays || DEMO_DAYS;
    const expiresAt = new Date(activatedAt.getTime() + days * 24 * 60 * 60 * 1000);
    if (new Date() > expiresAt) {
      return { valid: false, reason: `Demo expired on ${expiresAt.toLocaleDateString()}. Contact vendor for renewal.` };
    }
    return { valid: true, expiresAt };
  }

  const dir = path.dirname(lockPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const lock = { fingerprint, activatedAt: new Date().toISOString(), demodays: DEMO_DAYS };
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2));
  const expiresAt = new Date(Date.now() + DEMO_DAYS * 24 * 60 * 60 * 1000);
  return { valid: true, expiresAt, firstRun: true };
}

let cachedResult = null;
let cachedAt = 0;

export function demoGuard(req, res, next) {
  if (!req.path.startsWith('/api/')) return next();
  const now = Date.now();
  if (!cachedResult || now - cachedAt > 60_000) {
    cachedResult = checkDemoLicense();
    cachedAt = now;
  }
  if (!cachedResult.valid) {
    return res.status(403).json({ error: cachedResult.reason });
  }
  next();
}
