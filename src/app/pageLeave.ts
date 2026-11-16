type Leave = () => Promise<void>;
let leave: Leave | undefined;
export function registerPageLeave(callback: Leave) {
  leave = callback;
  return () => {
    if (leave === callback) leave = undefined;
  };
}
export async function flushPageLeave() {
  await leave?.();
}
