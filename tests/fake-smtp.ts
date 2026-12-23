import { createServer, type AddressInfo, type Socket } from "node:net";

export interface FakeSmtp {
  port: number;
  /** Every command received, in order. */
  commands: string[];
  connections: number;
  close(): Promise<void>;
}

export interface FakeOptions {
  greeting?: string;
  /** Reply for RCPT TO. Return null to stay silent. */
  rcpt?: (email: string) => string | null;
  ehlo?: string;
  /** Send replies one byte at a time. */
  drip?: boolean;
}

/** A local mail server that behaves however a test needs it to. */
export async function startFakeSmtp(options: FakeOptions = {}): Promise<FakeSmtp> {
  const commands: string[] = [];
  const sockets = new Set<Socket>();
  const state = { connections: 0 };

  const server = createServer((socket) => {
    state.connections++;
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    const say = async (text: string) => {
      if (!options.drip) return void socket.write(`${text}\r\n`);
      for (const char of `${text}\r\n`) {
        socket.write(char);
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    void say(options.greeting ?? "220 fake.test ESMTP");
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk;
      let end: number;
      while ((end = buffer.indexOf("\r\n")) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        commands.push(line);
        const verb = line.split(" ")[0]!.toUpperCase();
        if (verb === "EHLO") void say(options.ehlo ?? "250-fake.test\r\n250-SIZE 1000\r\n250 8BITMIME");
        else if (verb === "HELO") void say("250 fake.test");
        else if (verb === "MAIL") void say("250 2.1.0 OK");
        else if (verb === "RCPT") {
          const email = line.match(/<(.*)>/)?.[1] ?? "";
          const reply = options.rcpt ? options.rcpt(email) : "250 2.1.5 OK";
          if (reply) void say(reply);
        } else if (verb === "QUIT") socket.end("221 bye\r\n");
        else void say("502 5.5.1 Not implemented");
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    commands,
    get connections() {
      return state.connections;
    },
    close() {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

/** A server that knows a few mailboxes and rejects the rest. */
export const knows = (...known: string[]) => (email: string) =>
  known.includes(email) ? "250 2.1.5 OK" : "550 5.1.1 User unknown";
