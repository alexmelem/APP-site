const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');

// Normalize API_BASE_URL so whether env is "https://api.aposenteiapp.com.br" or "https://api.aposenteiapp.com.br/api",
// proxied requests map cleanly to `${API_ORIGIN}/api/...`
const RAW_API_BASE = (process.env.API_BASE_URL || process.env.EXPO_PUBLIC_API_URL || 'https://api.aposenteiapp.com.br').trim().replace(/\/+$/, '');
const API_ORIGIN = RAW_API_BASE.replace(/\/api$/i, '');

const RAW_ASAAS_KEY = (process.env.ASAAS_API_KEY || '').trim();
const ASAAS_ENV = (process.env.ASAAS_ENV || 'production').toLowerCase();
const ASAAS_HOST = ASAAS_ENV === 'sandbox' ? 'api-sandbox.asaas.com' : 'api.asaas.com';

const EVOLUTION_API_URL = (process.env.EVOLUTION_API_URL || 'https://whats.aposentei.com.br').trim().replace(/\/+$/, '');
const EVOLUTION_API_KEY = (process.env.EVOLUTION_API_KEY || '').trim();
const EVOLUTION_INSTANCE = (process.env.EVOLUTION_INSTANCE || 'aposentei').trim();
const VIDEO_DRIVE_EMBED_URL = (process.env.VIDEO_DRIVE_EMBED_URL || 'https://drive.google.com/file/d/1QxGrzV57kgYHzI3r2-HjLg2XjTSR0fSK/preview').trim();

const PLAN_CATALOG = {
  '5': { credits: 5, monthlyPrice: 49.90, label: '5 Créditos' },
  '10': { credits: 10, monthlyPrice: 149.90, label: '10 Créditos' },
  '20': { credits: 20, monthlyPrice: 229.90, label: '20 Créditos' },
};

const CYCLE_DISCOUNT = {
  mensal: { months: 1, factor: 1.0, label: 'Mensal' },
  semestral: { months: 6, factor: 0.90, label: 'Semestral (10% off)' },
  anual: { months: 12, factor: 0.80, label: 'Anual (20% off)' },
};

const STATIC_FILES = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/perfil-consumidor': { file: 'perfil-consumidor.html', type: 'text/html; charset=utf-8' },
  '/perfil-advogado': { file: 'perfil-advogado.html', type: 'text/html; charset=utf-8' },
  '/perfil-contabil': { file: 'perfil-contabil.html', type: 'text/html; charset=utf-8' },
  '/perfil-empresa': { file: 'perfil-empresa.html', type: 'text/html; charset=utf-8' },
  '/planos': { file: 'planos.html', type: 'text/html; charset=utf-8' },
  '/assinar': { file: 'assinar.html', type: 'text/html; charset=utf-8' },
  '/entrar': { file: 'entrar.html', type: 'text/html; charset=utf-8' },
  '/app': { file: 'app.html', type: 'text/html; charset=utf-8' },
  '/pagamentos': { file: 'pagamentos.html', type: 'text/html; charset=utf-8' },
  '/sobre': { file: 'sobre.html', type: 'text/html; charset=utf-8' },
  '/contato': { file: 'contato.html', type: 'text/html; charset=utf-8' },
  '/termos': { file: 'termos.html', type: 'text/html; charset=utf-8' },
  '/privacidade': { file: 'privacidade.html', type: 'text/html; charset=utf-8' },
  '/sitemap.xml': { file: 'sitemap.xml', type: 'application/xml; charset=utf-8' },
  '/robots.txt': { file: 'robots.txt', type: 'text/plain; charset=utf-8' },
  '/llms.txt': { file: 'llms.txt', type: 'text/plain; charset=utf-8' },
  '/.well-known/mcp/server-card.json': { file: 'server-card.json', type: 'application/json; charset=utf-8' },
  '/404.html': { file: '404.html', type: 'text/html; charset=utf-8' },
};

const LINK_HEADER = [
  '<https://aposenteiapp.com.br/llms.txt>; rel="describedby"; type="text/plain"',
  '<https://aposenteiapp.com.br/sitemap.xml>; rel="sitemap"; type="application/xml"',
  '<https://aposenteiapp.com.br/>; rel="alternate"; type="text/markdown"'
].join(', ');

