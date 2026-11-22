"use client";

import { useId, useState } from "react";
import { m } from "motion/react";
import { Check, ChevronDown } from "lucide-react";
import { AnimatedDropdown } from "@/components/ui/animated-dropdown";

type SelectProps<Value extends string> = {
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
  label: string;
  name?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
};

export function AnimatedSelect<Value extends string>({ value, options, onChange, label, name, className = "", required = false, disabled = false }: SelectProps<Value>) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const dropdownId = useId();
  const selected = options.find((option) => option.value === value);
  return <span className={`animated-select ${className}`}>
    {name && <input type="hidden" name={name} value={value} />}
    <m.button type="button" role="combobox" aria-label={label} aria-expanded={Boolean(anchor)} aria-controls={dropdownId} aria-haspopup="listbox" aria-required={required} disabled={disabled || !options.length} className="animated-select-trigger" data-motion-control="" whileTap={{ scale: 0.98 }} onClick={(event) => { const target = event.currentTarget; setAnchor((current) => current ? null : target); }} onKeyDown={(event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setAnchor(event.currentTarget); }
    }}><span>{selected?.label ?? "Choose an option"}</span><m.span className="select-chevron" animate={{ rotate: anchor ? 180 : 0 }}><ChevronDown size={14} /></m.span></m.button>
    <AnimatedDropdown anchor={anchor} id={dropdownId} label={label} role="listbox" matchAnchorWidth onClose={() => setAnchor(null)}>
      {options.map((option) => <m.button key={option.value} type="button" role="option" aria-selected={value === option.value} data-dropdown-item="" className="animated-select-option" data-motion-control="" whileTap={{ scale: 0.98 }} onClick={() => {
        onChange(option.value);
        setAnchor(null);
        anchor?.focus();
      }}><span>{option.label}</span><span className="select-option-check">{value === option.value && <Check size={14} />}</span></m.button>)}
    </AnimatedDropdown>
  </span>;
}