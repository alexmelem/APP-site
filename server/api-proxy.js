const http = require('http');
const https = require('https');
const { URL } = require('url');

function normalizeApiOrigin(rawBase) {
  const cleaned = String(rawBase || 'https://api.aposenteiapp.com.br').trim().replace(/\/+$/, '');
  return cleaned.replace(/\/api$/i, '');
}

const API_ORIGIN = normalizeApiOrigin(
  process.env.API_BASE_URL || process.env.EXPO_PUBLIC_API_URL || 'https://api.aposenteiapp.com.br'
);

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendProxyJson(res, statusCode, payload) {
  if (!res.headersSent) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
  }
}

function forwardApiProxy(req, res, parsedUrl) {
  const cleanPathname = parsedUrl.pathname.startsWith('/api')
    ? parsedUrl.pathname
    : `/api${parsedUrl.pathname.startsWith('/') ? '' : '/'}${parsedUrl.pathname}`;
  const targetUrl = new URL(`${API_ORIGIN}${cleanPathname}${parsedUrl.search || ''}`);
  const isHttps = targetUrl.protocol === 'https:';
  const transport = isHttps ? https : http;

  readRequestBody(req)
    .then((bodyBuf) => {
      const headers = {};
      for (const [k, v] of Object.entries(req.headers || {})) {
        if (v === undefined) continue;
        const lk = k.toLowerCase();
        if (lk === 'host' || lk === 'connection' || lk === 'content-length') continue;
        headers[k] = v;
      }
      if (!headers['content-type'] && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
      if (!headers['accept'] && !headers['Accept']) {
        headers['Accept'] = 'application/json';
      }
      headers['X-Forwarded-Host'] = req.headers.host || 'www.aposenteiapp.com.br';
      headers['X-Forwarded-Proto'] = 'https';
      if (bodyBuf.length > 0 && req.method !== 'GET' && req.method !== 'HEAD') {
        headers['Content-Length'] = bodyBuf.length;
      }

      const options = {
        hostname: targetUrl.hostname,
        port: targetUrl.port || (isHttps ? 443 : 80),
        path: `${targetUrl.pathname}${targetUrl.search || ''}`,
        method: req.method,
        headers,
        timeout: 12000,
      };

      const proxyReq = transport.request(options, (proxyRes) => {
        const respHeaders = {};
        for (const [rk, rv] of Object.entries(proxyRes.headers || {})) {
          if (rv !== undefined) respHeaders[rk] = rv;
        }
        if (!respHeaders['content-type'] && !respHeaders['Content-Type']) {
          respHeaders['Content-Type'] = 'application/json; charset=utf-8';
        }
        res.writeHead(proxyRes.statusCode || 502, respHeaders);
        proxyRes.pipe(res);
      });

      proxyReq.on('error', (err) => {
        sendProxyJson(res, 502, {
          ok: false,
          error: `Falha de conexão com a API (${API_ORIGIN}${cleanPathname}): ${err && err.message ? err.message : 'erro de rede'}`,
        });
      });

      proxyReq.on('timeout', () => {
        proxyReq.destroy();
        sendProxyJson(res, 504, {
          ok: false,
          error: `Tempo limite excedido ao encaminhar para ${API_ORIGIN}${cleanPathname}`,
        });
      });

      if (bodyBuf.length > 0 && req.method !== 'GET' && req.method !== 'HEAD') {
        proxyReq.write(bodyBuf);
      }
      proxyReq.end();
    })
    .catch((err) => {
      sendProxyJson(res, 400, {
        ok: false,
        error: `Falha ao ler corpo da requisição: ${err && err.message ? err.message : 'requisição inválida'}`,
      });
    });
}

module.exports = {
  API_ORIGIN,
  normalizeApiOrigin,
  forwardApiProxy,
};
