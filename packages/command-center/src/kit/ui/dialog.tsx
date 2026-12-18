import { X } from '../glyphs.tsx';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { closeButtonClass } from './sheet.tsx';

export const UiDialog = DialogPrimitive.Root;
export const UiDialogTrigger = DialogPrimitive.Trigger;

export function UiDialogContent({ title, description, closeLabel, children, ...props }: Omit<ComponentProps<typeof DialogPrimitive.Content>, 'title' | 'className'> & { readonly title: ReactNode; readonly description?: ReactNode; readonly closeLabel: string }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay data-slot="dialog-overlay" className="fixed inset-0 z-40 bg-overlay data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in motion-reduce:animate-none" />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        {...(description === undefined && { 'aria-describedby': undefined })}
        className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-var(--s6))] w-[calc(100%-var(--s6))] max-w-dialog -translate-1/2 flex-col overflow-hidden rounded-card bg-surface font-sans text-body text-ink shadow-float outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in motion-reduce:animate-none"
        {...props}
      >
        <div className="flex shrink-0 items-start justify-between gap-s3 pt-s4 pr-s3 pl-s5">
          <div className="flex min-w-0 flex-col gap-s1 pt-s2">
            <DialogPrimitive.Title className="text-heading font-bold">{title}</DialogPrimitive.Title>
            {description !== undefined && <DialogPrimitive.Description className="text-ink-2">{description}</DialogPrimitive.Description>}
          </div>
          <DialogPrimitive.Close aria-label={closeLabel} className={closeButtonClass}>
            <X aria-hidden="true" />
          </DialogPrimitive.Close>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-s4 overflow-y-auto overscroll-contain p-s5">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
