import { readFileSync, readdirSync } from 'node:fs';
import { RuleTester } from 'eslint';
import { describe, expect, it } from 'vitest';
import commentRules from '../../scripts/comment-rules.js';
import { readTable } from '../support/docs.js';

const read = (file) => readFileSync(file, 'utf8');
const testFiles = readdirSync('tests', { recursive: true })
  .map((file) => `tests/${file.replaceAll('\\', '/')}`)
  .filter((file) => file.endsWith('.test.js') && !file.startsWith('tests/repo/'));
const DOCS = ['README.md', 'docs/TEST-STRATEGY.md', 'docs/CODE-GUIDE.md', 'docs/ARCHITECTURE.md'];

describe('Rules: tests and risks', () => {
  const [, ...risks] = readTable('docs/TEST-STRATEGY.md', '## Risks');
  const labels = testFiles.flatMap((file) =>
    [...read(file).matchAll(/^describe\('(\S+)/gm)].map(([, label]) => ({ file, label })),
  );

  it('every group of tests names a risk from the strategy', () => {
    const known = risks.map(([risk]) => risk);
    expect(labels.filter(({ label }) => !known.includes(label))).toEqual([]);
    expect(new Set(labels.map(({ file }) => file)).size).toBe(testFiles.length);
  });

  it('the strategy lists exactly the test files of each risk', () => {
    const inDocs = Object.fromEntries(
      risks.map(([risk, , , , files]) => [
        risk,
        [...files.matchAll(/`([^`]+)`/g)].map(([, file]) => file).sort(),
      ]),
    );
    const inCode = {};
    for (const { file, label } of labels) (inCode[label] ??= new Set()).add(file.replace('tests/', ''));
    const sorted = Object.fromEntries(
      Object.entries(inCode).map(([risk, files]) => [risk, [...files].sort()]),
    );
    expect(inDocs).toEqual(sorted);
  });
});

describe('Rules: documents', () => {
  it.each(DOCS)('%s names only files and commands that exist', (file) => {
    const text = read(file);
    const { scripts } = JSON.parse(read('package.json'));
    const commands = [...text.matchAll(/npm run ([\w:-]+)/g)].map(([, name]) => name);
    const paths = [...text.matchAll(/`((?:src|tests|docs|scripts)\/[\w./-]+)`/g)].map(([, path]) => path);

    expect(commands.filter((name) => !scripts[name])).toEqual([]);
    expect(paths.filter((path) => !exists(path))).toEqual([]);
  });
});

function exists(path) {
  const parts = path.replace(/\/$/, '').split('/');
  const folder = parts.slice(0, -1).join('/');
  try {
    return readdirSync(folder || '.').includes(parts.at(-1));
  } catch {
    return false;
  }
}

RuleTester.describe = describe;
RuleTester.it = it;
new RuleTester().run('Rules: comments', commentRules.rules['short-comments'], {
  valid: [
    '// One line\n// and a second',
    '/**\n * 1\n * 2\n * 3\n * 4\n * 5\n * @param {string} a\n * @param {string} b\n */',
    '// A sentence with return in the middle',
  ],
  invalid: [
    { code: '// 1\n// 2\n// 3', errors: [{ messageId: 'long' }] },
    { code: '/*\n1\n2\n3\n4\n5\n6\n*/', errors: [{ messageId: 'long' }] },
    { code: '// TODO later', errors: [{ messageId: 'leftover' }] },
    { code: '// const old = 1;', errors: [{ messageId: 'code' }] },
  ],
});
