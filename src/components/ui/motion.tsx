"use client";

import { createElement, useEffect, type HTMLAttributes, type ReactNode } from "react";
import Link from "next/link";
import { m, stagger, useAnimate, useInView, useReducedMotion, type HTMLMotionProps, type Variants } from "motion/react";

export const motionEase = [0.22, 1, 0.36, 1] as const;
export const staggerEntrance: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.07, delayChildren: 0.04 } },
};
export const itemEntrance: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4, ease: motionEase } },
};

type RevealProps = HTMLAttributes<HTMLElement> & {
  as?: "div" | "section" | "article" | "footer" | "header" | "nav" | "ol" | "ul" | "li";
  delay?: number;
  distance?: number;
  staggered?: boolean;
};

export function MotionReveal({ as: Element = "div", children, delay = 0, distance = 18, staggered = false, ...props }: RevealProps) {
  const [scope, animate] = useAnimate<HTMLElement>();
  const inView = useInView(scope, { once: true, amount: 0.12 });
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!inView || reduceMotion || !scope.current) return;
    // Start after hydration: server-rendered content remains visible without JavaScript.
    const entrance = animate(scope.current, { opacity: [0, 1], y: [distance, 0] }, { duration: 0.55, delay, ease: motionEase });
    // Stagger opacity only; child hover transforms remain independent of the reveal.
    const childrenEntrance = staggered && scope.current.children.length ? animate(Array.from(scope.current.children), { opacity: [0, 1] }, { duration: 0.4, delay: stagger(0.07, { startDelay: delay + 0.04 }), ease: motionEase }) : null;
    return () => { entrance.stop(); childrenEntrance?.stop(); };
  }, [animate, delay, distance, inView, reduceMotion, scope, staggered]);

  // Let React attach the scope ref; createElement supports every allowed HTML tag.
  return createElement(Element, { ...props, ref: scope, "data-motion-reveal": "" }, children);
}

const AnimatedLink = m.create(Link);

export function MotionLink({ href, children, className, "aria-label": ariaLabel }: { href: string; children: ReactNode; className?: string; "aria-label"?: string }) {
  const reduceMotion = useReducedMotion();
  return <AnimatedLink href={href} className={className} aria-label={ariaLabel} data-motion-control="" whileHover={reduceMotion ? undefined : { y: -2 }} whileTap={reduceMotion ? undefined : { scale: 0.97 }} transition={{ duration: 0.2, ease: motionEase }}>{children}</AnimatedLink>;
}

export function MotionCard({ children, ...props }: HTMLMotionProps<"article">) {
  const reduceMotion = useReducedMotion();
  return <m.article {...props} data-motion-control="" whileHover={reduceMotion ? undefined : { y: -5 }} whileTap={reduceMotion ? undefined : { scale: 0.99 }} transition={{ duration: 0.25, ease: motionEase }}>{children}</m.article>;
}