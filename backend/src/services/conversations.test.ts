import { describe, expect, it } from "vitest";
import { findMentions } from "./conversations.service";

const people = [{ name: "Ana" }, { name: "Ana Lee" }, { name: "Kai" }, { name: "Jo-Ann" }];
const names = (content: string) => findMentions(content, people).map((p) => p.name);

describe("findMentions", () => {
  it("finds mentions in order, ignoring case", () => {
    expect(names("@kai then @ANA please")).toEqual(["Kai", "Ana"]);
  });

  it("prefers the longest name and doesn't double count", () => {
    expect(names("Thoughts, @Ana Lee?")).toEqual(["Ana Lee"]);
    expect(names("@Ana and @Ana Lee")).toEqual(["Ana", "Ana Lee"]);
  });

  it("needs a word boundary on both sides", () => {
    expect(names("email ana@kai.com or @Kaiser")).toEqual([]);
    expect(names("(@Jo-Ann)")).toEqual(["Jo-Ann"]);
  });
});
