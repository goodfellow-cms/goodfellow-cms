import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RichTextHtml } from "./rich-text.js";

describe("RichTextHtml", () => {
  it("lets keyboard users focus preformatted text, to scroll it, whatever the page's file says of it", () => {
    const html = renderToStaticMarkup(<RichTextHtml html={'<p>Run:</p><pre tabindex="-1"><code>npm i</code></pre>'} />);
    expect(html).toBe('<div class="rich-text"><p>Run:</p><pre tabindex="0"><code>npm i</code></pre></div>');
  });
});
