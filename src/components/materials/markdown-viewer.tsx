"use client";

import React from "react";

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let remaining = text;
  let keyCounter = 0;
  const nextKey = () => `md-in-${keyCounter++}`;

  const tokenRegex =
    /(`[^`\n]+`|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*\*([^*\n]+)\*\*\*|\*\*([^*\n]+)\*\*|__([^_\n]+)__|~~([^~\n]+)~~|\*([^*\n]+)\*|(^|[^\p{L}\p{N}_])_([^_\n]+)_(?=[^\p{L}\p{N}_]|$))/u;

  while (remaining.length > 0) {
    const match = tokenRegex.exec(remaining);
    if (!match) {
      nodes.push(remaining);
      break;
    }

    const index = match.index;
    const fullMatch = match[0];

    // Check if the match is the word-bounded _italic_ variant (group 9 & 10)
    if (match[10] !== undefined) {
      const leadingBoundary = match[9] || "";
      const inner = match[10];
      const textBefore = remaining.slice(0, index) + leadingBoundary;
      if (textBefore) {
        nodes.push(textBefore);
      }
      nodes.push(
        <em key={nextKey()} className="italic">
          {renderInlineMarkdown(inner)}
        </em>,
      );
      remaining = remaining.slice(index + fullMatch.length);
      continue;
    }

    if (index > 0) {
      nodes.push(remaining.slice(0, index));
    }

    if (fullMatch.startsWith("`") && fullMatch.endsWith("`")) {
      nodes.push(
        <code
          key={nextKey()}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.85em] text-rose-700 dark:bg-slate-800 dark:text-rose-300"
        >
          {fullMatch.slice(1, -1)}
        </code>,
      );
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2];
      const href = match[3];
      const isSafeUrl = /^(https?:\/\/|mailto:)/i.test(href);
      if (isSafeUrl) {
        nodes.push(
          <a
            key={nextKey()}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-indigo-600 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-700 dark:text-indigo-400 dark:decoration-indigo-700"
          >
            {renderInlineMarkdown(label)}
          </a>,
        );
      } else {
        nodes.push(label);
      }
    } else if (match[4] !== undefined) {
      nodes.push(
        <strong key={nextKey()} className="font-bold italic">
          {renderInlineMarkdown(match[4])}
        </strong>,
      );
    } else if (match[5] !== undefined || match[6] !== undefined) {
      const inner = match[5] ?? match[6] ?? "";
      nodes.push(
        <strong
          key={nextKey()}
          className="font-semibold text-slate-900 dark:text-white"
        >
          {renderInlineMarkdown(inner)}
        </strong>,
      );
    } else if (match[7] !== undefined) {
      nodes.push(
        <del key={nextKey()} className="line-through text-slate-400">
          {renderInlineMarkdown(match[7])}
        </del>,
      );
    } else if (match[8] !== undefined) {
      nodes.push(
        <em key={nextKey()} className="italic">
          {renderInlineMarkdown(match[8])}
        </em>,
      );
    } else {
      nodes.push(fullMatch);
    }

    remaining = remaining.slice(index + fullMatch.length);
  }

  return nodes;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = "";
  let inCode = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === "\\" && i + 1 < trimmed.length && trimmed[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (ch === "`") {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(trimmed);
}

function isHorizontalRule(line: string): boolean {
  return /^(\s*[-*_]\s*){3,}$/.test(line);
}

