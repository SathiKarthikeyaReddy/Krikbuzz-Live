import { createServer, type Server, type Socket } from 'node:net';

/** Splits complete RESP command arrays off the front of `buffer`. Returns the commands and the rest. */
function parseCommands(buffer: Buffer): { commands: string[][]; rest: Buffer } {
  const commands: string[][] = [];
  let offset = 0;
  for (;;) {
    const command = parseOne(buffer, offset);
    if (!command) break;
    commands.push(command.args);
    offset = command.end;
  }
  return { commands, rest: buffer.subarray(offset) };
}

function parseOne(buffer: Buffer, start: number): { args: string[]; end: number } | undefined {
  const lineEnd = (from: number) => buffer.indexOf('\r\n', from);
  let at = lineEnd(start);
  if (at < 0 || buffer[start] !== 0x2a) return undefined; // '*'
  const count = Number(buffer.toString('utf8', start + 1, at));
  let offset = at + 2;
  const args: string[] = [];
  for (let i = 0; i < count; i++) {
    at = lineEnd(offset);
    if (at < 0) return undefined;
    const length = Number(buffer.toString('utf8', offset + 1, at));
    const bodyStart = at + 2;
    if (buffer.length < bodyStart + length + 2) return undefined;
    args.push(buffer.toString('utf8', bodyStart, bodyStart + length));
    offset = bodyStart + length + 2;
  }
  return { args, end: offset };
}

const bulk = (text: string) => `$${Buffer.byteLength(text)}\r\n${text}\r\n`;

/**
 * Just enough of a Redis server (PING, SUBSCRIBE, PUBLISH, and OK for the client handshake, over RESP2)
 * to test pub/sub between separate connections. Real Redis is not available in the sandbox,
 * where there is no redis-server binary and the container daemon cannot start.
 */
export class MiniRedis {
  private readonly sockets = new Set<Socket>();
  private readonly channels = new Map<string, Set<Socket>>();
  private readonly server: Server = createServer((socket) => this.accept(socket));

  async listen(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    const address = this.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    return `redis://127.0.0.1:${port}`;
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private accept(socket: Socket): void {
    this.sockets.add(socket);
    let pending: Buffer = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      const parsed = parseCommands(Buffer.concat([pending, chunk]));
      pending = parsed.rest;
      for (const args of parsed.commands) this.run(socket, args);
    });
    socket.on('close', () => {
      this.sockets.delete(socket);
      this.channels.forEach((subs) => subs.delete(socket));
    });
    socket.on('error', () => socket.destroy());
  }

  private run(socket: Socket, [name = '', ...args]: string[]): void {
    switch (name.toUpperCase()) {
      case 'PING':
        socket.write('+PONG\r\n');
        break;
      case 'INFO':
        socket.write(bulk('loading:0\r\n'));
        break;
      case 'SUBSCRIBE':
        args.forEach((channel, i) => {
          const subs = this.channels.get(channel) ?? new Set<Socket>();
          subs.add(socket);
          this.channels.set(channel, subs);
          socket.write(`*3\r\n${bulk('subscribe')}${bulk(channel)}:${i + 1}\r\n`);
        });
        break;
      case 'PUBLISH': {
        const [channel = '', message = ''] = args;
        const subs = this.channels.get(channel) ?? new Set<Socket>();
        for (const sub of subs)
          sub.write(`*3\r\n${bulk('message')}${bulk(channel)}${bulk(message)}`);
        socket.write(`:${subs.size}\r\n`);
        break;
      }
      case 'QUIT':
        socket.end('+OK\r\n');
        break;
      default:
        socket.write('+OK\r\n');
    }
  }
}
