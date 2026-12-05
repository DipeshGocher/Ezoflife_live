import React, { useState } from 'react';
import Select from './Select';
import { UNIT_CHOICES, OTHER_UNIT, UNIT_MAX_LENGTH, splitUnit, resolveUnit } from '../utils/supplyUnit';

/**
 * "Per what?" for a wholesale rate. A dropdown of Kg / Gram / Litre / ml / Other; "Other" reveals a box where the
 * supplier writes their own unit (Piece, Box, Dozen...). `value` and `onChange` are the final unit text
 * ('Kg', 'Box of 12', or '' while nothing is chosen), so a form stores one plain string.
 */
const UnitPicker = ({ value, onChange, className = '', inputClassName = '', testId = 'unit-picker' }) => {
  const initial = splitUnit(value);
  const [choice, setChoice] = useState(initial.choice);
  const [custom, setCustom] = useState(initial.custom);

  // The form was reset or filled from a template (e.g. the supplier picked another product): follow it.
  const [lastValue, setLastValue] = useState(value || '');
  if ((value || '') !== lastValue) {
    setLastValue(value || '');
    if ((value || '') !== resolveUnit(choice, custom)) {
      const next = splitUnit(value);
      setChoice(next.choice);
      setCustom(next.custom);
    }
  }

  const emit = (nextChoice, nextCustom) => {
    const unit = resolveUnit(nextChoice, nextCustom);
    setLastValue(unit);
    onChange(unit);
  };

  return (
    <div className="space-y-2" data-testid={testId}>
      <Select
        aria-label="Unit"
        value={choice}
        onChange={(e) => { setChoice(e.target.value); emit(e.target.value, custom); }}
        className={className}
      >
        <option value="">Select unit</option>
        {UNIT_CHOICES.map((u) => <option key={u} value={u}>{u}</option>)}
        <option value={OTHER_UNIT}>Other (write your own)</option>
      </Select>
      {choice === OTHER_UNIT && (
        <input
          type="text"
          aria-label="Your own unit"
          value={custom}
          maxLength={UNIT_MAX_LENGTH}
          placeholder="e.g. Bag of 5 Kg, Box of 12 Pcs"
          onChange={(e) => { setCustom(e.target.value); emit(OTHER_UNIT, e.target.value); }}
          className={inputClassName || className}
        />
      )}
      {choice === OTHER_UNIT && (
        <p className="text-[10px] font-semibold text-slate-400 ml-1" data-testid="unit-size-hint">
          If the pack has a size, write it too, e.g. Bag of 5 Kg.
        </p>
      )}
    </div>
  );
};

export default UnitPicker;
