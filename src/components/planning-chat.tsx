"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { AnimatePresence, m } from "motion/react";
import { ArrowDown, ArrowUp, ArrowUpRight, Check, ChevronDown, Code2, Copy, Cpu, Download, MessageSquare, Plus, RotateCcw, ShieldCheck, Sparkles, Square, Terminal, Trash2 /*, Workflow */ } from "lucide-react";
import { ChatMarkdown } from "@/components/chat-markdown";
import { useChatPreferences } from "@/components/chat-preferences";
import { ChatFrame } from "@/components/ui/chat-frame";
import { BrandMark } from "@/components/ui/brand";
import { AnimatedDisclosure } from "@/components/ui/animated-disclosure";
import { itemEntrance, motionEase, staggerEntrance } from "@/components/ui/motion";
import type { DashboardData } from "@/lib/agensmith/contracts";
import type { ChatMessage, ChatMode } from "@/lib/agensmith/chat-contracts";
import { AUTO_MODEL } from "@/lib/agensmith/chat-models";
import type { SavedConversation } from "@/lib/agensmith/workspace-contracts";
import { useOptionalWorkspace } from "@/components/workspace-provider";
import { useSessionHistory } from "@/components/use-session-history";
import styles from "@/components/planning-chat.module.css";

type ChatProps = { user: DashboardData["user"]; configuration: DashboardData["chat"]; onSignIn: () => void; onCreateRun: (prompt: string) => void; onSettings: () => void; onNewChat?: () => void; askOnly?: boolean; entryMode?: ChatMode };
type SavedChat = SavedConversation;
const starters = [
  { icon: Code2, title: "Fix an error", detail: "Paste a stack trace and find the cause", prompt: "Help me debug an issue. I'll paste the error, relevant code, and what I expected to happen." },
  { icon: Terminal, title: "Try a code snippet", detail: "Explore a small example together", prompt: "Help me understand a code snippet and suggest a cleaner solution. I'll share the code next." },
  { icon: Sparkles, title: "Build an idea", detail: "Talk through the design and code", prompt: "I'd like help building a feature. Let's discuss the requirements and work through a practical implementation." },
];
const transport = new DefaultChatTransport<ChatMessage>({
  api: "/api/chat",
  // Only text is sent as conversation input. Tool previews remain display-only;
  // the server restores authoritative tool context from its private checkpoint.
  prepareSendMessagesRequest: ({ id, messages, body }) => ({ body: { ...body, conversationId: id, regenerate: body?.regenerate === true, needsSession: messages.some((message) => message.parts.some((part) => part.type === "data-session")), messages: messages.map((message) => ({ id: message.id, role: message.role, parts: message.parts.filter((part) => part.type === "text").map((part) => ({ type: "text", text: part.text })) })) } }),
});

function messageText(message: UIMessage) {
  return message.parts.filter((part) => part.type === "text").map((part) => part.text).join("\n");
}

export function PlanningChat(props: ChatProps) {
  const workspaceId = useOptionalWorkspace()?.selected?.id;
  const { conversations, selected, activeId, selectionVersion, loading, storageError, saveConversation, selectConversation, startConversation, deleteConversation, hasMore, loadMore } = useSessionHistory(workspaceId);
  const [replyBusy, setBusy] = useState(false);
  const busy = replyBusy || loading;

  function startNewChat() {
    if (props.askOnly || !workspaceId) {
      (props.onNewChat ?? props.onSignIn)();
      return;
    }
    startConversation();
  }

  return <ChatFrame><div className="chat-layout chat-workspace">
    <aside className="chat-history panel" aria-label={props.askOnly ? "Chat actions" : "Chat history"}>
      <span className="chat-history-brand"><BrandMark size={24} /> Your next great idea.</span>
      <button className="button secondary full-width" disabled={busy && !props.askOnly} onClick={startNewChat}><Plus size={15} /> New chat</button>
      {!props.askOnly && <><span className="eyebrow">RECENT CONVERSATIONS</span>
      <div className="chat-history-list">{conversations.length ? conversations.map((conversation) => <div key={conversation.id} className={conversation.id === activeId ? "chat-history-active" : ""}><button disabled={busy} onClick={() => void selectConversation(conversation.id)}><MessageSquare size={13} /><span>{conversation.title}</span></button><button className="icon-button tiny" disabled={busy} onClick={() => void deleteConversation(conversation.id)} aria-label={`Delete chat: ${conversation.title}`}><Trash2 size={12} /></button></div>) : <p>Your saved conversations appear here.</p>}{hasMore && <button className="text-button" disabled={busy} onClick={() => void loadMore()}>Load older conversations</button>}</div></>}
      <div className="chat-local-info"><ShieldCheck size={16} /><strong>{props.askOnly ? "A space to think" : "Your private workspace"}</strong><p>{props.askOnly ? "Open your workspace to start a saved conversation. Don’t paste secrets." : "Messages and tool previews are saved privately in this workspace across devices. Sandbox checkpoints expire separately after 24 hours of inactivity. Deleting a chat removes its messages and checkpoint, but retains usage totals. Don’t paste secrets."}</p>{!props.askOnly && <span>Windows + macOS · Docker</span>}</div>
    </aside>
    <ChatConversation key={`${workspaceId ?? "preview"}:${activeId}:${selectionVersion}`} {...props} conversationId={activeId} workspaceId={workspaceId} initialMessages={selected?.id === activeId ? selected.messages : []} initialMode={selected?.mode ?? "ask"} onSave={saveConversation} onBusyChange={setBusy} storageError={storageError} onNewChat={startNewChat} />
  </div></ChatFrame>;
}

