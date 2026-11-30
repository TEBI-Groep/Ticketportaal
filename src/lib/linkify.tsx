import type { ReactNode } from "react";

/**
 * Match http(s) URLs and bare www. hosts in plain text.
 * Trailing punctuation like .,;:!?)] is kept outside the link.
 */
const URL_PATTERN =
  /\b((?:https?:\/\/|www\.)[^\s<>"'`]+)/gi;

/** Characters often pasted after a URL that are not part of it. */
const TRAILING_PUNCT = /[.,;:!?)]+$/;

type UrlMatch = {
  raw: string;
  href: string;
  display: string;
  trailing: string;
};

/** Split a raw URL match into link text + leftover trailing punctuation. */
function splitUrlMatch(raw: string): UrlMatch {
  const punct = raw.match(TRAILING_PUNCT)?.[0] ?? "";
  const display = punct ? raw.slice(0, -punct.length) : raw;
  // Bare www. needs a scheme for a safe absolute href.
  const href = /^www\./i.test(display) ? `https://${display}` : display;
  return { raw, href, display, trailing: punct };
}

/**
 * Turn plain text into React nodes with clickable http(s)/www links.
 * Does not use HTML injection — only React text + <a> elements.
 */
export function linkifyText(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  // Reset lastIndex in case the module-level regex was used before.
  URL_PATTERN.lastIndex = 0;

  while ((match = URL_PATTERN.exec(text)) !== null) {
    const start = match.index;
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }

    const { href, display, trailing } = splitUrlMatch(match[1] ?? match[0]);
    // Only allow http(s) after normalization (blocks javascript: etc.).
    if (/^https?:\/\//i.test(href) && display.length > 0) {
      nodes.push(
        <a
          key={`url-${start}`}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {display}
        </a>,
      );
      if (trailing) nodes.push(trailing);
    } else {
      nodes.push(match[0]);
    }

    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  // Empty input → empty fragment content; callers still wrap in <p>.
  return nodes.length > 0 ? nodes : [text];
}
