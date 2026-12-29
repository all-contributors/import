import { readFile } from 'node:fs/promises';

/** One CSV row, by column name. */
export type CsvRecord = Record<string, string>;

/**
 * Split CSV text into rows of values.
 *
 * A value in double quotes can contain commas, line breaks and doubled
 * quotes (`""`).
 *
 * @param text - The CSV text.
 * @returns The rows, header included. Blank lines are skipped.
 * @example
 * parseCsv('id,path\n1,"a,b/file"\n'); // [["id", "path"], ["1", "a,b/file"]]
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;

  /** Finish the current row, unless the line was blank. */
  function endRow(): void {
    if (row.length > 0 || value !== '') rows.push([...row, value]);
    row = [];
    value = '';
  }

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && value === '') quoted = true;
    else if (char === ',') {
      row.push(value);
      value = '';
    } else if (char === '\n') endRow();
    else if (char !== '\r' || text[i + 1] !== '\n') value += char;
  }
  endRow();
  return rows;
}

/**
 * Turn values into one CSV line, quoting only the values that need it.
 *
 * @param values - The row's values.
 * @returns The line, ending in a line break.
 * @example
 * formatCsvRow(["1", "a,b/file"]); // '1,"a,b/file"\n'
 */
export function formatCsvRow(values: readonly string[]): string {
  const cells = values.map((value) =>
    /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value,
  );
  return cells.join(',') + '\n';
}

/**
 * Read a CSV file that must already have data in it.
 *
 * Stops instead of treating a missing or empty file as a new list: that
 * would add every known file again.
 *
 * @param path - The CSV file.
 * @param columns - The columns the file should have, in order.
 * @returns One record per row, by column name.
 * @throws When the file is missing, has no rows, or doesn't match `columns`.
 */
export async function readCsv(path: string, columns: readonly string[]): Promise<CsvRecord[]> {
  const [header, ...rows] = parseCsv(await readFile(path, 'utf8'));

  if (rows.length === 0) {
    throw new Error(`${path} is empty. Restore it from git before running again.`);
  }
  if (header.join(',') !== columns.join(',')) {
    throw new Error(`${path} has the wrong columns: expected ${columns.join(',')}`);
  }

  return rows.map((row, i) => {
    if (row.length !== columns.length) {
      throw new Error(
        `${path} data row ${String(i + 1)} has ${String(row.length)} columns, not ${String(columns.length)}: ${row.join(',')}`,
      );
    }
    return Object.fromEntries(columns.map((column, j) => [column, row[j]]));
  });
}
