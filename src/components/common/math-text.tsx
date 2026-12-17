"use client";

import React from "react";
import katex from "katex";

interface MathTextProps {
  text?: string | null;
  className?: string;
}

const MATH_TOKEN_SOURCE =
  "(\\$\\$[\\s\\S]+?\\$\\$|\\\\\\[[\\s\\S]+?\\\\\\]|\\\\\\([\\s\\S]+?\\\\\\)|\\$(?!\\$)([^$\\n]+?)\\$)";

/**
 * Khôi phục các ký tự điều khiển bị hỏng khi lưu JSON/chuỗi LaTeX thiếu escape
 * (ví dụ: `\right)` bị thành `\r` + `ight)`, `\frac` thành `\f` + `rac`, `\times` thành `\t` + `imes`)
 */
function sanitizeLatex(raw: string): string {
  return raw
    .replace(/\r(?=ight|ho|angle|arrow|ceil|floor)/g, "\\r")
    .replace(/\f(?=rac|orall)/g, "\\f")
    .replace(/\t(?=imes|ext|an|heta|o\b|riangle|op)/g, "\\t")
    .replace(/[\b](?=eta|inom|egin|ar|ig)/g, "\\b")
    .replace(/(^|[^\\a-zA-Z])ight([)\]}|.])/g, "$1\\right$2");
}

function renderKatexHtml(latex: string, displayMode: boolean): string | null {
  try {
    return katex.renderToString(sanitizeLatex(latex), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return null;
  }
}

function renderInlineMath(text: string, keyPrefix: string): React.ReactNode {
  if (!text) return null;
  if (!text.includes("$") && !text.includes("\\(") && !text.includes("\\[")) {
    return text;
  }

  const nodes: React.ReactNode[] = [];
  const regex = new RegExp(MATH_TOKEN_SOURCE, "g");
  let lastIndex = 0;
  let keyCounter = 0;

  for (const match of text.matchAll(regex)) {
    const start = match.index ?? 0;
    const token = match[0];

    // Skip escaped single $ (e.g., \$100)
    if (
      token.startsWith("$") &&
      !token.startsWith("$$") &&
      start > 0 &&
      text[start - 1] === "\\"
    ) {
      continue;
    }

    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }

    const isDisplay = token.startsWith("$$") || token.startsWith("\\[");
    const latex =
      token.startsWith("$$") ||
      token.startsWith("\\[") ||
      token.startsWith("\\(")
        ? token.slice(2, -2)
        : (match[2] ?? "");

    const trimmed = latex.trim();
    const html = trimmed ? renderKatexHtml(trimmed, isDisplay) : null;

    if (html) {
      nodes.push(
        <span
          key={`${keyPrefix}-katex-${keyCounter++}`}
          className={
            isDisplay
              ? "my-2 block overflow-x-auto text-center"
              : "inline align-baseline"
          }
          dangerouslySetInnerHTML={{ __html: html }}
        />,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = start + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") || !trimmed.includes("-")) return false;
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

function parseMarkdownRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

export default function MathText({ text, className }: MathTextProps) {
  if (!text) return null;

  // Hỗ trợ hiển thị bảng Markdown (ví dụ Bảng biến thiên trong câu hỏi Toán học)
  if (text.includes("|") && text.includes("\n")) {
    const lines = text.split(/\r?\n/);
    const hasTable = lines.some(
      (line, idx) =>
        idx > 0 &&
        lines[idx - 1].includes("|") &&
        isMarkdownTableSeparator(line),
    );

    if (hasTable) {
      const blocks: React.ReactNode[] = [];
      let textBuffer: string[] = [];
      let blockIdx = 0;

      const flushTextBuffer = () => {
        if (textBuffer.length === 0) return;
        const joined = textBuffer.join("\n");
        textBuffer = [];
        blocks.push(
          <span key={`txt-${blockIdx++}`} className="whitespace-pre-line">
            {renderInlineMath(joined, `b${blockIdx}`)}
          </span>,
        );
      };

      let i = 0;
      while (i < lines.length) {
        if (
          i + 1 < lines.length &&
          lines[i].includes("|") &&
          isMarkdownTableSeparator(lines[i + 1])
        ) {
          flushTextBuffer();
          const headerCells = parseMarkdownRow(lines[i]);
          const bodyRows: string[][] = [];
          i += 2;
          while (i < lines.length && lines[i].trim().includes("|")) {
            bodyRows.push(parseMarkdownRow(lines[i]));
            i += 1;
          }
          const tableKey = `tbl-${blockIdx++}`;
          blocks.push(
            <div key={tableKey} className="my-2.5 overflow-x-auto">
              <table className="min-w-[280px] border-collapse border border-slate-300 dark:border-slate-700 text-xs text-center bg-white dark:bg-slate-900/70 rounded-lg overflow-hidden">
                <thead>
                  <tr className="bg-slate-100/90 dark:bg-slate-800/80">
                    {headerCells.map((cell, cIdx) => (
                      <th
                        key={`${tableKey}-h-${cIdx}`}
                        className="border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold text-slate-800 dark:text-slate-100"
                      >
                        {renderInlineMath(cell, `${tableKey}-h-${cIdx}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bodyRows.map((row, rIdx) => (
                    <tr key={`${tableKey}-r-${rIdx}`}>
                      {row.map((cell, cIdx) => (
                        <td
                          key={`${tableKey}-r-${rIdx}-c-${cIdx}`}
                          className="border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-slate-700 dark:text-slate-200"
                        >
                          {renderInlineMath(cell, `${tableKey}-r-${rIdx}-c-${cIdx}`)}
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
        textBuffer.push(lines[i]);
        i += 1;
      }

      flushTextBuffer();
      return <span className={className}>{blocks}</span>;
    }
  }

  if (!text.includes("$") && !text.includes("\\(") && !text.includes("\\[")) {
    return <span className={className}>{text}</span>;
  }

  return <span className={className}>{renderInlineMath(text, "inline")}</span>;
}
