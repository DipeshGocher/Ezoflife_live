import React, { useState } from 'react';
import ThemedSelect from './ThemedSelect';

/**
 * Drop-in replacement for a native <select>: same props and <option> children, same onChange(event) with
 * event.target.value, but the list is drawn in the app's own style (see ThemedSelect) instead of the
 * operating system's blue box that spills out of the form.
 *
 *   <select value={city} onChange={(e) => setCity(e.target.value)} className="w-full px-4 py-3 ...">
 *     <option value="">Select City</option>
 *     {cities.map((c) => <option key={c} value={c}>{c}</option>)}
 *   </select>
 *
 * An <option value=""> becomes the placeholder row. `required` still blocks form submission (a hidden native
 * field carries it), and `name` is still submitted.
 */
const textOf = (node) => {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.props?.children);
};

const collect = (children, out = []) => {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment || child.type === 'optgroup') { collect(child.props.children, out); return; }
    if (child.type !== 'option') return;
    const label = textOf(child.props.children);
    const value = child.props.value !== undefined ? String(child.props.value) : label;
    out.push({ value, label, disabled: Boolean(child.props.disabled) });
  });
  return out;
};

const Select = ({
  children, value, defaultValue, onChange, className = '', disabled = false, required = false, name, id,
  'aria-label': ariaLabel, 'data-testid': testId,
}) => {
  const [inner, setInner] = useState(defaultValue === undefined ? undefined : String(defaultValue));
  const controlled = value !== undefined;
  const current = controlled ? String(value ?? '') : inner;

  const all = collect(children);
  const emptyOption = all.find((o) => o.value === '');
  const options = all.filter((o) => o.value !== '' && (!o.disabled || o.value === current));
  const effective = current === undefined ? (emptyOption ? '' : options[0]?.value ?? '') : current;

  const pick = (next) => {
    if (!controlled) setInner(next);
    onChange?.({ target: { value: next, name, id }, currentTarget: { value: next, name, id } });
  };

  return (
    <>
      <ThemedSelect
        id={id}
        value={effective}
        onChange={pick}
        options={options}
        placeholder={emptyOption?.label || 'Select'}
        allowEmpty={Boolean(emptyOption)}
        className={className.replace(/\bappearance-none\b/g, '')}
        disabled={disabled}
        ariaLabel={ariaLabel}
        testId={testId}
      />
      {(required || name) && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          name={name}
          required={required}
          value={effective}
          disabled={disabled}
          onChange={() => {}}
          style={{ position: 'absolute', opacity: 0, width: 1, height: 1, pointerEvents: 'none' }}
        />
      )}
    </>
  );
};

export default Select;
