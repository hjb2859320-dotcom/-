import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  dispatchCategoryPush,
  dispatchSelfTestPush,
  getVapidPublicKey,
  isPushConfigured,
} from './server/pushService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  // Web Push API endpoints
  app.get('/api/push/status', (_req, res) => {
    const configured = isPushConfigured();
    res.json({
      configured,
      ...(configured
        ? {}
        : { reason: 'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY 환경변수가 아직 설정되지 않았습니다.' }),
    });
  });

  app.get('/api/push/public-key', (_req, res) => {
    const publicKey = getVapidPublicKey();
    if (!publicKey) {
      res.status(503).json({
        configured: false,
        error: '서버 푸시 발송 키(VAPID)가 아직 설정되지 않았습니다.',
      });
      return;
    }
    res.json({ configured: true, publicKey });
  });

  app.post('/api/push/send', async (req, res) => {
    try {
      const result = await dispatchCategoryPush({
        category: req.body?.category,
        postId: req.body?.postId,
        actorUid: req.body?.actorUid,
      });
      res.status(result.status).json(result.body);
    } catch (err) {
      console.error('Push dispatch error:', err instanceof Error ? err.message : err);
      res.status(500).json({ ok: false, error: '푸시 발송 처리 중 오류가 발생했습니다.' });
    }
  });

  app.post('/api/push/test', async (req, res) => {
    try {
      const result = await dispatchSelfTestPush({
        actorUid: req.body?.actorUid,
        subscriptionDocId: req.body?.subscriptionDocId,
      });
      res.status(result.status).json(result.body);
    } catch (err) {
      console.error('Push test error:', err instanceof Error ? err.message : err);
      res.status(500).json({ ok: false, error: '테스트 푸시 발송 중 오류가 발생했습니다.' });
    }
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
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith(`${path.sep}sw.js`)) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (filePath.endsWith(`${path.sep}manifest.webmanifest`)) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`VAMOS server running on http://0.0.0.0:${port} (push configured: ${isPushConfigured()})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
