import chalk from 'chalk';
import boxen from 'boxen';
import Table from 'cli-table3';

/**
 * Advanced Terminal Markdown Renderer with full table, code block,
 * header, list, inline code, and badge styling support.
 */
export function renderMarkdown(content: string): string {
  if (!content) return '';

  const lines = content.split('\n');
  const renderedLines: string[] = [];
  let inCodeBlock = false;
  let codeBlockLang = '';
  let codeBlockBuffer: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // 1. Code blocks ```
    if (trimmed.startsWith('```')) {
      if (inCodeBlock) {
        inCodeBlock = false;
        const codeContent = codeBlockBuffer.join('\n');
        const formattedCode = boxen(chalk.hex('#88C0D0')(codeContent), {
          padding: { top: 0, bottom: 0, left: 1, right: 1 },
          margin: { top: 0, bottom: 0 },
          borderStyle: 'round',
          borderColor: 'gray',
          title: codeBlockLang ? chalk.bold.cyan(` ${codeBlockLang} `) : undefined,
          titleAlignment: 'right',
        });
        renderedLines.push(formattedCode);
        codeBlockBuffer = [];
        codeBlockLang = '';
      } else {
        inCodeBlock = true;
        codeBlockLang = trimmed.slice(3).trim();
      }
      continue;
    }

    if (inCodeBlock) {
      codeBlockBuffer.push(rawLine);
      continue;
    }

    // Ignore HTML comments (<!-- ... -->)
    if (trimmed.startsWith('<!--')) {
      while (i < lines.length && !lines[i].includes('-->')) {
        i++;
      }
      continue;
    }

    // 2. Markdown Table Detection (| col1 | col2 |)
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && i + 1 < lines.length) {
      const nextTrimmed = lines[i + 1].trim();
      // Verify second line is separator like |---|---| or | :--- | :---: |
      if (nextTrimmed.startsWith('|') && nextTrimmed.includes('-')) {
        const tableLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
          tableLines.push(lines[i].trim());
          i++;
        }
        i--; // Adjust index because loop increments

        const renderedTable = renderMarkdownTable(tableLines);
        if (renderedTable) {
          renderedLines.push('\n' + renderedTable + '\n');
          continue;
        }
      }
    }

    // 3. TLDR Line Highlight
    if (/^(\*\*TLDR:?\*\*|TLDR:?)/i.test(trimmed)) {
      const tldrBody = trimmed.replace(/^(\*\*TLDR:?\*\*|TLDR:?)\s*/i, '');
      const formattedTLDR = `\n${chalk.bgHex('#9B51E0').bold.white(' TLDR ')} ${chalk.bold.white(formatInline(tldrBody))}`;
      renderedLines.push(formattedTLDR);
      continue;
    }

    // 4. Horizontal Rule (---, ***, ___)
    if (/^(\-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      renderedLines.push(chalk.dim('─'.repeat(Math.min(process.stdout.columns || 60, 60))));
      continue;
    }

    // 5. Headings (H1 - H4)
    if (trimmed.startsWith('#### ')) {
      renderedLines.push('\n' + chalk.bold.hex('#A0AEC0')(formatInline(trimmed.slice(5))));
      continue;
    }
    if (trimmed.startsWith('### ')) {
      renderedLines.push('\n' + chalk.bold.hex('#FFA07A')('### ' + formatInline(trimmed.slice(4))));
      continue;
    }
    if (trimmed.startsWith('## ')) {
      renderedLines.push('\n' + chalk.bold.cyan('## ' + formatInline(trimmed.slice(3))));
      continue;
    }
    if (trimmed.startsWith('# ')) {
      renderedLines.push('\n' + chalk.bold.magenta.underline('# ' + formatInline(trimmed.slice(2))));
      continue;
    }

    // 6. Blockquotes (> text)
    if (trimmed.startsWith('>')) {
      const quoteText = trimmed.replace(/^>\s*/, '');
      renderedLines.push(chalk.gray('  │ ') + chalk.italic.hex('#CBD5E0')(formatInline(quoteText)));
      continue;
    }

    // 7. Ordered list (e.g. 1. Item or 1. **Bold:** Item)
    const orderedMatch = rawLine.match(/^(\s*)(\d+)\.\s+(.*)$/);
    if (orderedMatch) {
      const indent = orderedMatch[1];
      const num = orderedMatch[2];
      const rest = orderedMatch[3];
      renderedLines.push(`${indent}${chalk.cyan.bold(num + '.')} ${formatInline(rest)}`);
      continue;
    }

    // 8. Unordered list (e.g. * Item, - Item, + Item)
    const unorderedMatch = rawLine.match(/^(\s*)([\*\-\+])\s+(.*)$/);
    if (unorderedMatch) {
      const indent = unorderedMatch[1];
      const rest = unorderedMatch[3];
      renderedLines.push(`${indent}${chalk.hex('#FF6B6B')('•')} ${formatInline(rest)}`);
      continue;
    }

    // 9. Regular paragraph / text
    renderedLines.push(formatInline(rawLine));
  }

  // If code block didn't close properly
  if (inCodeBlock && codeBlockBuffer.length > 0) {
    renderedLines.push(chalk.hex('#88C0D0')(codeBlockBuffer.join('\n')));
  }

  return renderedLines.join('\n');
}

/**
 * Parses and renders Markdown tables into framed ANSI tables.
 */
function renderMarkdownTable(tableLines: string[]): string | null {
  if (tableLines.length < 2) return null;

  const parseRow = (line: string): string[] => {
    const rawCells = line.split('|');
    // Remove outer empty elements caused by leading/trailing pipe
    if (rawCells.length > 0 && rawCells[0].trim() === '') rawCells.shift();
    if (rawCells.length > 0 && rawCells[rawCells.length - 1].trim() === '') rawCells.pop();
    return rawCells.map((c) => c.trim());
  };

  const headerCells = parseRow(tableLines[0]);
  const dataRows = tableLines.slice(2).map(parseRow);

  try {
    const table = new Table({
      head: headerCells.map((h) => chalk.bold.cyan(formatInline(h))),
      style: {
        head: [],
        border: ['gray'],
        compact: false,
      },
      chars: {
        top: '─',
        'top-mid': '┬',
        'top-left': '╭',
        'top-right': '╮',
        bottom: '─',
        'bottom-mid': '┴',
        'bottom-left': '╰',
        'bottom-right': '╯',
        left: '│',
        'left-mid': '├',
        mid: '─',
        'mid-mid': '┼',
        right: '│',
        'right-mid': '┤',
        middle: '│',
      },
    });

    for (const row of dataRows) {
      table.push(row.map((cell) => formatInline(cell)));
    }

    return table.toString();
  } catch {
    return tableLines.join('\n');
  }
}

/**
 * Formats inline Markdown tags: **bold**, *italic*, `code`
 */
function formatInline(text: string): string {
  if (!text) return '';

  let res = text;

  // Inline code: `code`
  res = res.replace(/`([^`]+)`/g, (_m, code) => {
    return chalk.bgHex('#2D3748').hex('#ECEFF4')(` ${code} `);
  });

  // Bold + Italic: ***text*** or ___text___
  res = res.replace(/(\*\*\*|___)(.*?)\1/g, (_m, _s, content) => {
    return chalk.bold.italic.white(content);
  });

  // Bold: **text** or __text__
  res = res.replace(/(\*\*|__)(.*?)\1/g, (_m, _s, content) => {
    return chalk.bold.white(content);
  });

  // Italic: *text* or _text_
  res = res.replace(/(\*|_)(.*?)\1/g, (_m, _s, content) => {
    return chalk.italic(content);
  });

  return res;
}
