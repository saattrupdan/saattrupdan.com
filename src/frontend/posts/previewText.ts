import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: true });

export function previewText(source: string): string {
  const tokens = markdown.parseInline(source, {});
  const text = (tokens: ReturnType<typeof markdown.parseInline>): string =>
    tokens
      .map((token) => {
        if (token.children) return text(token.children);
        if (token.type === "text" || token.type === "code_inline")
          return token.content;
        if (token.type === "softbreak" || token.type === "hardbreak")
          return " ";
        return "";
      })
      .join("");
  return text(tokens);
}
