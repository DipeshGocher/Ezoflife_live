import { fireEvent } from '@testing-library/react';

const optionRows = () => Array.from(document.body.querySelectorAll('[role="option"]'));

/** Chooses a row in a themed drop-down (the Select component): opens it if needed, then taps the row with that value. */
export const pickOption = (trigger, value) => {
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  const row = optionRows().find((o) => o.getAttribute('data-option-value') === String(value));
  if (!row) throw new Error(`No option "${value}" in the open list`);
  fireEvent.click(row);
};

/** [value, label] of every row in the open list (the "choose" placeholder row is left out). */
export const openOptions = (trigger) => {
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  return optionRows().filter((o) => o.getAttribute('data-option-value') !== '').map((o) => [o.getAttribute('data-option-value'), o.textContent]);
};
