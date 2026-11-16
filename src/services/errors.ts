/** Keep useful native messages, but never render opaque objects as text. */
export function userMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  let message = "";
  if (typeof error === "string") message = error;
  else if (error instanceof Error) message = error.message;
  else if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
  )
    message = error.message;
  message = message.trim().replace(/^(?:Error:\s*)+/i, "");
  if (!message || message.includes("[object Object]")) return fallback;
  if (/database is locked|database is busy/i.test(message))
    return "The catalogue is busy. Wait for the current operation to finish, then try again.";
  if (/permission denied|access is denied/i.test(message))
    return "Access was denied. Check that you have permission to use this file or folder.";
  if (/no space left|disk full/i.test(message))
    return "There is not enough free space. Free some space and try again.";
  if (
    /unknown ipc command|command .* not found|not allowed by acl/i.test(message)
  )
    return "This action is unavailable in this build. Restart the app and try again.";
  return message;
}
