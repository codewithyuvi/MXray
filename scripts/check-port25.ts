import { createDns } from "../lib/core/dns.ts";
import { readWorkerConfig } from "../lib/server/config.ts";
import { isPort25Open } from "../lib/server/network.ts";

const open = await isPort25Open(createDns(readWorkerConfig().dnsServers));
console.log(
  open
    ? "Port 25 is open. Mailbox checks will work from this machine."
    : "Port 25 is blocked. Only format, domain and list checks will work from this machine.",
);
process.exitCode = open ? 0 : 1;
