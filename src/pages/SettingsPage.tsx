import { isAppError } from '@shared/errors';
import { can } from '@shared/permissions';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Button, Field } from '@/components/Ui';
import { useApp } from '@/context/AppState';
import { db } from '@/db/dexieDb';
import { dumpLocal, resetLocal, retryFailed, saveUser, setBusinessName } from '@/db/repository';
import { useI18n } from '@/i18n/useI18n';
import { formatWhen } from '@/lib/format';
import type { Lang } from '@/i18n/messages';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

export function SettingsPage() {
  const { user, lang, setLang, online, pending, failed, lastSyncAt, lastSyncError, storeKind, sync, toast, refreshUser } = useApp();
  const { t, err } = useI18n();
  const business = useLiveQuery(() => db.settings.get('business_name'), []);
  const [name, setName] = useState('Hamda BMS');
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [install, setInstall] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (business?.value) setName(business.value);
  }, [business?.value]);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstall(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-2xl font-semibold">{t('settings.title')}</h1>
      <section className="rounded-3xl border border-line bg-white p-4">
        <h2 className="mb-2 font-semibold">{t('common.language')}</h2>
        <div className="flex gap-2">
          {(['en', 'so', 'am'] as Lang[]).map((code) => (
            <button key={code} className={`h-10 rounded-full px-3 text-sm ${lang === code ? 'bg-pine text-white' : 'bg-sand'}`} onClick={() => setLang(code)}>
              {code === 'en' ? 'English' : code === 'so' ? 'Soomaali' : 'አማርኛ'}
            </button>
          ))}
        </div>
        <p className="mt-3 text-sm text-stone-500">{t('settings.currencyNote')}</p>
      </section>
      <form
        className="rounded-3xl border border-line bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault();
          void setBusinessName(name).then(() => toast(t('common.saved')));
        }}
      >
        <Field label={t('common.business')} value={name} onChange={(event) => setName(event.target.value)} />
        <Button className="mt-3" type="submit">{t('common.save')}</Button>
      </form>
      <form
        className="rounded-3xl border border-line bg-white p-4"
        onSubmit={(event) => event.preventDefault()}
      >
        <h2 className="mb-2 font-semibold">{t('settings.changePin')}</h2>
        <div className="grid gap-3">
          <Field label={t('settings.oldPin')} inputMode="numeric" value={oldPin} onChange={(event) => setOldPin(event.target.value)} />
          <Field label={t('settings.newPin')} inputMode="numeric" value={newPin} onChange={(event) => setNewPin(event.target.value)} />
          <Button
            type="button"
            onClick={() => {
              if (!user) return;
              void (async () => {
                const { sha256 } = await import('@/lib/hash');
                if ((await sha256(oldPin)) !== user.pin_hash) {
                  toast(t('err.PIN'), 'err');
                  return;
                }
                await saveUser({ id: user.id, username: user.username, full_name: user.full_name, role: user.role, pin: newPin, phone: user.phone, active: user.active }, user);
                await refreshUser();
                setOldPin('');
                setNewPin('');
                toast(t('settings.pinChanged'));
              })().catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'));
            }}
          >
            {t('settings.changePin')}
          </Button>
        </div>
      </form>
      <section className="rounded-3xl border border-line bg-white p-4 text-sm">
        <div className="mb-2 font-semibold">{online ? t('common.online') : t('common.offline')}</div>
        <p>{t('common.pending')}: {pending} · {t('common.failed')}: {failed}</p>
        <p className="mt-1">{t('settings.synced')}: {lastSyncAt ? formatWhen(lastSyncAt, lang) : t('settings.never')}</p>
        {lastSyncError ? <p className="mt-1 text-red-700">{err(lastSyncError)}</p> : null}
        <p className="mt-1 text-stone-500">{storeKind === 'postgres' ? t('settings.pgStore') : storeKind === 'file' ? t('settings.fileStore') : t('settings.about')}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => void sync().then(() => toast(t('common.saved'))).catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'))}>{t('settings.syncNow')}</Button>
          <Button variant="ghost" onClick={() => void retryFailed().then(() => sync()).catch((error) => toast(err(isAppError(error) ? error.code : 'generic'), 'err'))}>{t('common.retry')}</Button>
        </div>
      </section>
      <section className="rounded-3xl border border-line bg-white p-4">
        <p className="mb-3 text-sm text-stone-600">{t('settings.installHelp')}</p>
        <div className="flex flex-wrap gap-2">
          {install ? <Button onClick={() => void install.prompt()}>{t('common.install')}</Button> : null}
          <Button
            variant="ghost"
            onClick={() => {
              void dumpLocal().then((dump) => {
                const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `hamda-bms-${new Date().toISOString().slice(0, 10)}.json`;
                link.click();
                toast(t('settings.backupDone'));
              });
            }}
          >
            {t('settings.backup')}
          </Button>
          {user && can(user.role, 'backup') ? (
            <Button
              variant="ghost"
              onClick={() => {
                const token = localStorage.getItem('bms_token');
                if (!token) {
                  toast(t('err.AUTH'), 'err');
                  return;
                }
                void fetch('/api/backup', { headers: { Authorization: `Bearer ${token}` } })
                  .then(async (response) => {
                    if (!response.ok) throw new Error('backup');
                    const blob = await response.blob();
                    const link = document.createElement('a');
                    link.href = URL.createObjectURL(blob);
                    link.download = `hamda-bms-cloud-${new Date().toISOString().slice(0, 10)}.json`;
                    link.click();
                    toast(t('settings.backupDone'));
                  })
                  .catch(() => toast(t('err.NETWORK'), 'err'));
              }}
            >
              {t('settings.cloudBackup')}
            </Button>
          ) : null}
        </div>
        {user && can(user.role, 'staff') ? (
          <button
            className="mt-4 text-sm text-red-700"
            onClick={() => {
              if (window.confirm(t('settings.resetConfirm'))) void resetLocal();
            }}
          >
            {t('settings.reset')}
          </button>
        ) : null}
      </section>
    </div>
  );
}
