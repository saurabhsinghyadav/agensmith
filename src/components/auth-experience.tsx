"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, CheckCheck, Eye, EyeOff, Fingerprint, FlaskConical, LoaderCircle, LockKeyhole, Mail, Orbit, ShieldCheck, Sparkles, Terminal, UserRound } from "lucide-react";
import { BrandLogo } from "@/components/ui/brand";
// import { Github } from "@/components/ui/github-icon";
import { MotionReveal } from "@/components/ui/motion";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import styles from "@/components/auth-experience.module.css";

export type AuthMode = "login" | "signup" | "forgot" | "reset";

type AuthExperienceProps = {
  mode: AuthMode;
  next: string;
  configured: boolean;
  localAvailable: boolean;
  initialError: string;
  passwordUpdated: boolean;
  recoveryReady: boolean;
};

const copy = {
  login: { label: "WELCOME BACK / 01", title: "Back to possibility.", description: "Your ideas have a place here. Pick up where you left off.", action: "Sign in", scene: "Your next breakthrough", accent: "is waiting for you." },
  signup: { label: "A NEW BEGINNING / 01", title: "Build what’s next.", description: "Create your account. Make room for extraordinary ideas.", action: "Create your account", scene: "A little curiosity.", accent: "Infinite possibility." },
  forgot: { label: "RECOVER ACCESS / 02", title: "Let’s reconnect.", description: "Enter your account email and we’ll send a password reset link.", action: "Send reset link", scene: "A fresh start.", accent: "Same ambition." },
  reset: { label: "SECURE YOUR ACCOUNT / 03", title: "A fresh set of keys.", description: "Choose a new password to secure your next chapter.", action: "Save new password", scene: "Your ideas,", accent: "back in your hands." },
};

function getAuthError(code: string | undefined, mode: AuthMode) {
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit") return "Too many attempts. Please wait a moment before trying again.";
  if (code === "email_not_confirmed") return "Please confirm your email before logging in. Check your inbox and spam folder for the confirmation link.";
  if (code === "weak_password") return "Choose a stronger password with at least 8 characters, mixing letters, numbers, and symbols.";
  if (code === "user_already_exists" || code === "email_exists") return "Unable to create an account with these details. Try logging in or resetting your password.";
  if (code === "same_password") return "Choose a password different from your current one.";
  if (mode === "login") return "We couldn’t log you in. Check your email and password, then try again.";
  if (mode === "reset") return "Unable to update your password. Your reset link may have expired; please request a new one.";
  return "We couldn’t complete that request. Please try again in a moment.";
}

