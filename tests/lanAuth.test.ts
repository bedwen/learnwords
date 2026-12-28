import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import type { Request, Response } from 'express';
import { initializeSchema } from '../server/db/schema';
import { createApp, getLanIpAddress } from '../server/app';
import {
  createLanAuthMiddleware,
  createLanTokenManager,
  extractBearerToken,
  isLoopbackAddress,
  isTrustedLocalRequest,
  verifyBearerToken,
} from '../server/lanAuth';
import { WordService } from '../server/services/words';

vi.mock('../server/db', () => ({
  getDatabase: () => globalThis.__TEST_DB__,
}));
vi.mock('../server/db/connection', () => ({
  getDatabase: () => globalThis.__TEST_DB__,
  createTestDatabase: vi.fn(),
  closeDatabase: vi.fn(),
}));

declare global {
  var __TEST_DB__: Database.Database;
}

function createMockRes() {
  const res: any = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as Response & { statusCode: number; body: any };
}

function createMockReq(opts: {
  method?: string;
  path: string;
  remoteAddress?: string;
  headers?: Record<string, string>;
}): Request {
  return {
    method: opts.method ?? 'GET',
    path: opts.path,
    headers: opts.headers ?? {},
    socket: { remoteAddress: opts.remoteAddress },
  } as unknown as Request;
}

