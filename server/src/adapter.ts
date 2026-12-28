import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { WebHandler } from './app.ts';

/** Adapts the Web-standard API handler to a Node `http.Server` (local dev, tests, Docker). */
export function toNodeHandler(handler: WebHandler): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    void (async () => {
      try {
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) {
          if (value === undefined) continue;
          if (Array.isArray(value)) for (const item of value) headers.append(key, item);
          else headers.set(key, value);
        }
        // Local development has no proxy header; mirror the peer address for the access gate.
        if (!headers.has('x-forwarded-for') && req.socket.remoteAddress) {
          headers.set('x-forwarded-for', req.socket.remoteAddress);
        }
        const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
        const request = new Request(new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`), {
          method: req.method ?? 'GET',
          headers,
          body: hasBody ? (Readable.toWeb(req) as unknown as BodyInit) : undefined,
          // Node's fetch requires `duplex` for streamed request bodies; not in the DOM RequestInit type.
          ...(hasBody ? { duplex: 'half' } : {}),
        } as RequestInit);
        const response = await handler(request);
        res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
        if (response.body) await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), res);
        else res.end();
      } catch (err) {
        console.error('[api] node adapter error:', err);
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end();
      }
    })();
  };
}

export function createNodeServer(handler: WebHandler): Server {
  return createServer(toNodeHandler(handler));
}
