"use client";

import { useId, useState, type ReactNode } from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { motionEase } from "@/components/ui/motion";

export function AnimatedDisclosure({ summary, children, className = "" }: { summary: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const reduceMotion = useReducedMotion();
  return <div className={`animated-disclosure ${className}`}>
    <m.button type="button" className="disclosure-trigger" aria-expanded={open} aria-controls={contentId} data-motion-control="" whileTap={reduceMotion ? undefined : { scale: 0.995 }} onClick={() => setOpen((current) => !current)}>
      {summary}<m.span className="disclosure-chevron" animate={{ rotate: open ? 180 : 0 }}><ChevronDown size={13} /></m.span>
    </m.button>
    <AnimatePresence initial={false}>{open && <m.div id={contentId} className="disclosure-content" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.2, ease: motionEase }} style={{ overflow: "hidden" }}>{children}</m.div>}</AnimatePresence>
  </div>;
}