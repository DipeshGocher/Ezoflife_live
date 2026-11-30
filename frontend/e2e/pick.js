/** Chooses a row in the app's themed drop-down (the Select component): open it, tap the row with that value. */
export const pick = async (trigger, value) => {
  await trigger.click();
  await trigger.page().locator(`[role="option"][data-option-value="${value}"]`).click();
};
