import { Suspense } from "react";
import { connection } from "next/server";
import { MotionCard, MotionLink as Link, MotionReveal } from "@/components/ui/motion";
import {
  ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, Braces, Check,
  CircleCheck, Code2, FileText, Fingerprint, GitBranch, Layers3,
  MessageSquare, Route, ShieldCheck, Sparkles, Terminal, Workflow,
} from "lucide-react";
import { PublicHeader } from "@/components/public-header";
import { HowItWorks } from "@/components/how-it-works";
import { LandingParticles } from "@/components/landing-particles";
import { ChatFrame } from "@/components/ui/chat-frame";
import { BrandLogo, BrandMark } from "@/components/ui/brand";
import { PIPELINE } from "@/lib/agensmith/contracts";
import { getCurrentUser } from "@/lib/auth/server";
import styles from "@/components/public-pages.module.css";

// Resolve the session per request so private navigation never enters the static shell.
export const instant = false;

const stageIcons = [FileText, Route, Layers3, Code2, ShieldCheck, CircleCheck, GitBranch];
const features = [
  { icon: MessageSquare, label: "THINK IT THROUGH", title: "A conversation, not a command line.", description: "Ask the question. Paste the error. Explore the idea. Get thoughtful explanations and practical suggestions without connecting a repository.", className: styles.featureConversation },
  { icon: Braces, label: "EXPLORE WITH CONFIDENCE", title: "A place to experiment.", description: "Move from a suggestion to a small code experiment in an isolated sandbox. Keep exploration separate from your actual project.", className: styles.featureSandbox },
  { icon: Workflow, label: "COMING SOON / SDLC", title: "From intent to a clear handoff.", description: "Coming soon: a seven-stage engineering pipeline bringing repositories, verification evidence, and human approval checkpoints together.", className: styles.featurePipeline },
];