function sendJson(res, statusCode, obj) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function getCandidateAsaasKeys() {
  const clean = String(RAW_ASAAS_KEY || '').trim();
  const keys = [];
  if (clean) keys.push(clean);
  if (clean.startsWith('$')) {
    keys.push(clean.slice(1));
  } else if (clean.startsWith('aact_')) {
    keys.push('$' + clean);
  }
  return [...new Set(keys)];
}

function asaasRequestWithToken(token, method, reqPath, bodyObj) {
  return new Promise((resolve, reject) => {
    const payload = bodyObj ? JSON.stringify(bodyObj) : '';
    const options = {
      hostname: ASAAS_HOST,
      port: 443,
      path: reqPath,
      method,
      headers: {
        'Content-Type': 'application/json',
        'access_token': token,
        'User-Agent': 'AposenteiSite/1.0',
      },
      timeout: 10000,
    };
    if (payload) {
      options.headers['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try {
          const parsed = raw ? JSON.parse(raw) : {};
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            const msg = (parsed && parsed.errors && parsed.errors[0] && parsed.errors[0].description)
              || `Asaas HTTP ${res.statusCode}`;
            const err = new Error(msg);
            err.statusCode = res.statusCode;
            reject(err);
          }
        } catch (_) {
          reject(new Error('Resposta inválida do Asaas'));
        }
      });
    });

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Tempo limite excedido ao falar com o Asaas'));
    });

    if (payload) req.write(payload);
    req.end();
  });
}

async function createAsaasPaymentResilient(customerPayload, paymentPayload) {
  const candidates = getCandidateAsaasKeys();
  let lastErr = new Error('Chave Asaas não configurada');

  for (const token of candidates) {
    try {
      const customer = await asaasRequestWithToken(token, 'POST', '/v3/customers', customerPayload);
      const payment = await asaasRequestWithToken(token, 'POST', '/v3/payments', {
        ...paymentPayload,
        customer: customer.id,
      });
      return payment;
    } catch (err) {
      lastErr = err;
      if (err && err.statusCode === 401) {
        continue;
      }
      break;
    }
  }
  throw lastErr;
}

async function handleAsaasCheckout(req, res) {
  const rawBuf = await readRawBody(req);
  let data = {};
  try {
    data = rawBuf.length ? JSON.parse(rawBuf.toString('utf8')) : {};
  } catch (_) {
    data = {};
  }

  const planKey = String(data.plano || '5');
  const cycleKey = String(data.ciclo || 'mensal');
  const perfil = String(data.perfil || 'consumidor');
  const nome = String(data.nome || 'Cliente Aposentei').trim();
  const email = String(data.email || 'cliente@aposenteiapp.com.br').trim();
  const cpfCnpj = String(data.cpfCnpj || '').replace(/\D/g, '');
  const billingType = String(data.billingType || 'UNDEFINED').toUpperCase();

  const planInfo = PLAN_CATALOG[planKey] || PLAN_CATALOG['5'];
  const cycleInfo = CYCLE_DISCOUNT[cycleKey] || CYCLE_DISCOUNT.mensal;
  const totalValue = Number((planInfo.monthlyPrice * cycleInfo.months * cycleInfo.factor).toFixed(2));
  const dueDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const systemFallbackUrl = `/pagamentos?plano=${encodeURIComponent(planKey)}&ciclo=${encodeURIComponent(cycleKey)}&perfil=${encodeURIComponent(perfil)}&origem=sistema&msg=asaas-fallback`;

  const customerPayload = {
    name: nome || 'Cliente Aposentei',
    email: email || 'cliente@aposenteiapp.com.br',
    externalReference: `aposentei_${perfil}_${planKey}_${Date.now()}`,
  };
  if (cpfCnpj.length === 11 || cpfCnpj.length === 14) {
    customerPayload.cpfCnpj = cpfCnpj;
  }

  const paymentPayload = {
    billingType: ['BOLETO', 'CREDIT_CARD', 'PIX'].includes(billingType) ? billingType : 'UNDEFINED',
    value: totalValue,
    dueDate,
    description: `Aposentei! - ${planInfo.label} (${cycleInfo.label}) - Perfil: ${perfil}`,
    externalReference: `plano_${planKey}_ciclo_${cycleKey}_perfil_${perfil}`,
  };

  try {
    const payment = await createAsaasPaymentResilient(customerPayload, paymentPayload);
    const checkoutUrl = payment.invoiceUrl || payment.bankSlipUrl || systemFallbackUrl;
    sendJson(res, 200, {
      ok: true,
      paymentId: payment.id,
      invoiceUrl: checkoutUrl,
      billingType: payment.billingType,
      value: totalValue,
    });
  } catch (err) {
    console.error('[Asaas Checkout Fallback -> Sistema]:', err && err.message ? err.message : err);
    sendJson(res, 200, {
      ok: false,
      fallbackToSystem: true,
      redirectUrl: systemFallbackUrl,
      reason: err && err.message ? err.message : 'Asaas indisponível no momento; usando pagamento do sistema.',
    });
  }
}

