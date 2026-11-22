"use client";

import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";

function inlineText(text: string): ReactNode[] {
  // Render a deliberately small Markdown subset as React nodes. Never inject HTML.
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g).map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    if (link) return <a key={index} href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}</a>;
    return part;
  });
}

function CodeBlock({ language, content }: { language: string; content: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }
  return <div className="chat-code-block"><div><span>{language || "code"}</span><button type="button" onClick={() => void copy()} aria-label="Copy code">{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "Copied" : "Copy code"}</button></div><pre><code>{content}</code></pre></div>;
}

export function ChatMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let lineIndex = 0;
  while (lineIndex < lines.length) {
    const line = lines[lineIndex];
    const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      const start = lineIndex++;
      const content: string[] = [];
      while (lineIndex < lines.length && !lines[lineIndex].trimStart().startsWith(fence[1])) content.push(lines[lineIndex++]);
      if (lineIndex < lines.length) lineIndex++;
      blocks.push(<CodeBlock key={start} language={fence[2].trim().slice(0, 40)} content={content.join("\n")} />);
      continue;
    }
    if (!line.trim()) { lineIndex++; continue; }
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push(<div key={lineIndex} role="heading" aria-level={Number(heading[1].length) + 1} className={`chat-markdown-heading heading-${heading[1].length}`}>{inlineText(heading[2])}</div>);
      lineIndex++;
      continue;
    }
    const bullet = /^\s*(?:[-*]|\d+\.)\s+(.+)$/.exec(line);
    if (bullet) {
      const start = lineIndex;
      const ordered = /^\s*\d+\./.test(line);
      const items: ReactNode[] = [];
      while (lineIndex < lines.length) {
        const item = /^\s*(?:[-*]|\d+\.)\s+(.+)$/.exec(lines[lineIndex]);
        if (!item) break;
        items.push(<li key={lineIndex++}>{inlineText(item[1])}</li>);
      }
      blocks.push(ordered ? <ol key={start}>{items}</ol> : <ul key={start}>{items}</ul>);
      continue;
    }
    if (/^>\s?/.test(line)) {
      blocks.push(<blockquote key={lineIndex}>{inlineText(line.replace(/^>\s?/, ""))}</blockquote>);
      lineIndex++;
      continue;
    }
    const start = lineIndex;
    const paragraph: string[] = [];
    while (lineIndex < lines.length && lines[lineIndex].trim() && !/^\s*(?:`{3,}|~{3,}|#{1,4}\s|[-*]\s|\d+\.\s|>)/.test(lines[lineIndex])) paragraph.push(lines[lineIndex++]);
    if (!paragraph.length) paragraph.push(lines[lineIndex++]);
    blocks.push(<p key={start}>{paragraph.map((part, index) => <Fragment key={index}>{index > 0 && <br />}{inlineText(part)}</Fragment>)}</p>);
  }
  return <div className="chat-markdown">{blocks}</div>;
}