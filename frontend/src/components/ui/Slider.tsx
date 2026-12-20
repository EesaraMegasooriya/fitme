'use client';

import { useId } from 'react';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  hint?: string;
}

export function Slider({ label, value, min, max, step = 1, onChange, format, hint }: SliderProps) {
  const id = useId();
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-xs font-medium text-ink-soft">{label}</label>
        <span className="text-xs tabular-nums text-muted">{format ? format(value) : value}</span>
      </div>
      <input
        id={id}
        type="range"
        className="fm-range w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ background: `linear-gradient(to right, var(--ink) ${pct}%, var(--line-strong) ${pct}%)` }}
      />
      {hint && <p className="text-[11px] text-faint">{hint}</p>}
    </div>
  );
}
