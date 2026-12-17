const ALLOWED_HOSTS = new Set([
  'api.binance.com',
  'fapi.binance.com',
  'api-contract.weex.com',
  'fapi.bitunix.com',
  'contract.mexc.com',
  'api.mexc.com'
]);
const ALLOWED_METHODS = new Set(['GET', 'POST']);
export default async function handler(req, res) {
  const token = process.env.RELAY_TOKEN || '';
  if (!token || req.headers['x-relay-token'] !== token) return res.status(401).json({ error: 'Unauthorized' });
  const payload = req.method === 'POST' ? (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})) : req.query;
  let parsed;
  try { parsed = new URL(String(payload.url || '')); } catch (e) { return res.status(400).json({ error: 'Invalid URL' }); }
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) return res.status(403).json({ error: 'Host not allowed' });
  const method = String(payload.method || 'GET').toUpperCase();
  if (!ALLOWED_METHODS.has(method)) return res.status(405).json({ error: 'Method not allowed' });
  try {
    const r = await fetch(parsed.toString(), { method, headers: payload.headers || {}, body: method !== 'GET' && payload.body ? payload.body : undefined });
    return res.status(200).json({ status: r.status, body: await r.text() });
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e) });
  }
}