export function AuthExperience({ mode, next, configured, localAvailable, initialError, passwordUpdated, recoveryReady }: AuthExperienceProps) {
  const router = useRouter();
  const content = copy[mode];
  const signup = mode === "signup";
  const hasPassword = mode !== "forgot";
  const hasEmail = mode !== "reset";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const [sent, setSent] = useState(false);
  const submissionLock = useRef(false);
  const unavailable = !configured || (mode === "reset" && !recoveryReady);
  const passwordChecks = [password.length >= 8, password.length >= 12, /[a-zA-Z]/.test(password) && /[^a-zA-Z]/.test(password)];
  const passwordScore = passwordChecks.filter(Boolean).length;
  const route = (path: string) => `${path}?${new URLSearchParams({ next })}`;

  function callbackUrl(destination: string) {
    const url = new URL("/auth/callback", window.location.origin);
    url.searchParams.set("next", destination);
    return url.toString();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionLock.current || unavailable) return;
    setError("");
    if (signup && !name.trim()) return setError("Please enter your name.");
    if ((signup || mode === "reset") && password.length < 8) return setError("Your password must contain at least 8 characters.");
    if ((signup || mode === "reset") && password !== confirmation) return setError("Your passwords don’t match yet. Please check them and try again.");
    submissionLock.current = true;
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) { setError(getAuthError(error.code, mode)); return; }
        // Refresh server components so the workspace verifies the newly written session cookies.
        router.replace(next);
        router.refresh();
        return;
      }
      if (signup) {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: callbackUrl(next), data: { full_name: name.trim() } } });
        if (error) { setError(getAuthError(error.code, mode)); return; }
        if (data.session) { router.replace(next); router.refresh(); return; }
        setSent(true);
      } else if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: callbackUrl("/reset-password") });
        if (error) { setError(getAuthError(error.code, mode)); return; }
        setSent(true);
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) { setError(getAuthError(error.code, mode)); return; }
        // Clear this browser's recovery session before asking for a normal password login.
        const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
        if (signOutError) { setError("Your password was updated, but we couldn’t close this session. Please sign out from your workspace."); return; }
        router.replace("/login?password_updated=1");
        router.refresh();
        return;
      }
      setPassword("");
      setConfirmation("");
    } catch {
      setError("Unable to connect securely. Check your connection and try again.");
    } finally {
      setBusy(false);
      submissionLock.current = false;
    }
  }

  /* GitHub sign-in is temporarily disabled on login and signup.
  async function githubSignIn() {
    if (submissionLock.current || !configured) return;
    submissionLock.current = true;
    setBusy(true);
    setError("");
    try {
      const { error } = await createSupabaseBrowserClient().auth.signInWithOAuth({ provider: "github", options: { redirectTo: callbackUrl(next) } });
      if (error) throw error;
    } catch {
      setError("GitHub sign-in is unavailable. Use email and password, or enable the GitHub provider in Supabase.");
      setBusy(false);
      submissionLock.current = false;
    }
  }
  */

  return <main className={`${styles.page} ${signup ? styles.signup : ""}`}>
    <a className={styles.skipLink} href="#auth-form">Skip to account form</a>
    <header className={styles.header}>
      <Link href="/" className="brand" aria-label="AgenSmith home"><BrandLogo /></Link>
      <Link href="/" className={styles.back}><ArrowLeft size={14} /> Back to home</Link>
    </header>
    <section className={styles.scene} aria-label="Your engineering companion">
      <div className={styles.grid} aria-hidden="true" />
      <div className={styles.halo} aria-hidden="true" />
      <MotionReveal className={styles.sceneContent} distance={22}>
        {mode !== "login" && !signup && <span className={styles.eyebrow}><span className={styles.statusDot} /> INTELLIGENCE MEETS INTENTION</span>}
        <h1>{content.scene}<br /><span>{content.accent}</span></h1>
        <p>A thinking partner. A building advantage.<br />One space for everything you’re becoming.</p>
        <div className={styles.universe} aria-hidden="true">
          <div className={`${styles.orbit} ${styles.orbitOuter}`}><span /></div>
          <div className={`${styles.orbit} ${styles.orbitMiddle}`}><span /></div>
          <div className={`${styles.orbit} ${styles.orbitInner}`}><span /></div>
          <div className={styles.core}><Fingerprint size={58} strokeWidth={1} /></div>
          <div className={`${styles.floatingCard} ${styles.cardTop}`}><Terminal size={16} /><span>From idea to clarity<small>YOUR ENGINEERING COMPANION</small></span><span className={styles.cardDot} /></div>
          <div className={`${styles.floatingCard} ${styles.cardBottom}`}><Sparkles size={16} /><span>Extraordinary starts here<small>HUMAN AMBITION. AI MOMENTUM.</small></span></div>
          {mode !== "login" && !signup && <span className={styles.coordinate}>AXIS / 00.01 — ∞</span>}
        </div>
        <div className={styles.sceneFooter}><ShieldCheck size={16} /><span>Your identity. Your workspace. Your control.</span></div>
      </MotionReveal>
    </section>
    <section className={styles.formSide} aria-labelledby="auth-title">
      <MotionReveal className={styles.formPanel} distance={16}>
        {mode !== "login" && !signup && <div className={styles.panelTop}><span className={styles.eyebrow}>{sent ? "CHECK YOUR INBOX / 02" : content.label}</span><Orbit size={18} /></div>}
        {sent ? <div className={styles.sent} role="status" aria-live="polite">
          <span className={styles.sentIcon}><Mail size={30} strokeWidth={1.4} /></span>
          <h2 id="auth-title">{signup ? "One last little step." : "A link to a fresh start."}</h2>
          <p>{signup ? "If this address is eligible, you’ll receive a confirmation link at" : "If there’s an account with this email, a reset link is on its way to"} <strong>{email.trim()}</strong>.</p>
          <div className={styles.emailSteps}><span><CheckCheck size={16} /> Check your inbox (and spam folder).</span><span><ArrowUpRight size={16} /> Open the link to {signup ? "confirm your account" : "choose a new password"}.</span></div>
          <Link href={route("/login")} className={styles.submit}>Back to log in <ArrowRight size={16} /></Link>
          <button type="button" className={styles.textButton} onClick={() => { setSent(false); setError(""); }}>Used the wrong email? Try again</button>
        </div> : <>
          <div className={styles.intro}><span className={styles.formEmblem}><LockKeyhole size={22} strokeWidth={1.5} /></span><h2 id="auth-title">{content.title}</h2><p>{content.description}</p></div>
          {!configured && <p className={styles.notice} role="status">Sign-in and account creation are temporarily unavailable. Please try again later.</p>}
          {passwordUpdated && mode === "login" && <p className={styles.success} role="status"><ShieldCheck size={16} /> Password updated. Log in with your new password.</p>}
          <form id="auth-form" onSubmit={submit} className={styles.form} aria-describedby={error ? "auth-error" : undefined}>
            <fieldset disabled={busy || unavailable}>
              {signup && <label htmlFor="auth-name">Your name<div className={styles.inputWrap}><UserRound size={16} /><input id="auth-name" name="name" autoComplete="name" placeholder="Alex Morgan" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></div></label>}
              {hasEmail && <label htmlFor="auth-email">Email address<div className={styles.inputWrap}><Mail size={16} /><input id="auth-email" name="email" type="email" autoComplete="email" placeholder="you@company.com" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></div></label>}
              {hasPassword && <label htmlFor="auth-password"><span className={styles.labelRow}>{mode === "reset" ? "New password" : "Password"}{mode === "login" && <Link href={route("/forgot-password")}>Forgot password?</Link>}</span><div className={styles.inputWrap}><LockKeyhole size={16} /><input id="auth-password" name="password" type={showPassword ? "text" : "password"} autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder={mode === "login" ? "Your password" : "At least 8 characters"} required minLength={mode === "login" ? 1 : 8} maxLength={128} aria-describedby={mode !== "login" ? "password-guidance" : undefined} value={password} onChange={(event) => setPassword(event.target.value)} /><button className={styles.reveal} type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>}
              {(signup || mode === "reset") && <>
                <div className={styles.passwordGuidance} id="password-guidance"><div className={styles.strength} aria-hidden="true">{[1, 2, 3].map((segment) => <span key={segment} data-active={passwordScore >= segment} />)}</div><span>{password ? ["Use 8 or more characters", "Good start — longer is stronger", "Looking good", "Strong password"][passwordScore] : "8+ characters. Longer and unique is better."}</span></div>
                <label htmlFor="auth-confirmation">Confirm password<div className={styles.inputWrap}><LockKeyhole size={16} /><input id="auth-confirmation" name="confirmPassword" type={showPassword ? "text" : "password"} autoComplete="new-password" placeholder="One more time" required minLength={8} maxLength={128} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />{confirmation && confirmation === password && <Check size={16} className={styles.match} aria-label="Passwords match" />}</div></label>
              </>}
            </fieldset>
            {error && <p id="auth-error" className={styles.error} role="alert">{error}</p>}
            <button type="submit" className={styles.submit} disabled={busy || unavailable}>{busy ? <><LoaderCircle size={17} className="spin" /> Connecting securely…</> : <>{content.action}<ArrowRight size={17} /></>}</button>
          </form>
          {/* {(mode === "login" || signup) && <><div className={styles.divider}><span />or continue with<span /></div><button type="button" className={styles.github} onClick={() => void githubSignIn()} disabled={busy || !configured}><Github size={18} /> GitHub <ArrowUpRight size={14} /></button></>} */}
          <p className={styles.switchAccount}>{mode === "login" ? <>New to AgenSmith? <Link href={route("/signup")}>Create an account <ArrowUpRight size={12} /></Link></> : signup ? <>Already have an account? <Link href={route("/login")}>Log in <ArrowUpRight size={12} /></Link></> : <Link href={route(mode === "reset" ? "/forgot-password" : "/login")}><ArrowLeft size={12} /> {mode === "reset" ? "Request a new reset link" : "Back to log in"}</Link>}</p>
        </>}
        {localAvailable && <Link href="/app" className={styles.local}><FlaskConical size={14} /> Continue with local development identity <ArrowRight size={13} /></Link>}
        <div className={styles.security}><ShieldCheck size={13} /><span>SECURE AUTHENTICATION · POWERED BY SUPABASE</span></div>
      </MotionReveal>
      <footer className={styles.formFooter}><span>ENGINEERED FOR WHAT’S NEXT.</span><Link href="/try">Just exploring? Try Ask <ArrowUpRight size={12} /></Link></footer>
    </section>
  </main>;
}