function evolutionRequest(method, reqPath, bodyObj) {
  return new Promise((resolve, reject) => {
    if (!EVOLUTION_API_URL || !EVOLUTION_API_KEY) {
      reject(new Error('EVOLUTION_API_URL ou EVOLUTION_API_KEY não configurada'));
      return;
    }
    const parsedUrl = new URL(`${EVOLUTION_API_URL}${reqPath}`);
    const isHttps = parsedUrl.protocol === 'https:';
    const transport = isHttps ? https : http;
    const payload = bodyObj ? JSON.stringify(bodyObj) : '';

    const options = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (isHttps ? 443 : 80),
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method,
      headers: {
        'Content-Type': 'application/json',
        'apikey': EVOLUTION_API_KEY,
        'User-Agent': 'AposenteiSite/1.0',
      },
      timeout: 12000,
    };
    if (payload) {
      options.headers['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = transport.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try {
          const parsed = raw ? JSON.parse(raw) : {};
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            reject(new Error(parsed.message || `Evolution API HTTP ${res.statusCode}`));
          }
        } catch (_) {
          reject(new Error('Resposta inválida da Evolution API'));
        }
      });
    });

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Tempo limite excedido ao falar com a Evolution API'));
    });

    if (payload) req.write(payload);
    req.end();
  });
}

async function handleEvolutionSendText(req, res) {
  const rawBuf = await readRawBody(req);
  let data = {};
  try {
    data = rawBuf.length ? JSON.parse(rawBuf.toString('utf8')) : {};
  } catch (_) {
    data = {};
  }

  const number = String(data.number || '').replace(/\D/g, '');
  const text = String(data.text || '').trim();
  const instance = String(data.instance || EVOLUTION_INSTANCE).trim();

  if (!number || !text) {
    sendJson(res, 400, { ok: false, error: 'Informe number e text.' });
    return;
  }

  try {
    const result = await evolutionRequest(
      'POST',
      `/message/sendText/${encodeURIComponent(instance)}`,
      { number, text }
    );
    sendJson(res, 200, { ok: true, result });
  } catch (err) {
    sendJson(res, 502, {
      ok: false,
      error: err && err.message ? err.message : 'Falha ao enviar mensagem pela Evolution API',
    });
  }
}

const CRM_DATA_DIR = path.join(ROOT_DIR, 'data');
const CRM_DB_FILE = path.join(CRM_DATA_DIR, 'crm-leads.json');
let memoryCrmStore = { leads: [], activities: [] };

function loadCrmStore() {
  try {
    if (fs.existsSync(CRM_DB_FILE)) {
      const raw = fs.readFileSync(CRM_DB_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.leads)) {
        memoryCrmStore = {
          leads: parsed.leads,
          activities: Array.isArray(parsed.activities) ? parsed.activities : [],
        };
        return memoryCrmStore;
      }
    }
  } catch (_) {}
  return memoryCrmStore;
}

