import { formatEtb } from '@shared/money';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export function Money({ value, className }: { value: number; className?: string }) {
  return <span className={cn('num', value < 0 && 'text-red-700', className)}>ETB {formatEtb(value)}</span>;
}

const buttonStyles = {
  primary: 'bg-leaf text-white hover:bg-emerald-800',
  gold: 'bg-gold text-ink hover:bg-amber-500',
  ghost: 'border border-line bg-white text-ink hover:bg-sand',
  danger: 'bg-red-700 text-white hover:bg-red-800',
  soft: 'bg-mint text-pine hover:bg-emerald-100',
};

export function Button({
  variant = 'primary',
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonStyles }) {
  return (
    <button
      type={type}
      className={cn('inline-flex h-12 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-50', buttonStyles[variant], className)}
      {...props}
    />
  );
}

export function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-pine">{label}</span>
      <input className="h-12 w-full rounded-xl border border-line bg-white px-3 outline-none focus:border-leaf" {...props} />
    </label>
  );
}

export function Select({ label, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-pine">{label}</span>
      <select className="h-12 w-full rounded-xl border border-line bg-white px-3 outline-none focus:border-leaf" {...props}>
        {children}
      </select>
    </label>
  );
}

export function Modal({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button className="absolute inset-0 bg-ink/40" onClick={onClose} aria-label="Close" />
      <div className={cn('relative max-h-[92vh] w-full overflow-auto rounded-t-3xl bg-paper p-4 shadow-card sm:rounded-3xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button className="grid h-10 w-10 place-items-center rounded-full bg-white" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 shadow-card">
      <div className="text-xs font-medium uppercase tracking-wide text-stone-500">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
      {hint ? <div className="mt-1 text-xs text-stone-500">{hint}</div> : null}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-stone-500">{text}</div>;
}
