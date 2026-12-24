import { describe, expect, it } from "vitest";
import { isInternalLink, linkTickets } from "./work-links";

describe("linkTickets", () => {
  it("links ticket numbers, not channels, anchors, or code", () => {
    expect(linkTickets("Opened #12 and #3.")).toBe(
      "Opened [#12](/tickets?ticket=12) and [#3](/tickets?ticket=3).",
    );
    expect(linkTickets("See #general and page#4")).toBe("See #general and page#4");
    expect(linkTickets("Already [#7](/tickets?ticket=7)")).toBe("Already [#7](/tickets?ticket=7)");
    expect(linkTickets("`#9` and\n```\n#10\n```")).toBe("`#9` and\n```\n#10\n```");
    expect(linkTickets("(#5)")).toBe("([#5](/tickets?ticket=5))");
  });
});

describe("isInternalLink", () => {
  it("keeps doc and board links in the app", () => {
    expect(isInternalLink("/docs/abc")).toBe(true);
    expect(isInternalLink("/tickets?ticket=2")).toBe(true);
    expect(isInternalLink("https://example.com/docs/x")).toBe(false);
    expect(isInternalLink("/settings")).toBe(false);
  });
});
