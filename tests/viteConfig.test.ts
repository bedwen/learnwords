import { describe, it, expect, afterEach } from 'vitest';
import path from 'path';
import { resolveConfig, type ConfigEnv, type UserConfig } from 'vite';
import viteConfig from '../vite.config';

function evaluateConfig(env: ConfigEnv): UserConfig {
  if (typeof viteConfig === 'function') {
    return viteConfig(env) as UserConfig;
  }
  return viteConfig as UserConfig;
}

describe('Vite server and preview loopback host pinning', () => {
  const originalHost = process.env.HOST;

  afterEach(() => {
    if (originalHost !== undefined) {
      process.env.HOST = originalHost;
    } else {
      delete process.env.HOST;
    }
  });

  it('pins server.host and preview.host to 127.0.0.1 even when HOST=0.0.0.0', () => {
    process.env.HOST = '0.0.0.0';

    const devConfig = evaluateConfig({ command: 'serve', mode: 'development' });
    expect(devConfig.server?.host).toBe('127.0.0.1');
    expect(devConfig.preview?.host).toBe('127.0.0.1');

    const prodConfig = evaluateConfig({ command: 'build', mode: 'production' });
    expect(prodConfig.server?.host).toBe('127.0.0.1');
    expect(prodConfig.preview?.host).toBe('127.0.0.1');
  });

  it('ignores non-loopback HOST values such as :: and LAN IPs', () => {
    for (const host of ['0.0.0.0', '::', '192.168.1.50']) {
      process.env.HOST = host;
      const config = evaluateConfig({ command: 'serve', mode: 'development' });
      expect(config.server?.host).toBe('127.0.0.1');
      expect(config.preview?.host).toBe('127.0.0.1');
    }
  });

  it('preserves /api proxy configuration for local loopback clients on dev and preview ports', () => {
    process.env.HOST = '0.0.0.0';
    const config = evaluateConfig({ command: 'serve', mode: 'development' });

    expect(config.server?.port).toBe(5173);
    expect(config.server?.proxy).toEqual({
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    });

    expect(config.preview?.port).toBe(4173);
    expect(config.preview?.proxy).toEqual({
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    });
  });

  it('resolves server.host and preview.host to 127.0.0.1 through Vite resolveConfig with HOST=0.0.0.0', async () => {
    process.env.HOST = '0.0.0.0';
    const configFile = path.resolve(process.cwd(), 'vite.config.ts');

    const resolvedServe = await resolveConfig({ configFile }, 'serve', 'development');
    expect(resolvedServe.server.host).toBe('127.0.0.1');
    expect(resolvedServe.preview.host).toBe('127.0.0.1');

    const resolvedPreview = await resolveConfig({ configFile }, 'serve', 'production', undefined, true);
    expect(resolvedPreview.server.host).toBe('127.0.0.1');
    expect(resolvedPreview.preview.host).toBe('127.0.0.1');
  });
});
