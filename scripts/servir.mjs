// Servidor estático simples para testar localmente: npm run build && npm run serve
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
const porta = Number(process.env.PORT ?? 5173);
createServer(async (req, res) => {
  let caminho = normalize(decodeURIComponent((req.url ?? '/').split('?')[0]));
  if (caminho.endsWith('/')) caminho += 'index.html';
  try {
    const dados = await readFile(join('dist', caminho));
    res.writeHead(200, { 'Content-Type': tipos[extname(caminho)] ?? 'application/octet-stream' });
    res.end(dados);
  } catch {
    res.writeHead(404);
    res.end('Não encontrado');
  }
}).listen(porta, () => console.log('Frame 3D em http://localhost:' + porta));
