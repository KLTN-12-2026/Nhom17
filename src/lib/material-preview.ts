import path from "node:path";
import mammoth from "mammoth";
import * as XLSX from "xlsx";

export type MaterialPreviewPayload =
  | { success: true; preview_type: "pdf"; file_name: string }
  | { success: true; preview_type: "markdown"; file_name: string; text: string }
  | { success: true; preview_type: "docx"; file_name: string; html: string }
  | { success: true; preview_type: "text"; file_name: string; text: string }
  | {
      success: true;
      preview_type: "spreadsheet";
      file_name: string;
      sheets: Array<{ name: string; rows: string[][] }>;
    }
  | { success: true; preview_type: "unsupported"; file_name: string };

const ALLOWED_DOCX_TAGS = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "sup",
  "sub",
  "ul",
  "ol",
  "li",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "blockquote",
  "pre",
  "code",
  "br",
  "hr",
  "a",
  "img",
]);

const VOID_DOCX_TAGS = new Set(["br", "hr", "img"]);

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function extractAttrValue(attrs: string, name: string): string {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(attrs);
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
}

function sanitizeDocxHtml(rawHtml: string): string {
  let cleaned = rawHtml
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /<(script|style|iframe|object|embed|form|meta|link)\b[\s\S]*?<\/\1>/gi,
      "",
    )
    .replace(
      /<(script|style|iframe|object|embed|form|meta|link)\b[^>]*\/?>/gi,
      "",
    );

  cleaned = cleaned.replace(
    /<(\/?)([a-zA-Z0-9]+)\b([^>]*)>/g,
    (_full, closingSlash: string, rawTag: string, rawAttrs: string) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED_DOCX_TAGS.has(tag)) {
        return "";
      }

      if (closingSlash) {
        return VOID_DOCX_TAGS.has(tag) ? "" : `</${tag}>`;
      }

      if (tag === "br" || tag === "hr") {
        return `<${tag} />`;
      }

      if (tag === "img") {
        const src = extractAttrValue(rawAttrs, "src");
        if (
          !/^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-zA-Z0-9+/=\s]+$/i.test(
            src,
          )
        ) {
          return "";
        }
        const alt = extractAttrValue(rawAttrs, "alt");
        return `<img src="${src.replace(/\s+/g, "")}" alt="${escapeHtmlAttr(alt)}" />`;
      }

      if (tag === "a") {
        const href = extractAttrValue(rawAttrs, "href");
        if (!/^(https?:\/\/|mailto:|#)/i.test(href)) {
          return "";
        }
        return `<a href="${escapeHtmlAttr(href)}" target="_blank" rel="noopener noreferrer">`;
      }

      if (tag === "td" || tag === "th") {
        const colspanRaw = Number.parseInt(
          extractAttrValue(rawAttrs, "colspan"),
          10,
        );
        const rowspanRaw = Number.parseInt(
          extractAttrValue(rawAttrs, "rowspan"),
          10,
        );
        const attrs: string[] = [];
        if (Number.isFinite(colspanRaw) && colspanRaw > 1 && colspanRaw <= 50) {
          attrs.push(`colspan="${colspanRaw}"`);
        }
        if (Number.isFinite(rowspanRaw) && rowspanRaw > 1 && rowspanRaw <= 50) {
          attrs.push(`rowspan="${rowspanRaw}"`);
        }
        return attrs.length > 0 ? `<${tag} ${attrs.join(" ")}>` : `<${tag}>`;
      }

      return `<${tag}>`;
    },
  );

  return cleaned
    .replace(/((?:<p>\s*(?:&nbsp;|\u00a0|<br\s*\/?>)*\s*<\/p>\s*)+)/gi, "")
    .trim();
}

export async function buildMaterialPreviewPayload(
  buffer: Buffer,
  fileName: string,
): Promise<MaterialPreviewPayload> {
  const ext = path.extname(fileName).toLowerCase();

  if (ext === ".pdf") {
    return {
      success: true,
      preview_type: "pdf",
      file_name: fileName,
    };
  }

  if (ext === ".md") {
    return {
      success: true,
      preview_type: "markdown",
      file_name: fileName,
      text: buffer.toString("utf-8").slice(0, 200_000),
    };
  }

  if (ext === ".txt" || ext === ".csv") {
    return {
      success: true,
      preview_type: "text",
      file_name: fileName,
      text: buffer.toString("utf-8").slice(0, 200_000),
    };
  }

  if (ext === ".docx") {
    const converted = await mammoth.convertToHtml(
      { buffer },
      {
        styleMap: [
          "p[style-name='Title'] => h1:fresh",
          "p[style-name='Subtitle'] => h2:fresh",
          "u => u",
        ],
      },
    );
    let safeHtml = sanitizeDocxHtml(converted.value || "");
    if (!safeHtml.trim()) {
      const extracted = await mammoth.extractRawText({ buffer });
      safeHtml = (extracted.value || "")
        .split(/\r?\n+/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => `<p>${escapeHtmlText(line)}</p>`)
        .join("");
    }
    return {
      success: true,
      preview_type: "docx",
      file_name: fileName,
      html: safeHtml,
    };
  }

  if (ext === ".xlsx" || ext === ".xls") {
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const sheets = workbook.SheetNames.slice(0, 5).map((name) => {
      const sheet = workbook.Sheets[name];
      const rows = sheet
        ? XLSX.utils
            .sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" })
            .slice(0, 200)
            .map((row) =>
              Array.isArray(row)
                ? row.map((cell) =>
                    cell === null || cell === undefined ? "" : String(cell),
                  )
                : [],
            )
        : [];
      return { name, rows };
    });

    return {
      success: true,
      preview_type: "spreadsheet",
      file_name: fileName,
      sheets,
    };
  }

  return {
    success: true,
    preview_type: "unsupported",
    file_name: fileName,
  };
}

