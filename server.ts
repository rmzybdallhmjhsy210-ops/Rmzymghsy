import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_PROBE_BYTES = 512 * 1024; // 512 KB max per chunk
const MIN_PROBE_BYTES = 1024; // 1 KB min per chunk

// Pre-allocated deterministic payload buffer to avoid per-request GC overhead
const SHARED_PROBE_BUFFER = Buffer.alloc(MAX_PROBE_BYTES, 0x5a);

async function startServer() {
  const app = express();

  app.disable('x-powered-by');

  // Lightweight latency probe endpoint
  app.get('/api/ping', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.json({ ok: true, ts: Date.now() });
  });

  // Real byte-stream throughput & keep-alive probe endpoint
  app.get('/api/probe', (req, res) => {
    const rawBytes = Number(req.query.bytes);
    const requestedBytes = Number.isFinite(rawBytes)
      ? Math.min(MAX_PROBE_BYTES, Math.max(MIN_PROBE_BYTES, Math.floor(rawBytes)))
      : 64 * 1024;

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(requestedBytes));
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');

    res.send(SHARED_PROBE_BUFFER.subarray(0, requestedBytes));
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
