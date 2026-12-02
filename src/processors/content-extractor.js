/**
 * HTML-first content extraction processor for search indexing
 *
 * Simplified approach:
 * - Extract all text content from the page
 * - Find all headings and ensure they have IDs (generate if missing)
 * - Return single page entry with headings metadata for client-side scroll-to
 */
import * as cheerio from 'cheerio';
import { generateAnchorId } from '../utils/anchor-generator.js';

/**
 * Elements that end a run of text. The text of two neighbours is separate
 * words even when the HTML has no whitespace between the tags, which is the
 * normal case for minified output.
 */
const BLOCK_SELECTOR = [
  'address, article, aside, blockquote, br, caption, dd, details, dialog, div, dl, dt',
  'fieldset, figcaption, figure, footer, form, h1, h2, h3, h4, h5, h6, header, hr, li, main',
  'nav, noscript, ol, option, p, pre, section, summary, table, tbody, td, tfoot, th, thead, tr, ul'
].join(', ');

/**
 * Extract searchable content from HTML file
 *
 * Returns a single search entry per page with:
 * - All text content
 * - Metadata from frontmatter
 * - List of headings with IDs for scroll-to functionality
 *
 * @param {Object} file - Metalsmith file object
 * @param {string} filename - File path
 * @param {Object} options - Processing options
 * @param {Object} metalsmith - Metalsmith instance
 * @returns {Array} Array with single search entry (or empty if no content)
 */
export function extractSearchableContent(file, filename, options, metalsmith) {
  const debug = metalsmith.debug('metalsmith-search:extractor');

  // Validate file input
  if (!file || !Buffer.isBuffer(file.contents)) {
    debug(`Skipping ${filename}: invalid file object`);
    return [];
  }

  const html = file.contents.toString();
  if (!html.trim()) {
    debug(`Skipping ${filename}: empty content`);
    return [];
  }

  // Load HTML with Cheerio
  const $ = cheerio.load(html);

  // Remove excluded selectors (nav, header, footer, etc.)
  if (options.excludeSelectors && options.excludeSelectors.length > 0) {
    $(options.excludeSelectors.join(', ')).remove();
    debug(`Removed excluded selectors: ${options.excludeSelectors.join(', ')}`);
  }

  // Always remove scripts, styles and inert template content
  $('script, style, template').remove();

  // Keep the words of neighbouring blocks apart: <p>one</p><p>two</p>
  // would otherwise be indexed as the single word "onetwo"
  $(BLOCK_SELECTOR).before(' ').after(' ');

  // Generate base URL for this file
  // Handle root index.html: index.html -> /
  // Handle nested index: foo/index.html -> /foo
  // Handle regular files: foo/bar.html -> /foo/bar
  let baseUrl = filename.replace(/\\/g, '/').replace(/\.html$/, '');
  if (baseUrl === 'index' || baseUrl.endsWith('/index')) {
    baseUrl = baseUrl.replace(/\/?index$/, '') || '/';
  }
  const cleanUrl = baseUrl.startsWith('/') ? baseUrl : `/${baseUrl}`;

  // Determine page title from HTML <title> tag or first <h1>
  const pageTitle = $('title').text().trim() || $('h1').first().text().trim() || 'Untitled';

  debug(`Processing ${filename} (URL: ${cleanUrl}, title: ${pageTitle})`);

  // Extract all headings and ensure they have IDs
  const headings = extractAndProcessHeadings($, debug);

  // Extract the text of the body. The <title> is indexed as the title and
  // is not repeated at the start of the content.
  const mainText = $('body').text().replace(/\s+/g, ' ').trim();
  if (!mainText) {
    debug(`Skipping ${filename}: no text content after processing`);
    return [];
  }

  // Create excerpt from content (first 250 chars, cut at word boundary)
  const excerpt = mainText.length > 250 ? `${mainText.substring(0, 250).replace(/\s+\S*$/, '')}...` : mainText;

  // Create single page entry
  const entry = {
    id: `page:${cleanUrl}`,
    type: 'page',
    url: cleanUrl,
    title: pageTitle,
    content: mainText,
    excerpt,
    headings, // Array of {level, id, title} for scroll-to functionality
    wordCount: mainText.split(/\s+/).filter(Boolean).length
  };

  debug(`Extracted page entry with ${headings.length} headings and ${entry.wordCount} words`);
  return [entry];
}

/**
 * Collect h1-h6 headings into an array for the search index.
 *
 * For headings that already carry an `id` attribute, that id is reused.
 * For headings without an `id`, a URL-safe slug is generated from the
 * heading text (with `-1`, `-2` suffixes to keep ids unique within a page).
 *
 * The rendered HTML is NOT modified — the generated ids live only inside
 * the returned metadata, which is embedded in the search-index entry for
 * client-side use (TOC, search result deep-links, scroll-to).
 *
 * @param {Object} $ - Cheerio instance
 * @param {Function} debug - Debug logging function
 * @returns {Array} Array of {level: 'h2', id: 'section-id', title: 'Section Title'}
 */
function extractAndProcessHeadings($, debug) {
  const headings = [];
  const usedIds = new Set(); // Track used IDs to ensure uniqueness

  $('h1, h2, h3, h4, h5, h6').each((_index, el) => {
    const $heading = $(el);
    const level = el.name; // 'h1', 'h2', etc.
    const title = $heading.text().replace(/\s+/g, ' ').trim();

    if (!title) {
      return; // Skip empty headings
    }

    // Get existing ID or generate one
    let id = $heading.attr('id');

    if (!id) {
      // Generate ID from heading text
      id = generateAnchorId(title);

      // Ensure uniqueness by appending number if needed
      let uniqueId = id;
      let counter = 1;
      while (usedIds.has(uniqueId)) {
        uniqueId = `${id}-${counter}`;
        counter++;
      }
      id = uniqueId;
      debug(`Generated index-only ID '${id}' for ${level}: ${title}`);
    }

    usedIds.add(id);

    headings.push({
      level,
      id,
      title
    });
  });

  return headings;
}