function ChatConversation({ user, configuration, onSignIn, /* onCreateRun, */ onSettings, askOnly = false, entryMode, conversationId, workspaceId, initialMessages, initialMode, onSave, onBusyChange, storageError, onNewChat }: ChatProps & {
  conversationId: string;
  workspaceId?: string;
  initialMessages: ChatMessage[];
  initialMode: ChatMode;
  onSave: (conversation: SavedChat) => void;
  onBusyChange: (busy: boolean) => void;
  storageError: string;
  onNewChat: () => void;
}) {
  const preferences = useChatPreferences();
  const [input, setInput] = useState("");
  const [selectedMode, setMode] = useState<ChatMode | null>(null);
  const previousModel = initialMessages.flatMap((message) => message.parts.flatMap((part) => part.type === "data-model" ? [part.data] : [])).at(-1);
  const [selectedModel, setSelectedModel] = useState(() => previousModel && configuration.models.some((model) => model.id === previousModel.selection) ? previousModel.selection : AUTO_MODEL);
  // Explicit entry links override the new-chat default, not saved chats or manual mode changes.
  const mode = askOnly ? "ask" : selectedMode ?? (initialMessages.length ? initialMode : entryMode ?? preferences.defaultMode);
  const [needsRecovery, setNeedsRecovery] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [followOutput, setFollowOutput] = useState(true);
  const shouldFollowOutput = preferences.autoScroll && followOutput;
  const viewport = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const { messages, sendMessage, status, stop, error, clearError, regenerate } = useChat<ChatMessage>({
    id: conversationId,
    messages: initialMessages,
    transport,
    throttle: 50,
    onError: () => setNeedsRecovery(true),
    onFinish: ({ messages: completed, isAbort, isError }) => {
      const last = completed.at(-1);
      const checkpointed = last?.role === "assistant" && last.parts.some((part) => part.type === "data-session");
      setNeedsRecovery(isAbort || isError || !checkpointed);
      // Partial replies have no committed Pi state. Keep their user turn retryable
      // on reload instead of persisting a transcript that cannot be resumed.
      const savedMessages = completed.filter((message, index) => message.role !== "assistant" || index !== completed.length - 1 || checkpointed).filter((message) => messageText(message).trim()).map((message) => ({ id: message.id, role: message.role as "user" | "assistant", parts: message.parts.filter((part) => part.type === "text" || part.type === "data-tool" || part.type === "data-session" || part.type === "data-model") }));
      if (!savedMessages.length) return;
      onSave({ id: conversationId, title: messageText(savedMessages[0]).replace(/\s+/g, " ").slice(0, 60), updatedAt: Date.now(), mode, messages: savedMessages });
    },
  });
  const busy = status === "submitted" || status === "streaming";
  const totalCharacters = messages.reduce((total, message) => total + messageText(message).length, 0);
  const conversationFull = messages.length >= configuration.maxMessages - 1 || totalCharacters + input.length > configuration.maxHistoryCharacters;
  const needsRetry = !busy && (messages.at(-1)?.role === "user" || needsRecovery);
  const sessionInfo = messages.flatMap((message) => message.parts.flatMap((part) => part.type === "data-session" ? [part.data] : [])).at(-1);
  const enabled = Boolean(user && workspaceId) && configuration.ready;

  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => { void stop(); }, [stop]);
  useEffect(() => {
    // Keep the welcome screen at its natural position; only follow conversation output.
    if (messages.length && shouldFollowOutput && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
  }, [messages, status, shouldFollowOutput]);

  async function submitText(text = input) {
    if (!user || !workspaceId) { onSignIn(); return; }
    if (!configuration.ready) { onSettings(); return; }
    if (!text.trim() || text.length > configuration.maxMessageCharacters || busy || conversationFull || needsRetry) return;
    clearError();
    // Freeze the current chat's mode before sending; defaults only affect new conversations.
    setMode(mode);
    setInput("");
    setFollowOutput(true);
    await sendMessage({ text: text.trim() }, { body: { workspaceId, mode, model: selectedModel } });
    composer.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitText();
  }

  async function copy(message: UIMessage) {
    try {
      await navigator.clipboard.writeText(messageText(message));
      setCopied(message.id);
      setTimeout(() => setCopied(null), 1600);
    } catch { setCopied(null); }
  }

  function retry() {
    requestReply(false);
  }

  function requestReply(regenerateReply: boolean) {
    clearError();
    setNeedsRecovery(false);
    setFollowOutput(true);
    setMode(mode);
    void regenerate({ body: { workspaceId, mode, model: selectedModel, regenerate: regenerateReply } });
  }

  /* SDLC handoff is preserved while run creation is hidden.
  function handoff() {
    const discussion = messages.map((message) => `${message.role}:\n${messageText(message)}`).join("\n\n");
    const prefix = "Use this discussion as unverified context. Inspect the actual repository and confirm acceptance criteria before implementing. Sandbox experiments do not verify the real project.\n\n";
    onCreateRun(prefix + discussion.slice(-(24000 - prefix.length)));
  }
  */

  function exportConversation() {
    const content = messages.map((message) => {
      const tools = message.parts.flatMap((part) => part.type === "data-tool" ? [`### Tool: ${part.data.name} (${part.data.status})\n\nInput:\n${part.data.input ?? ""}\n\n${part.data.error ? `Error:\n${part.data.error}` : `Output:\n${part.data.output ?? ""}`}${part.data.truncated ? "\n\nPreview truncated." : ""}`] : []).join("\n\n");
      return `## ${message.role === "user" ? "You" : "AgenSmith"}\n\n${messageText(message)}${tools ? `\n\n${tools}` : ""}`;
    }).join("\n\n");
    const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "agensmith-conversation.md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className={`panel chat-panel ${styles.conversation}`} data-mode={mode} aria-label="Chat with AgenSmith">
    {messages.length > 0 && <div className="panel-heading"><span className="subtle-tag">YOUR CONVERSATION</span><div className="panel-tools"><button className="text-button" disabled={busy} onClick={exportConversation}><Download size={13} />Export</button><button className="text-button" disabled={busy} onClick={onNewChat}><Plus size={13} />New chat</button></div></div>}
    <div className="chat-viewport" ref={viewport} onScroll={() => { const element = viewport.current; if (element) setFollowOutput(element.scrollHeight - element.scrollTop - element.clientHeight < 80); }} role="log" aria-label="Conversation messages" aria-busy={busy}>
      {!messages.length && <m.div className="chat-welcome" initial="hidden" animate="visible" variants={staggerEntrance}><m.div className="chat-welcome-orb" variants={itemEntrance}><BrandMark size={48} /></m.div><m.span className="eyebrow" variants={itemEntrance}>YOUR AI ENGINEER</m.span><m.h2 variants={itemEntrance}>Let’s build a little clarity first.</m.h2><m.p variants={itemEntrance}>Tell me what you have in mind. We’ll work through the requirements, explore the trade-offs, and find a thoughtful way forward.</m.p><div className="chat-starters">{starters.map(({ icon: Icon, title, detail, prompt }) => <m.button key={title} variants={itemEntrance} data-motion-control="" whileHover={{ y: -3 }} whileTap={{ scale: 0.99 }} onClick={() => { if (enabled) void submitText(prompt); else { setInput(prompt); composer.current?.focus(); } }}><Icon size={18} /><strong>{title}</strong><span>{detail}</span><ArrowUpRight size={13} /></m.button>)}</div><m.div className="chat-welcome-routing" variants={itemEntrance}><Check size={12} /> Understand the problem <span>·</span> Make a plan <span>·</span> Build with confidence</m.div></m.div>}
      <AnimatePresence initial={false}>
      {messages.map((message) => <m.article key={message.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className={`chat-message chat-message-${message.role}`}><span className="chat-message-avatar">{message.role === "user" ? user?.email.slice(0, 2).toUpperCase() ?? "YOU" : <BrandMark size={24} />}</span><div className="chat-message-content"><div className="chat-message-heading"><strong>{message.role === "user" ? "You" : "AgenSmith"}</strong><span>{message.role === "user" ? "" : "PI HARNESS"}</span></div><ChatModelAttribution message={message} />{!askOnly && <ChatToolActivity message={message} busy={busy && message.id === messages.at(-1)?.id} />}<div className="chat-message-text">{message.role === "assistant" ? messageText(message) ? <ChatMarkdown text={messageText(message)} /> : <span>{busy ? "Working on your response…" : "No response text received."}</span> : messageText(message)}</div>{message.role === "assistant" && messageText(message) && !busy && <div className="chat-message-actions"><button className="text-button" onClick={() => void copy(message)}>{copied === message.id ? <Check size={12} /> : <Copy size={12} />}{copied === message.id ? "Copied" : "Copy"}</button>{message.id === messages.at(-1)?.id && <><button className="text-button" onClick={() => requestReply(true)}><RotateCcw size={12} /> Regenerate</button>{/* {!askOnly && <button className="text-button" onClick={handoff}><Workflow size={12} /> SDLC handoff <ArrowUpRight size={12} /></button>} */}</>}</div>}</div></m.article>)}
      </AnimatePresence>
      <AnimatePresence initial={false}>{status === "submitted" && <m.div key="thinking" className="chat-thinking" role="status" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: motionEase }}><span className="chat-avatar"><Cpu size={15} /></span><span><i /><i /><i /></span>Starting your local Pi session…</m.div>}</AnimatePresence>
    </div>
    {messages.length > 0 && !shouldFollowOutput && <button className="chat-jump" onClick={() => { if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight; setFollowOutput(true); }}><ArrowDown size={13} /> Latest message</button>}
    <div className="chat-composer-wrap">
      {(!user || !workspaceId) && <div className="chat-setup"><MessageSquare size={15} /><span>Open your workspace to start a private, saved conversation.</span><button className="text-button" onClick={onSignIn}>{user ? "Open workspace" : "Sign in"} <ArrowUpRight size={12} /></button></div>}
      {user && !configuration.ready && <div className="chat-setup"><ShieldCheck size={15} /><span>{configuration.setupMessage}</span><button className="text-button" onClick={onSettings}>{askOnly ? "Open workspace" : "Settings"} <ArrowUpRight size={12} /></button></div>}
      {error && <div className="chat-error" role="alert"><span>{error.message}</span><button className="text-button" disabled={busy} onClick={retry}><RotateCcw size={12} /> Retry</button></div>}
      {needsRetry && !error && <div className="chat-setup"><span>The reply did not commit a checkpoint. Retry from the last successful turn.</span><button className="text-button" onClick={retry}><RotateCcw size={12} /> Retry reply</button></div>}
      {!askOnly && sessionInfo && <p className="chat-session-note">{sessionInfo.status === "imported" ? "Older text history imported; previous sandbox files were not available." : sessionInfo.status === "regenerated" ? "Reply regenerated from the previous checkpoint." : sessionInfo.status === "resumed" ? "Pi session and workspace restored." : "Pi session and workspace checkpoint saved."} Expires after 24 hours of inactivity.</p>}
      {storageError && <p className="form-error" role="status">{storageError}</p>}
      {conversationFull && <p className="form-error" role="status">Conversation limit reached. Export this discussion and start a new chat.</p>}
      <p className="chat-ai-disclaimer">AgenSmith is powered by AI and can make mistakes. Please review important information.</p>
      <form className="chat-composer" onSubmit={submit}>
        <textarea ref={composer} aria-label="Message AgenSmith" placeholder="Message AgenSmith, paste code, describe an issue, or ask anything" value={input} onChange={(event) => setInput(event.target.value)} rows={2} maxLength={configuration.maxMessageCharacters} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && (preferences.sendShortcut === "enter" || event.metaKey || event.ctrlKey)) { event.preventDefault(); void submitText(); } }} />
        <div>
          <div className={styles.composerControls}>
            <div className="chat-mode-toggle" role="group" aria-label="Chat execution mode"><m.button type="button" aria-pressed={mode === "ask"} disabled={busy} data-motion-control="" whileTap={{ scale: 0.96 }} onClick={() => setMode("ask")}><MessageSquare size={12} /> Ask</m.button>{!askOnly && <m.button type="button" aria-pressed={mode === "sandbox"} disabled={busy} data-motion-control="" whileTap={{ scale: 0.96 }} onClick={() => setMode("sandbox")}><Terminal size={12} /> Sandbox</m.button>}</div>
            <label className={styles.modelSelector} data-auto={selectedModel === AUTO_MODEL}>
              <Cpu size={12} aria-hidden="true" />
              <select aria-label="Chat model" title={selectedModel === AUTO_MODEL ? "Auto" : configuration.models.find((model) => model.id === selectedModel)?.name} value={selectedModel} disabled={busy || !configuration.models.length} onChange={(event) => setSelectedModel(event.target.value)}>
                <option value={AUTO_MODEL}>Auto</option>
                {configuration.models.map((model) => <option key={model.id} value={model.id}>{model.name}{model.id.endsWith(":free") ? " (free)" : ""}</option>)}
              </select>
              <ChevronDown size={11} aria-hidden="true" />
            </label>
          </div>
          {busy ? <button type="button" className="chat-send" aria-label="Stop response" onClick={() => void stop()}><Square size={13} /></button> : <button className="chat-send" aria-label={user ? "Send message" : "Sign in to send"} disabled={!input.trim() || conversationFull || needsRetry}><ArrowUp size={18} /></button>}
        </div>
      </form>
      {!askOnly && <div className="chat-configuration-status" role="status"><span className={`environment-badge ${configuration.ready ? "environment-ready" : ""}`}><span />{configuration.ready ? "Chat configured · Docker checked on send" : "Add LiteLLM key"}</span></div>}
      <div className="chat-composer-note"><span>{mode === "ask" ? "Ask: explanations and suggested fixes; no tools." : "Sandbox: /workspace persists after successful replies (2 MiB max); no host files or network."}</span><span>{preferences.sendShortcut === "enter" ? "Enter to send" : "⌘ / Ctrl + Enter to send"} · Shift + Enter for a new line</span></div>
    </div>
  </section>;
}

