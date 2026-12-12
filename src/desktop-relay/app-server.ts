import { newMessagePortRpcSession } from 'capnweb';

interface AppServer {
  request(message: unknown): Promise<unknown>;
  respond(message: unknown): Promise<unknown>;
}

declare global {
  interface Window {
    __codexRemoteHost: (message: { type: 'mcp-request' | 'mcp-response' } | null) => Promise<unknown>;
  }
}

// Desktop delivers asynchronous responses and notifications to the original
// window. Immediate native errors are returned directly by the host instead.
window.__codexRemoteHost = async message => {
  const { port1, port2 } = new MessageChannel();
  const host = newMessagePortRpcSession<{ services: { appServer: AppServer | null } }>(port1);
  let service: (AppServer & Disposable) | null = null;
  try {
    window.postMessage({ type: 'connect-app-host', port: port2 }, window.location.origin, [port2]);
    service = await host.services.appServer;
    if (!message) return service ? 'host' : 'legacy';
    if (!service) throw new Error('Desktop app server unavailable.');
    return message.type === 'mcp-request' ? await service.request(message) : await service.respond(message);
  } finally {
    service?.[Symbol.dispose]();
    host[Symbol.dispose]();
    port1.close();
  }
};
