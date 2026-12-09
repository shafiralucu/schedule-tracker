// Tiny static server for the local dashboard preview: node test/serve.js <file> [port]
const http = require('http'), fs = require('fs');
const file = process.argv[2], port = +(process.argv[3] || 8765);
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(file));
}).listen(port, () => console.log('preview on http://localhost:' + port));
