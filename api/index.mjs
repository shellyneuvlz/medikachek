let cachedApp = null;

function normalizeVercelApiUrl(req) {
  const rawUrl = req.url || '/api';
  const parsed = new URL(rawUrl, 'http://localhost');
  const rewrittenPath = parsed.searchParams.get('__path');

  if (rewrittenPath) {
    parsed.searchParams.delete('__path');
    const cleanPath = rewrittenPath.startsWith('/api')
      ? rewrittenPath
      : `/api${rewrittenPath.startsWith('/') ? '' : '/'}${rewrittenPath}`;
    const remainingQuery = parsed.searchParams.toString();
    req.url = remainingQuery ? `${cleanPath}?${remainingQuery}` : cleanPath;
  } else if (parsed.pathname === '/api/index' || parsed.pathname === '/api/index.mjs') {
    const remainingQuery = parsed.searchParams.toString();
    req.url = remainingQuery ? `/api?${remainingQuery}` : '/api';
  } else if (!parsed.pathname.startsWith('/api')) {
    const remainingQuery = parsed.searchParams.toString();
    const prefixed = `/api${parsed.pathname.startsWith('/') ? '' : '/'}${parsed.pathname}`;
    req.url = remainingQuery ? `${prefixed}?${remainingQuery}` : prefixed;
  }
}

async function readJsonBodyBeforeAsyncImport(req) {
  if (req._body || req.readableEnded) return;
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.includes('application/json')) return;

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  req.body = raw ? JSON.parse(raw) : {};
  req._body = true;
}

export default async function handler(req, res) {
  try {
    normalizeVercelApiUrl(req);

    if (!cachedApp) {
      await readJsonBodyBeforeAsyncImport(req);
      const mod = await import('./_server.mjs');
      cachedApp = mod.default || mod.app;
    }

    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      res.on('finish', done);
      res.on('close', done);

      try {
        cachedApp(req, res);
      } catch (err) {
        console.error('Vercel Express dispatch error:', err);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: err?.message || 'Terjadi kesalahan pada server saat memproses permintaan.',
            })
          );
        } else if (!res.writableEnded) {
          res.end();
        }
        done();
      }
    });
  } catch (bootErr) {
    console.error('Vercel API boot error:', bootErr);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: bootErr?.message || 'Gagal menginisialisasi layanan API server.',
        })
      );
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}
