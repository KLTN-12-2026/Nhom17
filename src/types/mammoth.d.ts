declare module "mammoth" {
  export interface MammothResult {
    value: string;
    messages: Array<{
      type: string;
      message: string;
    }>;
  }

  export function extractRawText(input: { arrayBuffer: ArrayBuffer } | { buffer: Buffer }): Promise<MammothResult>;
  export function convertToHtml(
    input: { arrayBuffer: ArrayBuffer } | { buffer: Buffer },
    options?: { styleMap?: string[]; ignoreEmptyParagraphs?: boolean },
  ): Promise<MammothResult>;
}
