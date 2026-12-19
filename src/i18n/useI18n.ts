import { useCallback } from 'react';
import { useApp } from '@/context/AppState';
import { errorText, translate, type MsgKey } from './messages';

export function useI18n() {
  const { lang } = useApp();
  const t = useCallback((key: MsgKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
  const err = useCallback((code: string) => errorText(lang, code), [lang]);
  return { lang, t, err };
}
