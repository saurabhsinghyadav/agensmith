"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { m, useAnimationFrame, useInView, useMotionValue, useReducedMotion, type Variants } from "motion/react";
import {
  ArrowRight, ArrowUp, ArrowUpRight, Check, ChevronLeft, ChevronRight,
  Code2, LockKeyhole, MessageSquare, Pause, Play, ShieldCheck, Sparkles, Terminal, Workflow,
} from "lucide-react";
import { ChatFrame } from "@/components/ui/chat-frame";
import { BrandMark } from "@/components/ui/brand";
import { MotionLink as Link, MotionReveal, motionEase } from "@/components/ui/motion";
import { PIPELINE } from "@/lib/agensmith/contracts";
import publicStyles from "@/components/public-pages.module.css";
import styles from "@/components/how-it-works.module.css";

const slideDuration = 6000;
// Keep the action snappy, then leave time to read the completed example.
const demoStepDurations = [900, 650, 1000, 1150, 2300];
const slideEntrance: Variants = {
  hidden: (direction: number) => ({ opacity: 0, x: direction * 28 }),
  visible: { opacity: 1, x: 0 },
};
const slides = [
  {
    id: "ask", label: "Ask", icon: MessageSquare, eyebrow: "01 / A LITTLE CLARITY GOES A LONG WAY",
    title: "A question in. A way forward out.",
    description: "Paste an error, explore an idea, or ask about your code. Work through the why before deciding what to build.",
    details: ["Explanations in plain language", "Suggested fixes, not silent changes", "No repository needed to get started"],
    href: "/try", action: "Try Ask",
  },
  {
    id: "sandbox", label: "Sandbox", icon: Terminal, eyebrow: "02 / MAKE ROOM TO EXPERIMENT",
    title: "Don’t just wonder. Try it out.",
    description: "Take an idea into an isolated workspace. Explore snippets, run checks, and see the output without touching your host project.",
    details: ["Code and tools in an isolated environment", "Visible commands and execution output", "Experiments separate from your project"],
    href: "/app?view=chat&mode=sandbox", action: "Explore Sandbox",
  },
  {
    id: "sdlc", label: "SDLC", icon: Workflow, eyebrow: "03 / THE NEXT CHAPTER",
    title: "The full journey. One clear workflow.",
    description: "A structured path from requirements to a human-approved handoff. Our full engineering pipeline is coming next.",
    details: ["Seven connected engineering stages", "Verification evidence along the way", "Explicit human approval checkpoints"],
    href: "#sdlc", action: "See what’s coming",
  },
] as const;

type DemoMode = (typeof slides)[number]["id"];

