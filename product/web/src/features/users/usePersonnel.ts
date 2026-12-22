import { useCallback, useEffect, useState } from 'react';
import type { PageResult } from '../production/types';
import { personnelApi, type Person, type PersonnelFilter } from './personnelApi';

export function usePersonnel(identity: string, filter: PersonnelFilter) {
  const key = `${identity}|${JSON.stringify(filter)}`;
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string; data: PageResult<Person> | null; error: unknown; loading: boolean }>({ key, data: null, error: null, loading: true });
  useEffect(() => {
    const controller = new AbortController();
    setState({ key, data: null, error: null, loading: true });
    personnelApi.list(filter, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data, error: null, loading: false });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ key, data: null, error, loading: false });
    });
    return () => controller.abort();
  }, [key, revision]);
  const reload = useCallback(() => setRevision(value => value + 1), []);
  return { ...(state.key === key ? state : { data: null, error: null, loading: true }), reload };
}
