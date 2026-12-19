// Runs the portal on a computer. Online, Vercel uses api/index.js instead.
const { handler, prepare } = require('./portal.js');
prepare().then(() => {
  const server = require('node:http').createServer(handler);
  server.listen(process.env.PORT || 4100, process.env.HOST || '127.0.0.1', () => console.log(`Portal running at http://localhost:${server.address().port}`));
}).catch((e) => { console.error(e.message); process.exit(1); });
