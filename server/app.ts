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

export interface CreateAppOptions {
  allowLan?: boolean;
  lanMode?: boolean;
  allowedLanOrigins?: string[];
  tokenManager?: LanTokenManager;
  port?: number;
  lanRateLimit?: {
    windowMs?: number;
    limit?: number;
  };
}

/** Expected application ports allowed for cross-origin LAN requests when --lan is enabled. */
export const ALLOWED_LAN_PORTS: ReadonlySet<string> = new Set(['3001', '4173', '5173']);

const ALLOWED_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'];
const LOCAL_ALLOWED_HEADERS = ['Content-Type', 'Authorization', 'X-Confirm-Replace'];
const LAN_ALLOWED_HEADERS = ['Content-Type', 'Authorization'];

/** Strict http(s) origin with explicit port and no credentials, path, query, or fragment. */
const LAN_ORIGIN_REGEX = /^https?:\/\/([^/:?#\s@]+):(\d+)$/i;

/** Strict decimal IPv4 octet (0-255, no leading zeros). */
const IPV4_OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';

/** RFC 1918 private IPv4 address matcher with valid 0-255 octets. */
const RFC1918_IPV4_REGEX = new RegExp(
  `^(?:10\\.${IPV4_OCTET}\\.${IPV4_OCTET}\\.${IPV4_OCTET}|172\\.(?:1[6-9]|2\\d|3[01])\\.${IPV4_OCTET}\\.${IPV4_OCTET}|192\\.168\\.${IPV4_OCTET}\\.${IPV4_OCTET})$`
);

/** Valid mDNS (.local) hostname matcher for LAN discovery. */
const MDNS_HOST_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.local$/i;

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
 * Always allows loopback hosts; additionally allows RFC 1918 IPv4, `.local`
 * mDNS hostnames, and the host's LAN IP when `allowLan` is enabled.
 */
export function isAllowedHost(rawHost: string | undefined, allowLan = false): boolean {
  const hostname = parseHostHeader(rawHost);
  if (!hostname) return false;
  if (ALLOWED_LOOPBACK_HOSTS.has(hostname)) return true;
  if (allowLan) {
    if (RFC1918_IPV4_REGEX.test(hostname)) return true;
    if (MDNS_HOST_REGEX.test(hostname)) return true;
    const lanIp = getLanIpAddress();
    if (lanIp !== null && hostname === lanIp) return true;
  }
  return false;
}

function isAllowedLanOrigin(origin: string, options: CreateAppOptions): boolean {
  if (options.allowedLanOrigins) {
    return options.allowedLanOrigins.includes(origin);
  }

  const match = LAN_ORIGIN_REGEX.exec(origin);
  if (!match) return false;

  const [, host, port] = match;
  if (!ALLOWED_LAN_PORTS.has(port)) return false;

  if (RFC1918_IPV4_REGEX.test(host)) return true;
  if (MDNS_HOST_REGEX.test(host)) return true;

  const lanIp = getLanIpAddress();
  return lanIp !== null && host === lanIp;
}

export function isAllowedOrigin(origin: string | undefined, options: CreateAppOptions = {}): boolean {
  // Requests without an Origin header come from local tools (curl, scripts)
  // or same-origin navigation, which are not cross-origin browser requests.
  if (!origin) return true;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  if (!options.lanMode) return false;
  return isAllowedLanOrigin(origin, options);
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
function createOriginGuard(options: CreateAppOptions) {
  return function originGuard(req: Request, res: Response, next: NextFunction): void {
    if (!isAllowedOrigin(req.headers.origin, options)) {
      res.status(403).json({ error: 'Origin not allowed' });
      return;
    }
    next();
  };
}

const standardJsonParser = express.json({ limit: '1mb' });

function jsonBodyParser(req: Request, res: Response, next: NextFunction): void {
  if (CUSTOM_BODY_LIMIT_PATHS.has(req.path)) {
    next();
    return;
  }
  standardJsonParser(req, res, next);
}

export function createApp(options: CreateAppOptions = {}): express.Express {
  const app = express();
  const allowLan = Boolean(options.allowLan ?? options.lanMode);
  const normalizedOptions: CreateAppOptions = {
    allowLan,
    lanMode: options.lanMode ?? false,
    allowedLanOrigins: options.allowedLanOrigins,
  };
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
  app.use(createOriginGuard(normalizedOptions));
  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      const allowed = isAllowedOrigin(origin, normalizedOptions);
      const isLocalOrigin = !origin || ALLOWED_ORIGINS.includes(origin);
      callback(null, {
        origin: allowed,
        methods: ALLOWED_METHODS,
        allowedHeaders: isLocalOrigin ? LOCAL_ALLOWED_HEADERS : LAN_ALLOWED_HEADERS,
      });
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
