export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type,x-relay-key,authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method === 'GET') return res.status(200).json({ ok: true, relay: 'vercel-wallet-tx' });
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  const key = (process.env.RELAY_TOKEN || process.env.WALLET_RELAY_KEY || '').trim();
  const hdr = String(req.headers['x-relay-key'] || '').trim();
  if (key && hdr !== key) return res.status(401).send('Unauthorized');

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const list = Array.isArray(body.wallets) ? body.wallets : [body];
  const out = [];

  for (const w of list) {
    const chain = String(w.chain || '').toUpperCase();
    const addr = String(w.address || '').trim();
    if (!chain || !addr) {
      out.push({ chain, address: addr, txs: [], dbg: 'MISSING_PARAMS' });
      continue;
    }
    try {
      if (chain === 'BTC') {
        const r = await fetch(`https://mempool.space/api/address/${encodeURIComponent(addr)}/txs`);
        if (!r.ok) throw new Error(`BTC_${r.status}`);
        const j = await r.json();
        out.push({ chain, address: addr, txs: Array.isArray(j) ? j : [], dbg: 'ok:mempool' });
      } else if (chain === 'SOL') {
        const rpc = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
        const r = await fetch(rpc, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSignaturesForAddress', params: [addr, { limit: 50 }] })
        });
        if (!r.ok) throw new Error(`SOL_${r.status}`);
        const j = await r.json();
        out.push({ chain, address: addr, txs: Array.isArray(j.result) ? j.result : [], dbg: 'ok:sol_rpc' });
      } else if (chain === 'BSC' || chain === 'ETH') {
        const isBsc = chain === 'BSC';
        const ak = (process.env.ANKR_API_KEY || '').trim();
        const configuredRpc = (process.env[isBsc ? 'ANKR_BSC_RPC_URL' : 'ANKR_ETH_RPC_URL'] || '').trim();
        const rpc = configuredRpc || (ak
          ? `https://rpc.ankr.com/${isBsc ? 'bsc' : 'eth'}/${encodeURIComponent(ak)}`
          : '');
        if (rpc) {
          const r = await fetch(rpc, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionCount', params: [addr, 'latest'] })
          });
          if (r.ok) {
            const j = await r.json();
            if (j.result) {
              out.push({ chain, address: addr, txs: [], dbg: `ok:ankr_nonce:${j.result}` });
              continue;
            }
          }
        }
        const base = isBsc ? 'https://bsc.blockscout.com' : 'https://eth.blockscout.com';
        const url = `${base}/api/v2/addresses/${encodeURIComponent(addr)}/transactions`;
        const r = await fetch(url);
        if (!r.ok) {
          if (isBsc && r.status === 404) {
            out.push({ chain, address: addr, txs: [], dbg: `BSC_BS_${r.status}:${url}` });
            continue;
          }
          throw new Error(`${chain}_BS_${r.status}:${url}`);
        }
        const j = await r.json();
        out.push({ chain, address: addr, txs: Array.isArray(j.items) ? j.items : [], dbg: 'ok:blockscout' });
      } else if (chain === 'TERRA') {
        const r = await fetch(`https://terra-classic-lcd.publicnode.com/cosmos/tx/v1beta1/txs?events=message.sender%3D%27${encodeURIComponent(addr)}%27&pagination.limit=25`);
        if (!r.ok) throw new Error(`TERRA_${r.status}`);
        const j = await r.json();
        out.push({ chain, address: addr, txs: Array.isArray(j.tx_responses) ? j.tx_responses : [], dbg: 'ok:terra_lcd' });
      } else {
        out.push({ chain, address: addr, txs: [], dbg: 'UNSUPPORTED_CHAIN' });
      }
    } catch (e) {
      out.push({ chain, address: addr, txs: [], dbg: String(e?.message || e) });
    }
  }

  return res.status(200).json(Array.isArray(body.wallets) ? out : out[0]);
}