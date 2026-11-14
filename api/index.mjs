import { server } from '../server-legacy.mjs';

// Vercel's request adapter may provide a null socket, while the existing
// MedX login and secure-cookie code read remoteAddress and encrypted.
export default function handler(req, res) {
  if (!req.socket) {
    req.socket = {
      remoteAddress: 'serverless',
      encrypted: req.headers['x-forwarded-proto'] === 'https'
    };
  }
  server.emit('request', req, res);
}
