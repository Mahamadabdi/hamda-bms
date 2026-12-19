import { useEffect, useState } from 'react';
import { Button, Field, Modal } from '@/components/Ui';
import { useI18n } from '@/i18n/useI18n';

export function BarcodeScanner({ open, onClose, onResult }: { open: boolean; onClose: () => void; onResult: (code: string) => void }) {
  const { t } = useI18n();
  const [manual, setManual] = useState('');
  const [cameraError, setCameraError] = useState('');

  useEffect(() => {
    if (!open) return;
    setCameraError('');
    let stopped = false;
    let scanner: { stop: () => Promise<void>; clear: () => void } | null = null;
    (async () => {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
      if (stopped) return;
      const engine = new Html5Qrcode('bms-scanner', {
        verbose: false,
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.QR_CODE,
        ],
      });
      scanner = engine;
      await engine.start(
        { facingMode: 'environment' },
        { fps: 8, qrbox: { width: 240, height: 140 } },
        (text) => {
          if (navigator.vibrate) navigator.vibrate(20);
          onResult(text.trim());
        },
        () => undefined,
      );
    })().catch(() => {
      if (!stopped) setCameraError(t('pos.cameraError'));
    });
    return () => {
      stopped = true;
      void scanner?.stop().catch(() => undefined).then(() => scanner?.clear());
    };
  }, [open, onResult, t]);

  return (
    <Modal open={open} title={t('pos.scan')} onClose={onClose}>
      <p className="mb-3 text-sm text-stone-600">{t('pos.scanning')}</p>
      <div id="bms-scanner" className="overflow-hidden rounded-2xl bg-black" />
      {cameraError ? <p className="mt-3 text-sm text-red-700">{cameraError}</p> : null}
      <form
        className="mt-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (manual.trim()) onResult(manual.trim());
        }}
      >
        <div className="flex-1">
          <Field label={t('pos.manualCode')} value={manual} onChange={(event) => setManual(event.target.value)} autoComplete="off" />
        </div>
        <Button className="mt-6" type="submit">{t('common.add')}</Button>
      </form>
    </Modal>
  );
}
