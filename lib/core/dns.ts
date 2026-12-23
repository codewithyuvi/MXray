import { Resolver } from "node:dns/promises";
import type { Provider } from "./types.ts";

export type MxLookup =
  | { state: "ok"; hosts: string[] }
  | { state: "no_domain" }
  | { state: "no_mx" }
  | { state: "error"; message: string };

export interface Dns {
  mx(domain: string): Promise<MxLookup>;
  addresses(host: string): Promise<string[]>;
}

export function createDns(servers: string[] = []): Dns {
  const resolver = new Resolver({ timeout: 2500, tries: 2 });
  if (servers.length) resolver.setServers(servers);

  return {
    async mx(domain) {
      try {
        const records = await resolver.resolveMx(domain);
        // A single record with an empty host is a "null MX": the domain says it takes no mail.
        const hosts = records
          .filter((record) => record.exchange && record.exchange !== ".")
          .sort((a, b) => a.priority - b.priority)
          .map((record) => record.exchange.toLowerCase().replace(/\.$/, ""));
        return hosts.length ? { state: "ok", hosts: [...new Set(hosts)] } : { state: "no_mx" };
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOTFOUND") return { state: "no_domain" };
        if (code === "ENODATA") return { state: "no_mx" };
        return { state: "error", message: `DNS lookup failed (${code ?? "unknown error"})` };
      }
    },
    async addresses(host) {
      const [v4, v6] = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
      return [
        ...(v4.status === "fulfilled" ? v4.value : []),
        ...(v6.status === "fulfilled" ? v6.value : []),
      ];
    },
  };
}

export function detectProvider(hosts: string[]): Provider {
  const first = hosts[0] ?? "";
  if (/(^|\.)(google|googlemail)\.com$/.test(first)) return "google";
  if (/\.outlook\.com$|\.mx\.microsoft$/.test(first)) return "microsoft";
  return "other";
}

/**
 * The key used to limit probes per mail server. Google and Microsoft serve many
 * domains from one system, so each counts as a single server.
 */
export function mailServerGroup(hosts: string[], provider: Provider): string {
  if (provider !== "other") return provider;
  const labels = (hosts[0] ?? "").split(".");
  const countryCode = labels.at(-1)?.length === 2 && (labels.at(-2)?.length ?? 9) <= 3;
  return labels.slice(countryCode ? -3 : -2).join(".");
}
