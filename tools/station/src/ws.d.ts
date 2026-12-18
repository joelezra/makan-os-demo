/** The part of ws (8.x) the demo LAN relay uses (lan-relay.ts); @types/ws would retype the global WebSocket page.ts drives Chrome with. */
declare module 'ws' {
  export interface WebSocket {
    readonly readyState: number;
    readonly OPEN: number;
    on(event: 'message', listener: (frame: Buffer, binary: boolean) => void): this;
    on(event: 'close', listener: () => void): this;
    send(frame: Buffer | string, options: { readonly binary: boolean }): void;
    close(): void;
    terminate(): void;
  }
  export interface ClientInfo {
    readonly origin: string | undefined;
    readonly req: { readonly url?: string };
  }
  export class WebSocketServer {
    constructor(options: { readonly port: number; readonly host: string; readonly verifyClient?: (info: ClientInfo) => boolean });
    readonly clients: Set<WebSocket>;
    on(event: 'connection', listener: (socket: WebSocket, req: { readonly url?: string }) => void): this;
    close(done: () => void): void;
  }
}
