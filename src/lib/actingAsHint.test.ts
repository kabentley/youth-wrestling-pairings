import { describe, expect, it } from "vitest";

import { ACTING_AS_HINT_COOKIE, hasActingAsHintCookie } from "./actingAsHint";

describe("hasActingAsHintCookie", () => {
  it("returns true when the hint cookie is set to 1", () => {
    expect(hasActingAsHintCookie(`${ACTING_AS_HINT_COOKIE}=1`)).toBe(true);
  });

  it("returns true when present among multiple cookies with whitespace", () => {
    expect(
      hasActingAsHintCookie(`foo=bar; ${ACTING_AS_HINT_COOKIE}=1; baz=qux`),
    ).toBe(true);
  });

  it("returns false when absent or empty", () => {
    expect(hasActingAsHintCookie("")).toBe(false);
    expect(hasActingAsHintCookie("foo=bar; baz=qux")).toBe(false);
  });

  it("returns false for partial cookie names or non-1 values", () => {
    expect(hasActingAsHintCookie(`x${ACTING_AS_HINT_COOKIE}=1`)).toBe(false);
    expect(hasActingAsHintCookie(`${ACTING_AS_HINT_COOKIE}_extra=1`)).toBe(false);
    expect(hasActingAsHintCookie(`${ACTING_AS_HINT_COOKIE}=0`)).toBe(false);
    expect(hasActingAsHintCookie(`${ACTING_AS_HINT_COOKIE}=`)).toBe(false);
    expect(hasActingAsHintCookie(`${ACTING_AS_HINT_COOKIE}=10`)).toBe(false);
  });
});
