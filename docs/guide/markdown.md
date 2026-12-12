# Markdown

A note is plain Markdown. The editor hides the marks and shows them again
where your cursor is.

## Format text

Use the toolbar above the note, or type `/` at the start of a line to add a
block. Every tool is also in the command palette.

| Keys                           | Action                     |
| ------------------------------ | -------------------------- |
| **Ctrl + K** (**Cmd + K**)     | Insert a link              |
| **Alt + Up** or **Alt + Down** | Move a list item or a line |
| **Shift + Enter**              | New line in the same item  |
| **Enter** on an empty item     | End the list               |
| **Ctrl + /** in a code block   | Comment the line           |

## Supported syntax

The editor supports CommonMark and GitHub Flavored Markdown: tables, task
lists, strikethrough, autolinks and footnotes. It also supports:

| Syntax                                           | Result                                                   |
| ------------------------------------------------ | -------------------------------------------------------- |
| ` ```js ` fence                                  | Code with syntax colours                                 |
| ` ```mermaid ` fence                             | A diagram                                                |
| `$x^2$` or a `$$` block                          | Math                                                     |
| `> [!NOTE]`                                      | An alert. Also `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`. |
| `[^1]` and `[^1]: text`                          | A footnote                                               |
| `<kbd>`, `<sub>`, `<sup>`, `<mark>`, `<details>` | Safe HTML, as on GitHub                                  |

Write `\$` for a dollar sign. `$5 and $10` stays as text.

A diagram that selects ELK uses the standard layout. Its nodes and links stay
visible. Their placement can change.

Code colours work for JavaScript, TypeScript, JSON, CSS, HTML, Python, shell,
SQL, Go, Rust, YAML, Java, C, C++, C#, PHP, XML, Dockerfile, Kotlin, Swift,
Ruby, TOML and Diff.

Scripts, styles and event attributes in HTML have no effect. Write links and
images in Markdown.

## Tables

Select **Table** in the toolbar. **Tab** moves to the next cell, and **Enter**
moves down. **Tab** in the last cell adds a row.

Select the handle on a row or a column to insert, move, align or delete it.
Paste cells from a spreadsheet to fill the table.

## Images

Paste an image, drag it onto the note, or select **Attach an image** in **Note
actions**. Uploads need a connection. Select an image to view it at full size.

An image from another site must use `https`.

## Limits

A note can hold up to 1 MiB of text, and an attachment up to 20 MiB. A note
that is too large or too complex to format shows as plain text, with the
reason. No text is lost.
