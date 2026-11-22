import type { ReactNode } from "react";
import { MotionReveal } from "@/components/ui/motion";

export function ChatFrame({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <MotionReveal className={`chat-window ${className}`} distance={12}>
    {children}
  </MotionReveal>;
}