export default function MarkdownViewer({ content }: { content: string }) {
  const normalized = content.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) {
    return (
      <p className="text-sm text-slate-500">
        (Tài liệu không có nội dung văn bản.)
      </p>
    );
  }

  const lines = normalized.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;
  const nextBlockKey = () => `md-blk-${blockKey++}`;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 1. Fenced code block
    const fenceMatch = line.trimStart().match(/^```([a-zA-Z0-9_+-]*)/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing ```
      blocks.push(
        <div
          key={nextBlockKey()}
          className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900 text-slate-100 dark:border-slate-800"
        >
          {lang && (
            <div className="border-b border-slate-800 bg-slate-950/70 px-3 py-1 text-[11px] font-mono uppercase tracking-wider text-slate-400">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-3.5 text-xs leading-relaxed font-mono">
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>,
      );
      continue;
    }

    // 2. Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const headingClasses: Record<number, string> = {
        1: "text-xl font-bold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-800 pb-2 pt-1",
        2: "text-lg font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800/80 pb-1.5 pt-2",
        3: "text-base font-bold text-slate-900 dark:text-white pt-1.5",
        4: "text-sm font-bold text-slate-800 dark:text-slate-100 pt-1",
        5: "text-sm font-semibold text-slate-800 dark:text-slate-200 pt-1",
        6: "text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 pt-1",
      };
      const cls = headingClasses[level] || headingClasses[4];
      const inline = renderInlineMarkdown(text);
      if (level === 1) blocks.push(<h1 key={nextBlockKey()} className={cls}>{inline}</h1>);
      else if (level === 2) blocks.push(<h2 key={nextBlockKey()} className={cls}>{inline}</h2>);
      else if (level === 3) blocks.push(<h3 key={nextBlockKey()} className={cls}>{inline}</h3>);
      else if (level === 4) blocks.push(<h4 key={nextBlockKey()} className={cls}>{inline}</h4>);
      else if (level === 5) blocks.push(<h5 key={nextBlockKey()} className={cls}>{inline}</h5>);
      else blocks.push(<h6 key={nextBlockKey()} className={cls}>{inline}</h6>);
      i += 1;
      continue;
    }

    // 3. Horizontal rule
    if (isHorizontalRule(line)) {
      blocks.push(
        <hr
          key={nextBlockKey()}
          className="my-2 border-slate-200 dark:border-slate-800"
        />,
      );
      i += 1;
      continue;
    }

    // 4. GFM Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={nextBlockKey()}
          className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800"
        >
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead className="bg-slate-100 text-slate-900 dark:bg-slate-800/90 dark:text-white">
              <tr>
                {headers.map((cell, cIdx) => (
                  <th
                    key={cIdx}
                    className="border-b border-r border-slate-200 px-3 py-2 font-semibold last:border-r-0 dark:border-slate-700"
                  >
                    {renderInlineMarkdown(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="bg-white even:bg-slate-50/60 dark:bg-slate-950 dark:even:bg-slate-900/40"
                >
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      className="border-r border-slate-100 px-3 py-2 align-top text-slate-700 last:border-r-0 dark:border-slate-800 dark:text-slate-300"
                    >
                      {renderInlineMarkdown(row[cIdx] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // 5. Blockquote
    if (line.trimStart().startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith(">")) {
        quoteLines.push(lines[i].trimStart().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={nextBlockKey()}
          className="rounded-r-lg border-l-4 border-indigo-400 bg-indigo-50/50 px-4 py-2.5 text-sm text-slate-700 dark:border-indigo-500 dark:bg-indigo-950/30 dark:text-slate-300"
        >
          {quoteLines.map((qLine, qIdx) => (
            <p key={qIdx} className={qIdx > 0 ? "mt-1" : ""}>
              {renderInlineMarkdown(qLine)}
            </p>
          ))}
        </blockquote>,
      );
      continue;
    }

    // 6. Unordered or Ordered List
    const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
    const olMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
    if (ulMatch || olMatch) {
      const isOrdered = Boolean(olMatch && !ulMatch);
      const items: Array<{ indent: number; text: string; checked?: boolean }> = [];

      while (i < lines.length) {
        const curr = lines[i];
        const m = isOrdered
          ? curr.match(/^(\s*)\d+\.\s+(.*)$/)
          : curr.match(/^(\s*)[-*+]\s+(.*)$/);
        if (!m) break;
        const indent = Math.floor(m[1].length / 2);
        let itemText = m[2];
        let checked: boolean | undefined;
        const taskMatch = itemText.match(/^\[([ xX])\]\s+(.*)$/);
        if (taskMatch) {
          checked = taskMatch[1].toLowerCase() === "x";
          itemText = taskMatch[2];
        }
        items.push({ indent, text: itemText, checked });
        i += 1;
      }

      const ListTag = isOrdered ? "ol" : "ul";
      const listCls = isOrdered
        ? "list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300"
        : "list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300";

      blocks.push(
        <ListTag key={nextBlockKey()} className={listCls}>
          {items.map((item, idx) => (
            <li
              key={idx}
              style={item.indent > 0 ? { marginLeft: `${Math.min(item.indent, 3) * 1.25}rem` } : undefined}
              className={item.checked !== undefined ? "list-none -ml-5 flex items-start gap-2" : undefined}
            >
              {item.checked !== undefined && (
                <span
                  aria-hidden="true"
                  className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                    item.checked
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900"
                  }`}
                >
                  {item.checked ? "✓" : ""}
                </span>
              )}
              <span>{renderInlineMarkdown(item.text)}</span>
            </li>
          ))}
        </ListTag>,
      );
      continue;
    }

    // 7. Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trimStart().startsWith("```") &&
      !/^#{1,6}\s+/.test(lines[i]) &&
      !isHorizontalRule(lines[i]) &&
      !lines[i].trimStart().startsWith(">") &&
      !/^(\s*)[-*+]\s+/.test(lines[i]) &&
      !/^(\s*)\d+\.\s+/.test(lines[i]) &&
      !(
        lines[i].includes("|") &&
        i + 1 < lines.length &&
        isTableSeparatorLine(lines[i + 1])
      )
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }

    if (paraLines.length > 0) {
      blocks.push(
        <p
          key={nextBlockKey()}
          className="text-sm leading-relaxed text-slate-700 dark:text-slate-300"
        >
          {paraLines.map((pLine, pIdx) => (
            <React.Fragment key={pIdx}>
              {pIdx > 0 && <br />}
              {renderInlineMarkdown(pLine)}
            </React.Fragment>
          ))}
        </p>,
      );
    } else {
      i += 1;
    }
  }

  return <div className="space-y-3.5">{blocks}</div>;
}

