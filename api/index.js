import app, { init } from '../server/index.js';

function restoreApiPath(req) {
  const rewrittenPath = req.query?.path;
  if (!rewrittenPath) return;

  const pathValue = Array.isArray(rewrittenPath) ? rewrittenPath.join('/') : String(rewrittenPath);
  const url = new URL(req.url || '/', 'http://localhost');
  url.searchParams.delete('path');

  const search = url.searchParams.toString();
  req.url = `/api/${pathValue}${search ? `?${search}` : ''}`;
}

export default async function handler(req, res) {
  try {
    await init();
    restoreApiPath(req);
    return app(req, res);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Server initialization failed' });
  }
}
