import React from 'react';
import { createPortal } from 'react-dom';

/**
 * The page's main call-to-action, pinned just above the bottom navigation so the
 * user never has to scroll to find it (same bar the Vendor Onboarding steps use).
 *
 * It is rendered into <body> on purpose: a `position: fixed` element inside an
 * animated (transformed) parent is positioned against that parent instead of the
 * screen, which pushed the button off-screen during page transitions.
 * A spacer is rendered in place so the last content is never hidden behind it.
 */
const StickyCta = ({ children, className = '', aboveNav = true, maxWidth = 'max-w-2xl' }) => {
  const bar = (
    <div
      data-testid="sticky-cta"
      className={`fixed ${aboveNav ? 'bottom-16' : 'bottom-0'} left-0 right-0 px-6 py-2 bg-white/80 backdrop-blur-md border-t border-slate-200/60 z-[40] ${className}`}
    >
      <div className={`${maxWidth} mx-auto`}>{children}</div>
    </div>
  );
  return (
    <>
      <div aria-hidden="true" className="h-24" />
      {typeof document !== 'undefined' ? createPortal(bar, document.body) : bar}
    </>
  );
};

export default StickyCta;
