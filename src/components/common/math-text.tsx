"use client";

import React from "react";
import katex from "katex";

interface MathTextProps {
  text?: string | null;
  className?: string;
}

const MATH_TOKEN_SOURCE =
  "(\\$\\$[\\s\\S]+?\\$\\$|\\\\\\[[\\s\\S]+?\\\\\\]|\\\\\\([\\s\\S]+?\\\\\\)|\\$(?!\\$)([^$\\n]+?)\\$)";

function renderKatexHtml(latex: string, displayMode: boolean): string | null {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return null;
  }
}

export default function MathText({ text, className }: MathTextProps) {
  if (!text) return null;

  if (!text.includes("$") && !text.includes("\\(") && !text.includes("\\[")) {
    return <span className={className}>{text}</span>;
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
          key={`katex-${keyCounter++}`}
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

  return <span className={className}>{nodes}</span>;
}
