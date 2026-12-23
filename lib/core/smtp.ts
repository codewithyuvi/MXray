import { connect, type Socket } from "node:net";
import { classifyReply, type Reply } from "./reply.ts";

export type ProbeOutcome = {
  /** Whether the domain accepts any address. Null when this session couldn't tell. */
  catchAll: boolean | null;
  reply: Reply | null;
} & (
  | { kind: "accepted" | "unsure" | "rejected" | "full" | "temporary" | "blocked" | "catch_all" }
  | { kind: "unreachable" | "timeout"; message: string }
);

export interface ProbeRequest {
  /** IP addresses to try, best first. */
  targets: string[];
  port?: number;
  email: string;
  /** Made-up address on the same domain. Null when the domain is known not to be catch-all. */
  randomEmail: string | null;
  heloName: string;
  mailFrom: string;
  connectTimeoutMs?: number;
  totalTimeoutMs?: number;
}

class SmtpError extends Error {
  readonly kind: "unreachable" | "timeout";
  constructor(kind: "unreachable" | "timeout", message: string) {
    super(message);
    this.kind = kind;
  }
}

const MAX_REPLY_BYTES = 64 * 1024;

/** One SMTP conversation. It can only greet, name a sender and recipients, and quit. */
class Session {
  private buffer = "";
  private replies: Reply[] = [];
  private lines: string[] = [];
  private failure: SmtpError | null = null;
  private wake: (() => void) | null = null;
  private readonly socket: Socket;
  private readonly deadline: number;

  private constructor(socket: Socket, deadline: number) {
    this.socket = socket;
    this.deadline = deadline;
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => this.receive(String(chunk)));
    socket.on("error", (error) => this.fail(new SmtpError("unreachable", error.message)));
    socket.on("close", () => this.fail(new SmtpError("unreachable", "The server closed the connection")));
  }

  static open(host: string, port: number, connectTimeoutMs: number, deadline: number): Promise<Session> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host, port });
      const wait = Math.max(1, Math.min(connectTimeoutMs, deadline - Date.now()));
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new SmtpError("timeout", "The mail server didn't answer"));
      }, wait);
      const onError = (error: Error) => {
        clearTimeout(timer);
        reject(new SmtpError("unreachable", error.message));
      };
      socket.once("error", onError);
      socket.once("connect", () => {
        clearTimeout(timer);
        socket.off("error", onError);
        resolve(new Session(socket, deadline));
      });
    });
  }

  private fail(error: SmtpError) {
    this.failure ??= error;
    this.wake?.();
  }

  private receive(chunk: string) {
    this.buffer += chunk;
    if (this.buffer.length > MAX_REPLY_BYTES) {
      this.fail(new SmtpError("unreachable", "The server sent an oversized reply"));
      this.socket.destroy();
      return;
    }
    let end: number;
    while ((end = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.slice(0, end).replace(/\r$/, "");
      this.buffer = this.buffer.slice(end + 1);
      const match = line.match(/^(\d{3})([ -]?)(.*)$/);
      if (!match) continue;
      this.lines.push(match[3]!);
      if (match[2] !== "-") {
        this.replies.push({ code: Number(match[1]), text: this.lines.join(" ").trim() });
        this.lines = [];
      }
    }
    if (this.replies.length) this.wake?.();
  }

  async read(): Promise<Reply> {
    while (!this.replies.length) {
      if (this.failure) throw this.failure;
      const left = this.deadline - Date.now();
      if (left <= 0) throw new SmtpError("timeout", "The mail server took too long to reply");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.wake = null;
    }
    return this.replies.shift()!;
  }

  send(command: string): Promise<Reply> {
    if (/[\r\n]/.test(command)) throw new Error("SMTP commands can't contain line breaks");
    if (!this.failure) this.socket.write(`${command}\r\n`);
    return this.read();
  }

  close() {
    if (!this.failure && this.socket.writable) this.socket.end("QUIT\r\n");
    setTimeout(() => this.socket.destroy(), 1000).unref();
  }
}

async function converse(session: Session, request: ProbeRequest): Promise<ProbeOutcome> {
  const stop = (reply: Reply): ProbeOutcome => ({
    kind: reply.code < 500 ? "temporary" : "blocked",
    catchAll: null,
    reply,
  });

  const greeting = await session.read();
  if (greeting.code !== 220) return stop(greeting);

  let hello = await session.send(`EHLO ${request.heloName}`);
  if (hello.code >= 500) hello = await session.send(`HELO ${request.heloName}`);
  if (hello.code !== 250) return stop(hello);

  const from = await session.send(`MAIL FROM:<${request.mailFrom}>`);
  if (from.code !== 250) return stop(from);

  let catchAll: boolean | null = false;
  if (request.randomEmail) {
    const reply = await session.send(`RCPT TO:<${request.randomEmail}>`);
    const kind = classifyReply(reply);
    if (kind === "accepted") return { kind: "catch_all", catchAll: true, reply };
    if (kind === "blocked") return { kind, catchAll: null, reply };
    // On a temporary reply, still ask about the real address: greylisting
    // remembers each recipient, so this lets the retry get through.
    catchAll = kind === "rejected" ? false : null;
  }

  const reply = await session.send(`RCPT TO:<${request.email}>`);
  const kind = classifyReply(reply);
  if (kind === "accepted" && catchAll === null) return { kind: "temporary", catchAll, reply };
  return { kind, catchAll, reply };
}

/** Asks a mail server about an address, then quits. No message is ever sent. */
export async function probeMailbox(request: ProbeRequest): Promise<ProbeOutcome> {
  const deadline = Date.now() + (request.totalTimeoutMs ?? 12_000);
  let last: SmtpError = new SmtpError("unreachable", "The mail server has no usable IP address");

  for (const target of request.targets) {
    if (Date.now() >= deadline) break;
    let session: Session | null = null;
    try {
      session = await Session.open(target, request.port ?? 25, request.connectTimeoutMs ?? 5000, deadline);
      return await converse(session, request);
    } catch (error) {
      if (!(error instanceof SmtpError)) throw error;
      last = error;
      // Only move to the next server if this one never got as far as talking to us.
      if (session) break;
    } finally {
      session?.close();
    }
  }
  return { kind: last.kind, message: last.message, catchAll: null, reply: null };
}
