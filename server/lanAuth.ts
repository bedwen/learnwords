import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction, RequestHandler } from 'express';

const TOKEN_FILENAME = 'lan-sync-token';
const TOKEN_BYTE_LENGTH = 32;

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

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

/**
 * Allowed non-loopback sync endpoints (normalized: lowercase, no trailing slash).
 * Token rotation/management endpoints are intentionally excluded so only the local
 * desktop user on loopback can rotate or inspect the pairing token.
 */
const ALLOWED_NON_LOOPBACK_SYNC_PATHS = new Set([
  '/api/sync',
  '/api/sync/bundle',
  '/api/sync/info',
]);

export interface LanTokenManager {
  getToken(): string;
  rotateToken(): string;
  getTokenFilePath(): string | null;
}

export interface LanTokenManagerOptions {
  /** Override token file path (defaults to <data-dir>/lan-sync-token). */
  tokenFilePath?: string;
  /** Override initial token (useful in tests). */
  initialToken?: string;
  /** Whether to persist generated/rotated tokens to disk (defaults to true outside Vitest unless tokenFilePath is set). */
  persist?: boolean;
}

/**
 * Resolves the default token file path alongside the SQLite database in the local data directory.
 */
export function getDefaultTokenFilePath(): string {
  const dataDir = process.env.LEARNWORDS_DB_PATH
    ? path.dirname(path.resolve(process.cwd(), process.env.LEARNWORDS_DB_PATH))
    : path.resolve(process.cwd(), 'data');
  return path.join(dataDir, TOKEN_FILENAME);
}

/**
 * Generates a cryptographically random 32-byte token encoded as 64 lowercase hex characters.
 */
export function generateSyncToken(): string {
  return crypto.randomBytes(TOKEN_BYTE_LENGTH).toString('hex');
}

/**
 * Returns true strictly if the socket's remoteAddress is a loopback address.
 * Never trusts X-Forwarded-For or any HTTP proxy header.
 */
export function isLoopbackAddress(remoteAddress: string | undefined): boolean {
  if (!remoteAddress) return false;
  return LOOPBACK_ADDRESSES.has(remoteAddress);
}

/**
 * Returns true if the configured bind host is a loopback interface.
 */
export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

/**
 * Returns true only when the request arrived over a loopback TCP socket AND
 * either omits the Origin header or presents a trusted local origin in ALLOWED_ORIGINS.
 * Prevents cross-origin browser requests from non-local origins from inheriting
 * loopback desktop privileges even when connecting to 127.0.0.1 / ::1.
 */
export function isTrustedLocalRequest(req: Pick<Request, 'socket' | 'headers'>): boolean {
  if (!isLoopbackAddress(req.socket?.remoteAddress)) {
    return false;
  }
  const origin = req.headers?.origin;
  if (origin === undefined) {
    return true;
  }
  if (typeof origin !== 'string') {
    return false;
  }
  return ALLOWED_ORIGINS.includes(origin);
}

/**
 * Extracts a Bearer token from an Authorization header.
 */
export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(\S+)\s*$/i);
  if (!match || !match[1]) return null;
  return match[1];
}

/**
 * Constant-time comparison of a provided bearer token against the expected token.
 */
export function verifyBearerToken(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

function persistTokenToFile(filePath: string, token: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(filePath, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // chmod may be a no-op on non-POSIX filesystems
  }
}

function readTokenFromFile(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return null;
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // chmod may be a no-op on non-POSIX filesystems
  }
  return raw;
}

/**
 * Creates a LAN sync token manager that loads LEARNWORDS_SYNC_TOKEN or a persisted
 * 32-byte token from the local data directory (generating one with 0o600 permissions
 * on first use) and supports in-place token rotation.
 */
export function createLanTokenManager(options: LanTokenManagerOptions = {}): LanTokenManager {
  const shouldPersist =
    options.persist ?? (options.tokenFilePath !== undefined || !process.env.VITEST);
  const filePath = shouldPersist ? (options.tokenFilePath ?? getDefaultTokenFilePath()) : null;

  let cachedToken: string | null = null;

  function loadOrGenerateToken(): string {
    if (cachedToken) return cachedToken;

    if (options.initialToken && options.initialToken.trim()) {
      cachedToken = options.initialToken.trim();
      return cachedToken;
    }

    const envToken = process.env.LEARNWORDS_SYNC_TOKEN?.trim();
    if (envToken) {
      cachedToken = envToken;
      return cachedToken;
    }

    if (filePath) {
      const existing = readTokenFromFile(filePath);
      if (existing) {
        cachedToken = existing;
        return cachedToken;
      }
    }

    const generated = generateSyncToken();
    if (filePath) {
      persistTokenToFile(filePath, generated);
    }
    cachedToken = generated;
    return cachedToken;
  }

  return {
    getToken(): string {
      return loadOrGenerateToken();
    },

    rotateToken(): string {
      const nextToken = generateSyncToken();
      if (filePath) {
        persistTokenToFile(filePath, nextToken);
      }
      cachedToken = nextToken;
      return nextToken;
    },

    getTokenFilePath(): string | null {
      return filePath;
    },
  };
}

/**
 * Express middleware that restricts non-loopback clients to:
 * - GET /api/health (unauthenticated minimal health check)
 * - /api/sync, /api/sync/bundle, /api/sync/info (requires valid Authorization: Bearer <token>)
 *
 * Loopback clients (127.0.0.1, ::1, ::ffff:127.0.0.1) bypass this guard so local
 * desktop usage continues without extra sign-in prompts.
 *
 * All other non-loopback routes return HTTP 403.
 */
export function createLanAuthMiddleware(tokenManager: LanTokenManager): RequestHandler {
  return function lanAuthGuard(req: Request, res: Response, next: NextFunction): void {
    // Only trust local desktop requests: raw TCP socket must be loopback AND
    // Origin (if present) must be in ALLOWED_ORIGINS — never X-Forwarded-For or proxy headers.
    if (isTrustedLocalRequest(req)) {
      next();
      return;
    }

    // Reject path traversal attempts immediately.
    if (req.path.includes('..')) {
      res.status(403).json({ error: 'Forbidden: route restricted to local desktop access' });
      return;
    }

    const normalizedPath = req.path.replace(/\/+$/, '').toLowerCase() || '/';

    // Minimal health check is allowed without authentication on LAN.
    if (req.method === 'GET' && normalizedPath === '/api/health') {
      next();
      return;
    }

    // Only explicit sync endpoints are reachable from non-loopback clients.
    if (!ALLOWED_NON_LOOPBACK_SYNC_PATHS.has(normalizedPath)) {
      res.status(403).json({ error: 'Forbidden: route restricted to local desktop access' });
      return;
    }

    // Require valid Bearer token for all non-loopback sync requests.
    const providedToken = extractBearerToken(req.headers.authorization);
    const expectedToken = tokenManager.getToken();

    if (!providedToken || !verifyBearerToken(providedToken, expectedToken)) {
      res.status(401).json({ error: 'Unauthorized: valid LAN pairing token required' });
      return;
    }

    next();
  };
}
