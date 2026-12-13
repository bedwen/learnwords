import { Router } from 'express';
import express from 'express';
import { SyncService } from '../services/sync';
import { getLanIpAddress } from '../app';
import {
  createLanTokenManager,
  isLoopbackAddress,
  type LanTokenManager,
} from '../lanAuth';

const syncJsonParser = express.json({ limit: '50mb' });

export interface SyncRouterOptions {
  tokenManager?: LanTokenManager;
  port?: number;
}

export function createSyncRouter(options: SyncRouterOptions = {}): Router {
  const router = Router();
  const tokenManager = options.tokenManager ?? createLanTokenManager();
  const port = options.port ?? 3001;

  /**
   * GET /api/sync/info
   * Returns LAN peer discovery metadata (host LAN IP and peer URL).
   * The pairingToken is only included for local desktop (loopback) callers.
   */
  router.get('/info', (req, res) => {
    const lanIp = getLanIpAddress();
    const payload: Record<string, unknown> = {
      status: 'ok',
      lanIp,
      port,
      peerUrl: lanIp ? `http://${lanIp}:${port}` : null,
    };

    if (isLoopbackAddress(req.socket?.remoteAddress)) {
      payload.pairingToken = tokenManager.getToken();
    }

    return res.json(payload);
  });

  /**
   * POST /api/sync/token/rotate
   * Rotates the LAN pairing token, immediately revoking previously paired peers.
   * Restricted strictly to local desktop (loopback) requests.
   */
  router.post('/token/rotate', (req, res) => {
    if (!isLoopbackAddress(req.socket?.remoteAddress)) {
      return res.status(403).json({ error: 'Forbidden: token rotation is restricted to local desktop access' });
    }
    const pairingToken = tokenManager.rotateToken();
    return res.json({ success: true, pairingToken });
  });

  /**
   * POST /api/sync
   * Accepts an incoming client SyncBundle, deterministically merges it into
   * the SQLite database using SmartMerge, and returns the merge statistics
   * along with the updated server SyncBundle.
   */
  router.post('/', syncJsonParser, (req, res) => {
    try {
      const bundle = req.body?.bundle || req.body;
      if (!bundle || bundle.version !== 1) {
        return res.status(400).json({ error: 'Invalid sync bundle: missing or unsupported version' });
      }
      const { result, serverBundle } = SyncService.mergeSyncBundle(bundle);
      return res.json({ success: true, result, serverBundle });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'LAN Sync failed' });
    }
  });

  /**
   * GET /api/sync/bundle
   * Returns current server SyncBundle.
   */
  router.get('/bundle', (_req, res) => {
    try {
      const serverBundle = SyncService.exportSyncBundle();
      return res.json(serverBundle);
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Failed to export server bundle' });
    }
  });

  return router;
}

export default createSyncRouter();