function saveCrmStore(store) {
  memoryCrmStore = store;
  try {
    if (!fs.existsSync(CRM_DATA_DIR)) {
      fs.mkdirSync(CRM_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(CRM_DB_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch (_) {}
}

function buildCrmSummary(store) {
  const leads = store.leads || [];
  const byStage = { novo: 0, qualificado: 0, proposta: 0, convertido: 0, perdido: 0 };
  const byProfile = { consumidor: 0, advogado: 0, contabil: 0, empresa: 0 };
  leads.forEach((l) => {
    const st = String(l.stage || 'novo').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(byStage, st)) byStage[st] += 1;
    else byStage.novo += 1;
    const pr = String(l.perfil || 'consumidor').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(byProfile, pr)) byProfile[pr] += 1;
  });
  const pendingTasks = (store.activities || []).filter((a) => !a.done).length;
  return { totalLeads: leads.length, byStage, byProfile, pendingTasks };
}

function parseBodySafe(rawBuf) {
  if (!rawBuf || !rawBuf.length) return {};
  try {
    return JSON.parse(rawBuf.toString('utf8'));
  } catch (_) {
    return {};
  }
}

function handleCrmRoutes(req, res, urlPath, rawBuf) {
  const store = loadCrmStore();
  if (urlPath === '/api/crm/summary' && req.method === 'GET') {
    sendJson(res, 200, { ok: true, summary: buildCrmSummary(store) });
    return true;
  }
  if (urlPath === '/api/crm/leads' && req.method === 'GET') {
    sendJson(res, 200, { ok: true, leads: store.leads, summary: buildCrmSummary(store) });
    return true;
  }
  if (urlPath === '/api/crm/leads' && req.method === 'POST') {
    const body = parseBodySafe(rawBuf);
    const now = new Date().toISOString();
    const newLead = {
      id: 'lead_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      nome: String(body.nome || body.name || 'Contato Aposentei').trim(),
      email: String(body.email || '').trim(),
      telefone: String(body.telefone || body.phone || '').trim(),
      perfil: String(body.perfil || 'consumidor').toLowerCase(),
      stage: String(body.stage || 'novo').toLowerCase(),
      origem: String(body.origem || 'site').trim(),
      planoInteresse: String(body.planoInteresse || body.plano || '').trim(),
      observacoes: String(body.observacoes || body.notes || '').trim(),
      createdAt: now,
      updatedAt: now,
    };
    store.leads.unshift(newLead);
    saveCrmStore(store);
    sendJson(res, 201, { ok: true, lead: newLead, summary: buildCrmSummary(store) });
    return true;
  }
  if (urlPath.startsWith('/api/crm/leads/') && req.method === 'PATCH') {
    const leadId = decodeURIComponent(urlPath.slice('/api/crm/leads/'.length));
    const patchBody = parseBodySafe(rawBuf);
    let found = null;
    store.leads = store.leads.map((item) => {
      if (item.id === leadId) {
        found = Object.assign({}, item, patchBody, { id: item.id, updatedAt: new Date().toISOString() });
        return found;
      }
      return item;
    });
    if (!found) {
      sendJson(res, 404, { ok: false, error: 'Lead não encontrado' });
      return true;
    }
    saveCrmStore(store);
    sendJson(res, 200, { ok: true, lead: found, summary: buildCrmSummary(store) });
    return true;
  }
  if (urlPath.startsWith('/api/crm/leads/') && req.method === 'DELETE') {
    const delId = decodeURIComponent(urlPath.slice('/api/crm/leads/'.length));
    const beforeLen = store.leads.length;
    store.leads = store.leads.filter((item) => item.id !== delId);
    store.activities = store.activities.filter((act) => act.leadId !== delId);
    if (store.leads.length === beforeLen) {
      sendJson(res, 404, { ok: false, error: 'Lead não encontrado' });
      return true;
    }
    saveCrmStore(store);
    sendJson(res, 200, { ok: true, deletedId: delId, summary: buildCrmSummary(store) });
    return true;
  }
  if (urlPath === '/api/crm/activities' && req.method === 'GET') {
    sendJson(res, 200, { ok: true, activities: store.activities });
    return true;
  }
  if (urlPath === '/api/crm/activities' && req.method === 'POST') {
    const actBody = parseBodySafe(rawBuf);
    const newAct = {
      id: 'act_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      leadId: String(actBody.leadId || '').trim(),
      tipo: String(actBody.tipo || 'followup').trim(),
      descricao: String(actBody.descricao || '').trim(),
      dueDate: String(actBody.dueDate || '').trim(),
      done: Boolean(actBody.done),
      createdAt: new Date().toISOString(),
    };
    store.activities.unshift(newAct);
    saveCrmStore(store);
    sendJson(res, 201, { ok: true, activity: newAct });
    return true;
  }
  return false;
}

const { forwardApiProxy: executeApiProxy } = require('./api-proxy');

function forwardApiProxy(req, res, reqUrlObj) {
  return executeApiProxy(req, res, reqUrlObj);
}

const server = http.createServer((req, res) => {
  const parsedReqUrl = new URL(req.url || '/', 'https://aposenteiapp.com.br');
  const urlPath = parsedReqUrl.pathname.replace(/\/+$/, '') || '/';
  const acceptHeader = String(req.headers['accept'] || '').toLowerCase();

  if ((urlPath === '/health' || urlPath === '/_health') && req.method === 'GET') {
    sendJson(res, 200, {
      status: 'ok',
      app: 'Aposentei! Site Mestre',
      entrypoint: 'server/index.js',
      apiBaseUrl: `${API_ORIGIN}/api`,
      publicDirExists: fs.existsSync(PUBLIC_DIR),
    });
    return;
  }

  // Encaminha qualquer /api/* para API_BASE_URL antes de rotas estáticas e fallback 404
  if (urlPath === '/api' || urlPath.startsWith('/api/')) {
    forwardApiProxy(req, res, parsedReqUrl);
    return;
  }

  if (urlPath === '/api/config/runtime' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      apiBaseUrl: `${API_ORIGIN}/api`,
      appUrl: 'https://app.aposenteiapp.com.br',
      driveEmbedUrl: VIDEO_DRIVE_EMBED_URL,
    });
    return;
  }

  if (urlPath === '/api/config/video' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      driveEmbedUrl: VIDEO_DRIVE_EMBED_URL,
    });
    return;
  }

  if (urlPath === '/api/asaas/checkout' && req.method === 'POST') {
    handleAsaasCheckout(req, res);
    return;
  }

  if (urlPath === '/api/evolution/send-text' && req.method === 'POST') {
    handleEvolutionSendText(req, res);
    return;
  }

  // Forward all /api/... routes directly to API_BASE_URL (https://api.aposenteiapp.com.br/api/...)
  if (urlPath === '/api' || urlPath.startsWith('/api/')) {
    forwardApiProxy(req, res, parsedReqUrl);
    return;
  }

  if ((urlPath === '/' || urlPath === '/index.html') && acceptHeader.includes('text/markdown')) {
    const mdPath = path.join(PUBLIC_DIR, 'index.md');
    fs.readFile(mdPath, 'utf8', (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Erro ao carregar Markdown.');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Link': LINK_HEADER,
      });
      res.end(data);
    });
    return;
  }

  if (STATIC_FILES[urlPath]) {
    const asset = STATIC_FILES[urlPath];
    const filePath = path.join(PUBLIC_DIR, asset.file);
    fs.readFile(filePath, 'utf8', (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Erro ao carregar o arquivo.');
        return;
      }
      const headers = { 'Content-Type': asset.type };
      if (urlPath === '/' || urlPath === '/index.html') {
        headers['Link'] = LINK_HEADER;
      }
      res.writeHead(200, headers);
      res.end(data);
    });
    return;
  }

  if (urlPath.startsWith('/assets/')) {
    const safeRel = path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const mediaPath = path.join(PUBLIC_DIR, safeRel);
    const publicAssetsRoot = path.join(PUBLIC_DIR, 'assets');
    if (mediaPath.startsWith(publicAssetsRoot) && fs.existsSync(mediaPath) && fs.statSync(mediaPath).isFile()) {
      const ext = path.extname(mediaPath).toLowerCase();
      const mimeMap = {
        '.mp4': 'video/mp4',
        '.webm': 'video/webm',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.svg': 'image/svg+xml',
      };
      const contentType = mimeMap[ext] || 'application/octet-stream';
      const stat = fs.statSync(mediaPath);
      const range = req.headers.range;
      if (range && contentType.startsWith('video/')) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
        const chunkSize = (end - start) + 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunkSize,
          'Content-Type': contentType,
        });
        fs.createReadStream(mediaPath, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': stat.size,
          'Accept-Ranges': 'bytes',
        });
        fs.createReadStream(mediaPath).pipe(res);
      }
      return;
    }
  }

  const notFoundPath = path.join(PUBLIC_DIR, '404.html');
  fs.readFile(notFoundPath, 'utf8', (err, data) => {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(err ? '404 Not Found' : data);
  });
});

server.listen(PORT, () => {
  console.log(`Aposentei rodando na porta ${PORT}`);
});
