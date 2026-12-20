'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { CATEGORIES, COLORS, DEFAULT_SLEEVE, FITS, OCCASIONS, PATTERNS, SEASONS, SLEEVE_LABEL, SLEEVES, STYLES, SUBCATEGORIES, SUBCATEGORY_MAP, type GarmentMeasurementKey } from '@/lib/taxonomy';
import { cn, titleCase } from '@/lib/utils';
import { Field, Input, Select, Textarea } from '@/components/ui';
import type { ItemValues } from './itemSchema';

const selectCls = 'h-10 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line bg-card px-3.5 pr-9 text-sm text-ink hover:border-line-strong focus:border-ink/50 focus:outline-none focus:ring-4 focus:ring-ink/5';

export function SubcategorySelect({ id, value, onChange, invalid }: { id?: string; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  return (
    <div className="relative">
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cn(selectCls, invalid && 'border-danger')}>
        <option value="">Choose…</option>
        {CATEGORIES.map((c) => (
          <optgroup key={c} label={titleCase(c)}>
            {SUBCATEGORIES.filter((s) => s.category === c).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </optgroup>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
    </div>
  );
}

export function ColorPicker({ value, onChange, multiple, exclude }: { value: string | string[]; onChange: (v: never) => void; multiple?: boolean; exclude?: string }) {
  const selected = Array.isArray(value) ? value : value ? [value] : [];
  return (
    <div className="flex flex-wrap gap-1.5" role={multiple ? 'group' : 'radiogroup'}>
      {COLORS.filter((c) => c.id !== exclude).map((c) => {
        const on = selected.includes(c.id);
        return (
          <motion.button
            key={c.id} type="button" whileTap={{ scale: 0.9 }} title={c.label} aria-label={c.label} aria-pressed={on}
            onClick={() => (multiple ? onChange((on ? selected.filter((x) => x !== c.id) : [...selected, c.id].slice(0, 5)) as never) : onChange(c.id as never))}
            className={cn('h-7 w-7 rounded-full ring-1 ring-black/10 transition-shadow', on && 'ring-2 ring-ink ring-offset-2 ring-offset-card')}
            style={{ background: c.id === 'multi' ? 'conic-gradient(#d7793f,#e2c35a,#3f6b4e,#3f5f8c,#6b5285,#d7793f)' : c.hex }}
          />
        );
      })}
    </div>
  );
}

export function ChipMulti<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <motion.button key={o} type="button" whileTap={{ scale: 0.95 }} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
            className={cn('h-8 rounded-md border px-3 text-xs capitalize transition-colors', on ? 'border-ink bg-ink text-canvas' : 'border-line bg-card text-ink-soft hover:border-line-strong')}>
            {o}
          </motion.button>
        );
      })}
    </div>
  );
}

/** Garment detail fields, shared by upload and edit. */
export function ItemFormFields({ form, compact }: { form: UseFormReturn<ItemValues>; compact?: boolean }) {
  const { register, control, watch, formState: { errors } } = form;
  const [more, setMore] = useState(!compact);
  const primary = watch('primaryColor');
  const slot = SUBCATEGORY_MAP[watch('subcategory')]?.slot;
  const measureKeys: GarmentMeasurementKey[] = slot === 'top' || slot === 'outerwear' ? ['chest', 'shoulder', 'length', 'sleeve'] : slot === 'bottom' ? ['waist', 'hip', 'inseam', 'length'] : [];
  return (
    <div className="space-y-5">
      <Field label="Name" required error={errors.name?.message}>{(id) => <Input id={id} placeholder="e.g. White Oxford shirt" {...register('name')} />}</Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" required error={errors.subcategory?.message}>
          {(id) => <Controller control={control} name="subcategory" render={({ field }) => <SubcategorySelect id={id} value={field.value} onChange={field.onChange} invalid={!!errors.subcategory} />} />}
        </Field>
        <Field label="Brand">{(id) => <Input id={id} placeholder="Optional" {...register('brand')} />}</Field>
      </div>
      <Field label="Main colour" required error={errors.primaryColor?.message}>
        {() => <Controller control={control} name="primaryColor" render={({ field }) => <ColorPicker value={field.value} onChange={field.onChange} />} />}
      </Field>

      {(slot === 'top' || slot === 'outerwear') && (
        <Field label="Sleeves" hint={DEFAULT_SLEEVE[watch('subcategory')] ? 'Leave on “Usual” unless this one is different.' : 'Set this — shirts come in both lengths, and the try-on model is told exactly what to draw.'}>
          {(id) => (
            <Select id={id} {...register('sleeve')} options={[
              { value: '', label: DEFAULT_SLEEVE[watch('subcategory')] ? `Usual (${SLEEVE_LABEL[DEFAULT_SLEEVE[watch('subcategory')]].toLowerCase()})` : 'Not set' },
              ...SLEEVES.map((v) => ({ value: v, label: SLEEVE_LABEL[v] })),
            ]} />
          )}
        </Field>
      )}

      <button type="button" onClick={() => setMore((m) => !m)} className="flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink">
        <ChevronDown className={cn('h-4 w-4 transition-transform', more && 'rotate-180')} /> {more ? 'Fewer details' : 'More details (optional)'}
      </button>
      <AnimatePresence initial={false}>
        {more && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="space-y-5 overflow-hidden">
            <Field label="Secondary colours">
              {() => <Controller control={control} name="secondaryColors" render={({ field }) => <ColorPicker multiple exclude={primary} value={field.value} onChange={field.onChange} />} />}
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Pattern">{(id) => <Select id={id} options={PATTERNS.map((p) => ({ value: p, label: titleCase(p) }))} {...register('pattern')} />}</Field>
              <Field label="Fit">{(id) => <Select id={id} options={FITS.map((p) => ({ value: p, label: titleCase(p) }))} {...register('fit')} />}</Field>
              <Field label="Size">{(id) => <Input id={id} placeholder="M, 32, 42…" {...register('size')} />}</Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Style">{(id) => <Select id={id} placeholder="—" options={STYLES.map((p) => ({ value: p, label: titleCase(p) }))} {...register('style')} />}</Field>
              <Field label="Material">{(id) => <Input id={id} placeholder="Cotton, wool, leather…" {...register('material')} />}</Field>
            </div>
            {measureKeys.length > 0 && (
              <Field label="Garment measurements (cm, optional)" hint="Measured flat and doubled for chest/waist/hip. Makes fit estimates more precise.">
                {() => (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {measureKeys.map((k) => (
                      <label key={k} className="text-xs text-muted">
                        <span className="mb-1 block capitalize">{k}</span>
                        <Input inputMode="decimal" placeholder="—" invalid={!!errors.measurements?.[k]} {...register(`measurements.${k}` as const)} />
                      </label>
                    ))}
                  </div>
                )}
              </Field>
            )}
            <Field label="Seasons">{() => <Controller control={control} name="seasons" render={({ field }) => <ChipMulti options={SEASONS} value={field.value} onChange={field.onChange} />} />}</Field>
            <Field label="Occasions">{() => <Controller control={control} name="occasions" render={({ field }) => <ChipMulti options={OCCASIONS} value={field.value} onChange={field.onChange} />} />}</Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Purchase date">{(id) => <Input id={id} type="date" {...register('purchaseDate')} />}</Field>
              <Field label="Purchase price" error={errors.purchasePrice?.message}>{(id) => <Input id={id} inputMode="decimal" placeholder="0.00" {...register('purchasePrice')} />}</Field>
            </div>
            <Field label="Notes">{(id) => <Textarea id={id} placeholder="Care instructions, styling ideas…" {...register('notes')} />}</Field>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
