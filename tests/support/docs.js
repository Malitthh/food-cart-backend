import { readFileSync } from 'node:fs';

/** The rows of the first table under a heading. @returns {string[][]} */
export function readTable(file, heading) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start < 0) throw new Error(`${file} has no heading "${heading}"`);
  const table = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('|')) table.push(line);
    else if (table.length > 0) break;
  }
  return table
    .filter((line) => !/^\|\s*-/.test(line))
    .map((line) => line.split('|').slice(1, -1))
    .map((cells) => cells.map((cell) => cell.trim()));
}

/** Permission -> roles, as the README promises them. @returns {Record<string, string[]>} */
export function readAccessTable() {
  const [header, ...rows] = readTable('README.md', '## Who may do what');
  const roles = header.slice(2);
  return Object.fromEntries(
    rows.map(([, permission, ...marks]) => [
      permission.replaceAll('`', ''),
      roles.filter((_role, index) => marks[index] === 'yes'),
    ]),
  );
}