async function LandingPage() {
  await connection();
  const user = await getCurrentUser();
  const chatHref = user ? "/app?view=chat" : "/try";

  return <div className={styles.landing}>
    <LandingParticles />
    <a className={styles.skipLink} href="#main-content">Skip to content</a>
    <PublicHeader user={user} />
    <main id="main-content">
      <section className={styles.hero} aria-labelledby="hero-title">
        <div className={styles.heroGlow} aria-hidden="true" />
        <div className={styles.heroGrid} aria-hidden="true" />
        <MotionReveal className={styles.heroContent} distance={24} staggered>
          <span className={styles.announcement}><span /> Autonomous engineering. Human ambition. <ArrowUpRight size={13} /></span>
          <h1 id="hero-title">Engineering,<br /><span>beyond the ordinary.</span></h1>
          <p>Meet AgenSmith. Your AI software engineer for the questions,<br className={styles.desktopBreak} /> the stubborn bugs, and the things you can’t wait to build.</p>
          <div className={styles.heroActions}><Link href={chatHref} className={`button primary ${styles.largeButton}`}>Try AgenSmith <ArrowUpRight size={17} /></Link><Link href="#workflow" className={styles.quietLink}>See how it works <ArrowDown size={15} /></Link></div>
          <div className={styles.heroNotes}><span><Check size={13} /> Start with a simple question</span><span><Check size={13} /> No repository needed to try</span></div>
        </MotionReveal>
        <MotionReveal className={styles.interfaceLabel} distance={0} delay={0.80}><span>THE ENGINEERING INTERFACE</span><span>ASK. PLAN. BUILD.</span></MotionReveal>
        <ChatFrame className={styles.productPreview}>
          <div className={styles.previewBody}>
            <aside className={styles.previewSidebar}><span className={styles.previewLogo}><BrandMark size={24} /> Your next great idea.</span><span className={styles.previewNew}><MessageSquare size={13} /> A fresh conversation</span><span className={styles.previewSidebarLabel}>A FEW POSSIBILITIES</span><span><Code2 size={13} /> Understand your code</span><span><Terminal size={13} /> Untangle an error</span><span><Layers3 size={13} /> Shape a new feature</span><div className={styles.previewSidebarBottom}><ShieldCheck size={17} /><p>Intelligence,<br />with intention.</p></div></aside>
            <div className={styles.previewConversation}>
              <div className={styles.previewQuestion}><span>You</span><p>I have an idea. Help me turn it into something real.</p></div>
              <div className={styles.previewAnswer}><span className="chat-avatar"><BrandMark size={26} /></span><div><strong>AgenSmith <small>YOUR AI ENGINEER</small></strong><p>Let’s build a little clarity first.</p><p>Tell me what you have in mind. We’ll work through the requirements, explore the trade-offs, and find a thoughtful way forward.</p><div className={styles.previewChips}><span><Check size={12} /> Understand the problem</span><span><Check size={12} /> Make a plan</span><span><Check size={12} /> Build with confidence</span></div></div></div>
              <Link href={chatHref} className={styles.previewComposer}><span>What are we building today?</span><span className={styles.previewSend}><ArrowUp size={16} /></span></Link>
              <div className={styles.previewNote}><MessageSquare size={11} /> Ask mode <span>Good engineering starts with a good conversation.</span></div>
            </div>
          </div>
        </ChatFrame>
      </section>

      <MotionReveal as="section" className={styles.foundation} aria-label="Product principles" distance={12} staggered><span>ONE COMPANION. EVERY STEP FORWARD.</span><div><span><MessageSquare size={17} /> Conversational by nature</span><span><Code2 size={17} /> Built for real engineering</span><span><ShieldCheck size={17} /> Human-governed by design</span></div></MotionReveal>

      <section className={styles.section} id="features" aria-labelledby="features-title">
        <MotionReveal className={styles.sectionHeading} staggered><span className={styles.kicker}>LESS CONTEXT SWITCHING. MORE CREATING.</span><h2 id="features-title">Your thinking partner.<br /><span>Your building advantage.</span></h2><p>Start small or think big. AgenSmith meets you where you are, with a focused conversation and a fuller workspace when you need it.</p></MotionReveal>
        <MotionReveal className={styles.featureGrid} staggered>{features.map(({ icon: Icon, label, title, description, className }) => <MotionCard className={`${styles.featureCard} ${className}`} key={label}><span className={styles.featureIcon}><Icon size={23} /></span><span className={styles.kicker}>{label}</span><h3>{title}</h3><p>{description}</p><div className={styles.featureDecoration} aria-hidden="true"><span /><span /><span /></div></MotionCard>)}</MotionReveal>
      </section>

      <HowItWorks chatHref={chatHref} />

      <section className={`${styles.section} ${styles.trustSection}`} id="control" aria-labelledby="trust-title">
        <MotionReveal className={styles.trustArtwork} aria-hidden="true" distance={24}><div /><div /><span><ShieldCheck size={58} strokeWidth={1.2} /></span><span className={styles.trustArtworkLabel}><span /> HUMAN IN THE LOOP</span></MotionReveal>
        <MotionReveal className={styles.trustCopy} delay={0.08} staggered><span className={styles.kicker}>AUTONOMOUS. NOT UNCHECKED.</span><h2 id="trust-title">Move faster.<br /><span>Stay in the driver’s seat.</span></h2><p>Powerful assistance should never mean giving up control. AgenSmith keeps the boundaries clear, the evidence visible, and your judgment at the center.</p><ul><li><ShieldCheck size={18} /><span><strong>Isolated by design</strong>Experiments stay separate from your host workspace.</span></li><li><Fingerprint size={18} /><span><strong>Your approval matters</strong>Explicit checkpoints for sensitive repository actions.</span></li><li><FileText size={18} /><span><strong>Evidence, not guesswork</strong>Follow stage activity, review outputs, and inspect the handoff.</span></li></ul></MotionReveal>
      </section>

      <MotionReveal as="section" className={styles.finalCta} staggered><span className={styles.kicker}>YOUR NEXT BREAKTHROUGH STARTS HERE.</span><h2>Bring your curiosity.<br /><span>Let&apos;s build the rest.</span></h2><p>One question is all it takes to get started.</p><Link href={chatHref} className={`button primary ${styles.largeButton}`}>Try AgenSmith <ArrowUpRight size={17} /></Link><Link href="/app" className={styles.quietLink}>Or step into the full workspace <ArrowRight size={14} /></Link></MotionReveal>

      <section className={styles.section} id="sdlc" aria-labelledby="sdlc-coming-soon-title">
        <div className={styles.workflowPreview}>
          <div className={styles.workflowPreviewContent} aria-hidden="true" inert>
            <MotionReveal className={styles.sectionHeading} staggered><span className={styles.kicker}>SDLC / A CLEAR PATH, NOT A BLACK BOX.</span><h2>From “what if”<br /><span>to what comes next.</span></h2><p>A preview of our upcoming structured, human-governed engineering workflow. From requirements to a verified handoff.</p></MotionReveal>
            <div className={styles.pipelineHeading}><span className={styles.kicker}>THE FULL ENGINEERING WORKFLOW</span><span>Seven stages. A visible path forward.</span></div>
            <ol className={styles.pipeline}>{PIPELINE.map((stage, index) => {
              const Icon = stageIcons[index];
              return <MotionReveal as="li" key={stage.key} delay={index * 0.04} distance={12}><span className={styles.stageNumber}>0{index + 1}</span><Icon size={22} /><h3>{stage.label}</h3><p>{stage.description}</p>{index < PIPELINE.length - 1 && <ArrowRight className={styles.stageArrow} size={14} />}</MotionReveal>;
            })}</ol>
            <p className={styles.workflowNote}><Fingerprint size={14} /> Explicit approval gates. Visible evidence. Your judgment at the center.</p>
          </div>
          <div className={styles.workflowComingSoon}>
            <div className={styles.comingSoonPanel}>
              <span className={styles.comingSoonBadge}><Sparkles size={12} aria-hidden="true" /> Coming soon</span>
              <span className={styles.comingSoonIcon}><Workflow size={25} aria-hidden="true" /></span>
              <h2 id="sdlc-coming-soon-title">Your full SDLC.<br /><span>One clear workflow.</span></h2>
              <p>From planning to verified handoff, the complete engineering pipeline is on its way.</p>
              <Link href={chatHref} className={styles.quietLink}>Explore Ask in the meantime <ArrowUpRight size={14} /></Link>
            </div>
          </div>
        </div>
      </section>
    </main>
    <MotionReveal as="footer" className={styles.footer} distance={10} staggered><Link href="/" className="brand" aria-label="AgenSmith home"><BrandLogo /></Link><p>Thoughtful engineering. Extraordinary possibilities.</p><p>AgenSmith is powered by AI and can make mistakes. Please review important information.</p></MotionReveal>
  </div>;
}

export default function Home() {
  return <Suspense fallback={<div className="app-loading" role="status"><BrandMark className="brand-mark" /><p>Opening AgenSmith<span className="loading-dots">...</span></p></div>}><LandingPage /></Suspense>;
}
