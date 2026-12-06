// Dev-only: `npm start` (CRA) has no /api routes, so POST /api/roast would 404.
// This mounts the Vercel function on the dev server. CRA loads .env into process.env
// here, so GROQ_API_KEY stays server-side. Not used in production builds.
module.exports = function setupProxy(app) {
  app.all('/api/roast', (req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', async () => {
      try {
        req.body = raw ? JSON.parse(raw) : {};
      } catch {
        return res.status(400).json({ error: { message: 'Invalid JSON body.' } });
      }
      // Pick up edits to api/roast.js without restarting the dev server.
      delete require.cache[require.resolve('../api/roast')];
      const handler = require('../api/roast');
      try {
        await handler(req, res);
      } catch (e) {
        if (!res.headersSent) res.status(500).json({ error: { message: e.message } });
      }
    });
  });
};
