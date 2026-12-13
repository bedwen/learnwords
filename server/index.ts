import { getDatabase, initializeSchema, closeDatabase } from './db';
import { createApp, getLanIpAddress } from './app';
import { createLanTokenManager, isLoopbackHost } from './lanAuth';

const PORT = Number(process.env.PORT) || 3001;

const isLanFlag = process.argv.includes('--lan');
const HOST = isLanFlag ? '0.0.0.0' : (process.env.HOST || '127.0.0.1');
const isLan = isLanFlag || !isLoopbackHost(HOST);

const tokenManager = createLanTokenManager();
const app = createApp({ allowLan: isLan, lanMode: isLan, tokenManager, port: PORT });

// Initialize database and start server
const db = getDatabase();
initializeSchema(db);

const server = app.listen(PORT, HOST, () => {
  if (isLan) {
    const lanIp = getLanIpAddress();
    const pairingToken = tokenManager.getToken();
    console.log(`LearnWords API running in LAN mode on http://${HOST}:${PORT}`);
    if (lanIp) {
      console.log(`Mobile Peer URL: http://${lanIp}:${PORT}`);
    } else {
      console.log(`Mobile Peer URL: http://<LAN-IP>:${PORT}`);
    }
    console.log(`LAN Pairing Token: ${pairingToken}`);
    console.log('Security notice: Use LAN sync only on trusted Wi-Fi networks.');
  } else {
    console.log(`LearnWords API running on http://${HOST}:${PORT}`);
  }
});


// Graceful shutdown
process.on('SIGINT', () => {
  console.log('Shutting down...');
  server.close();
  closeDatabase();
  process.exit(0);
});

process.on('SIGTERM', () => {
  server.close();
  closeDatabase();
  process.exit(0);
});

export default app;