function ChatModelAttribution({ message }: { message: ChatMessage }) {
  const model = message.parts.find((part) => part.type === "data-model");
  if (message.role !== "assistant" || model?.type !== "data-model") return null;
  return <p className={styles.modelAttribution} title={model.data.id}><Cpu size={11} /><span>{model.data.selection === AUTO_MODEL ? "Auto → " : ""}{model.data.name} · {model.data.reason}</span></p>;
}

function ChatToolActivity({ message, busy }: { message: ChatMessage; busy: boolean }) {
  const tools = message.parts.flatMap((part) => part.type === "data-tool" ? [part.data] : []);
  if (!tools.length) return null;
  return <div className="chat-tool-activity" aria-label="Sandbox tool activity">{tools.map((tool) => <AnimatedDisclosure key={tool.toolCallId} className={`chat-tool-detail is-${tool.status}`} summary={<><Terminal size={12} /><span>{tool.name}</span><small>{tool.status === "running" && !busy ? "interrupted" : tool.status}{tool.exitCode !== undefined ? ` · exit ${tool.exitCode}` : ""}{tool.durationMs !== undefined ? ` · ${(tool.durationMs / 1000).toFixed(1)}s` : ""}</small></>}>{tool.input && <div><strong>Input</strong><pre>{tool.input}</pre></div>}{tool.output !== undefined && <div><strong>Output</strong><pre>{tool.output || "No output."}</pre></div>}{tool.error && <div role="status"><strong>Error</strong><pre>{tool.error}</pre></div>}{tool.truncated && <p>Preview truncated; the Pi session retains its native tool context.</p>}{tool.status === "running" && !busy && <p>This tool did not report a result before the reply stopped.</p>}</AnimatedDisclosure>)}</div>;
}