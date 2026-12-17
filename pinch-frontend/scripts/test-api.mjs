import http from 'node:http'
const seen = new Map()
function start(port) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`)
    if (url.pathname !== '/deny') {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*')
      res.setHeader('Access-Control-Allow-Credentials', 'true')
      res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? 'authorization,content-type,x-api-key')
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS')
      res.setHeader('Access-Control-Expose-Headers', 'Content-Type,X-Fixture')
      res.setHeader('Vary', 'Origin')
    }
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('X-Fixture', String(port))
    if (url.pathname === '/health') { res.end('{}'); return }
    const key = url.searchParams.get('case') ?? 'default'
    if (url.pathname === '/seen') { res.end(JSON.stringify(seen.get(key) ?? [])); return }
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const record = { port, path: url.pathname, method: req.method, headers: req.headers, body: Buffer.concat(chunks).toString('utf8'), query: [...url.searchParams] }
    seen.set(key, [...(seen.get(key) ?? []), record])
    if (url.pathname === '/redirect') {
      res.writeHead(302, { Location: `http://127.0.0.1:4182/echo?case=${encodeURIComponent(key)}` }); res.end(); return
    }
    if (url.pathname === '/stream') {
      res.write('{"stream":"started"}\n')
      const timer = setInterval(() => res.write('chunk\n'), 150)
      res.on('close', () => { clearInterval(timer); record.disconnected = true })
      return
    }
    if (url.pathname === '/slow') {
      const timer = setTimeout(() => res.end(JSON.stringify(record)), 800)
      res.on('close', () => clearTimeout(timer)); return
    }
    if (url.pathname === '/json-wide') { res.end(JSON.stringify(Array(1000000).fill(0))); return }
    if (url.pathname === '/json-tree') {
      res.end(JSON.stringify(Array.from({ length: 10000 }, (_, id) => ({ id, message: 'x'.repeat(80) })))); return
    }
    if (url.pathname === '/json-keys') { res.end('{"a/b":{"~":{"":true}},"array":[null,true,3],"empty":{},"precision":9007199254740993}'); return }
    if (url.pathname === '/json-max') { res.end('{"payload":"' + 'x'.repeat(10 * 1024 * 1024 - 14) + '"}'); return }
    if (url.pathname === '/invalid-json') { res.end('{broken'); return }
    if (url.pathname === '/empty') { res.writeHead(204); res.end(); return }
    if (url.pathname === '/binary') { res.setHeader('Content-Type', 'application/octet-stream'); res.end(Buffer.from([0, 255, 128, 42])); return }
    if (url.pathname === '/unicode') {
      const value = Buffer.from('{"value":"😀é"}')
      res.write(value.subarray(0, 12)); setTimeout(() => res.end(value.subarray(12)), 30); return
    }
    if (url.pathname === '/oversize') { res.write('x'.repeat(10 * 1024 * 1024)); res.end('x'); return }
    if (url.pathname === '/error') res.statusCode = 500
    res.end(JSON.stringify(record))
  }).listen(port, '127.0.0.1')
}
const servers = [start(4181), start(4182)]
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { for (const server of servers) server.close(); process.exit(0) })
