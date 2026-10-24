import { useEffect, useState } from 'preact/hooks';
import * as storage from '@/lib/storage';
import type { Key, Schema } from '@/lib/storage';

/** Live view of storage keys; re-renders whenever any of them changes. */
export function useStorage<K extends Key>(keys: K[]): Pick<Schema, K> | null {
  const [value, setValue] = useState<Pick<Schema, K> | null>(null);
  const dep = keys.join(',');
  useEffect(() => {
    let alive = true;
    const load = () => storage.getMany(keys).then((v) => alive && setValue(v));
    load();
    const off = storage.watch(keys, load);
    return () => {
      alive = false;
      off();
    };
  }, [dep]);
  return value;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export function send<T = unknown>(msg: unknown): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}
