import os from 'os';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';

import wordsRouter from './routes/words';
import studyRouter from './routes/study';
import homeRouter from './routes/home';
import foldersRouter from './routes/folders';
import dataRouter from './routes/data';
import { createSyncRouter } from './routes/sync';
import {
  createLanAuthMiddleware,
  createLanTokenManager,
  isLoopbackAddress,
  type LanTokenManager,
} from './lanAuth';

/**
 * Browser and Capacitor WebView origins allowed to call the API (see D018).
 * - 5173: Vite dev server
 * - 4173: Vite preview server (proxies /api to the backend)
 * - 3001: the API itself (same-origin)
 * - portless localhost / capacitor:// / ionic://: Capacitor Android/iOS WebViews
 */
export const ALLOWED_ORIGINS: readonly string[] = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://localhost',
  'https://localhost',
  'capacitor://localhost',
  'ionic://localhost',
  'http://127.0.0.1',
  'https://127.0.0.1',
];

/** Routes that define their own, larger JSON body parser. */
const CUSTOM_BODY_LIMIT_PATHS = new Set(['/api/data/import', '/api/sync']);

/** Loopback hostnames always allowed in default and LAN modes. */
export const ALLOWED_LOOPBACK_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
]);

/** RFC 1918 private network origin matcher for LAN Wi-Fi sync. */
const RFC1918_ORIGIN_REGEX = /^https?:\/\/(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(?::\d+)?$/;

/** mDNS (.local) hostname origin matcher for LAN discovery. */
const MDNS_ORIGIN_REGEX = /^https?:\/\/[a-zA-Z0-9._-]+\.local(?::\d+)?$/i;

/** RFC 1918 private IPv4 hostname matcher for LAN mode Host header validation. */
const RFC1918_HOST_REGEX =
  /^(?:192\.168\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)|10\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)|172\.(?:1[6-9]|2\d|3[01])\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d))$/;

/** mDNS (.local) hostname matcher for LAN mode Host header validation. */
const MDNS_HOST_REGEX = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9_-]*[a-zA-Z0-9])?\.)+local$/i;

function isValidPort(portStr: string): boolean {
  if (!/^\d{1,5}$/.test(portStr)) return false;
  const port = Number(portStr);
  return port >= 1 && port <= 65535;
}

/**
 * Parses and normalizes an HTTP Host header value by stripping an optional
 * valid port and lowercasing the hostname while preserving IPv6 brackets
 * (e.g. `[::1]:3001` -> `[::1]`). Returns null for missing or malformed values.
 */
export function parseHostHeader(rawHost: string | undefined): string | null {
  if (typeof rawHost !== 'string') return null;
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed || /\s/.test(trimmed)) return null;

  if (trimmed.startsWith('[')) {
    const match = /^(\[[^\]]+\])(?::(\d{1,5}))?$/.exec(trimmed);
    if (!match) return null;
    const [, ipv6Host, portStr] = match;
    if (portStr !== undefined && !isValidPort(portStr)) return null;
    return ipv6Host;
  }

  if (trimmed.includes('[') || trimmed.includes(']')) return null;

  const colonIndex = trimmed.indexOf(':');
  if (colonIndex !== -1) {
    // Reject multiple colons (e.g. unbracketed IPv6 or malformed host:port:extra)
    if (trimmed.indexOf(':', colonIndex + 1) !== -1) return null;
    const hostname = trimmed.slice(0, colonIndex);
    const portStr = trimmed.slice(colonIndex + 1);
    if (!hostname || !isValidPort(portStr)) return null;
    return hostname;
  }

  return trimmed;
}

/**
 * Validates whether an HTTP Host header is permitted for the current bind mode.
 * Always allows loopback hosts; additionally allows RFC 1918 IPv4 and `.local`
 * mDNS hostnames when `allowLan` is enabled.
 */
export function isAllowedHost(rawHost: string | undefined, allowLan = false): boolean {
  const hostname = parseHostHeader(rawHost);
  if (!hostname) return false;
  if (ALLOWED_LOOPBACK_HOSTS.has(hostname)) return true;
  if (allowLan) {
    if (RFC1918_HOST_REGEX.test(hostname)) return true;
    if (MDNS_HOST_REGEX.test(hostname)) return true;
  }
  return false;
}

function isAllowedOrigin(origin: string | undefined): boolean {
  // Requests without an Origin header come from local tools (curl, scripts)
  // or same-origin navigation, which are not cross-origin browser requests.
  if (!origin) return true;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  if (RFC1918_ORIGIN_REGEX.test(origin)) return true;
  return MDNS_ORIGIN_REGEX.test(origin);
}

/**
 * Resolves the primary non-internal IPv4 LAN address of the host machine.
 */
export function getLanIpAddress(): string | null {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    const netList = interfaces[name];
    if (!netList) continue;
    for (const net of netList) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return null;
}

/** Zero-dependency security headers (replaces the need for helmet). */
function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self';"
  );
  next();
}

/**
 * Rejects requests with missing, malformed, or untrusted Host headers before
 * they reach any route to defend against DNS rebinding attacks.
 */
export function createHostGuard(allowLan = false): (req: Request, res: Response, next: NextFunction) => void {
  return function hostGuard(req: Request, res: Response, next: NextFunction): void {
    if (!isAllowedHost(req.headers.host, allowLan)) {
      res.status(403).json({ error: 'Host not allowed' });
      return;
    }
    next();
  };
}

/** Default loopback-only Host guard middleware. */
export const hostGuard = createHostGuard(false);

/**
 * Rejects requests from untrusted browser origins before they reach any route.
 * CORS alone only hides responses; it does not stop "simple" cross-origin
 * requests (e.g. form POSTs) from executing side effects.
 */
function originGuard(req: Request, res: Response, next: NextFunction): void {
  if (!isAllowedOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Origin not allowed' });
    return;
  }
  next();
}

const standardJsonParser = express.json({ limit: '1mb' });

function jsonBodyParser(req: Request, res: Response, next: NextFunction): void {
  if (CUSTOM_BODY_LIMIT_PATHS.has(req.path)) {
    next();
    return;
  }
  standardJsonParser(req, res, next);
}

export interface CreateAppOptions {
  allowLan?: boolean;
  tokenManager?: LanTokenManager;
  port?: number;
  lanRateLimit?: {
    windowMs?: number;
    limit?: number;
  };
}

export function createApp(options: CreateAppOptions = {}): express.Express {
  const app = express();
  const allowLan = Boolean(options.allowLan);
  const tokenManager = options.tokenManager ?? createLanTokenManager();
  const lanRateLimiter = rateLimit({
    windowMs: options.lanRateLimit?.windowMs ?? 15 * 60 * 1000,
    limit: options.lanRateLimit?.limit ?? 100,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => isLoopbackAddress(req.socket?.remoteAddress),
    message: { error: 'Too many requests, please try again later' },
  });

  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(createHostGuard(allowLan));
  app.use(originGuard);
  app.use(
    cors({
      origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
    })
  );
  app.use(lanRateLimiter);
  app.use(createLanAuthMiddleware(tokenManager));
  app.use(jsonBodyParser);

  app.use('/api/words', wordsRouter);
  app.use('/api/study', studyRouter);
  app.use('/api/home', homeRouter);
  app.use('/api/dashboard', homeRouter);
  app.use('/api/folders', foldersRouter);
  app.use('/api/data', dataRouter);
  app.use('/api/sync', createSyncRouter({ tokenManager, port: options.port }));

  // Health check endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  return app;
}
