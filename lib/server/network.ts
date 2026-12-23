import { BlockList, connect, isIP } from "node:net";
import type { Dns } from "../core/dns.ts";

const reserved = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) {
  reserved.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [["::", 96], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) {
  reserved.addSubnet(network, prefix, "ipv6");
}

/** Anyone can point their MX record at a private address. This keeps the worker out of its own network. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (!family) return false;
  return !reserved.check(address, family === 6 ? "ipv6" : "ipv4");
}

/** One address for each of the first three mail servers. */
export async function findTargets(dns: Dns, hosts: string[], allowPrivate = false): Promise<string[]> {
  const found = await Promise.all(hosts.slice(0, 3).map((host) => dns.addresses(host)));
  const targets = found.map((addresses) => addresses.find((address) => allowPrivate || isPublicAddress(address)));
  return [...new Set(targets.filter((target): target is string => Boolean(target)))];
}

const TEST_DOMAINS = ["gmail.com", "outlook.com"];

/** Port 25 is open if any large mail server greets us. No recipient is named. */
export async function isPort25Open(dns: Dns): Promise<boolean> {
  const attempts = TEST_DOMAINS.map(async (domain) => {
    const mx = await dns.mx(domain);
    if (mx.state !== "ok") throw new Error("no MX");
    const targets = await findTargets(dns, mx.hosts.slice(0, 1));
    const greeting = await greets(targets[0]);
    if (!greeting) throw new Error("no greeting");
  });
  return Promise.any(attempts).then(() => true, () => false);
}

async function greets(host: string | undefined): Promise<boolean> {
  if (!host) return false;
  return new Promise((resolve) => {
    const socket = connect({ host, port: 25 });
    const finish = (open: boolean) => {
      clearTimeout(timer);
      if (open) socket.end("QUIT\r\n");
      else socket.destroy();
      resolve(open);
    };
    const timer = setTimeout(() => finish(false), 6000);
    socket.once("data", (data) => finish(/^\d{3}/.test(String(data))));
    socket.once("error", () => finish(false));
  });
}
