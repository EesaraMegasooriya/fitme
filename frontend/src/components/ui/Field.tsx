'use client';

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

const control =
  'w-full rounded-[var(--radius-control)] border border-line bg-card px-3.5 text-sm text-ink placeholder:text-faint transition-colors ' +
  'hover:border-line-strong focus:border-ink/50 focus:outline-none focus:ring-4 focus:ring-ink/5 disabled:opacity-50';

interface FieldProps {
  label?: string;
  hint?: string;
  error?: string;
  children: (id: string, describedBy?: string) => ReactNode;
  className?: string;
  required?: boolean;
}

/** Label + control + hint/error wrapper with correct aria wiring. */
export function Field({ label, hint, error, children, className, required }: FieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={id} className="text-xs font-medium text-ink-soft">
          {label} {required && <span className="text-accent">*</span>}
        </label>
      )}
      {children(id, describedBy)}
      {error ? (
        <p id={`${id}-err`} role="alert" className="text-xs text-danger">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; leading?: ReactNode }>(
  function Input({ className, invalid, leading, ...rest }, ref) {
    if (leading)
      return (
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">{leading}</span>
          <input ref={ref} className={cn(control, 'h-10 pl-9', invalid && 'border-danger', className)} aria-invalid={invalid || undefined} {...rest} />
        </div>
      );
    return <input ref={ref} className={cn(control, 'h-10', invalid && 'border-danger', className)} aria-invalid={invalid || undefined} {...rest} />;
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  function Textarea({ className, invalid, ...rest }, ref) {
    return <textarea ref={ref} className={cn(control, 'min-h-[88px] resize-y py-2.5', invalid && 'border-danger', className)} {...rest} />;
  },
);

export interface Option<V extends string = string> { value: V; label: string }

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { options: Option[]; placeholder?: string; invalid?: boolean }>(
  function Select({ className, options, placeholder, invalid, ...rest }, ref) {
    return (
      <div className="relative">
        <select ref={ref} className={cn(control, 'h-10 cursor-pointer appearance-none pr-9', invalid && 'border-danger', className)} {...rest}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
      </div>
    );
  },
);
