import Papa from "papaparse";
import { STATUS_LABEL } from "../core/explain.ts";
import { normalizeEmail } from "../core/syntax.ts";
import type { NewRow } from "./queue.ts";
import type { CheckResult } from "./store.ts";

export const MAX_ROWS = 1000;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

export class CsvError extends Error {}

const looksLikeEmail = (cell: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(cell));

/** Reads a CSV with or without a header row and finds its email column. */
export function parseCsv(text: string): { headers: string[] | null; rows: NewRow[] } {
  if (text.includes("\0")) throw new CsvError("This isn't a CSV file. In Excel or Sheets, save or download it as CSV (UTF-8) first.");
  const clean = text.replace(/^\uFEFF/, "").toWellFormed();
  const parsed = Papa.parse<string[]>(clean, { skipEmptyLines: "greedy", delimiter: findDelimiter(clean) });
  const broken = parsed.errors.find((error) => error.type === "Quotes");
  if (broken) throw new CsvError(`Row ${(broken.row ?? 0) + 1} has a quote mark that is never closed.`);
  const table = parsed.data;
  if (!table.length) throw new CsvError("The file is empty.");

  const headers = table[0]!.some(looksLikeEmail) ? null : table[0]!;
  const body = headers ? table.slice(1) : table;
  if (!body.length) throw new CsvError("The file has a header but no rows.");
  if (body.length > MAX_ROWS) {
    throw new CsvError(`The file has ${body.length} rows. The limit is ${MAX_ROWS}, so split it into smaller files.`);
  }

  const emailColumn = findEmailColumn(headers, body);
  if (emailColumn === -1) throw new CsvError("No email column found. Name one column \"email\" and try again.");

  const find = (pattern: RegExp) => headers?.findIndex((header) => pattern.test(header.trim())) ?? -1;
  const first = find(/^first[ _-]?name$/i);
  const last = find(/^(last[ _-]?name|surname)$/i);
  const full = find(/^((full|contact|person)[ _-]?)?name$/i);
  const nameOf = (cells: string[]) => {
    const name = first !== -1 ? [cells[first], cells[last]].filter(Boolean).join(" ") : cells[full];
    return name?.trim() || null;
  };

  return {
    headers,
    rows: body.map((cells) => ({ cells, email: cells[emailColumn] ?? "", name: nameOf(cells) })),
  };
}

/** Goes by the first line, because uneven rows confuse the parser's own guess. */
function findDelimiter(text: string): string {
  const line = (text.match(/[^\r\n]+/)?.[0] ?? "").replace(/"[^"]*"/g, "");
  const count = (delimiter: string) => line.split(delimiter).length;
  return [",", ";", "\t"].reduce((a, b) => (count(b) > count(a) ? b : a));
}

function findEmailColumn(headers: string[] | null, body: string[][]): number {
  const width = Math.max(...body.map((cells) => cells.length), headers?.length ?? 0);
  const counts = Array.from({ length: width }, (_, column) =>
    body.filter((cells) => looksLikeEmail(cells[column] ?? "")).length);
  const named = (headers ?? [])
    .map((header, column) => ({ header: header.trim(), column }))
    .filter(({ header }) => /e-?mail/i.test(header));
  const exact = named.find(({ header }) => /^e-?mail( ?address| ?id)?$/i.test(header));
  if (exact) return exact.column;
  // "Email sent?" is also a header with "email" in it, so go by what the column holds.
  const candidates = named.length ? named.map(({ column }) => column) : counts.map((_, column) => column);
  const best = candidates.reduce((a, b) => (counts[b]! > counts[a]! ? b : a), candidates[0]!);
  return counts[best] ? best : (named[0]?.column ?? -1);
}

const RESULT_COLUMNS = ["status", "reason", "score", "checked_at"];

/** The original columns in their original order, followed by the results. */
export function buildCsv(headers: string[] | null, rows: { cells: string[]; result: CheckResult | null }[]): string {
  const width = Math.max(headers?.length ?? 0, ...rows.map((row) => row.cells.length));
  const pad = (cells: string[]) => [...cells, ...Array<string>(width - cells.length).fill("")];
  const taken = new Set((headers ?? []).map((header) => header.trim().toLowerCase()));
  const resultHeaders = RESULT_COLUMNS.map((column) => (taken.has(column) ? `mxray_${column}` : column));

  const lines = rows.map(({ cells, result }) => [
    ...pad(cells),
    ...(result
      ? [STATUS_LABEL[result.status].toLowerCase(), result.reason, String(result.score), result.checkedAt]
      : ["", "", "", ""]),
  ]);
  const top = headers ? [[...pad(headers), ...resultHeaders]] : [];
  return Papa.unparse([...top, ...lines], { newline: "\r\n" }) + "\r\n";
}
