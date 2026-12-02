import { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { API_BASE_URL, ensureValidAccessToken, tokenStore } from '../api/client';
import { useAuth } from './AuthContext';

const SocketContext = createContext({ socket: null, connected: false });

export function SocketProvider({ children }) {
  const { isVerified, user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const token = tokenStore.getAccessToken();
    if (!isVerified || !user?.id || !token) {
      setSocket(null);
      setConnected(false);
      return undefined;
    }

    const client = io(API_BASE_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 8000,
    });

    client.on('connect', () => {
      setConnected(true);
    });

    client.on('disconnect', () => {
      setConnected(false);
    });

    client.on('connect_error', async () => {
      setConnected(false);
      const freshToken = await ensureValidAccessToken();
      if (freshToken) {
        client.auth = { token: freshToken };
      }
    });

    setSocket(client);

    return () => {
      client.removeAllListeners();
      client.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [isVerified, user?.id]);

  return (
    <SocketContext.Provider value={{ socket, connected }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}

