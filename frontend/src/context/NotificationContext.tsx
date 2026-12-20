'use client';

import React, { createContext, useEffect, useRef } from 'react';
import { useAuth } from './AuthContext';
import { notificationsAPI } from '@/services/api';
import toast from 'react-hot-toast';

const NotificationContext = createContext<undefined>(undefined);

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const latestSeenIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      latestSeenIdRef.current = null;
      return;
    }

    let cancelled = false;

    const checkNotifications = async () => {
      try {
        const res = await notificationsAPI.list({ limit: 3, page: 1 });
        if (cancelled) return;
        const items: Array<{ id?: number; message?: string; is_read?: boolean }> =
          Array.isArray(res.data?.items)
            ? res.data.items
            : Array.isArray(res.data)
              ? res.data
              : [];

        if (items.length === 0 || typeof items[0]?.id !== 'number') return;

        const newest = items[0];
        if (latestSeenIdRef.current === null) {
          latestSeenIdRef.current = newest.id!;
          return;
        }

        if (newest.id! > latestSeenIdRef.current && !newest.is_read && newest.message) {
          latestSeenIdRef.current = newest.id!;
          toast(newest.message, {
            icon: '🔔',
            duration: 5000,
            style: {
              background: '#333',
              color: '#fff',
            },
          });
        }
      } catch {
        // Ignore transient polling failures
      }
    };

    checkNotifications();
    const interval = setInterval(checkNotifications, 30000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [user, isAuthenticated]);

  return (
    <NotificationContext.Provider value={undefined}>
      {children}
    </NotificationContext.Provider>
  );
}
