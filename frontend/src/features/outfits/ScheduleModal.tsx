'use client';

import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useInvalidate } from '@/hooks/queries';
import { SCHEDULE_TYPES } from '@/lib/taxonomy';
import { isoDate, titleCase } from '@/lib/utils';
import { toast } from '@/stores/ui';
import { Button, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import type { CalendarEntry, Outfit } from '@/types/api';

/** Schedule a saved outfit on the calendar. */
export function ScheduleModal({ outfit, onClose, defaultDate }: { outfit: Outfit | null; onClose: () => void; defaultDate?: string }) {
  const invalidate = useInvalidate();
  const [date, setDate] = useState(defaultDate ?? isoDate());
  const [type, setType] = useState<string>('casual');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  if ((outfit?.id ?? null) !== lastId) {
    setLastId(outfit?.id ?? null);
    if (outfit) { setDate(defaultDate ?? isoDate()); setType(outfit.occasion === 'work' ? 'work' : outfit.occasion === 'travel' ? 'travel' : outfit.occasion === 'event' || outfit.occasion === 'formal' ? 'event' : 'casual'); setNote(''); }
  }

  const submit = async () => {
    if (!outfit) return;
    setSaving(true);
    try {
      await api.post<{ entry: CalendarEntry }>('/api/calendar', { date, outfitId: outfit.id, type, note });
      invalidate('calendar');
      toast.success('Outfit scheduled', `${outfit.name} · ${new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}`);
      onClose();
    } catch (err) { toast.error('Could not schedule', errorMessage(err)); }
    setSaving(false);
  };

  return (
    <Modal open={!!outfit} onClose={onClose} title="Schedule outfit" description={outfit?.name} size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={saving} onClick={submit}>Schedule</Button></>}>
      <div className="space-y-4 pb-2">
        <Field label="Date">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />}</Field>
        <Field label="Type">{(id) => <Select id={id} value={type} onChange={(e) => setType(e.target.value)} options={SCHEDULE_TYPES.map((t) => ({ value: t, label: titleCase(t) }))} />}</Field>
        <Field label="Note">{(id) => <Textarea id={id} placeholder="Client lunch, weekend trip…" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />}</Field>
      </div>
    </Modal>
  );
}
