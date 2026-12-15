import { router } from 'expo-router';
import { type ReactNode, useRef, useState } from 'react';

import { Button } from '@/components/button';
import { Dialog } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { FinanceScreen, StatusMessage } from './ui';

export function FinanceEditor({ title, children, save, remove, deleteLabel }: {
  title: string;
  children: ReactNode;
  save: () => Promise<void>;
  remove?: () => Promise<void>;
  deleteLabel: string;
}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');

  async function submit(action: () => Promise<void>, failure: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
      if (router.canGoBack()) router.back();
      else router.replace('/finance');
    } catch (cause) {
      setError(cause instanceof InputError ? cause.message : failure);
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <FinanceScreen title={title} footer={<Button label={busy ? 'Working…' : 'Save'} disabled={busy}
      onPress={() => submit(save, 'Could not save your changes. Please try again.')} />}>
      {children}
      {!!error && <StatusMessage text={error} error />}
      {remove && <Button label={deleteLabel} variant="outline" disabled={busy} onPress={() => setConfirm(true)} />}
      {confirm && remove && <Dialog title={deleteLabel + '?'} close={() => setConfirm(false)} cancel="Cancel">
        <ThemedText>This will permanently remove the saved item.</ThemedText>
        <Button label="Confirm delete" disabled={busy} onPress={() => {
          setConfirm(false);
          void submit(remove, 'Could not delete the item. Please try again.');
        }} />
      </Dialog>}
    </FinanceScreen>
  );
}

export class InputError extends Error {}
