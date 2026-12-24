import { describe, expect, it } from "vitest";
import {
  canFormatMarkdown,
  headingSlug,
  isSafeUrl,
  markdownHeadings,
  markdownParts,
  markdownText,
  markdownToHtml,
  markdownWithHtmlAsText,
  markdownWithTemplatesAsText,
  parseMarkdownEntry,
  serializeMarkdownEntry,
} from "./markdown.js";
import { collectionFileSchema } from "./schemas.js";

const docs = collectionFileSchema.parse({
  version: 1,
  name: "Docs",
  entryName: "Page",
  fields: [
    { name: "title", label: "Title", type: "text" },
    { name: "body", label: "Text", type: "richtext" },
    { name: "order", label: "Order", type: "number" },
  ],
  markdown: { body: "body" },
});

describe("Markdown entries", () => {
  it("write version and fields in the collection's order as front matter, and the body after it", () => {
    const text = serializeMarkdownEntry(docs, {
      body: "Some *text*.\n\n",
      order: 3,
      title: "Yes: or no?",
      extra: "kept",
    });
    expect(text).toBe('---\nversion: 1\ntitle: "Yes: or no?"\norder: 3\nextra: kept\n---\n\nSome *text*.\n');
    expect(parseMarkdownEntry(text, "body")).toEqual({
      version: 1,
      fields: { title: "Yes: or no?", order: 3, extra: "kept", body: "Some *text*." },
    });
  });

  it("keep text that looks like other kinds of value as text", () => {
    const text = serializeMarkdownEntry(docs, { title: "2026", order: 1 });
    expect(text).toBe('---\nversion: 1\ntitle: "2026"\norder: 1\n---\n');
    expect(parseMarkdownEntry(text, "body").fields).toEqual({ title: "2026", order: 1, body: "" });
  });

  it("end front matter only at a line of its own", () => {
    const text = "---\nversion: 1\ntitle: Before and after ---\nsummary: Still front matter\n---\nThe body\n";
    expect(parseMarkdownEntry(text, "body").fields).toEqual({
      title: "Before and after ---",
      summary: "Still front matter",
      body: "The body",
    });
    expect(parseMarkdownEntry("---\n---\nOnly a body\n", "body").fields).toEqual({ body: "Only a body" });
  });

  it("explain files they can't read", () => {
    expect(() => parseMarkdownEntry("# Hello", "body")).toThrow(/front matter/);
    expect(() => parseMarkdownEntry("---\ntitle: [unclosed\n---\n", "body")).toThrow(/isn't valid YAML/);
    expect(() => parseMarkdownEntry("---\n- a list\n---\n", "body")).toThrow(/lists fields/);
  });

  it("read no front matter with more anchors and aliases than a page needs, which YAML reads slowly", () => {
    const anchors = (count: number) =>
      `---\n${Array.from({ length: count }, (_, at) => `f${at}: &a${at} x`).join("\n")}\n---\n`;
    const fields = (text: string) => parseMarkdownEntry(text, "body").fields as Record<string, unknown>;
    expect(Object.keys(fields(anchors(100)))).toHaveLength(101);
    expect(() => parseMarkdownEntry(anchors(101), "body")).toThrow(/more than 100 anchors/);
    // A string, a comment or text that holds & or * is no anchor.
    const quoted = `---\ntitle: "${"&a *b ".repeat(200)}" # ${"&c ".repeat(200)}\nbody: |\n  ${"*d ".repeat(200)}\n---\n`;
    expect(fields(quoted).title).toMatch(/^&a \*b/);
  });
});

describe("markdownToHtml", () => {
  it("renders GitHub-flavored Markdown, with ids on headings", () => {
    const html = markdownToHtml("# Set up\n\n## Set up\n\n| A | B |\n|---|---|\n| 1 | ~~2~~ |\n");
    expect(html).toContain('<h1 id="set-up">Set up</h1>');
    expect(html).toContain('<h2 id="set-up-1">Set up</h2>');
    expect(html).toContain("<td><del>2</del></td>");
  });

  it("shows HTML as text, and leaves out addresses that could run code", () => {
    const html = markdownToHtml(
      '<script>alert(1)</script>\n\nA <b onclick="x">tag</b>, [a link](javascript:alert(1)), [another](JaVaScRiPt:x) and ![a picture](data:text/html,x)\n\n[ok](/about) [mail](mailto:a@example.org)',
    );
    expect(html).not.toMatch(/<script|<b |href="javascript|src="data/i);
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain(" a link,");
    expect(html).toContain('<a href="/about">ok</a>');
    expect(html).toContain('<a href="mailto:a@example.org">mail</a>');
  });

  it("shows text after an inline tag that marked takes as raw HTML as text too", () => {
    // Marked prints text after an inline <pre>, <code>, <kbd>, or <script> as it is, which would run here.
    for (const tag of ["kbd", "code", "pre", "script"]) {
      for (const markdown of [
        `<${tag}> <img src=x onerror=alert(1)// </${tag}>`,
        `A <${tag}> <svg onload=alert(1)// b`,
        `- <${tag}> <img src=x onerror=alert(1)//`,
        `> **<${tag}> <img src=x onerror=alert(1)//**`,
      ]) {
        const html = markdownToHtml(markdown);
        expect(html, markdown).not.toMatch(/<(img|svg)\b/i);
        expect(html, markdown).toMatch(/&lt;(img|svg)/);
        expect(
          markdownParts(markdown)
            .map((part) => part.html)
            .join(""),
          markdown,
        ).not.toMatch(/<(img|svg)\b/i);
      }
    }
    expect(markdownToHtml("<kbd>Ctrl</kbd> & <kbd>C</kbd>")).toBe(
      "<p>&lt;kbd&gt;Ctrl&lt;/kbd&gt; &amp; &lt;kbd&gt;C&lt;/kbd&gt;</p>\n",
    );
    // Character references in that text name their character, as they do anywhere else, never escaped twice.
    expect(markdownToHtml("A <kbd>Tom &amp; Jerry</kbd> and 1 &lt; 2")).toBe(
      "<p>A &lt;kbd&gt;Tom &amp; Jerry&lt;/kbd&gt; and 1 &lt; 2</p>\n",
    );
    expect(markdownToHtml("<kbd> &amp;lt;script&amp;gt;")).not.toMatch(/<script/);
  });

  it("highlights code with the function given, or shows it plainly", () => {
    const markdown = "```ts\nconst a = 1 < 2;\n```";
    expect(markdownToHtml(markdown)).toBe('<pre><code class="language-ts">const a = 1 &lt; 2;\n</code></pre>\n');
    const html = markdownToHtml(markdown, {
      highlight: (code, language) => `<pre data-lang="${language}">${code.length}</pre>`,
    });
    expect(html).toBe('<pre data-lang="ts">16</pre>\n');
  });
});

describe("headings", () => {
  it("lists headings with the ids markdownToHtml gives them", () => {
    expect(markdownHeadings("# Intro\n\nText\n\n## Install `goodfellow`\n\n## Intro")).toEqual([
      { depth: 1, text: "Intro", id: "intro" },
      { depth: 2, text: "Install goodfellow", id: "install-goodfellow" },
      { depth: 2, text: "Intro", id: "intro-1" },
    ]);
    expect(headingSlug("What's new in 2.0?")).toBe("whats-new-in-20");
  });

  it("tells safe addresses apart", () => {
    for (const url of ["/media/a.png", "about", "#top", "https://example.org", "mailto:a@example.org", "tel:555"]) {
      expect(isSafeUrl(url), url).toBe(true);
    }
    for (const url of ["javascript:x", " javascript:x", "data:text/html,x", "vbscript:x"]) {
      expect(isSafeUrl(url), url).toBe(false);
    }
  });
});

describe("canFormatMarkdown", () => {
  it("accepts what a formatted editor can show, and nothing else", () => {
    expect(
      canFormatMarkdown(
        "# Hi\n\n**Bold**, *italic*, ~~gone~~, `code` and [a link](/a).\n\n- one\n- two\n\n> Quote\n\n```ts\nx\n```\n\n---",
      ),
    ).toBe(true);
    for (const markdown of ["| a |\n|---|\n| 1 |", "![p](/p.png)", "<div>x</div>", "- [ ] task", "[a][1]\n\n[1]: /x"]) {
      expect(canFormatMarkdown(markdown), markdown).toBe(false);
    }
  });
});

describe("markdownParts", () => {
  it("splits out code blocks, keeping heading ids counted across the parts", () => {
    const parts = markdownParts("# Use\n\n```sh\nnpm i\n```\n\n# Use\n\n- a\n\n  ```\n  nested\n  ```", {
      highlight: (code) => (code === "npm i" ? "<pre>highlighted</pre>" : undefined),
    });
    expect(parts).toEqual([
      { kind: "html", html: '<h1 id="use">Use</h1>\n' },
      { kind: "code", code: "npm i", language: "sh", html: "<pre>highlighted</pre>" },
      { kind: "html", html: expect.stringContaining('<h1 id="use-1">Use</h1>') },
    ]);
    expect(parts[2]?.kind === "html" && parts[2].html).toContain("<pre><code>nested\n</code></pre>");
  });

  it("gives plain text for summaries", () => {
    expect(markdownText("# Hi\n\nSome **bold** & <i>more</i>.")).toBe("Hi Some bold & <i>more</i>.");
    expect(markdownText("Fish &mdash; chips &copy; 2026")).toBe("Fish — chips © 2026");
  });
});

describe("markdownWithTemplatesAsText", () => {
  it("writes what starts a template tag as text", () => {
    const text = markdownWithTemplatesAsText("a {{ x }} {% if %} {{{y}}} {{< z >}} `{{ b }}`");
    expect(text).toBe("a &#123;{ x }} &#123;% if %} &#123;&#123;{y}}} &#123;{< z >}} `&#123;{ b }}`");
    expect(markdownWithTemplatesAsText(text)).toBe(text);
    // The tools don't read a backslash as Markdown does, so an escaped brace starts a tag too.
    expect(markdownWithTemplatesAsText("\\{{ x }} \\\\{{ y }}")).toBe("&#123;{ x }} \\\\&#123;{ y }}");
  });

  it("shows text as it was", () => {
    for (const text of ["a {{ x }} {% if %}", "\\{{ x }}", "\\\\{{ x }}", "\\{\\{ x }}", "{ a: 1 } %}"])
      expect(markdownToHtml(markdownWithTemplatesAsText(text))).toBe(markdownToHtml(text));
  });

  it("keeps where addresses lead", () => {
    const text = '[a](/b{{c}} "{%d%}") https://e.com/{{x}} [r]\n\n[r]: /\\{{y}}';
    const written = '[a](/b%7B{c}} "&#123;%d%}") https://e.com/%7B{x}} [r]\n\n[r]: /%7B{y}}';
    expect(markdownWithTemplatesAsText(text)).toBe(written);
  });

  it("keeps a bare address's backslash, which is part of it", () => {
    const href = (text: string) => /href="([^"]*)"/.exec(markdownToHtml(text))?.[1]?.replace(/%7B|\{/g, "{");
    for (const text of ["https://e.com/\\{{x}}", "<https://e.com/\\{{x}}>", "[a](https://e.com/\\{{x}})"]) {
      expect(href(text)).toBeDefined();
      expect(href(markdownWithTemplatesAsText(text))).toBe(href(text));
    }
  });

  it("tells a link's own address from an address in its text", () => {
    const t = markdownWithTemplatesAsText;
    expect(t("[a](/\\\\{{x}}) [b](/\\)\\{{x}})")).toBe("[a](/\\\\%7B{x}}) [b](/\\)%7B{x}})");
    expect(t("[https://a.com](https://b.com/\\{{x}})")).toBe("[https://a.com](https://b.com/%7B{x}})");
    expect(t("[https://a.com][{{b}}]\n\n[{{b}}]: /c")).toBe("[https://a.com][&#123;{b}}]\n\n[&#123;{b}}]: /c");
    expect(t("[https://a.com]\n\n[https://a.com]: /\\{{x}}")).toBe("[https://a.com]\n\n[https://a.com]: /%7B{x}}");
    expect(t("[a](\n/\\{{x}}) [r]\n\n[r]:\n/\\{{y}}")).toBe("[a](\n/%7B{x}}) [r]\n\n[r]:\n/%7B{y}}");
  });

  it("reads what's after a link as text", () => {
    expect(markdownWithTemplatesAsText("[a](/x/){{b}} [c](/d(e){{f}}){{g}} [h](</i j{{k}}>){{l}}")).toBe(
      "[a](/x/)&#123;{b}} [c](/d(e)%7B{f}})&#123;{g}} [h](</i j%7B{k}}>)&#123;{l}}",
    );
    expect(markdownWithTemplatesAsText("[a](/x(a(b){{x}})){{y}} ![c](/((d))\\){{x}}){{y}}")).toBe(
      "[a](/x(a(b)%7B{x}}))&#123;{y}} ![c](/((d))\\)%7B{x}})&#123;{y}}",
    );
    const text = "[a](/x/)[{{b}}]\n\n[{{b}}]: /c";
    expect(markdownWithTemplatesAsText(text)).toBe("[a](/x/)[&#123;{b}}]\n\n[&#123;{b}}]: /c");
  });

  it("leaves other braces and escapes alone", () => {
    const kept = "{ a: 1 } {b} \\{c} \\{\\{ d }} \\\\ `{e}` }} %}";
    expect(markdownWithTemplatesAsText(kept)).toBe(kept);
  });
});

