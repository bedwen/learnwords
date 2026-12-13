import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import http from 'http';
import net from 'net';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { initializeSchema } from '../server/db/schema';
import { createApp, isAllowedHost, parseHostHeader } from '../server/app';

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

interface HttpResult {
  status: number;
  body: string;
  json: any;
}

function sendHttpRequest(
  port: number,
  path: string,
  headers: Record<string, string> = {}
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          let json: any = null;
          try {
            json = JSON.parse(body);
          } catch {
            // Non-JSON response
          }
          resolve({ status: res.statusCode ?? 0, body, json });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function sendRawHttp10WithoutHost(port: number, path: string): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(`GET ${path} HTTP/1.0\r\nConnection: close\r\n\r\n`);
    });
    let raw = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      raw += chunk;
    });
    socket.on('end', () => {
      const [headerSection, ...bodyParts] = raw.split('\r\n\r\n');
      const statusLine = headerSection.split('\r\n')[0] ?? '';
      const statusMatch = /HTTP\/\d\.\d\s+(\d+)/.exec(statusLine);
      const status = statusMatch ? Number(statusMatch[1]) : 0;
      const body = bodyParts.join('\r\n\r\n');
      let json: any = null;
      try {
        json = JSON.parse(body);
      } catch {
        // Non-JSON response
      }
      resolve({ status, body, json });
    });
    socket.on('error', reject);
  });
}

describe('Host header parsing & allowlist (unit)', () => {
  describe('parseHostHeader', () => {
    it('parses valid hostnames, IPv4, and bracketed IPv6 with and without ports', () => {
      expect(parseHostHeader('localhost')).toBe('localhost');
      expect(parseHostHeader('localhost:3001')).toBe('localhost');
      expect(parseHostHeader('LOCALHOST:5173')).toBe('localhost');
      expect(parseHostHeader('127.0.0.1')).toBe('127.0.0.1');
      expect(parseHostHeader('127.0.0.1:3001')).toBe('127.0.0.1');
      expect(parseHostHeader('[::1]')).toBe('[::1]');
      expect(parseHostHeader('[::1]:3001')).toBe('[::1]');
      expect(parseHostHeader('My-PC.LOCAL:3001')).toBe('my-pc.local');
    });

    it('rejects missing, empty, or malformed Host headers', () => {
      expect(parseHostHeader(undefined)).toBeNull();
      expect(parseHostHeader('')).toBeNull();
      expect(parseHostHeader('   ')).toBeNull();
      expect(parseHostHeader('localhost:')).toBeNull();
      expect(parseHostHeader('localhost:abc')).toBeNull();
      expect(parseHostHeader('localhost:0')).toBeNull();
      expect(parseHostHeader('localhost:65536')).toBeNull();
      expect(parseHostHeader('localhost:3001:8080')).toBeNull();
      expect(parseHostHeader('::1')).toBeNull();
      expect(parseHostHeader('[::1]:')).toBeNull();
      expect(parseHostHeader('[::1]:99999')).toBeNull();
      expect(parseHostHeader('[::1]/extra')).toBeNull();
      expect(parseHostHeader('localhost evil.com')).toBeNull();
      expect(parseHostHeader('127.0.0.1]')).toBeNull();
    });
  });

  describe('isAllowedHost (default localhost mode)', () => {
    it('allows loopback hosts with or without ports', () => {
      expect(isAllowedHost('localhost')).toBe(true);
      expect(isAllowedHost('localhost:3001')).toBe(true);
      expect(isAllowedHost('LOCALHOST:5173')).toBe(true);
      expect(isAllowedHost('127.0.0.1')).toBe(true);
      expect(isAllowedHost('127.0.0.1:3001')).toBe(true);
      expect(isAllowedHost('[::1]')).toBe(true);
      expect(isAllowedHost('[::1]:3001')).toBe(true);
    });

    it('rejects external domains, missing/malformed hosts, and LAN hosts', () => {
      expect(isAllowedHost(undefined)).toBe(false);
      expect(isAllowedHost('')).toBe(false);
      expect(isAllowedHost('rebind.example.invalid:3001')).toBe(false);
      expect(isAllowedHost('evil.com')).toBe(false);
      expect(isAllowedHost('192.168.1.50:3001')).toBe(false);
      expect(isAllowedHost('10.0.0.5:3001')).toBe(false);
      expect(isAllowedHost('172.16.0.10:3001')).toBe(false);
      expect(isAllowedHost('my-pc.local:3001')).toBe(false);
      expect(isAllowedHost('localhost.evil.com:3001')).toBe(false);
    });
  });

  describe('isAllowedHost (--lan mode)', () => {
    it('allows loopback, RFC 1918 private IPv4, and .local mDNS hosts', () => {
      expect(isAllowedHost('localhost:3001', true)).toBe(true);
      expect(isAllowedHost('127.0.0.1:3001', true)).toBe(true);
      expect(isAllowedHost('[::1]:3001', true)).toBe(true);
      expect(isAllowedHost('192.168.1.150:3001', true)).toBe(true);
      expect(isAllowedHost('192.168.0.1', true)).toBe(true);
      expect(isAllowedHost('10.0.0.42:3001', true)).toBe(true);
      expect(isAllowedHost('172.16.0.1:3001', true)).toBe(true);
      expect(isAllowedHost('172.31.255.254:3001', true)).toBe(true);
      expect(isAllowedHost('my-pc.local:3001', true)).toBe(true);
      expect(isAllowedHost('My-MacBook.LOCAL', true)).toBe(true);
    });

    it('rejects public domains, non-RFC-1918 IPs, and invalid .local/IPv4 values', () => {
      expect(isAllowedHost(undefined, true)).toBe(false);
      expect(isAllowedHost('rebind.example.invalid:3001', true)).toBe(false);
      expect(isAllowedHost('evil.local.attacker.com:3001', true)).toBe(false);
      expect(isAllowedHost('.local:3001', true)).toBe(false);
      expect(isAllowedHost('..local:3001', true)).toBe(false);
      expect(isAllowedHost('8.8.8.8:3001', true)).toBe(false);
      expect(isAllowedHost('172.15.0.1:3001', true)).toBe(false);
      expect(isAllowedHost('172.32.0.1:3001', true)).toBe(false);
      expect(isAllowedHost('192.168.256.1:3001', true)).toBe(false);
    });
  });
});

