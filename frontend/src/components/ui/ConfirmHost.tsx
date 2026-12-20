'use client';

import { AlertTriangle } from 'lucide-react';
import { useUI } from '@/stores/ui';
import { Button } from './Button';
import { Modal } from './Modal';

/** Renders the promise-based confirm dialog opened via `confirmDialog()`. */
export function ConfirmHost() {
  const confirm = useUI((s) => s.confirm);
  const close = useUI((s) => s.closeConfirm);
  return (
    <Modal
      open={!!confirm}
      onClose={() => close(false)}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)}>{confirm?.cancelLabel ?? 'Cancel'}</Button>
          <Button variant={confirm?.tone === 'danger' ? 'danger' : 'primary'} onClick={() => close(true)} data-autofocus>
            {confirm?.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      <div className="flex gap-4 pt-3">
        {confirm?.tone === 'danger' && (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger">
            <AlertTriangle className="h-5 w-5" />
          </div>
        )}
        <div>
          <h2 className="font-display text-2xl leading-tight">{confirm?.title}</h2>
          {confirm?.description && <p className="mt-2 text-sm leading-relaxed text-muted">{confirm.description}</p>}
        </div>
      </div>
    </Modal>
  );
}
