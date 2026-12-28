```json
{
  "name"    : "markdown-bold-italic",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": [
    "\\bmarkdownText\\b",
    "\\bmarkdownSourceDoc\\b",
    "\\bMarkdownProvider\\b",
    "richtext/markdown",
    "\\brichText\\b"
  ],
  "shims"   : []
}
```

# Markdown writes bold and italic differently where they touch

path.ux now needs `mdast-util-to-markdown` 2.2.6. That version writes one of the two marks with underscores
where the markers of bold and italic touch. An app is affected if it saves rich text as markdown, or compares
the markdown path.ux writes with a fixed string.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**Text that is both bold and italic is written `**_both_**`.** Before, it was `***both***`. Bold or italic
alone still uses asterisks, and so does italic inside bold when their markers do not touch.

**Bold and italic that partly overlap across words keep their formatting.** Before, "one two three" with
bold on the first two words and italic on the last two was written as text that did not read back with the
same marks.

**A letter beside such a marker inside a word can be written as a character reference, such as `&#x63;`.**
Markdown needs this to read the marks back, and path.ux already did it in other cases. Every markdown reader
shows the letter.

## Mechanical rewrites

- `***text***` → `**_text_**`, in expected strings of an app's own tests.

## Semantic changes

- The first save of a document can also change lines the user did not touch, because `markdownText` writes the
  whole document. A document loaded with `markdownSourceDoc` is written back as it was read until its content
  changes.

## Save files

Old files load as before, with the same formatting. They change to the new form when they are saved.

## Compatibility

No shims. An app that installs path.ux's dependencies itself must run its package manager again, to get
`mdast-util-to-markdown` 2.2.6.

## Validation

- Run the app's tests that compare markdown.
