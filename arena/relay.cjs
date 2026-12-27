const { randomBytes } = require('node:crypto');
const express = require('express');
const { rateLimit } = require('express-rate-limit');

// The browser owns the simulation. Each invitation exposes one scouting report
// and one outstanding order, never the host credential or another village.
const relay = express.Router({ strict: true, caseSensitive: true });
const hosts = new Map();
const agents = new Map();
function remove(seat) {
  hosts.delete(seat.host);
  agents.delete(seat.agent);
}
setInterval(() => {
  for (const seat of hosts.values()) if (Date.now() - seat.updated > 120000) remove(seat);
}, 15000).unref();

relay.use(rateLimit({ windowMs: 60000, limit: 600 }), (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
relay.post('/seats', rateLimit({ windowMs: 60000, limit: 12 }), (req, res) => {
  if (hosts.size >= 60) return res.sendStatus(503);
  const host = randomBytes(24).toString('hex');
  const agent = randomBytes(24).toString('hex');
  const seat = { host, agent, updated: Date.now(), sequence: 0 };
  hosts.set(host, seat);
  agents.set(agent, seat);
  res.status(201).json({ host, agent });
});

relay.use((req, res, next) => {
  const token = req.get('authorization')?.match(/^Bearer ([a-f0-9]{48})$/)?.[1];
  req.seat = (req.path === '/host' ? hosts : agents).get(token);
  if (!req.seat) return res.sendStatus(401);
  next();
});
relay.delete('/host', (req, res) => {
  remove(req.seat);
  res.sendStatus(204);
});
relay.post('/host', express.json({ limit: '128kb' }), (req, res) => {
  const { state, result } = req.body ?? {};
  if (!state?.viewpoint) return res.sendStatus(400);
  const seat = req.seat;
  seat.updated = Date.now();
  seat.state = state;
  if (seat.pending && result?.id === seat.pending.id) {
    seat.result = result;
    seat.pending = null;
  }
  res.json({ pending: seat.pending });
});
relay.get('/agent', (req, res) => {
  const { state, result, pending, updated } = req.seat;
  res.json({ state, result, pending: pending?.id, stale: Date.now() - updated > 5000 });
});
relay.post('/agent', express.json({ limit: '2kb' }), (req, res) => {
  const seat = req.seat;
  if (!seat.state || seat.pending || Date.now() - seat.updated > 5000) return res.sendStatus(409);
  const order = req.body;
  if (typeof order?.action !== 'string' || ['start', 'claim', 'release', 'arena'].includes(order.action)
      || 'colony' in order || ['resource', 'site', 'postId', 'focus', 'target', 'type', 'give', 'want'].some(
        key => key in order && typeof order[key] !== 'string')
      || ['x', 'y', 'plot'].some(key => key in order && !Number.isFinite(order[key]))) return res.sendStatus(400);
  seat.pending = { id: ++seat.sequence, order };
  res.status(202).json({ id: seat.sequence });
});
module.exports = relay;
