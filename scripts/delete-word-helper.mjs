import { expect } from "@playwright/test";

export async function unlockDeleteWord(page) {
  const dialog = page.getByRole("dialog", {
    name: "Type Delete to continue",
    exact: true,
  });
  await dialog.waitFor();
  await dialog.getByLabel("Type Delete", { exact: true }).fill("Delete");
  await dialog
    .getByRole("button", { name: "Continue to confirmation", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
}

// Existing suites retain all final-confirmation and data assertions, and now
// complete the new first step as part of their ordinary interaction flow.
export async function installDeleteWordHandler(page) {
  await page.addLocatorHandler(
    page.getByRole("dialog", { name: "Type Delete to continue", exact: true }),
    () => unlockDeleteWord(page),
  );
}
