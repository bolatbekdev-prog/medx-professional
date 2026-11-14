import { server } from '../server-legacy.mjs';
export default function handler(req,res) {
  server.emit('request',req,res);
}
