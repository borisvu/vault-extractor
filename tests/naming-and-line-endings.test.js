import { jest } from '@jest/globals';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { outputNameFor, processVault, splitFrontmatter } from '../src/processor.js';

const logger = () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() });

async function makeVault(files) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-extractor-'));
  const vault = path.join(root, 'vault');
  for (const [rel, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(vault, rel)), { recursive: true });
    await fs.writeFile(path.join(vault, rel), content);
  }
  return { root, vault, output: path.join(root, 'out') };
}

async function run(env, folders, log = logger()) {
  const configPath = path.join(env.root, 'config.json');
  await fs.writeFile(configPath, JSON.stringify({ vault: env.vault, folders, output: env.output }));
  await processVault(configPath, log);
  return log;
}

describe('outputNameFor', () => {
  test.each([
    ['Projects', 'Projects'],
    ['PARA/2 Areas', 'PARA - 2 Areas'],
    ['A/Notes/', 'A - Notes'],
    ['./A//Notes', 'A - Notes'],
    ['A\\Notes', 'A - Notes'],
    ['.', 'MyVault'],
    ['', 'MyVault'],
  ])('%j -> %j', (folder, expected) => {
    expect(outputNameFor(folder, '/x/MyVault')).toBe(expected);
  });
});

describe('splitFrontmatter', () => {
  test.each([
    ['LF', '---\ntitle: T\n---\nbody\n', 'title: T', '---\ntitle: T\n---\n', 'body\n'],
    [
      'CRLF',
      '---\r\ntitle: T\r\n---\r\nbody\r\n',
      'title: T',
      '---\r\ntitle: T\r\n---\r\n',
      'body\r\n',
    ],
    ['empty block', '---\n---\nbody', '', '---\n---\n', 'body'],
    ['close at EOF', '---\r\ntitle: T\r\n---', 'title: T', '---\r\ntitle: T\r\n---', ''],
  ])('%s', (_name, text, frontmatter, head, body) => {
    expect(splitFrontmatter(text, true)).toEqual({ frontmatter, head, body });
  });

  test('no frontmatter keeps the whole text as body', () => {
    expect(splitFrontmatter('plain\n---\nrule\n', true)).toEqual({
      frontmatter: null,
      head: '',
      body: 'plain\n---\nrule\n',
    });
  });

  test('unclosed block is treated as body', () => {
    expect(splitFrontmatter('---\ntitle: T\nbody', true).frontmatter).toBeNull();
  });

  test('streaming waits for a decision instead of guessing', () => {
    expect(splitFrontmatter('--', false)).toBeNull();
    expect(splitFrontmatter('---\r', false)).toBeNull();
    expect(splitFrontmatter('---\r\ntitle: T\r\n---', false)).toBeNull();
    expect(splitFrontmatter('---\r\ntitle: T\r\n---\r', false)).toBeNull();
    expect(splitFrontmatter('--x', false)).toEqual({ frontmatter: null, head: '', body: '--x' });
  });
});

describe('processVault naming', () => {
  test('folders with the same last segment get distinct files', async () => {
    const env = await makeVault({ 'A/Notes/a.md': 'note a\n', 'B/Notes/b.md': 'note b\n' });
    await run(env, ['A/Notes', 'B/Notes']);
    expect((await fs.readdir(env.output)).sort()).toEqual(['A - Notes.md', 'B - Notes.md']);
    const a = await fs.readFile(path.join(env.output, 'A - Notes.md'), 'utf8');
    expect(a).toContain('note a');
    expect(a).not.toContain('note b');
  });

  test('two folders mapping to the same name fail instead of merging', async () => {
    const env = await makeVault({ 'A/B/x.md': 'x\n', 'A - B/y.md': 'y\n' });
    await expect(run(env, ['A/B', 'A - B'])).rejects.toThrow(
      'Folders "A/B" and "A - B" would both be written to "A - B.md"'
    );
  });

  test('the same folder listed twice is not a collision', async () => {
    const env = await makeVault({ 'A/x.md': 'x\n' });
    await run(env, ['A', 'A/']);
    expect(await fs.readdir(env.output)).toEqual(['A.md']);
  });
});

describe('processVault CRLF notes', () => {
  test('CRLF frontmatter is detected, validated and kept verbatim', async () => {
    const note = '---\r\ntitle: Win\r\ndate: not-a-date\r\n---\r\nbody line\r\n';
    const env = await makeVault({ 'F/win.md': note });
    const log = await run(env, ['F']);
    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining('Invalid date format in frontmatter')
    );
    const out = await fs.readFile(path.join(env.output, 'F.md'), 'utf8');
    expect(out).toBe(`\n# win.md\n\n${note}\n\n`);
  });

  test('valid CRLF frontmatter produces no warning', async () => {
    const env = await makeVault({
      'F/ok.md': '---\r\ntitle: Ok\r\ndate: 2024-03-20\r\n---\r\nok\r\n',
    });
    const log = await run(env, ['F']);
    expect(log.warn).not.toHaveBeenCalled();
  });

  test('frontmatter larger than one read chunk is still detected', async () => {
    const big = `---\r\ntitle: Big\r\nsummary: ${'x'.repeat(200 * 1024)}\r\ndate: nope\r\n---\r\nend\r\n`;
    const env = await makeVault({ 'F/big.md': big });
    const log = await run(env, ['F']);
    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining('Invalid date format in frontmatter')
    );
    const out = await fs.readFile(path.join(env.output, 'F.md'), 'utf8');
    expect(out).toBe(`\n# big.md\n\n${big}\n\n`);
  });
});
