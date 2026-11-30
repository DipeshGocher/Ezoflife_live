import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A drop-down that looks like the rest of the app instead of the operating system's blue list.
 *
 *   <ThemedSelect
 *     value={gender}
 *     onChange={(value) => setGender(value)}
 *     options={['Male', 'Female']}          // strings, or { value, label }
 *     placeholder="Select gender"            // shown when nothing is chosen; also lets the person clear the choice
 *     className="w-full bg-slate-50 border ..."   // styles the closed field, exactly like the old <select>
 *     testId="gender-select"
 *   />
 *
 * Works with a mouse, a finger and the keyboard (arrows, Home/End, Enter/Space, Escape, type a letter to jump).
 * The list is drawn above everything else and flips upward near the bottom of the screen, so it is never cut off
 * by a card or a scrolling form.
 */
const ThemedSelect = ({
  value = '',
  onChange,
  options = [],
  placeholder = 'Select',
  className = '',
  testId,
  id,
  disabled = false,
  ariaLabel,
  allowEmpty = true,
}) => {
  const items = useMemo(() => options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o)), [options]);
  // The placeholder is the first row, so the choice can be cleared again.
  const rows = useMemo(() => (allowEmpty ? [{ value: '', label: placeholder, isPlaceholder: true }, ...items] : items), [items, placeholder, allowEmpty]);

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [box, setBox] = useState(null);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const listId = useId();

  const selectedIndex = Math.max(0, rows.findIndex((r) => r.value === value));
  const selected = rows[selectedIndex];

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const wanted = Math.min(rows.length * 44 + 14, 280);
    const below = window.innerHeight - rect.bottom;
    const flip = below < wanted + 12 && rect.top > below;
    setBox({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
      width: rect.width,
      ...(flip ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
      maxHeight: Math.max(120, Math.min(280, (flip ? rect.top : below) - 16)),
    });
  }, [rows.length]);

  useLayoutEffect(() => { if (open) place(); }, [open, place]);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const onDown = (e) => {
      if (panelRef.current?.contains(e.target) || triggerRef.current?.contains(e.target)) return;
      close();
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  // keep the highlighted row in view while moving with the keyboard
  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const openList = () => {
    if (disabled) return;
    setActive(selectedIndex);
    setOpen(true);
  };

  const choose = (index) => {
    const row = rows[index];
    if (row) onChange?.(row.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKeyDown = (e) => {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openList(); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); return; }
    if (e.key === 'Tab') { setOpen(false); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(rows.length - 1, i + 1)); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); return; }
    if (e.key === 'Home') { e.preventDefault(); setActive(0); return; }
    if (e.key === 'End') { e.preventDefault(); setActive(rows.length - 1); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active); return; }
    if (e.key.length === 1 && /\S/.test(e.key)) {
      // type a letter (or a few quickly) to jump to the matching row
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const hit = rows.findIndex((r) => !r.isPlaceholder && r.label.toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) setActive(hit);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        data-testid={testId}
        data-value={value}
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        className={`${className} flex items-center justify-between gap-3 text-left ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span className={`truncate ${selected?.isPlaceholder ? 'opacity-50 font-semibold' : ''}`}>{selected?.label}</span>
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 8l5 5 5-5" />
        </svg>
      </button>

      {open && box && createPortal(
        <ul
          ref={panelRef}
          id={listId}
          role="listbox"
          aria-label={ariaLabel || placeholder}
          data-testid={testId ? `${testId}-list` : undefined}
          style={{ position: 'fixed', zIndex: 20000, left: box.left, width: box.width, top: box.top, bottom: box.bottom, maxHeight: box.maxHeight }}
          className="overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl shadow-slate-900/15 ring-1 ring-black/5"
        >
          {rows.map((row, index) => {
            const isSelected = row.value === value;
            const isActive = index === active;
            return (
              <li
                key={`${row.value}-${index}`}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={isSelected}
                data-index={index}
                data-testid={testId ? `${testId}-option` : undefined}
                data-option-value={row.value}
                onPointerEnter={() => setActive(index)}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => choose(index)}
                className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm transition-colors ${
                  isSelected && !row.isPlaceholder
                    ? 'bg-slate-950 font-black text-white'
                    : isActive
                      ? 'bg-slate-100 font-bold text-slate-950'
                      : row.isPlaceholder
                        ? 'font-semibold text-slate-400'
                        : 'font-bold text-slate-700'
                }`}
              >
                <span className="truncate">{row.label}</span>
                {isSelected && !row.isPlaceholder && (
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 10.5l4 4 8-9" />
                  </svg>
                )}
              </li>
            );
          })}
        </ul>,
        document.body,
      )}
    </>
  );
};

export default ThemedSelect;
