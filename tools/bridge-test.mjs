// Mock of the phone's MCP endpoint (same contract as McpServer.java) to test the bridge.
import http from 'node:http';
import { spawn } from 'node:child_process';
import readline from 'node:readline';

const TOKEN = 'testtoken123';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.writeHead(401); res.end('{"error":"unauthorized"}'); return;
    }
    const r = JSON.parse(body || '{}');
    const reply = (result) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: r.id, result })); };
    if (r.method === 'initialize') reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'sculta-phone', version: '1.0.0' } });
    else if (r.method === 'tools/list') reply({ tools: [{ name: 'sculta_eval', description: 'test', inputSchema: { type: 'object' } }] });
    else if (r.method === 'tools/call') reply({ content: [{ type: 'text', text: `built ${r.params.arguments.code.length} chars` }], isError: false });
    else if (!r.id) { res.writeHead(202); res.end(); }
    else reply({});
  });
});

await new Promise((r) => server.listen(8899, r));
console.log('mock listening 8899');

const bridge = spawn('node', ['mcp-bridge.mjs', 'http://127.0.0.1:8899/mcp', TOKEN], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = readline.createInterface({ input: bridge.stdout });
const got = [];
lines.on('line', (l) => { got.push(l); console.log('BRIDGE>', l.slice(0, 200)); });

const send = (o) => bridge.stdin.write(JSON.stringify(o) + '\n');
send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
send({ jsonrpc: '2.0', method: 'notifications/initialized' });
send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'sculta_eval', arguments: { code: 'a = box(10,10,10)' } } });

await new Promise((r) => setTimeout(r, 1500));

// wrong token path
const bad = spawn('node', ['mcp-bridge.mjs', 'http://127.0.0.1:8899/mcp', 'wrong'], { stdio: ['pipe', 'pipe', 'inherit'] });
const badLines = readline.createInterface({ input: bad.stdout });
badLines.on('line', (l) => console.log('BADBRIDGE>', l.slice(0, 200)));
bad.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }) + '\n');
await new Promise((r) => setTimeout(r, 900));

console.log('RESPONSES:', got.length, '| parse ok:', got.every((g) => { try { JSON.parse(g); return true; } catch { return false; } }));
bridge.kill(); bad.kill(); server.close();
process.exit(0);
