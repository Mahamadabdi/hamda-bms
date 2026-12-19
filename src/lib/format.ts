export function formatWhen(iso: string, lang: string): string {
  const locale = lang === 'am' ? 'am-ET' : lang === 'so' ? 'so' : 'en-GB';
  const date = new Date(iso);
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }
}

export function swatch(name: string): string {
  const tones = [
    'bg-emerald-100 text-emerald-900',
    'bg-amber-100 text-amber-900',
    'bg-sky-100 text-sky-900',
    'bg-rose-100 text-rose-900',
    'bg-lime-100 text-lime-900',
  ];
  let n = 0;
  for (let i = 0; i < name.length; i += 1) n = (n + name.charCodeAt(i)) % tones.length;
  return tones[n];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part.slice(0, 1)).join('').toUpperCase();
}
