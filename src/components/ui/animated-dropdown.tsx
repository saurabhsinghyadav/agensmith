"use client";

import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m, useIsPresent, useReducedMotion } from "motion/react";
import { motionEase } from "@/components/ui/motion";

type DropdownProps = {
  anchor: HTMLElement | null;
  id: string;
  label: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
  role?: "group" | "menu" | "listbox";
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "end";
  width?: number;
  matchAnchorWidth?: boolean;
};

export function AnimatedDropdown(props: DropdownProps) {
  return <AnimatePresence>{props.anchor && <DropdownLayer key={props.id} {...props} anchor={props.anchor} />}</AnimatePresence>;
}

function DropdownLayer({ anchor, id, label, children, onClose, className = "", role = "group", side = "bottom", align = "end", width = 160, matchAnchorWidth = false }: DropdownProps & { anchor: HTMLElement }) {
  const panel = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const parentLayerId = anchor.closest<HTMLElement>("[data-dropdown-layer]")?.id;
  const present = useIsPresent();
  const reduceMotion = useReducedMotion();

  useLayoutEffect(() => {
    const element = panel.current;
    const content = surface.current;
    if (!element || !content) return;

    function position() {
      if (!element || !content) return;
      const bounds = anchor.getBoundingClientRect();
      const margin = 8;
      const gap = 6;
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.innerHeight;
      // Keep browser popover defaults and animation transforms out of viewport coordinates.
      element.style.inset = "auto";
      element.style.margin = "0";
      element.style.width = `${Math.max(0, Math.min(matchAnchorWidth ? bounds.width : width, viewportWidth - margin * 2))}px`;
      content.style.maxHeight = `${Math.max(0, viewportHeight - margin * 2)}px`;
      const panelWidth = element.offsetWidth;
      const height = content.offsetHeight;
      let left: number;
      let top: number;

      if (side === "left" || side === "right") {
        const before = bounds.left - gap - margin;
        const after = viewportWidth - bounds.right - gap - margin;
        const opensLeft = side === "left" ? before >= panelWidth || before > after : after < panelWidth && before > after;
        left = opensLeft ? bounds.left - gap - panelWidth : bounds.right + gap;
        top = align === "end" ? bounds.bottom - height : bounds.top;
        content.style.transformOrigin = `${opensLeft ? "right" : "left"} ${align === "end" ? "bottom" : "top"}`;
      } else {
        const above = bounds.top - gap - margin;
        const below = viewportHeight - bounds.bottom - gap - margin;
        const opensAbove = side === "top" ? above >= height || above > below : below < height && above > below;
        content.style.maxHeight = `${Math.max(0, opensAbove ? above : below)}px`;
        left = align === "end" ? bounds.right - panelWidth : bounds.left;
        top = opensAbove ? bounds.top - gap - content.offsetHeight : bounds.bottom + gap;
        content.style.transformOrigin = `${align === "end" ? "right" : "left"} ${opensAbove ? "bottom" : "top"}`;
      }

      element.style.left = `${Math.max(margin, Math.min(left, viewportWidth - panelWidth - margin))}px`;
      element.style.top = `${Math.max(margin, Math.min(top, viewportHeight - content.offsetHeight - margin))}px`;
    }

    // Only the inner surface animates; the native top-layer shell never transforms.
    element.showPopover?.();
    position();
    const selected = element.querySelector<HTMLElement>('[data-dropdown-item][aria-selected="true"], [data-dropdown-item][aria-pressed="true"]');
    const firstItem = selected ?? element.querySelector<HTMLElement>("[data-dropdown-item]:not(:disabled)");
    firstItem?.focus({ preventScroll: true });
    // Reveal the focused option inside its own scroller, without scrolling the page or parent menus.
    for (let scroller = firstItem?.parentElement; firstItem && scroller && scroller !== element; scroller = scroller.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(scroller).overflowY)) continue;
      const itemBounds = firstItem.getBoundingClientRect();
      const scrollBounds = scroller.getBoundingClientRect();
      if (itemBounds.top < scrollBounds.top) scroller.scrollTop -= scrollBounds.top - itemBounds.top;
      else if (itemBounds.bottom > scrollBounds.bottom) scroller.scrollTop += itemBounds.bottom - scrollBounds.bottom;
    }
    const observer = new ResizeObserver(position);
    observer.observe(anchor);
    observer.observe(content);
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", position, true);
      element.hidePopover?.();
    };
  }, [align, anchor, matchAnchorWidth, side, width]);

  useEffect(() => {
    if (!present) return;
    function dismiss(event: Event) {
      if (!(event.target instanceof Node) || panel.current?.contains(event.target) || anchor.contains(event.target)) return;
      // Portaled submenus still belong to their parent for outside-click and focus dismissal.
      let layer = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-dropdown-layer]") : null;
      while (layer) {
        if (layer === panel.current) return;
        layer = layer.dataset.dropdownParent ? document.getElementById(layer.dataset.dropdownParent) : null;
      }
      onClose();
    }
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss);
    };
  }, [anchor, onClose, present]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      anchor.focus();
      return;
    }
    if (event.key === "Tab") {
      event.stopPropagation();
      anchor.focus();
      onClose();
      return;
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-dropdown-item]:not(:disabled)")).filter((item) => item.closest("[data-dropdown-layer]") === event.currentTarget);
    if (!items.length) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    let nextIndex = currentIndex;
    if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % items.length;
    else if (event.key === "ArrowUp") nextIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = items.length - 1;
    else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.key !== " ") {
      const ordered = [...items.slice(currentIndex + 1), ...items.slice(0, currentIndex + 1)];
      const match = ordered.find((item) => item.textContent?.trim().toLowerCase().startsWith(event.key.toLowerCase()));
      if (match) nextIndex = items.indexOf(match);
    } else return;
    event.preventDefault();
    event.stopPropagation();
    items[nextIndex]?.focus();
  }

  // Sibling layers cannot inherit a parent menu's transform or scrolling; modal options stay in its focus trap.
  const portalRoot = anchor.closest<HTMLDialogElement>("dialog") ?? document.body;
  const offset = { x: side === "left" ? 5 : side === "right" ? -5 : 0, y: side === "top" ? 5 : side === "bottom" ? -5 : 0 };
  return createPortal(<div ref={panel} id={id} popover="manual" role={role} aria-label={label} aria-hidden={!present || undefined} inert={!present} data-dropdown-layer="" data-dropdown-parent={parentLayerId} className="animated-dropdown-layer" onKeyDown={navigate}>
    <m.div ref={surface} className={`animated-dropdown ${className}`}
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, ...offset, scale: 0.97 }}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: offset.x * 0.6, y: offset.y * 0.6, scale: 0.98 }}
      transition={{ duration: reduceMotion ? 0 : 0.16, ease: motionEase }}>
      {children}
    </m.div>
  </div>, portalRoot);
}