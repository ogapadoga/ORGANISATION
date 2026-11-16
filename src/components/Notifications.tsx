import { useEffect, useRef, useState } from "react";
import {
  notifications,
  useNotifications,
  type Notification,
} from "../state/notifications";
function Toast({ item }: { item: Notification }) {
  const [hovered, setHovered] = useState(false),
    [focused, setFocused] = useState(false);
  const remaining = useRef(5000);
  useEffect(() => {
    if (
      hovered ||
      focused ||
      item.severity === "error" ||
      item.severity === "warning"
    )
      return;
    const start = Date.now();
    const timer = setTimeout(
      () => notifications.dismiss(item.id),
      remaining.current,
    );
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - start));
    };
  }, [hovered, focused, item.id, item.severity]);
  return (
    <div
      className="notification"
      data-severity={item.severity}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setFocused(false);
      }}
    >
      <div
        role={item.severity === "error" ? "alert" : "status"}
        aria-live={item.severity === "error" ? "assertive" : "polite"}
        aria-atomic="true"
      >
        <strong>{item.severity}</strong>
        <span>{item.message}</span>
      </div>
      <button
        type="button"
        aria-label={`Dismiss ${item.severity} notification`}
        onClick={() => notifications.dismiss(item.id)}
      >
        &times;
      </button>
    </div>
  );
}
export function Notifications() {
  const items = useNotifications();
  return (
    <div role="region" className="notifications" aria-label="Notifications">
      {items.slice(0, 3).map((item) => (
        <Toast key={item.id} item={item} />
      ))}
    </div>
  );
}
