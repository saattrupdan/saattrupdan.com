import test from "node:test";
import assert from "node:assert/strict";
import { previewText } from "../src/frontend/posts/previewText.ts";

test("previews show link labels without destinations or Markdown formatting", () => {
  assert.equal(
    previewText(
      "Using git [worktrees](https://git-scm.com/docs/git-worktree), [**Vue**](https://example.com/a_(b)), and `code`.",
    ),
    "Using git worktrees, Vue, and code.",
  );
});
