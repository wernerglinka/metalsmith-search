import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Metalsmith from 'metalsmith';
import search from '../src/index.js';

/**
 * Run the plugin on in-memory files with a real Metalsmith instance
 * @param {Object} files - Metalsmith files object
 * @param {Object} [options] - Plugin options
 * @returns {Promise<Object>} The parsed search index
 */
const buildIndex = (files, options) =>
  new Promise((resolve, reject) => {
    const metalsmith = Metalsmith(import.meta.dirname);
    search(options)(files, metalsmith, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(JSON.parse(files[options?.indexPath || 'search-index.json'].contents.toString()));
    });
  });

const page = (html) => ({ contents: Buffer.from(html) });

describe('December 2026 review', () => {
  it('keeps the words of neighbouring blocks apart in minified HTML', async () => {
    const index = await buildIndex({
      'a.html': page(
        '<html><head><title>T</title></head><body><h1>Heading</h1><p>First para</p><p>Second<br>line</p><ul><li>one</li><li>two</li></ul><table><tr><td>cell</td><td>next</td></tr></table></body></html>'
      )
    });

    assert.equal(index.entries[0].content, 'Heading First para Second line one two cell next');
    assert.equal(index.entries[0].wordCount, 9);
  });

  it('does not split words at inline elements', async () => {
    const index = await buildIndex({
      'a.html': page('<body><p>un<b>break</b>able and <a href="/x">linked</a>.</p></body>')
    });

    assert.equal(index.entries[0].content, 'unbreakable and linked.');
  });

  it('does not repeat the <title> at the start of the content', async () => {
    const index = await buildIndex({
      'a.html': page('<html><head><title>Site Title</title></head><body><p>Body text</p></body></html>')
    });

    assert.equal(index.entries[0].title, 'Site Title');
    assert.equal(index.entries[0].content, 'Body text');
  });

  it('ignores <template> content', async () => {
    const index = await buildIndex({
      'a.html': page('<body><p>Visible</p><template><p>Hidden</p></template></body>')
    });

    assert.equal(index.entries[0].content, 'Visible');
  });

  it('writes heading titles with a line break as separate words', async () => {
    const index = await buildIndex({ 'a.html': page('<body><h2>Line one<br>line two</h2></body>') });

    assert.equal(index.entries[0].headings[0].title, 'Line one line two');
  });

  it('builds URLs with forward slashes from Windows-style keys', async () => {
    const index = await buildIndex({ 'docs\\guide\\index.html': page('<body><p>x</p></body>') });

    assert.equal(index.entries[0].url, '/docs/guide');
  });

  it('rejects an indexPath that leaves the build directory', () => {
    for (const indexPath of ['../outside.json', '/etc/index.json', 'a/../../b.json', 'C:\\x.json', '', 42]) {
      assert.throws(() => search({ indexPath }), /indexPath must be a relative path/);
    }
  });

  it('accepts null options and a nested indexPath', async () => {
    assert.equal(typeof search(null), 'function');
    const index = await buildIndex({ 'a.html': page('<body><p>x</p></body>') }, { indexPath: 'assets/search.json' });
    assert.equal(index.totalEntries, 1);
  });
});
