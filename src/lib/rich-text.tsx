import type { ReactNode } from "react";

/**
 * Lightweight inline formatting for omschrijving:
 * - **vet** → <strong>
 * - *cursief* → <em>
 *
 * No HTML injection: plain text is kept as React text nodes.
 * Nested / unmatched markers are left as-is.
 */
const INLINE_PATTERN = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;

/** Render one bold/italic segment, or plain text. */
function renderSegment(segment: string, key: string): ReactNode {
  if (segment.startsWith("**") && segment.endsWith("**") && segment.length > 4) {
    return <strong key={key}>{segment.slice(2, -2)}</strong>;
  }
  if (
    segment.startsWith("*") &&
    segment.endsWith("*") &&
    segment.length > 2 &&
    !segment.startsWith("**")
  ) {
    return <em key={key}>{segment.slice(1, -1)}</em>;
  }
  return segment;
}

/**
 * Turn plain text with **bold** / *italic* into safe React nodes.
 * Newlines are preserved by the caller's `white-space: pre-wrap`.
 */
export function formatRichText(text: string): ReactNode[] {
  if (!text) return [];

  const parts = text.split(INLINE_PATTERN);
  const nodes: ReactNode[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    nodes.push(renderSegment(part, `rt-${i}`));
  }

  return nodes.length > 0 ? nodes : [text];
}

/**
 * Wrap the current textarea selection with markdown markers.
 * If nothing is selected, inserts a placeholder word inside the markers.
 */
export function wrapTextareaSelection(
  textarea: HTMLTextAreaElement,
  value: string,
  marker: "**" | "*",
): { next: string; selectionStart: number; selectionEnd: number } {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = value.slice(start, end);
  const inner = selected.length > 0 ? selected : "tekst";
  const wrapped = `${marker}${inner}${marker}`;
  const next = `${value.slice(0, start)}${wrapped}${value.slice(end)}`;
  const selectionStart = start + marker.length;
  const selectionEnd = selectionStart + inner.length;
  return { next, selectionStart, selectionEnd };
}
