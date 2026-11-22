"use client";

import { useId, useRef, useState, type MouseEvent } from "react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { m, useAnimate, useReducedMotion } from "motion/react";
import { AnimatedDropdown } from "@/components/ui/animated-dropdown";
import { MotionLink as Link, MotionReveal } from "@/components/ui/motion";
import { ChevronDown, LogOut, Settings2 } from "lucide-react";
import { BrandLogo } from "@/components/ui/brand";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { AppUser } from "@/lib/auth/user";
import styles from "@/components/public-pages.module.css";

export function PublicHeader({ trial = false, user = null }: { trial?: boolean; user?: AppUser | null }) {
  const router = useRouter();
  const [, animate] = useAnimate();
  const scrollAnimation = useRef<ReturnType<typeof animate> | null>(null);
  const reduceMotion = useReducedMotion();
  const [profileAnchor, setProfileAnchor] = useState<HTMLElement | null>(null);
  const profileDropdownId = useId();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setError("");
    try {
      if (user?.provider === "local") {
        const response = await fetch("/api/auth/local", { method: "DELETE" });
        if (!response.ok) throw new Error("Local sign-out failed.");
      } else {
        const { error } = await createSupabaseBrowserClient().auth.signOut();
        if (error) throw error;
      }
      setProfileAnchor(null);
      // Re-resolve the header and every landing-page destination after cookies change.
      router.refresh();
    } catch {
      setError("Unable to sign out. Try again.");
    } finally {
      setSigningOut(false);
    }
  }

  function scrollToSection(event: MouseEvent<HTMLAnchorElement>) {
    // Preserve opening links in a new tab with modifier keys.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const hash = event.currentTarget.hash;
    const section = document.getElementById(hash.slice(1));
    if (!section) return;

    event.preventDefault();
    scrollAnimation.current?.stop();

    const scrollMargin = parseFloat(window.getComputedStyle(section).scrollMarginTop) || 0;
    const maximumScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const destination = Math.max(0, Math.min(window.scrollY + section.getBoundingClientRect().top - scrollMargin, maximumScroll));

    // Update the section URL without triggering the browser's native anchor jump.
    if (window.location.hash !== hash) window.history.pushState(null, "", hash);

    if (reduceMotion) {
      window.scrollTo({ top: destination, behavior: "instant" });
      return;
    }

    // Animate the page directly so the full journey is visible and consistently timed.
    scrollAnimation.current = animate(window.scrollY, destination, {
      duration: 0.6,
      ease: [0.65, 0, 0.35, 1],
      onUpdate: (top) => window.scrollTo({ top, behavior: "instant" }),
    });
  }

  return <MotionReveal as="header" className={styles.header} distance={0}>
    <div className={styles.headerInner}>
      <Link href="/" className="brand" aria-label="AgenSmith home"><BrandLogo /></Link>
      {!trial && <nav className={styles.navigation} aria-label="Product navigation"><a href="#features" onClick={scrollToSection}>Why AgenSmith</a><a href="#workflow" onClick={scrollToSection}>How it works</a><a href="#control" onClick={scrollToSection}>Built for trust</a><a href="#sdlc" className={styles.comingSoonNav} onClick={scrollToSection} aria-label="SDLC — coming soon"><span aria-hidden="true" />Coming soon</a></nav>}
      <div className={styles.headerActions}>
        {user ? <>
          <m.button type="button" className={styles.headerProfile} aria-label="Profile options" aria-expanded={Boolean(profileAnchor)} aria-controls={profileDropdownId} data-motion-control="" whileTap={reduceMotion ? undefined : { scale: 0.99 }} onClick={(event) => {
            const target = event.currentTarget;
            setProfileAnchor((current) => current ? null : target);
          }} onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setProfileAnchor(event.currentTarget); }
          }}>
            <span className="profile-avatar" aria-hidden="true">{user.fullName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "AS"}</span>
            <m.span className="profile-chevron" animate={{ rotate: profileAnchor ? 180 : 0 }}><ChevronDown size={15} /></m.span>
          </m.button>
          <AnimatedDropdown anchor={profileAnchor} id={profileDropdownId} label="Profile options" className="profile-dropdown" side="bottom" width={260} onClose={() => setProfileAnchor(null)}>
            <div className="profile-details">
              <strong title={user.fullName}>{user.fullName}</strong>
              <small className="profile-email">{user.email}</small>
              <small>{user.provider === "local" ? "Local developer account" : user.emailVerified ? "Verified Supabase account" : "Supabase account - email not verified"}</small>
            </div>
            <NextLink href="/app?view=settings" className="profile-logout" data-dropdown-item="" onClick={() => setProfileAnchor(null)}><Settings2 size={15} />Settings</NextLink>
            <m.button type="button" className="profile-logout" data-dropdown-item="" data-motion-control="" whileTap={reduceMotion ? undefined : { scale: 0.98 }} disabled={signingOut} onClick={() => void signOut()}><LogOut size={15} />{signingOut ? "Signing out..." : "Logout"}</m.button>
            {error && <p className={styles.profileError} role="alert">{error}</p>}
          </AnimatedDropdown>
        </> : <>
          <Link href="/login" className={styles.login}>Log in</Link>
          <Link href="/signup" className="button secondary">Sign up</Link>
        </>}
      </div>
    </div>
  </MotionReveal>;
}