export function HowItWorks({ chatHref = "/try" }: { chatHref?: string }) {
  const carousel = useRef<HTMLDivElement>(null);
  const inView = useInView(carousel, { amount: 0.25 });
  const reduceMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [direction, setDirection] = useState(1);
  const [focused, setFocused] = useState(false);
  const slideProgress = useMotionValue(0);
  const [pageVisible, setPageVisible] = useState(true);
  const canAnimate = inView && pageVisible && !paused && !reduceMotion;
  const canAdvance = canAnimate && !focused;

  useEffect(() => {
    const updateVisibility = () => setPageVisible(!document.hidden);
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  // One clock drives both the progress indicator and automatic slide changes.
  useAnimationFrame((elapsedTime, delta) => {
    if (!canAdvance || elapsedTime === 0) return;
    const nextProgress = slideProgress.get() + Math.min(delta, 64) / slideDuration;
    if (nextProgress >= 1) {
      slideProgress.set(0);
      setDirection(1);
      setActiveIndex((current) => (current + 1) % slides.length);
      return;
    }
    slideProgress.set(nextProgress);
  });

  function selectSlide(index: number) {
    setDirection(index >= activeIndex ? 1 : -1);
    slideProgress.set(0);
    setActiveIndex(index);
  }

  function changeSlide(nextDirection: number) {
    setDirection(nextDirection);
    slideProgress.set(0);
    setActiveIndex((current) => (current + nextDirection + slides.length) % slides.length);
  }

  return <section className={publicStyles.section} id="workflow" aria-labelledby="how-it-works-title">
    <MotionReveal className={publicStyles.sectionHeading} staggered>
      <span className={publicStyles.kicker}>HOW IT WORKS / LESS GUESSWORK. MORE MOMENTUM.</span>
      <h2 id="how-it-works-title">See the idea.<br /><span>Watch it take shape.</span></h2>
      <p>From your first question to your next experiment. Take a closer look at what you can do with AgenSmith, and what’s coming next.</p>
    </MotionReveal>
    <div
      ref={carousel}
      className={styles.carousel}
      role="region"
      aria-roledescription="carousel"
      aria-label="AgenSmith feature demonstrations"
      onFocusCapture={(event) => setFocused(event.target instanceof HTMLElement && event.target.matches(":focus-visible"))}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
    >
      <div className={styles.toolbar}>
        <div className={styles.slideSelectors} role="group" aria-label="Choose a feature">
            {slides.map((slide, index) => <m.button type="button" key={slide.id} aria-pressed={activeIndex === index} aria-controls={`feature-demo-${slide.id}`} data-motion-control="" whileTap={{ scale: 0.97 }} onClick={() => selectSlide(index)}>
              <slide.icon size={14} /><span>{slide.label}</span>{slide.id === "sdlc" && <small>Soon</small>}
            </m.button>)}
        </div>
        <button type="button" className={styles.iconButton} disabled={Boolean(reduceMotion)} aria-pressed={paused} aria-label={reduceMotion ? "Animation disabled by reduced-motion preference" : paused ? "Play feature demonstrations" : "Pause feature demonstrations"} onClick={() => setPaused((current) => !current)}>
          {paused || reduceMotion ? <Play size={15} /> : <Pause size={15} />}
        </button>
      </div>
      <div className={styles.slideViewport} aria-live={canAdvance ? "off" : "polite"}>
        {slides.map((slide, index) => {
          const isActive = activeIndex === index;
          // Hidden slides still contribute to the shared grid size, but cannot receive focus or animate demos.
          return <m.div key={slide.id} id={`feature-demo-${slide.id}`} className={styles.slide} role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${slides.length}: ${slide.label}`} aria-hidden={!isActive} inert={!isActive} style={{ visibility: isActive ? "visible" : "hidden", pointerEvents: isActive ? "auto" : "none", zIndex: isActive ? 1 : 0 }} custom={direction} variants={slideEntrance} initial={false} animate={isActive ? "visible" : "hidden"} transition={{ duration: reduceMotion ? 0 : 0.28, ease: motionEase }}>
            <div className={styles.slideCopy}>
              <span className={publicStyles.kicker}>{slide.eyebrow}</span>
              <h3>{slide.title}</h3>
              <p>{slide.description}</p>
              <ul>{slide.details.map((detail) => <li key={detail}><Check size={13} /><span>{detail}</span></li>)}</ul>
              <Link href={slide.href === "/try" ? chatHref : slide.href} className={`button ${slide.id === "sdlc" ? "secondary" : "primary"}`}>{slide.action}<ArrowUpRight size={15} /></Link>
            </div>
            <div className={styles.demoContainer} aria-hidden="true">
              <ChatFrame className={styles.demoFrame}>
                <div className={styles.windowBar}><span className={styles.windowTitle}><slide.icon size={12} />AgenSmith / {slide.label.toLowerCase()}</span><span className={styles.windowStatus}><span />{slide.id === "sdlc" ? "Preview" : canAnimate && isActive ? "Playing" : "Paused"}</span><LockKeyhole size={11} /></div>
                <FeatureDemo key={isActive ? "active" : "inactive"} mode={slide.id} playing={canAnimate && isActive} reducedMotion={Boolean(reduceMotion)} />
                <div className={styles.demoFooter}><ShieldCheck size={11} /><span>Illustrative product demo</span><span>{slide.id === "sdlc" ? "Coming soon" : "Not a live session"}</span></div>
              </ChatFrame>
            </div>
          </m.div>;
        })}
      </div>
      <div className={styles.autoplayProgress} aria-hidden="true"><m.span style={{ scaleX: slideProgress }} /></div>
      <div className={styles.carouselFooter}>
        <span><span className={styles.slideNumber}>0{activeIndex + 1}</span> / 03</span>
        <div className={styles.carouselControls}>
          <button type="button" className={styles.iconButton} aria-label="Previous feature" onClick={() => changeSlide(-1)}><ChevronLeft size={16} /></button>
          <div className={styles.dots} role="group" aria-label="Go to slide">{slides.map((slide, index) => <button type="button" key={slide.id} aria-label={`Show ${slide.label}`} aria-pressed={activeIndex === index} onClick={() => selectSlide(index)}><span /></button>)}</div>
          <button type="button" className={styles.iconButton} aria-label="Next feature" onClick={() => changeSlide(1)}><ChevronRight size={16} /></button>
        </div>
      </div>
    </div>
  </section>;
}

function FeatureDemo({ mode, playing, reducedMotion }: { mode: DemoMode; playing: boolean; reducedMotion: boolean }) {
  const [activeFrame, setActiveFrame] = useState(0);
  const step = reducedMotion ? 4 : activeFrame % demoStepDurations.length;
  const loop = Math.floor(activeFrame / demoStepDurations.length);

  useEffect(() => {
    if (!playing || mode === "sdlc") return;
    const timer = window.setTimeout(() => setActiveFrame((current) => current + 1), demoStepDurations[activeFrame % demoStepDurations.length]);
    return () => window.clearTimeout(timer);
  }, [activeFrame, mode, playing]);

  if (mode === "sdlc") return <div className={styles.sdlcDemo}>
    <div className={styles.pipelinePreview}>{PIPELINE.map((stage, index) => <div key={stage.key}><span>0{index + 1}</span><strong>{stage.label}</strong>{index < PIPELINE.length - 1 && <ArrowRight size={11} />}</div>)}</div>
    <div className={styles.sdlcMessage}>
      <span className={styles.sdlcIcon}><Workflow size={30} /></span>
      <span className={styles.soonBadge}><Sparkles size={11} /> Coming soon</span>
      <strong>The next chapter of AgenSmith.</strong>
      <p>Seven stages. Visible evidence.<br />Your approval, every step forward.</p>
      <span className={styles.sdlcLock}><LockKeyhole size={12} /> A preview of what’s ahead</span>
    </div>
  </div>;

  return <div className={styles.demoBody}>
    <div className={styles.demoMode}><span><BrandMark size={20} /> AgenSmith</span><span>{mode === "ask" ? <MessageSquare size={11} /> : <Terminal size={11} />}{mode === "ask" ? "Ask mode" : "Sandbox mode"}</span></div>
    <div className={styles.conversation} key={loop}>
      <DemoMessage reducedMotion={reducedMotion} className={styles.userMessage}>
        <span>You</span><p><DemoText text={mode === "ask" ? "Why does users.map() throw an error before my data loads?" : "Create a slugify helper and check it against a few examples."} playing={playing} reducedMotion={reducedMotion} /></p>
      </DemoMessage>
      {step === 1 && <DemoMessage reducedMotion={reducedMotion} className={styles.thinking}><Sparkles size={13} /><span>{mode === "ask" ? "Thinking through your question…" : "Preparing the isolated workspace…"}</span><m.span animate={playing ? { opacity: [0.3, 1, 0.3] } : { opacity: 1 }} transition={{ duration: 1.1, repeat: playing ? Infinity : 0 }}>•••</m.span></DemoMessage>}
      {step >= 2 && <DemoMessage reducedMotion={reducedMotion} className={styles.assistantMessage}>
        <span><BrandMark size={18} /> AgenSmith</span>
        <p><DemoText text={mode === "ask" ? "Your data starts as undefined, so .map() has no array to work with. Give it a safe default:" : "I’ll create the helper in /workspace, then run a small set of checks."} playing={playing} reducedMotion={reducedMotion} /></p>
        {mode === "ask" && step >= 3 && <m.pre initial={reducedMotion ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, ease: motionEase }}><code><span className={styles.codeMuted}>{"// Keep the first render safe."}</span>{"\n"}<DemoText text={"const users = response?.users ?? [];\n\nusers.map((user) => user.name);"} playing={playing} reducedMotion={reducedMotion} /></code></m.pre>}
        {mode === "sandbox" && step >= 3 && <m.div className={styles.toolActivity} initial={reducedMotion ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, ease: motionEase }}><div><Terminal size={12} /><span>bash</span><small>{step >= 4 ? "completed · exit 0" : "running"}</small></div><pre><code><span className={styles.terminalLine}><DemoText text="$ node slugify.test.mjs" playing={playing} reducedMotion={reducedMotion} /></span>{step >= 4 ? ["", "✓ spaces / lowercase", "✓ whitespace / punctuation", "", "4 checks passed"].map((line, index) => <m.span key={index} className={styles.terminalLine} initial={reducedMotion ? false : { opacity: 0, x: -5 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18, delay: reducedMotion ? 0 : index * 0.1 }}>{line || "\u00a0"}</m.span>) : <span className={styles.terminalLine}>Running example checks…</span>}</code></pre></m.div>}
      </DemoMessage>}
      {step >= 4 && <DemoMessage reducedMotion={reducedMotion} className={styles.result}><m.span className={styles.resultIcon} initial={reducedMotion ? false : { scale: 0.5, rotate: -25 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 420, damping: 20 }}><Check size={13} /></m.span><span>{mode === "ask" ? "A suggested fix. No files changed or tools run." : "Example checks passed inside the sandbox."}</span></DemoMessage>}
    </div>
    <div className={styles.fakeComposer}><span>{mode === "ask" ? "Ask a follow-up question…" : "What would you like to try next?"}</span><m.span animate={{ scale: playing && step === 1 ? [1, 0.85, 1] : 1 }} transition={{ duration: 0.3 }}><ArrowUp size={14} /></m.span></div>
    <div className={styles.modeNote}>{mode === "ask" ? <><MessageSquare size={10} /> Explanations and suggestions. No tools.</> : <><Code2 size={10} /> Isolated code experiments. No host files.</>}</div>
  </div>;
}

function DemoMessage({ children, className, reducedMotion }: { children: ReactNode; className: string; reducedMotion: boolean }) {
  return <m.div className={className} initial={reducedMotion ? false : { opacity: 0, y: 9, scale: 0.99 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: reducedMotion ? 0 : 0.24, ease: motionEase }}>{children}</m.div>;
}

function DemoText({ text, playing, reducedMotion }: { text: string; playing: boolean; reducedMotion: boolean }) {
  const [visibleCharacters, setVisibleCharacters] = useState(0);
  const complete = reducedMotion || visibleCharacters >= text.length;

  useEffect(() => {
    if (!playing || complete) return;
    const timer = window.setInterval(() => setVisibleCharacters((current) => Math.min(current + 3, text.length)), 18);
    return () => window.clearInterval(timer);
  }, [complete, playing, text.length]);

  return <>{reducedMotion ? text : text.slice(0, visibleCharacters)}{!complete && <span className={styles.typingCursor} style={{ animationPlayState: playing ? "running" : "paused" }} />}</>;
}