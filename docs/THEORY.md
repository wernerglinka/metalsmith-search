# Theory of Operations: Heading Metadata & Deep Linking

## Overview

The `metalsmith-search` plugin extracts content from final rendered HTML and emits a
Fuse.js-compatible JSON index. As part of that index, every page entry carries a
`headings` array describing the page's heading structure. This array is the
foundation for deep-linking search results to specific sections:

```
Search: "visual storytelling"
Result link: /docs/guide#visual-storytelling
```

This document explains how the heading metadata is built, what guarantees the plugin
does and does not make about the rendered HTML, and how consumers wire up the deep
links on the client side.

## Architecture: Index-Only

The plugin operates in a single pass during the Metalsmith build:

```
HTML Input (post-layouts)
    ↓
Load with Cheerio (in-memory parse, never serialized back)
    ↓
Optionally remove excludeSelectors (nav, header, footer, …)
    ↓
Collect h1-h6 headings → headings: [{ level, id, title }, …]
    ↓
Extract page text, build excerpt and wordCount
    ↓
Emit search-index.json
```

**The rendered HTML is not modified.** The Cheerio DOM is used to read content and
walk headings; `file.contents` is never written back. If the input HTML already
has `id` attributes on its headings, those ids are reused verbatim in the index.
If a heading has no `id`, the plugin generates a slug (purely for the index entry)
so consumers still have a stable anchor to target — see
[Consumer Contract for Heading IDs](#consumer-contract-for-heading-ids) below.

## Heading Collection

**Location**: `src/processors/content-extractor.js:extractAndProcessHeadings()`

For each `h1`–`h6` element:

1. If the element has an `id` attribute, that id is recorded in the headings array.
2. If it has no `id`, `generateAnchorId(title)` slugifies the text content. A
   `-1`, `-2`, … suffix is appended if the slug is already in use on the same page.
3. An entry `{ level, id, title }` is pushed onto the page's headings array.

Empty / whitespace-only headings are skipped.

### Example

For this input HTML:

```html
<h1>Getting Started</h1>
<h2 id="install">Installation</h2>
<h2>Installation</h2>     <!-- duplicate title -->
<h2></h2>                  <!-- empty: skipped -->
```

…the search-index entry's `headings` array contains:

```json
[
  { "level": "h1", "id": "getting-started", "title": "Getting Started" },
  { "level": "h2", "id": "install",         "title": "Installation"   },
  { "level": "h2", "id": "installation",    "title": "Installation"   }
]
```

Note that the second `<h2>`'s existing `id="install"` is reused untouched, while the
third gets a freshly-slugified `installation`. The rendered HTML is unchanged.

## Consumer Contract for Heading IDs

The `id` values in the search index are best understood as **stable slugs**, not as
a guarantee that those ids exist as `id=` attributes on the rendered page. For a
link like `/docs/guide#installation` to actually scroll the user to the right
heading, one of two things must be true:

1. **The rendered HTML already has those ids on its heading elements.** Achieve this
   upstream of `metalsmith-search`: render markdown with a heading-anchor plugin
   (e.g. `markdown-it-anchor` configured with the same slug rules), or have layouts
   emit `id` attributes directly. The plugin will read those ids verbatim and the
   browser will resolve the `#anchor` natively.

2. **The client resolves anchors itself.** A search component can read the index's
   `headings` array, match an incoming `#slug` against `headings[].id`, and
   scroll / highlight the corresponding heading element by text rather than by DOM
   id. The reference implementation at
   [nunjucks-components/search](https://github.com/wernerglinka/nunjucks-components/tree/main/lib/layouts/components/_partials/search)
   does this — it works against any HTML, regardless of whether the original
   headings carried `id` attributes.

Either path is supported. Most sites pick whichever fits their existing
markdown / templating pipeline; component-based sites tend toward option 2 because
the search component already owns the scroll/highlight behaviour.

---

## Anchor ID Generation Algorithm

### Location

`src/utils/anchor-generator.js` exports one function, `generateAnchorId(text)`. It has no
options. The maximum length of 50 characters and the `section` fallback are fixed.

### Transformation Pipeline

The function applies these steps in order:

1. Return `section` when the input is not a non-empty string.
2. Convert to lowercase.
3. Strip HTML tags.
4. Remove every character that is not a word character (`a-z`, `0-9`, `_`), whitespace or a hyphen.
5. Replace each run of whitespace and underscores with one hyphen.
6. Collapse repeated hyphens and trim hyphens from both ends.
7. When the result is longer than 50 characters, cut it at 50 characters and trim trailing hyphens.
   The cut is by character count, so it can fall inside a word.
8. Return `section` when nothing is left.

Uniqueness within a page is handled by the caller in `src/processors/content-extractor.js`, which
appends `-1`, `-2` and so on to a generated id that is already in use.

### Transformation Examples

These are the function's actual results.

| Input                                                                         | Output                                                 | Notes                                |
| ----------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------ |
| `"Getting Started: Chapter 3"`                                                | `"getting-started-chapter-3"`                          | Punctuation removed, numbers kept    |
| `"API & Configuration"`                                                       | `"api-configuration"`                                  | Special characters removed           |
| `"<strong>Important!</strong>"`                                               | `"important"`                                          | HTML stripped                        |
| `"snake_case name"`                                                           | `"snake-case-name"`                                    | Underscores become hyphens           |
| `"Über uns"`                                                                  | `"ber-uns"`                                            | Non-ASCII letters are removed        |
| `"This is an extremely long heading that would create an unwieldy anchor ID"` | `"this-is-an-extremely-long-heading-that-would-creat"` | Cut at 50 characters, inside a word  |
| `"!!!"`                                                                       | `"section"`                                            | Nothing left after cleaning          |
| `null`                                                                        | `"section"`                                            | Fallback for invalid input           |

The removal of non-ASCII letters is a known limitation. A heading in a language written without
ASCII letters reduces to `section`, and several such headings on one page become `section`,
`section-1`, `section-2`. Sites that need better ids should render their own `id` attributes,
which the plugin records verbatim.

---

## Search Index Generation

### Data Structure

The search index includes heading metadata for each page:

```json
{
  "entries": [
    {
      "id": "page:/docs/guide",
      "type": "page",
      "url": "/docs/guide",
      "title": "Getting Started Guide",
      "content": "Full page text content...",
      "excerpt": "First 250 characters...",
      "headings": [
        {
          "level": "h1",
          "id": "getting-started",
          "title": "Getting Started"
        },
        {
          "level": "h2",
          "id": "installation",
          "title": "Installation"
        },
        {
          "level": "h2",
          "id": "installation-1",
          "title": "Installation"
        },
        {
          "level": "h2",
          "id": "configuration",
          "title": "Configuration"
        }
      ],
      "wordCount": 450
    }
  ]
}
```

### Heading Metadata Fields

- **level** (`string`): Heading tag name (`h1`, `h2`, `h3`, etc.)
- **id** (`string`): the heading's own `id` attribute, or a generated slug that exists only in the index
- **title** (`string`): Original heading text content

## Client-Side Integration

### Search Index Usage

The search index is loaded client-side for fuzzy searching:

```javascript
// Load the search index
fetch('/search-index.json')
  .then((response) => response.json())
  .then((data) => {
    // Initialize Fuse.js with the entries
    const fuse = new Fuse(data.entries, data.config.fuseOptions);

    // User searches
    const results = fuse.search('installation');
  });
```

### Building Deep Links

```javascript
function buildDeepLink(entry, searchTerm) {
  // Check if search term matches a heading
  const matchingHeading = entry.headings.find((h) =>
    h.title.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (matchingHeading) {
    // Return deep link to specific section
    return `${entry.url}#${matchingHeading.id}`;
  }

  // Return page-level link
  return entry.url;
}

