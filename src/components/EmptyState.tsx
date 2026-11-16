import type { ComponentProps, ReactNode } from "react";
import { Icon } from "./Icon";
export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ComponentProps<typeof Icon>["name"];
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <section className="empty-state" aria-label={title}>
      <Icon name={icon} size={32} />
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </section>
  );
}
