"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { m, useAnimate, useReducedMotion } from "motion/react";
import { motionEase } from "@/components/ui/motion";

export function Modal({ title, description, children, onClose, wide = false, dismissible = true }: {
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  dismissible?: boolean;
}) {
  const [dialog, animate] = useAnimate<HTMLDialogElement>();
  const reduceMotion = useReducedMotion();
  const closing = useRef(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [dialog]);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const entrance = reduceMotion ? animate(element, { opacity: 1, y: 0, scale: 1 }, { duration: 0 }) : animate(element, { opacity: [0, 1], y: [14, 0], scale: [0.98, 1] }, { duration: 0.25, ease: motionEase });
    return () => entrance.stop();
  }, [animate, dialog, reduceMotion]);

  async function closeDialog() {
    if (!dismissible || closing.current) return;
    closing.current = true;
    // Keep the native focus trap and backdrop active until the exit finishes.
    if (!reduceMotion && dialog.current) await animate(dialog.current, { opacity: 0, y: 8, scale: 0.99 }, { duration: 0.16, ease: motionEase });
    onClose();
  }

  return (
    <dialog ref={dialog} className={`modal ${wide ? "modal-wide" : ""}`} aria-labelledby="modal-title" onCancel={(event) => { event.preventDefault(); void closeDialog(); }} onClick={(event) => { if (event.target === event.currentTarget) void closeDialog(); }}>
      <div className="modal-header">
        <div><h2 id="modal-title">{title}</h2>{description && <p>{description}</p>}</div>
        <m.button className="icon-button" data-motion-control="" whileHover={reduceMotion ? undefined : { rotate: 90 }} whileTap={reduceMotion ? undefined : { scale: 0.9 }} onClick={() => void closeDialog()} aria-label="Close dialog" disabled={!dismissible}><X size={18} /></m.button>
      </div>
      {children}
    </dialog>
  );
}