import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMarkdown } from "../src/components/chat-markdown.tsx";
import { BrandLogo, BrandMark } from "../src/components/ui/brand.tsx";
import { Github } from "../src/components/ui/github-icon.tsx";

function markdown(text) { return renderToStaticMarkup(createElement(ChatMarkdown, { text })); }

describe("chat Markdown rendering", () => {
  it("renders headings, emphasis, inline code and accessible external links", () => {
    const html = markdown("# Heading\n\nUse **bold** and `code` with [docs](https://example.com).");
    assert.match(html, /role="heading" aria-level="2"/);
    assert.match(html, /<strong>bold<\/strong>/);
    assert.match(html, /<code>code<\/code>/);
    assert.match(html, /href="https:\/\/example.com" target="_blank" rel="noopener noreferrer"/);
  });
  it("renders ordered lists, unordered lists, quotes and line breaks", () => {
    const html = markdown("- first\n- second\n\n1. ordered\n2. next\n\n> quote\n\nline one\r\nline two");
    assert.match(html, /<ul><li>first<\/li><li>second<\/li><\/ul>/);
    assert.match(html, /<ol><li>ordered<\/li><li>next<\/li><\/ol>/);
    assert.match(html, /<blockquote>quote<\/blockquote>/);
    assert.match(html, /line one<br\/>line two/);
  });
  it("renders fenced code literally with a copy button", () => {
    const html = markdown("```html\n<script>alert('x')</script>\n```");
    assert.match(html, /aria-label="Copy code"/);
    assert.match(html, /<span>html<\/span>/);
    assert.match(html, /&lt;script&gt;/);
    assert.doesNotMatch(html, /<script>/);
  });
  it("escapes untrusted HTML and never creates javascript links", () => {
    const html = markdown('<img src=x onerror="alert(1)">\n[click](javascript:alert(1))');
    assert.doesNotMatch(html, /<img|<a /);
    assert.match(html, /&lt;img/);
  });
  it("handles empty input, tilde fences and unfinished code blocks", () => {
    assert.equal(markdown(""), '<div class="chat-markdown"></div>');
    assert.match(markdown("~~~js\nconst value = 1;\n~~~"), /<code>const value = 1;<\/code>/);
    assert.match(markdown("```\nunfinished"), /<code>unfinished<\/code>/);
  });
});

describe("shared branding components", () => {
  it("renders the application wordmark", () => {
    assert.match(renderToStaticMarkup(createElement(BrandLogo)), /Agen<span>Smith<\/span>/);
  });
  it("supports configurable decorative icon sizes", () => {
    for (const Component of [BrandMark, Github]) {
      const html = renderToStaticMarkup(createElement(Component, { size: 48, className: "custom-icon" }));
      assert.match(html, /width="48" height="48"/);
      assert.match(html, /class="custom-icon"/);
      assert.match(html, /aria-hidden="true"/);
    }
  });
});