describe('LAN Pairing Token & Route Restrictions', () => {
  let tempDir: string;
  const originalEnvToken = process.env.LEARNWORDS_SYNC_TOKEN;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'learnwords-lan-auth-'));
    delete process.env.LEARNWORDS_SYNC_TOKEN;
  });

  afterEach(() => {
    if (originalEnvToken !== undefined) {
      process.env.LEARNWORDS_SYNC_TOKEN = originalEnvToken;
    } else {
      delete process.env.LEARNWORDS_SYNC_TOKEN;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe('Token persistence, env override, and rotation', () => {
    it('generates a 32-byte (64-hex) token and persists it with 0600 permissions', () => {
      const tokenPath = path.join(tempDir, 'nested', 'lan-sync-token');
      const manager = createLanTokenManager({ tokenFilePath: tokenPath });

      const token = manager.getToken();
      expect(token).toMatch(/^[0-9a-f]{64}$/);
      expect(fs.existsSync(tokenPath)).toBe(true);
      expect(fs.readFileSync(tokenPath, 'utf8').trim()).toBe(token);

      if (process.platform !== 'win32') {
        const mode = fs.statSync(tokenPath).mode & 0o777;
        expect(mode).toBe(0o600);
      }

      // Subsequent manager loads the same persisted token
      const reloaded = createLanTokenManager({ tokenFilePath: tokenPath });
      expect(reloaded.getToken()).toBe(token);
    });

    it('uses LEARNWORDS_SYNC_TOKEN when set in environment', () => {
      process.env.LEARNWORDS_SYNC_TOKEN = 'env-configured-high-entropy-token-value';
      const tokenPath = path.join(tempDir, 'lan-sync-token');
      const manager = createLanTokenManager({ tokenFilePath: tokenPath });

      expect(manager.getToken()).toBe('env-configured-high-entropy-token-value');
      expect(fs.existsSync(tokenPath)).toBe(false);
    });

    it('rotates the token, updates disk with 0600 permissions, and invalidates previous token', () => {
      const tokenPath = path.join(tempDir, 'lan-sync-token');
      const manager = createLanTokenManager({ tokenFilePath: tokenPath });

      const first = manager.getToken();
      const second = manager.rotateToken();

      expect(second).toMatch(/^[0-9a-f]{64}$/);
      expect(second).not.toBe(first);
      expect(manager.getToken()).toBe(second);
      expect(fs.readFileSync(tokenPath, 'utf8').trim()).toBe(second);

      if (process.platform !== 'win32') {
        const mode = fs.statSync(tokenPath).mode & 0o777;
        expect(mode).toBe(0o600);
      }
    });
  });

  describe('Loopback & Bearer helpers', () => {
    it('recognizes only exact loopback socket addresses', () => {
      expect(isLoopbackAddress('127.0.0.1')).toBe(true);
      expect(isLoopbackAddress('::1')).toBe(true);
      expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);

      expect(isLoopbackAddress('192.168.1.50')).toBe(false);
      expect(isLoopbackAddress('10.0.0.12')).toBe(false);
      expect(isLoopbackAddress('::ffff:192.168.1.50')).toBe(false);
      expect(isLoopbackAddress('0.0.0.0')).toBe(false);
      expect(isLoopbackAddress('')).toBe(false);
      expect(isLoopbackAddress(undefined)).toBe(false);
    });

    it('extracts and verifies bearer tokens in constant time', () => {
      expect(extractBearerToken('Bearer abc123')).toBe('abc123');
      expect(extractBearerToken('bearer   abc123  ')).toBe('abc123');
      expect(extractBearerToken('Basic abc123')).toBeNull();
      expect(extractBearerToken('Bearer ')).toBeNull();
      expect(extractBearerToken(undefined)).toBeNull();

      expect(verifyBearerToken('secret-token', 'secret-token')).toBe(true);
      expect(verifyBearerToken('secret-tokeN', 'secret-token')).toBe(false);
      expect(verifyBearerToken('short', 'secret-token')).toBe(false);
      expect(verifyBearerToken('', 'secret-token')).toBe(false);
    });

    it('isTrustedLocalRequest requires both loopback socket and absent or local Origin', () => {
      expect(isTrustedLocalRequest(createMockReq({ path: '/api/sync/info', remoteAddress: '127.0.0.1' }))).toBe(true);
      expect(
        isTrustedLocalRequest(
          createMockReq({
            path: '/api/sync/info',
            remoteAddress: '::1',
            headers: { origin: 'http://localhost:5173' },
          })
        )
      ).toBe(true);
      expect(
        isTrustedLocalRequest(
          createMockReq({
            path: '/api/sync/info',
            remoteAddress: '::ffff:127.0.0.1',
            headers: { origin: 'capacitor://localhost' },
          })
        )
      ).toBe(true);

      // Loopback socket with non-local Origin must NOT be trusted
      for (const badOrigin of [
        'http://192.168.99.99:5173',
        'http://attacker.local:5173',
        'https://evil.example.com',
        'null',
      ]) {
        expect(
          isTrustedLocalRequest(
            createMockReq({
              path: '/api/sync/info',
              remoteAddress: '127.0.0.1',
              headers: { origin: badOrigin },
            })
          )
        ).toBe(false);
      }

      // Non-loopback socket must NOT be trusted even with absent or local Origin
      expect(
        isTrustedLocalRequest(
          createMockReq({
            path: '/api/sync/info',
            remoteAddress: '192.168.1.42',
          })
        )
      ).toBe(false);
      expect(
        isTrustedLocalRequest(
          createMockReq({
            path: '/api/sync/info',
            remoteAddress: '192.168.1.42',
            headers: { origin: 'http://localhost:5173' },
          })
        )
      ).toBe(false);
    });
  });

  describe('createLanAuthMiddleware unit tests', () => {
    const VALID_TOKEN = 'a'.repeat(64);

    function runMiddleware(req: Request) {
      const tokenManager = createLanTokenManager({ initialToken: VALID_TOKEN, persist: false });
      const middleware = createLanAuthMiddleware(tokenManager);
      const res = createMockRes();
      const next = vi.fn();
      middleware(req, res, next);
      return { res, next };
    }

    it('bypasses auth and route restrictions for loopback addresses (127.0.0.1, ::1, ::ffff:127.0.0.1)', () => {
      for (const addr of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
        for (const reqPath of ['/api/data/export', '/api/words', '/api/data/import', '/api/sync', '/api/sync/token/rotate']) {
          const { next } = runMiddleware(createMockReq({ method: 'POST', path: reqPath, remoteAddress: addr }));
          expect(next).toHaveBeenCalledTimes(1);
        }
      }
    });

    it('does not bypass auth on loopback sockets when Origin is non-local', () => {
      for (const origin of ['http://192.168.99.99:5173', 'http://attacker.local:5173', 'null']) {
        const exportAttempt = runMiddleware(
          createMockReq({
            method: 'GET',
            path: '/api/data/export',
            remoteAddress: '127.0.0.1',
            headers: { origin },
          })
        );
        expect(exportAttempt.next).not.toHaveBeenCalled();
        expect(exportAttempt.res.statusCode).toBe(403);

        const rotateAttempt = runMiddleware(
          createMockReq({
            method: 'POST',
            path: '/api/sync/token/rotate',
            remoteAddress: '127.0.0.1',
            headers: { origin, authorization: `Bearer ${VALID_TOKEN}` },
          })
        );
        expect(rotateAttempt.next).not.toHaveBeenCalled();
        expect(rotateAttempt.res.statusCode).toBe(403);

        const infoAttempt = runMiddleware(
          createMockReq({
            method: 'GET',
            path: '/api/sync/info',
            remoteAddress: '127.0.0.1',
            headers: { origin },
          })
        );
        expect(infoAttempt.next).not.toHaveBeenCalled();
        expect(infoAttempt.res.statusCode).toBe(401);
        expect(JSON.stringify(infoAttempt.res.body)).not.toContain(VALID_TOKEN);
      }
    });

    it('never trusts X-Forwarded-For spoofing to bypass non-loopback checks', () => {
      const { res, next } = runMiddleware(
        createMockReq({
          method: 'GET',
          path: '/api/data/export',
          remoteAddress: '192.168.1.42',
          headers: { 'x-forwarded-for': '127.0.0.1' },
        })
      );
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(403);
    });

    it('allows GET /api/health for non-loopback clients without auth', () => {
      const { next } = runMiddleware(
        createMockReq({ method: 'GET', path: '/api/health', remoteAddress: '192.168.1.42' })
      );
      expect(next).toHaveBeenCalledTimes(1);
    });

    it('rejects non-loopback requests to non-sync routes with 403 even with valid bearer token', () => {
      const restrictedRoutes = [
        { method: 'GET', path: '/api/data/export' },
        { method: 'POST', path: '/api/data/import' },
        { method: 'GET', path: '/api/words' },
        { method: 'POST', path: '/api/words' },
        { method: 'GET', path: '/api/folders' },
        { method: 'GET', path: '/api/study/queue' },
        { method: 'GET', path: '/api/home/summary' },
        { method: 'GET', path: '/api/dashboard/summary' },
        { method: 'POST', path: '/api/sync/token/rotate' },
        { method: 'GET', path: '/api/sync/../data/export' },
      ];

      for (const route of restrictedRoutes) {
        // Without token
        const unauth = runMiddleware(
          createMockReq({ method: route.method, path: route.path, remoteAddress: '192.168.1.42' })
        );
        expect(unauth.next).not.toHaveBeenCalled();
        expect(unauth.res.statusCode).toBe(403);

        // With valid bearer token
        const authed = runMiddleware(
          createMockReq({
            method: route.method,
            path: route.path,
            remoteAddress: '192.168.1.42',
            headers: { authorization: `Bearer ${VALID_TOKEN}` },
          })
        );
        expect(authed.next).not.toHaveBeenCalled();
        expect(authed.res.statusCode).toBe(403);
      }
    });

    it('rejects non-loopback /api/sync/* requests with 401 when token is missing or wrong and never leaks token', () => {
      for (const route of [
        { method: 'POST', path: '/api/sync' },
        { method: 'GET', path: '/api/sync/bundle' },
        { method: 'GET', path: '/api/sync/info' },
      ]) {
        const missing = runMiddleware(
          createMockReq({ method: route.method, path: route.path, remoteAddress: '192.168.1.42' })
        );
        expect(missing.next).not.toHaveBeenCalled();
        expect(missing.res.statusCode).toBe(401);
        expect(JSON.stringify(missing.res.body)).not.toContain(VALID_TOKEN);

        const wrong = runMiddleware(
          createMockReq({
            method: route.method,
            path: route.path,
            remoteAddress: '192.168.1.42',
            headers: { authorization: `Bearer ${'b'.repeat(64)}` },
          })
        );
        expect(wrong.next).not.toHaveBeenCalled();
        expect(wrong.res.statusCode).toBe(401);
        expect(JSON.stringify(wrong.res.body)).not.toContain(VALID_TOKEN);
      }
    });

    it('allows non-loopback /api/sync, /api/sync/bundle, and /api/sync/info with valid bearer token', () => {
      for (const route of [
        { method: 'POST', path: '/api/sync' },
        { method: 'GET', path: '/api/sync/bundle' },
        { method: 'GET', path: '/api/sync/info' },
      ]) {
        const { next } = runMiddleware(
          createMockReq({
            method: route.method,
            path: route.path,
            remoteAddress: '192.168.1.42',
            headers: { authorization: `Bearer ${VALID_TOKEN}` },
          })
        );
        expect(next).toHaveBeenCalledTimes(1);
      }
    });
  });

  describe('Express HTTP integration tests (bound to 0.0.0.0)', () => {
    let db: Database.Database;
    let server: Server;
    let port: number;
    let tokenManager: ReturnType<typeof createLanTokenManager>;

    beforeEach(async () => {
      db = new Database(':memory:');
      db.pragma('foreign_keys = ON');
      initializeSchema(db);
      globalThis.__TEST_DB__ = db;

      const tokenPath = path.join(tempDir, 'http-lan-token');
      tokenManager = createLanTokenManager({ tokenFilePath: tokenPath });
      const app = createApp({ allowLan: true, tokenManager });

      await new Promise<void>((resolve) => {
        server = app.listen(0, '0.0.0.0', () => {
          port = (server.address() as AddressInfo).port;
          resolve();
        });
      });
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    });

    it('allows loopback desktop requests without bearer token and returns pairingToken on /api/sync/info', async () => {
      WordService.createWord({ word: 'local_word', meaning: 'desktop only', level: 'A1' });

      const exportRes = await fetch(`http://127.0.0.1:${port}/api/data/export`);
      expect(exportRes.status).toBe(200);

      const infoRes = await fetch(`http://127.0.0.1:${port}/api/sync/info`);
      expect(infoRes.status).toBe(200);
      const info = await infoRes.json();
      expect(info.pairingToken).toBe(tokenManager.getToken());

      // originGuard must remain intact on loopback
      const badOriginRes = await fetch(`http://127.0.0.1:${port}/api/data/export`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(badOriginRes.status).toBe(403);
    });

    it('enforces bearer token, route restrictions, and token rotation over real non-loopback TCP connections', async () => {
      const lanIp = getLanIpAddress();
      if (!lanIp) {
        // Environment has no non-loopback IPv4 interface; middleware unit tests above cover non-loopback logic.
        return;
      }

      const lanBase = `http://${lanIp}:${port}`;
      const token = tokenManager.getToken();

      // 1. Minimal health check works without auth
      const healthRes = await fetch(`${lanBase}/api/health`);
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({ status: 'ok' });

      // 2. Unauthenticated non-loopback requests to sensitive routes fail with 403
      const unauthExport = await fetch(`${lanBase}/api/data/export`);
      expect(unauthExport.status).toBe(403);

      const unauthWords = await fetch(`${lanBase}/api/words`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ word: 'unauth-canary', meaning: 'inert-test', level: 'A1' }),
      });
      expect(unauthWords.status).toBe(403);

      const unauthImport = await fetch(`${lanBase}/api/data/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Confirm-Replace': 'true' },
        body: JSON.stringify({
          schemaVersion: 1,
          exportedAt: '2026-01-01T00:00:00.000Z',
          wordCount: 0,
          data: { words: [], learning_states: [], review_history: [], folders: [], word_folders: [] },
        }),
      });
      expect(unauthImport.status).toBe(403);

      // 3. Unauthenticated or wrong-token sync requests fail with 401
      const unauthBundle = await fetch(`${lanBase}/api/sync/bundle`);
      expect(unauthBundle.status).toBe(401);

      const unauthSync = await fetch(`${lanBase}/api/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bundle: { version: 1, deviceId: 'x', exportedAt: new Date().toISOString(), words: [], folders: [], word_folders: [], review_history: [] } }),
      });
      expect(unauthSync.status).toBe(401);

      const wrongTokenBundle = await fetch(`${lanBase}/api/sync/bundle`, {
        headers: { Authorization: `Bearer ${'0'.repeat(64)}` },
      });
      expect(wrongTokenBundle.status).toBe(401);

      // 4. Authenticated non-loopback requests succeed on /api/sync and /api/sync/bundle
      const authedBundle = await fetch(`${lanBase}/api/sync/bundle`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(authedBundle.status).toBe(200);

      const authedSync = await fetch(`${lanBase}/api/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bundle: {
            version: 1,
            deviceId: 'android-peer',
            exportedAt: new Date().toISOString(),
            words: [],
            folders: [],
            word_folders: [],
            review_history: [],
          },
        }),
      });
      expect(authedSync.status).toBe(200);

      // /api/sync/info for non-loopback must NOT expose pairingToken
      const authedInfo = await fetch(`${lanBase}/api/sync/info`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(authedInfo.status).toBe(200);
      const authedInfoBody = await authedInfo.json();
      expect('pairingToken' in authedInfoBody).toBe(false);

      // 5. Authenticated non-loopback requests STILL get 403 on /api/data/import, /api/words, /api/sync/token/rotate
      const authedImport = await fetch(`${lanBase}/api/data/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Confirm-Replace': 'true',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          schemaVersion: 1,
          exportedAt: '2026-01-01T00:00:00.000Z',
          wordCount: 0,
          data: { words: [], learning_states: [], review_history: [], folders: [], word_folders: [] },
        }),
      });
      expect(authedImport.status).toBe(403);

      const authedWords = await fetch(`${lanBase}/api/words`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ word: 'blocked', meaning: 'blocked', level: 'A1' }),
      });
      expect(authedWords.status).toBe(403);

      const remoteRotate = await fetch(`${lanBase}/api/sync/token/rotate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(remoteRotate.status).toBe(403);

      // 6. Rotating token from loopback immediately revokes old token
      const rotateRes = await fetch(`http://127.0.0.1:${port}/api/sync/token/rotate`, {
        method: 'POST',
      });
      expect(rotateRes.status).toBe(200);
      const { pairingToken: newToken } = await rotateRes.json();
      expect(newToken).not.toBe(token);

      const revokedRes = await fetch(`${lanBase}/api/sync/bundle`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(revokedRes.status).toBe(401);

      const newTokenRes = await fetch(`${lanBase}/api/sync/bundle`, {
        headers: { Authorization: `Bearer ${newToken}` },
      });
      expect(newTokenRes.status).toBe(200);
    });

    it('rate-limits excessive non-loopback authorization attempts with HTTP 429 while exempting loopback', async () => {
      const lanIp = getLanIpAddress();
      if (!lanIp) {
        return;
      }

      const limitedApp = createApp({
        allowLan: true,
        tokenManager,
        lanRateLimit: { windowMs: 60_000, limit: 3 },
      });

      let limitedServer!: Server;
      let limitedPort!: number;
      await new Promise<void>((resolve) => {
        limitedServer = limitedApp.listen(0, '0.0.0.0', () => {
          limitedPort = (limitedServer.address() as AddressInfo).port;
          resolve();
        });
      });

      try {
        // First 3 non-loopback unauthorized requests hit auth guard -> 401
        for (let i = 0; i < 3; i++) {
          const res = await fetch(`http://${lanIp}:${limitedPort}/api/sync/bundle`, {
            headers: { Authorization: `Bearer ${'0'.repeat(64)}` },
          });
          expect(res.status).toBe(401);
        }

        // 4th non-loopback request is rejected by rate limiter -> 429
        const throttled = await fetch(`http://${lanIp}:${limitedPort}/api/sync/bundle`, {
          headers: { Authorization: `Bearer ${'0'.repeat(64)}` },
        });
        expect(throttled.status).toBe(429);
        const body = await throttled.json();
        expect(body.error).toMatch(/too many requests/i);

        // Loopback desktop requests remain unaffected by the non-loopback rate limiter
        for (let i = 0; i < 5; i++) {
          const localRes = await fetch(`http://127.0.0.1:${limitedPort}/api/health`);
          expect(localRes.status).toBe(200);
        }
      } finally {
        await new Promise<void>((resolve) => limitedServer.close(() => resolve()));
      }
    });
  });

  describe('LAN mode CORS pinning & origin-aware loopback auth (lanMode: true)', () => {
    let db: Database.Database;
    let server: Server;
    let port: number;
    let tokenManager: ReturnType<typeof createLanTokenManager>;

    beforeEach(async () => {
      db = new Database(':memory:');
      db.pragma('foreign_keys = ON');
      initializeSchema(db);
      globalThis.__TEST_DB__ = db;

      WordService.createWord({ word: 'secret_vocab', meaning: 'private desktop entry', level: 'C1' });

      const tokenPath = path.join(tempDir, 'lan-mode-token');
      tokenManager = createLanTokenManager({ tokenFilePath: tokenPath });
      const app = createApp({ allowLan: true, lanMode: true, tokenManager });

      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          port = (server.address() as AddressInfo).port;
          resolve();
        });
      });
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    });

    it('blocks untrusted RFC 1918 and .local origins on loopback requests without leaking pairingToken or export data', async () => {
      const hostLanIp = getLanIpAddress();
      const untrustedRfc1918 = hostLanIp === '192.168.99.99' ? '192.168.99.98' : '192.168.99.99';
      const untrustedOrigins = [
        `http://${untrustedRfc1918}:5173`,
        `http://${untrustedRfc1918}:3001`,
        'http://10.254.254.99:4173',
        'http://attacker.local:5173',
        'http://peer-device.local:3001',
      ];
      const liveToken = tokenManager.getToken();

      for (const origin of untrustedOrigins) {
        const infoRes = await fetch(`http://127.0.0.1:${port}/api/sync/info`, {
          headers: { Origin: origin },
        });
        expect(infoRes.status).toBe(403);
        expect(infoRes.headers.get('access-control-allow-origin')).toBeNull();
        const infoText = await infoRes.text();
        expect(infoText).not.toContain(liveToken);
        expect(infoText).not.toContain('pairingToken');

        const exportRes = await fetch(`http://127.0.0.1:${port}/api/data/export`, {
          headers: { Origin: origin },
        });
        expect(exportRes.status).toBe(403);
        expect(exportRes.headers.get('access-control-allow-origin')).toBeNull();
        const exportText = await exportRes.text();
        expect(exportText).not.toContain('secret_vocab');
        expect(exportText).not.toContain(liveToken);

        const rotateRes = await fetch(`http://127.0.0.1:${port}/api/sync/token/rotate`, {
          method: 'POST',
          headers: { Origin: origin },
        });
        expect(rotateRes.status).toBe(403);
        expect(rotateRes.headers.get('access-control-allow-origin')).toBeNull();
        const rotateText = await rotateRes.text();
        expect(rotateText).not.toContain(liveToken);
        expect(tokenManager.getToken()).toBe(liveToken);
      }
    });

    it('enforces non-local auth, token redaction, rotation block, and rate limiting even for explicitly allowed LAN origins on loopback', async () => {
      const explicitLanOrigin = 'http://192.168.99.50:5173';
      const liveToken = tokenManager.getToken();
      const customApp = createApp({
        allowLan: true,
        lanMode: true,
        allowedLanOrigins: [explicitLanOrigin],
        tokenManager,
        lanRateLimit: { windowMs: 60_000, limit: 3 },
      });

      let customServer!: Server;
      let customPort!: number;
      await new Promise<void>((resolve) => {
        customServer = customApp.listen(0, '127.0.0.1', () => {
          customPort = (customServer.address() as AddressInfo).port;
          resolve();
        });
      });

      try {
        // 1. /api/data/export is forbidden even on loopback when Origin is non-local
        const exportRes = await fetch(`http://127.0.0.1:${customPort}/api/data/export`, {
          headers: { Origin: explicitLanOrigin },
        });
        expect(exportRes.status).toBe(403);
        expect(await exportRes.text()).not.toContain('secret_vocab');

        // 2. /api/sync/info without Bearer token returns 401 and does not leak pairingToken
        const unauthInfoRes = await fetch(`http://127.0.0.1:${customPort}/api/sync/info`, {
          headers: { Origin: explicitLanOrigin },
        });
        expect(unauthInfoRes.status).toBe(401);
        expect(await unauthInfoRes.text()).not.toContain(liveToken);

        // 3. /api/sync/info WITH valid Bearer token returns 200 but still redacts pairingToken
        const authedInfoRes = await fetch(`http://127.0.0.1:${customPort}/api/sync/info`, {
          headers: {
            Origin: explicitLanOrigin,
            Authorization: `Bearer ${liveToken}`,
          },
        });
        expect(authedInfoRes.status).toBe(200);
        const authedInfo = await authedInfoRes.json();
        expect('pairingToken' in authedInfo).toBe(false);

        // 4. 4th request from non-local Origin on loopback hits lanRateLimiter (429)
        const throttledRes = await fetch(`http://127.0.0.1:${customPort}/api/sync/token/rotate`, {
          method: 'POST',
          headers: {
            Origin: explicitLanOrigin,
            Authorization: `Bearer ${liveToken}`,
          },
        });
        expect(throttledRes.status).toBe(429);
        expect(tokenManager.getToken()).toBe(liveToken);

        // 5. Local desktop requests (no Origin or ALLOWED_ORIGINS) remain exempt and authorized
        const localInfoRes = await fetch(`http://127.0.0.1:${customPort}/api/sync/info`, {
          headers: { Origin: 'http://localhost:5173' },
        });
        expect(localInfoRes.status).toBe(200);
        const localInfo = await localInfoRes.json();
        expect(localInfo.pairingToken).toBe(liveToken);
      } finally {
        await new Promise<void>((resolve) => customServer.close(() => resolve()));
      }
    });

    it('rejects /api/sync/token/rotate from an allowed LAN origin on loopback even with valid Bearer token', async () => {
      const explicitLanOrigin = 'http://192.168.99.51:5173';
      const liveToken = tokenManager.getToken();
      const customApp = createApp({
        allowLan: true,
        lanMode: true,
        allowedLanOrigins: [explicitLanOrigin],
        tokenManager,
      });

      let customServer!: Server;
      let customPort!: number;
      await new Promise<void>((resolve) => {
        customServer = customApp.listen(0, '127.0.0.1', () => {
          customPort = (customServer.address() as AddressInfo).port;
          resolve();
        });
      });

      try {
        const rotateRes = await fetch(`http://127.0.0.1:${customPort}/api/sync/token/rotate`, {
          method: 'POST',
          headers: {
            Origin: explicitLanOrigin,
            Authorization: `Bearer ${liveToken}`,
          },
        });
        expect(rotateRes.status).toBe(403);
        expect(await rotateRes.text()).not.toContain(liveToken);
        expect(tokenManager.getToken()).toBe(liveToken);
      } finally {
        await new Promise<void>((resolve) => customServer.close(() => resolve()));
      }
    });
  });
});
