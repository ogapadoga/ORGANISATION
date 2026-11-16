import { useSyncExternalStore } from "react";
export type Severity = "info" | "success" | "warning" | "error";
export type Notify = (message: string, severity?: Severity) => void;
export interface Notification {
  id: number;
  message: string;
  severity: Severity;
}
export function createNotificationStore() {
  let items: Notification[] = [],
    nextId = 0;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => items,
    notify(message: string, severity: Severity = "info") {
      if (!message.trim()) return;
      items = [...items, { id: ++nextId, message, severity }];
      emit();
    },
    dismiss(id: number) {
      items = items.filter((item) => item.id !== id);
      emit();
    },
    clear() {
      items = [];
      emit();
    },
  };
}
export const notifications = createNotificationStore();
export const setNotice: Notify = (message, severity = "info") => {
  if (message) notifications.notify(message, severity);
};
export const reportError = (message: string) => setNotice(message, "error");
export function useNotifications() {
  return useSyncExternalStore(
    notifications.subscribe,
    notifications.getSnapshot,
  );
}