describe("markdownWithHtmlAsText", () => {
  /**
   * The processor time to write `text`, in milliseconds. Time on the clock also has what other programs took meanwhile,
   * on a busy computer: nothing for a short text, and several times its own for a long one.
   */
  const timeToWrite = (text: string) => {
    const start = process.cpuUsage();
    markdownWithHtmlAsText(text);
    const { user, system } = process.cpuUsage(start);
    return (user + system) / 1000;
  };
  /** The least of five, for a short text, which the engine's own work, such as compiling, can take as long as. */
  const leastTimeToWrite = (text: string) => Math.min(...Array.from({ length: 5 }, () => timeToWrite(text)));

  it("makes no links of addresses in a block of HTML, which the site shows as text", () => {
    const written = markdownWithHtmlAsText("<div>\nhttps://example.com and www.example.org\nme@example.com\n</div>\n");
    expect(markdownToHtml(written)).not.toContain("<a");
    expect(markdownToHtml(written)).toContain("https://example.com and www.example.org\nme@example.com");
    // Outside one, they're left as they are.
    expect(markdownWithHtmlAsText("See https://example.com.")).toBe("See https://example.com.");
  });

  it("keeps an autolink's own address when HTML touching it is written as text", () => {
    const written = markdownWithHtmlAsText("a <code>https://example.com</code>");
    expect(written).toBe("a &lt;code>[https://example.com](https://example.com)&lt;/code>");
    expect(markdownToHtml(written)).toContain('<a href="https://example.com">https://example.com</a>');
    // Markdown syntax inside the URL label is escaped so the visible URL stays intact.
    const starry = markdownWithHtmlAsText("a https://example.com/a**b**c<i>x</i>");
    expect(markdownToHtml(starry)).toContain('<a href="https://example.com/a**b**c">https://example.com/a**b**c</a>');
    // Ordinary links touching HTML stay as they are.
    expect(markdownWithHtmlAsText("<code>[Example](https://example.com)</code>")).toBe(
      "&lt;code>[Example](https://example.com)&lt;/code>",
    );
  });

  it("escapes the HTML in a table's cells, and leaves code with an escaped | as it is", () => {
    const table =
      "| Code | HTML |\n| --- | --- |\n| `<b>\\|` | <b>x</b> |\n|     <i>y</i> | ~~~<img src=x onerror=alert(1)> |\n| <div>**bold**</div> | z |\n";
    expect(markdownWithHtmlAsText(table)).toBe(
      "| Code | HTML |\n| --- | --- |\n| `<b>\\|` | &lt;b>x&lt;/b> |\n|     &lt;i>y&lt;/i> | ~~~&lt;img src=x onerror=alert(1)> |\n| &lt;div>**bold**&lt;/div> | z |\n",
    );
    // Reference definitions from the document still resolve inside table cells.
    const refTable = "| [https://example.com<i>x</i>][ref] |\n| --- |\n\n[ref]: /target\n";
    const written = markdownWithHtmlAsText(refTable);
    expect(written).toBe("| [https://example.com&lt;i>x&lt;/i>][ref] |\n| --- |\n\n[ref]: /target\n");
    expect(markdownToHtml(written)).toContain('<a href="/target">https://example.com&lt;i&gt;x&lt;/i&gt;</a>');
    // An unclosed <a ...> in one cell doesn't leak inLink state into later cells.
    const linkTable = "| <a href=x> | https://example.com<i>x</i> |\n| --- | --- |\n";
    expect(markdownWithHtmlAsText(linkTable)).toBe(
      "| &lt;a href=x> | [https://example.com](https://example.com)&lt;i>x&lt;/i> |\n| --- | --- |\n",
    );
  });

  it("leaves no HTML that writing other HTML as text brought back", () => {
    const image = "<img src=x onerror=1>";
    const definition = `[r]: /x "${image}"`;
    for (const markdown of [
      `<script>1</script>\n${definition}`,
      `> ${image}\n${definition}`,
      `> ${image}\n\t- ${image}`,
      `${image}\n[r]: /y\n"${image}"`,
      `Words[^1]\n\n[^1]: ${image}`,
      `[^1]: One\n\n[^1]: ${image}`,
      `[r]: /x\n    - ${image}`,
      `[r]: /x\n    ](${image})`,
      `[a](/x "](${image})")`,
      `[a](<https://example.org> "- a\n  ${image}")`,
    ]) {
      expect(markdownWithHtmlAsText(markdown), markdown).not.toMatch(/<\/?[a-z]+[\s/>]/i);
    }
    // An address in `<…>`, or with a `<`, leads where it did, with nothing that looks like a tag.
    for (const markdown of [
      "[x](<about>)",
      '![pic](<media/photo.png> "Us")',
      "[r]: <about>",
      "[r]:\n<b> 'Words'",
      "[x](/a<b/c)",
    ]) {
      const written = markdownWithHtmlAsText(`${markdown}\n\n[r]`);
      expect(written, markdown).not.toMatch(/<[a-z]/i);
      // Browsers ask for `<` in an address as `%3C`.
      expect(markdownToHtml(written), markdown).toBe(markdownToHtml(`${markdown}\n\n[r]`).replace("/a&lt;b", "/a%3Cb"));
    }
    expect(markdownWithHtmlAsText("[x](<my (old) file.png>)")).toBe("[x](my%20\\(old\\)%20file.png)");
    expect(markdownWithHtmlAsText("[x](<https://example.org/a b>)")).toBe("[x](<https://example.org/a b>)");
    // A title reads the same once it's imported again.
    for (const markdown of ['[go](/x "<b>")', '![pic](/x.png "<b>")', '[go][r]\n\n[r]: /x "<b>"']) {
      expect(markdownToHtml(markdownWithHtmlAsText(markdown)), markdown).toContain('title="&lt;b&gt;"');
    }
    // Code that's only indented isn't code in every program, so its tags are text.
    expect(markdownWithHtmlAsText("Words\n\n    <b>\n")).toBe("Words\n\n    &lt;b>\n");
    // A definition keeps the address it gives, in its own `<…>` too.
    const kept = '[r]: <https://example.org/a b> "Words"\n\n[See][r]';
    expect(markdownWithHtmlAsText(kept)).toBe(kept);
  });

  it("leaves tags as written only in code every program finds, and escapes them where one may not", () => {
    const image = "<img src=x onerror=1>";
    for (const markdown of [
      `a \`b\n<?x?>${image}\``,
      `a \`b\n <script>1</script>\``,
      `> a \`b\n> <!X>${image}\``,
      `a \`\`b\n<![CDATA[]]>${image}\`\``,
      "`a  \n  b`",
      "> `a\t\n>  b`",
    ]) {
      // On one line, no line of the code starts as a block of HTML would.
      const written = markdownWithHtmlAsText(markdown);
      expect(written.trim(), markdown).not.toContain("\n");
      expect(markdownToHtml(written).replace(/\s/g, " ").trim(), markdown).toBe(
        markdownToHtml(markdown).replace(/\s/g, " ").trim(),
      );
    }
    for (const markdown of [
      `https://example.com(\`${image}\``,
      `https://example.com\\\`x \`${image}\``,
      `me@example.com\`x\` \`${image}\``,
      `\v|a|b|\n|-|-|\nwww.example.com|\`${image}\`|`,
      `\v|a|b|\n|-|-|\nwww.example.com|\\${image}|`,
      "\u3000\n <!--a@example.com>",
      `https://example.com\ufeff\`${image}\``,
      `https://example.com![p](\\${image}`,
      `One \` and\n\n===\n\`\n\`${image}\``,
      `One\n\nTwo \`\n| a |\n| - |\n| \`${image}\` |`,
      `One \`\n| a |\n| - |\n| \`${image}\` |`,
      `- ~~~\n${image}`,
      `- \`\`\`\n  ${image}\n  ~~~`,
      `> \`\`\`\`\n> ${image}\n> \`\`\``,
      `- \`\`\`\n\t${image}`,
      `# One\n===\n\t${image}`,
      `One\n===\n\t${image}`,
      `One <!--\n===\n${image}`,
      `[r]: </y> \`<i>\n<\`    ${image}\``,
      `>1. \n===\n\t${image}`,
      `[r]: </y> \n    \`\n\`${image}\``,
      `[r]: </y> \n    \`<b>\n\`${image}\``,
      `> > [^1]: ~~~\n\t ${image}`,
      `me@example.com\\\` \`${image}\``,
      `One\n===\n\t\`<b>\n\`${image}\``,
      `# One\\|b|\n|-|-|\n\`${image}|b\``,
      `One\n- |\n\n\t${image}`,
      `    ${image}|b\n|-|-|`,
      `\`\`\` |b\n|-|-|\n${image}\n\`\`\``,
      `> \t- ${image}`,
      `> \t\u00a0${image}`,
      `> \t\f${image}`,
      `[r]: /y\r    ${image}`,
      `[r]: /y\r\n    ${image}`,
      // A closing tag starts a block of HTML in other programs, where a name with a `:` is a tag's too.
      "> \t</div><a:b tabindex=1>",
      "One\n  </p\n x=1><img src=x><a:b tabindex=1>",
      // The site reads the first fence as the definition's address, and other programs as a fence.
      `[r]:\n\`\`\`\n\n\`\`\`\n${image}\n\`\`\``,
      `[r]:\n~~~\n\n~~~\n${image}\n~~~`,
      `[r]: /x\n\n[r]: /x 'a\n~~~\n'\n\n~~~\n${image}\n~~~`,
      `[r]: /x\n\n[r]: /x 'a\n\`\`\`js\n\\''\n\n${image}\n\`\`\``,
      `[r]: /x\n[r]:\n\`\`\`\n\n\`\`\`\n${image}\n\`\`\``,
      `> [r]:\n> ~~~\n\nOne\n\n~~~\n${image}\n~~~`,
      // A fence that others pair differently makes the ones after it uncertain too.
      `~~~ \`\n~~~\`\`\n~~~\n${image}\n  ~~~`,
      `> - \n[r]: \n\`\`\`\n${image}\n\`\`\``,
      // A tab after a closing fence, which some programs allow.
      `\`\`\`\nOne\n\`\`\`\t\n${image}\n\`\`\``,
      // A line outside the item ends it in other programs, and its fence.
      `- \n    ~~~\n${image}\n    ~~~`,
      `- \`\`\`\n\v\n  ${image}\n   \`\`\``,
      // An indented item or heading may be more of the paragraph before it, with the backtick in it.
      `>- \`\n    - \`${image}\``,
      `>- \`\n    # \`${image}\``,
      `>- \`\n\t#\n\`${image}\``,
      // Some programs look for tables before headings and quotes.
      `# \`${image}\`\`|\`\n-|-`,
      `>\`|\`\`${image}\`\n-|-`,
      // Kramdown looks for a code's backticks in longer runs too, and takes one with a space after it as text.
      `\`${image}\`\`\`${image}\``,
      `>\` \u00a0 \`One\`${image}\``,
      // It takes a fence with a backtick after it as one, and reads math first.
      `\`\`\` \`\n\`\`\`\n${image}\n\`\`\``,
      `\`\`\`x\`\`\`\n\n\`\`\`\n${image}\n\`\`\``,
      `$$\n\n\`\`\`\n$$\n${image}\n\`\`\``,
      // A line right after a list's is in the list in some programs, up to a blank one.
      `- One\n\`\`\`\n\n${image}\n\`\`\``,
      `    One\n\`\`\`\n\n${image}\n\`\`\``,
      `1. - \`\n- One\n\`${image}\``,
      `-|-\n\`\`\`\n\n${image}\n\`\`\``,
      `1. One\n  \`\`\`\n\n  ${image}\n  \`\`\``,
      `  ## \`\n\`${image}\``,
      `One \`\n# \n\`${image}\``,
      `> - One\`\n\t> \n> \`${image}\``,
      `One\n>\n\`\`\`\n\n${image}\n\`\`\``,
      // It counts an escaped backtick in a table's row, ends `~~` inside code, and takes no other space after a fence.
      `One \\\`\`=\`x\`${image}|\``,
      `~~One \`~~${image}\``,
      `\`\` ${image}\`\`|`,
      `One\`a@b.co ${image}\``,
      `\`\`\`\n${image}\n\`\`\`\u00a0`,
      // A line break only some programs count, in a line that may be a fence.
      `\`\`\`\u2028\`\n\`\`\`\n${image}\n\`\`\``,
      `\`\`\`\u2029\`\`\`\n\`\`\`\n${image}\n\`\`\``,
    ]) {
      expect(markdownWithHtmlAsText(markdown), markdown).not.toMatch(/<(img|!--|\/)/);
    }
    // Everyday code is left as it is, after other code, an address, or an odd backtick in another paragraph.
    for (const markdown of [
      'Use `<b>` or `<i>`, (`<u>`) and\n``<a href="`">``.',
      "See https://example.com: `<b>`",
      "Write to `me@example.com <b>`",
      "Use `` `<b>` `` here",
      "- One\n- Two\n\nThen:\n```html\n<b>x</b>\n```",
      "- One\n  ```html\n  <b>x</b>\n  ```",
      "> It`s\n>\n> `<b>`",
      "> One\n>\n> ```html\n> <b>x</b>\n> ```",
      "One \\` and `<b>`.",
      "## Press the ` key\nUse `<b>` here",
      "- a `\n- `<b>`",
      "Press `\n## `<b>`\nor `<i>`",
      "One ` alone.\n\nThen `<b>`.",
      "```html\n<b>x</b>\n```",
      "```md\n| <b> |\n| --- |\n```",
      "- Item\n\n  ~~~\n  <b>x</b>\n  ~~~",
      "1. One\n\n   ```html\n   <b>x</b>\n\n   <i>y</i>\n   ```\n2. ```\n   <b>\n   ```",
      "  ```html\n<b>x</b>\n  ```\n\n```\n<i>y</i>\n```",
      "    ```\n    code\n    ```\n\n```html\n<b>x</b>\n```",
      "[r]: /x\n```html\n<b>x</b>\n```",
      "Write to </ops@example.com>",
      "> - ~~~\n>   <b>\n>\n>   <i>\n>   ~~~",
      "[r]: /x\n\n````md\n```\n<b>\n```\n````\n\n~~~\n<b>x</b>\n~~~",
      "| `<b>` | `<i>` |\n| --- | --- |\n| `<u>` | x |",
      "| https://example.com | `<i>` |\n| --- | --- |\n| www.example.com | `<u>` |",
      "|a|b|\n|-|-|\n|www.example.com|x|\n|c|`<b>`|",
      "One\r\n`<b>`\r\n",
    ]) {
      expect(markdownWithHtmlAsText(markdown), markdown).toBe(markdown);
    }
  });

  it("writes what only some programs read as attributes, commands, or tags as text", () => {
    expect(markdownWithHtmlAsText('One\n{: title="x"}')).toBe('One\n&#123;: title="x"}');
    expect(markdownWithHtmlAsText("`<b>`{:.x} and {::nomarkdown}")).toBe("`<b>`&#123;:.x} and &#123;::nomarkdown}");
    expect(markdownWithHtmlAsText("[x](/a{:b})")).toBe("[x](/a%7B:b})");
    // One that's escaped already is shown the same, without its backslash; an escaped backslash stays.
    expect(markdownWithHtmlAsText("One \\{: .x} \\\\{: .x} \\{ x")).toBe("One &#123;: .x} \\\\&#123;: .x} \\{ x");
    expect(markdownWithHtmlAsText('[r]: /x "\\{: .x}"\n\n[r]')).toBe('[r]: /x "&#123;: .x}"\n\n[r]');
    expect(markdownWithHtmlAsText("One <a:b title=x> <_c d>")).toBe("One &lt;a:b title=x> &lt;_c d>");
    // Addresses, code, and other braces stay.
    const kept = "<https://example.com> <me@example.com> `{: .x}` {{ x }} {% y %} {a: 1}\n\n```\n{: .x}\n```";
    expect(markdownWithHtmlAsText(kept)).toBe(kept);
  });

  it("keeps only the language after a fence where there are tags", () => {
    expect(markdownWithHtmlAsText('```js title="a"\n<b>\n```')).toBe("```js\n<b>\n```");
    expect(markdownWithHtmlAsText('```js title="a"\nb()\n```')).toBe('```js title="a"\nb()\n```');
  });

  it("reads a `<` with what follows it, though the site reads them apart", () => {
    // The site reads these as a `<` before a picture, and as a line that lost its `<`.
    expect(markdownWithHtmlAsText("One\n<![CDATA[]](/x)>\n\n`<b>`")).toBe("One\n&lt;![CDATA[]](/x)>\n\n`<b>`");
    expect(markdownWithHtmlAsText(">-\n|\n>- >\n`\n<pre>\n\n`<b>`")).toBe(">-\n|\n>- >\n`\n&lt;pre>\n\n`<b>`");
    expect(markdownWithHtmlAsText("1 < 2 and `a <`")).toBe("1 < 2 and `a <`");
  });

  it("keeps the code after a block of HTML that holds a fence", () => {
    const code = "\n\n```html\n<b>x</b>\n```";
    expect(markdownWithHtmlAsText(`<div>\n\`\`\`\n</div>${code}`)).toBe(`&lt;div>\n\\\`\\\`\\\`\n&lt;/div>${code}`);
  });

  it("reads every kind of line break as one", () => {
    const lines = ["One `<b>`", "<i>two</i>", "", "```", "<b>", "```", ""];
    for (const end of ["\r", "\r\n"]) {
      expect(markdownWithHtmlAsText(lines.join(end))).toBe(markdownWithHtmlAsText(lines.join("\n")));
    }
    expect(markdownWithHtmlAsText("One\r- `<b>`")).toBe("One\n- `<b>`");
  });

  it("reads long text of code and addresses in time that grows with it, not with its square", () => {
    for (const piece of [
      "`<b>`",
      "\\<b ",
      "a@b.co`<b>` ",
      "` ",
      "`\n<b>` ",
      "    <b>|\n",
      "    <b>|\n\t\t\t\t",
      "```\n<b>\n```\n",
      "- ```\n  <b>\n\n  ```\n",
      "[r]: 'a\n",
    ]) {
      const small = leastTimeToWrite(piece.repeat(1_000));
      expect(timeToWrite(piece.repeat(8_000)), piece).toBeLessThan(Math.max(small, 5) * 32);
    }
  });

  it("reads a long table in time that grows with it, not with its square", () => {
    const rows = (count: number) => `| a | b |\n| - | - |\n${"| `x\\|` | <b>y</b> |\n".repeat(count)}`;
    const small = leastTimeToWrite(rows(1_000));
    const large = timeToWrite(rows(16_000));
    expect(large).toBeLessThan(Math.max(small, 5) * 64);
  });
});

describe("markdownToHtml with links to other sites in new tabs", () => {
  it("opens other sites' links in a new tab when asked, and the site's own in the same tab", () => {
    const html = markdownToHtml("[GitHub](https://github.com), [About](/about) and [News](https://example.org/news)", {
      externalLinks: { newTab: true, siteUrl: "https://example.org" },
    });
    expect(html).toContain('<a href="https://github.com" target="_blank" rel="noopener noreferrer">GitHub</a>');
    expect(html).toContain('<a href="/about">About</a>');
    expect(html).toContain('<a href="https://example.org/news">News</a>');
    expect(markdownToHtml("[GitHub](https://github.com)")).not.toContain("target");
  });
});