describe('hostGuard HTTP integration', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    initializeSchema(db);
    globalThis.__TEST_DB__ = db;
  });

  afterEach(() => {
    db.close();
  });

  describe('default localhost mode', () => {
    let server: Server;
    let port: number;

    beforeEach(async () => {
      const app = createApp();
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          port = (server.address() as AddressInfo).port;
          resolve();
        });
      });
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('returns HTTP 403 on all API routes when Host is an untrusted external domain without Origin', async () => {
      const paths = [
        '/api/data/export',
        '/api/sync/info',
        '/api/sync/bundle',
        '/api/words',
        '/api/health',
      ];

      for (const path of paths) {
        const res = await sendHttpRequest(port, path, {
          Host: `rebind.example.invalid:${port}`,
        });
        expect(res.status, `Expected 403 for ${path}`).toBe(403);
        expect(res.json).toEqual({ error: 'Host not allowed' });
      }
    });

    it('returns HTTP 200 for valid loopback Host headers (127.0.0.1, localhost, [::1])', async () => {
      const validHosts = [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];

      for (const host of validHosts) {
        const exportRes = await sendHttpRequest(port, '/api/data/export', { Host: host });
        expect(exportRes.status, `Expected 200 for /api/data/export with Host ${host}`).toBe(200);
        expect(exportRes.json.schemaVersion).toBe(1);

        const healthRes = await sendHttpRequest(port, '/api/health', { Host: host });
        expect(healthRes.status, `Expected 200 for /api/health with Host ${host}`).toBe(200);
        expect(healthRes.json).toEqual({ status: 'ok' });
      }
    });

    it('returns HTTP 403 when Host header is missing (HTTP/1.0)', async () => {
      const res = await sendRawHttp10WithoutHost(port, '/api/data/export');
      expect(res.status).toBe(403);
      expect(res.json).toEqual({ error: 'Host not allowed' });
    });

    it('rejects RFC 1918 and .local Host headers when --lan mode is not enabled', async () => {
      for (const host of [`192.168.1.150:${port}`, `my-pc.local:${port}`]) {
        const res = await sendHttpRequest(port, '/api/health', { Host: host });
        expect(res.status).toBe(403);
        expect(res.json).toEqual({ error: 'Host not allowed' });
      }
    });
  });

  describe('--lan mode (allowLan: true)', () => {
    let server: Server;
    let port: number;

    beforeEach(async () => {
      const app = createApp({ allowLan: true });
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          port = (server.address() as AddressInfo).port;
          resolve();
        });
      });
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('allows RFC 1918 IPv4, .local mDNS, and loopback Host headers', async () => {
      const allowedHosts = [
        `127.0.0.1:${port}`,
        `localhost:${port}`,
        `[::1]:${port}`,
        `192.168.1.150:${port}`,
        `10.0.0.25:${port}`,
        `172.16.4.2:${port}`,
        `my-pc.local:${port}`,
      ];

      for (const host of allowedHosts) {
        const healthRes = await sendHttpRequest(port, '/api/health', { Host: host });
        expect(healthRes.status, `Expected 200 for Host ${host}`).toBe(200);
        expect(healthRes.json).toEqual({ status: 'ok' });

        const syncInfoRes = await sendHttpRequest(port, '/api/sync/info', { Host: host });
        expect(syncInfoRes.status, `Expected 200 for /api/sync/info with Host ${host}`).toBe(200);
      }
    });

    it('still rejects untrusted external Host headers with HTTP 403', async () => {
      for (const host of ['rebind.example.invalid:3001', '8.8.8.8:3001', 'evil.local.example.com:3001']) {
        const res = await sendHttpRequest(port, '/api/data/export', { Host: host });
        expect(res.status, `Expected 403 for Host ${host}`).toBe(403);
        expect(res.json).toEqual({ error: 'Host not allowed' });
      }
    });
  });
});
