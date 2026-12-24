/**
 * Turns ticket references like #12 into links that open the ticket, outside
 * code. Channel names (#general) and anchors inside words or links are left
 * alone.
 */
export function linkTickets(text: string): string {
  return text
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(
            /(^|[^\p{L}\p{N}_[/#&?=-])#(\d{1,6})(?![\p{L}\p{N}_\]])/gu,
            (_match, before: string, number: string) =>
              `${before}[#${number}](/tickets?ticket=${number})`,
          ),
    )
    .join("");
}

/** Links inside the app (a doc, the board) stay in this tab; anything else opens a new one. */
export function isInternalLink(href: string | undefined): href is string {
  return Boolean(href && /^\/(docs|tickets)(\/|\?|$)/.test(href));
}
