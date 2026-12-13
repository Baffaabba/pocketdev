// Keeps the paired PC in secure storage and shares it with every screen.
import * as SecureStore from 'expo-secure-store';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

import type { Connection } from './api';

const KEY = 'pocketdev.connection.v1';

type Ctx = {
  conn: Connection | null;
  ready: boolean;
  save: (c: Connection) => Promise<void>;
  forget: () => Promise<void>;
};

const ConnectionContext = createContext<Ctx>({
  conn: null,
  ready: false,
  save: async () => {},
  forget: async () => {},
});

export function ConnectionProvider({ children }: { children: React.ReactNode }) {
  const [conn, setConn] = useState<Connection | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((raw) => {
        if (raw) setConn(JSON.parse(raw));
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const save = useCallback(async (c: Connection) => {
    await SecureStore.setItemAsync(KEY, JSON.stringify(c));
    setConn(c);
  }, []);

  const forget = useCallback(async () => {
    await SecureStore.deleteItemAsync(KEY);
    setConn(null);
  }, []);

  return (
    <ConnectionContext.Provider value={{ conn, ready, save, forget }}>{children}</ConnectionContext.Provider>
  );
}

export function useConnection() {
  return useContext(ConnectionContext);
}
