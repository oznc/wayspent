import { useEffect, useState } from 'react';

// Tiny change bus: every local write bumps a version so screens re-query.
type Listener = () => void;
const listeners = new Set<Listener>();
let version = 0;

export function notifyChanged(): void {
  version++;
  listeners.forEach((l) => l());
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useDataVersion(): number {
  const [v, setV] = useState(version);
  useEffect(() => subscribe(() => setV(version)), []);
  return v;
}

/** Runs an async query and re-runs it after every local change. */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[], initial: T): { data: T; loading: boolean } {
  const v = useDataVersion();
  // `key` records which deps the data was loaded for, so a deps change (e.g. the
  // signed-in user becoming known) reports loading until the matching result arrives.
  const key = JSON.stringify(deps);
  const [state, setState] = useState<{ data: T; loading: boolean; key: string | null }>({ data: initial, loading: true, key: null });
  useEffect(() => {
    let alive = true;
    fn()
      .then((data) => alive && setState({ data, loading: false, key }))
      .catch((e) => {
        console.warn('[query]', e);
        if (alive) setState((s) => ({ ...s, loading: false, key }));
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, ...deps]);
  return { data: state.data, loading: state.loading || state.key !== key };
}
