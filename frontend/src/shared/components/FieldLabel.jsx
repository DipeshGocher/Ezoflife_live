import React, { useState, useRef, useEffect, useId } from 'react';

/**
 * Small "i" button that explains a field. Works with a mouse (hover), a keyboard
 * (focus) and a phone (tap), because hover alone does not exist on touch screens.
 */
export const InfoTip = ({ text, label = 'this field' }) => {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const wrapRef = useRef(null);
  const tipId = useId();
  const openedAt = useRef(0);

  const show = () => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (rect && typeof window !== 'undefined') setAlignRight(rect.left > window.innerWidth / 2);
    openedAt.current = Date.now();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  if (!text) return null;

  return (
    <span ref={wrapRef} className="relative inline-flex normal-case tracking-normal font-medium" onMouseEnter={show} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        data-testid="info-tip"
        aria-label={`About ${label}`}
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          // A tap fires focus (which opens the tip) and then click: do not let that click close it again.
          if (open && Date.now() - openedAt.current > 400) setOpen(false);
          else show();
        }}
        onFocus={show}
        onBlur={() => setOpen(false)}
        className="w-4 h-4 rounded-full border border-slate-300 text-slate-400 hover:text-slate-900 hover:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-400 inline-flex items-center justify-center text-[9px] font-black leading-none cursor-help"
      >
        i
      </button>
      {open && (
        <span
          id={tipId}
          role="tooltip"
          data-testid="info-tip-text"
          className={`absolute z-[300] top-full mt-1.5 w-56 max-w-[70vw] rounded-xl bg-slate-900 text-white text-[11px] leading-snug font-medium px-3 py-2 shadow-xl text-left normal-case tracking-normal ${alignRight ? 'right-0' : 'left-0'}`}
        >
          {text}
        </span>
      )}
    </span>
  );
};

/**
 * A form label that marks mandatory fields with a red * and (optionally) explains
 * the field in a hover / tap tooltip.
 *
 *   <FieldLabel required hint="The name on your PAN card." className="text-[10px] ...">Business PAN</FieldLabel>
 *
 * `as` lets you render a <p>/<span> where a <label> would be wrong.
 */
const FieldLabel = ({ children, required = false, hint, className = '', as: Tag = 'label', htmlFor, ...rest }) => {
  const labelText = typeof children === 'string' ? children : 'this field';
  const props = Tag === 'label' && htmlFor ? { htmlFor } : {};
  // A label that was a full-width block stays full width; any other label sits in the line.
  const BLOCK = /(^|\s)block(?=\s|$)/;
  const isBlock = BLOCK.test(className);
  const classes = `${isBlock ? className.replace(BLOCK, ' ') : className} ${isBlock ? 'flex' : 'inline-flex'} items-center gap-1.5 flex-wrap`;
  return (
    <Tag className={classes} {...props} {...rest}>
      <span>
        {children}
        {required && (
          <>
            <span aria-hidden="true" data-testid="required-star" className="text-red-500 ml-0.5">*</span>
            <span className="sr-only"> (required)</span>
          </>
        )}
      </span>
      {hint && <InfoTip text={hint} label={labelText} />}
    </Tag>
  );
};

/** One-line legend to show once at the top of a form that uses FieldLabel. */
export const RequiredLegend = ({ className = '' }) => (
  <p className={`text-[10px] font-bold text-slate-400 uppercase tracking-widest ${className}`}>
    <span className="text-red-500">*</span> Mandatory field
  </p>
);

export default FieldLabel;
