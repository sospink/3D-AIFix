import { useEffect, useRef, useState } from 'react';
import { randomUuid } from '../../shared/runtime/browserCrypto';
import { usePlatformStatus } from '../platform/PlatformStatusProvider';
import { apiMessage } from '../production/api';
import { useRemote } from '../production/ui';
import type { AssemblyBinding } from './PresetAssemblyPanel';
import { workingVersionApi } from './workingVersionApi';

interface AssemblyInput {
  asset: string;
  version?: string;
  blocked: boolean;
  onSubmitted: (id: string) => void;
}

/** Only the server can match the source scan and offer a built-in reference. */
export function usePresetAssembly({ asset, version, blocked, onSubmitted }: AssemblyInput) {
  const { preset, ready } = usePlatformStatus();
  const scope = preset && version ? `${asset}/${version}` : '';
  const result = useRemote(scope, () => scope && version
    ? workingVersionApi.assemblyOptions(asset, version) : Promise.resolve(null));
  const [selection, setSelection] = useState<{ scope: string; asset: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef('');
  const lock = useRef(false);
  const attempt = useRef<{ key: string; requestId: string } | undefined>(undefined);
  useEffect(() => {
    active.current = scope;
    setError('');
    return () => { active.current = ''; };
  }, [scope]);
  const fragments = result.data?.fragments ?? [];
  const builtinReference = result.data?.builtinReference === true;
  const selected = selection?.scope === scope ? selection.asset : fragments[0]?.assetId ?? '';
  const disabled = blocked || !ready || result.loading || !!result.error;
  async function submit() {
    if (disabled || lock.current || !version || !scope || !result.data?.applicable ||
        (!builtinReference && !fragments.some(item => item.assetId === selected))) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const key = `${scope}/${builtinReference ? 'builtin' : selected}`;
      if (attempt.current?.key !== key) attempt.current = { key, requestId: randomUuid() };
      const receipt = await workingVersionApi.assemble(asset, version, builtinReference ? undefined : selected, attempt.current.requestId);
      if (active.current !== scope) return;
      attempt.current = undefined;
      onSubmitted(receipt.taskId);
    } catch (cause) {
      if (active.current === scope) setError(apiMessage(cause));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const panel: AssemblyBinding | undefined = scope && result.data?.applicable ? {
    builtinReference, fragments, selected, busy, blocked: disabled,
    choose: id => { setSelection({ scope, asset: id }); setError(''); },
    submit, reload: result.reload, error: result.error ? apiMessage(result.error) : error,
  } : undefined;
  return {
    panel, busy, checking: !!scope && !result.data && !result.error,
    lookupError: scope && result.error ? apiMessage(result.error) : '', reload: result.reload,
  };
}
