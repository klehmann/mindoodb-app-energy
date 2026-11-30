/**
 * The shared table format `mindoo.table@1`, as TeamGrid, TimeRecords and other apps
 * exchange tables through Haven's host drag without knowing each other. A source
 * offers three versions at once; the target takes the best it understands:
 *
 * - `application/json`: `{ "$type": "mindoo.table@1", columns: [{ key, label, type }], rows }`
 *   with normalized values (ISO dates, numbers as numbers);
 * - `text/plain`: tab-separated with a header row, like a copy from a spreadsheet;
 * - `text/markdown`: a Markdown table.
 *
 * Local copy of the source half of the format (as in TeamGrid and TimeRecords) until
 * the SDK ships it; then import from "mindoodb-app-sdk" and delete this file.
 *
 * @module domain/mindooTable
 */
import type { MindooDBAppDragOffer } from "mindoodb-app-sdk";

export const MINDOO_TABLE_TYPE = "mindoo.table@1";

export type MindooTableColumnType = "date" | "text" | "duration" | "money" | "number";

export interface MindooTableColumn {
  key: string;
  label: string;
  type: MindooTableColumnType;
}

/** date: "YYYY-MM-DD"; number: number; text: string. */
export type MindooTableCell = string | number | null;

export interface MindooTable {
  $type: typeof MINDOO_TABLE_TYPE;
  columns: MindooTableColumn[];
  rows: MindooTableCell[][];
  /** ISO 4217 code of the money columns, if any. */
  currency?: string;
  /** A title for the table (TeamGrid can use it as the sheet name). */
  title?: string;
}

export function createMindooTable(
  columns: MindooTableColumn[],
  rows: MindooTableCell[][],
  extra: { currency?: string; title?: string } = {},
): MindooTable {
  return { $type: MINDOO_TABLE_TYPE, columns, rows, ...extra };
}

const asText = (value: MindooTableCell) => (value === null || value === undefined ? "" : String(value));

/** Tab-separated with a header row; tabs and line breaks inside cells become spaces. */
export function mindooTableToTsv(table: MindooTable): string {
  const clean = (text: string) => text.replace(/[\t\r\n]+/g, " ");
  const lines = [table.columns.map((column) => clean(column.label)).join("\t")];
  for (const row of table.rows) lines.push(table.columns.map((_, index) => clean(asText(row[index] ?? null))).join("\t"));
  return lines.join("\n");
}

/** A Markdown table; numbers right-aligned. */
export function mindooTableToMarkdown(table: MindooTable): string {
  const escape = (text: string) => text.replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  const header = `| ${table.columns.map((column) => escape(column.label)).join(" | ")} |`;
  const rule = `| ${table.columns.map((column) => (column.type === "text" || column.type === "date" ? "---" : "---:")).join(" | ")} |`;
  const body = table.rows.map((row) => `| ${table.columns.map((_, index) => escape(asText(row[index] ?? null))).join(" | ")} |`);
  return [header, rule, ...body].join("\n");
}

/** The three offers of a table for `session.drag.bindSource`. */
export function mindooTableOffers(table: MindooTable): MindooDBAppDragOffer[] {
  return [
    { type: "application/json", data: JSON.stringify(table) },
    { type: "text/plain", data: mindooTableToTsv(table) },
    { type: "text/markdown", data: mindooTableToMarkdown(table) },
  ];
}