// Example usage
const entry = {
  url: '/docs/guide',
  headings: [{ level: 'h2', id: 'installation', title: 'Installation' }],
};

buildDeepLink(entry, 'installation');
// → "/docs/guide#installation"
```

### Enhanced Search Results

```javascript
function renderSearchResult(entry, searchTerm) {
  const url = buildDeepLink(entry, searchTerm);

  return `
    <div class="search-result">
      <a href="${url}">
        <h3>${entry.title}</h3>
        <p>${entry.excerpt}</p>
      </a>
    </div>
  `;
}
```

### Table of Contents Generation

The headings metadata can also generate table of contents:

```javascript
function generateTOC(entry) {
  return entry.headings
    .map(
      (h) => `
    <li class="toc-${h.level}">
      <a href="${entry.url}#${h.id}">${h.title}</a>
    </li>
  `
    )
    .join('\n');
}

// Output:
// <li class="toc-h1"><a href="/docs/guide#getting-started">Getting Started</a></li>
// <li class="toc-h2"><a href="/docs/guide#installation">Installation</a></li>
```

## Edge Cases Handled

### 1. Empty or Whitespace-Only Headings

```html
<h2></h2>
```

**Handling**:

```javascript
const title = $heading.text().trim();

if (!title) {
  return; // Skip empty headings
}
```

### 2. Headings with HTML Tags

```html
<h2>Getting <strong>Started</strong></h2>
```

The extractor reads the heading with Cheerio's `.text()`, so the title is `Getting Started` and
the generated id is `getting-started`. Whitespace inside the title is collapsed to single spaces.

### 3. Non-ASCII Characters

```html
<h2>Über uns</h2>
```

The title is recorded as written. The generated id is `ber-uns`, because non-ASCII letters are
removed. See the limitation noted under the transformation examples.

### 4. Very Long Headings

```html
<h2>This is an extremely long heading that would create an unwieldy anchor ID</h2>
```

The generated id is `this-is-an-extremely-long-heading-that-would-creat`: the first 50 characters,
with any trailing hyphen removed.

### 5. Minified HTML

```html
<h1>Title</h1><p>First</p><p>Second</p>
```

Before reading the text, the extractor puts a space around every block-level element, so the
content is `Title First Second` and not `TitleFirstSecond`. Inline elements get no space, so
`un<b>break</b>able` stays one word. The text is read from `<body>` only; the `<title>` is the
entry's title and is not repeated in the content. `<script>`, `<style>` and `<template>` are
always removed.

---

## Failure Behavior

- A file whose `contents` is not a Buffer, or that has no text after the exclusions, is skipped
  with a debug message.
- Any error thrown while a file is parsed reaches the build's callback. A page is never dropped
  from the index silently because of an exception.
- `indexPath` must be a relative path that stays inside the build directory. An absolute path or
  one containing `..` throws when the plugin is configured.
- The plugin does not run Fuse.js. `fuseOptions` is copied into the index under
  `config.fuseOptions` for the client to pass to Fuse.
