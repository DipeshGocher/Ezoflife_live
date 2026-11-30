import React, { useEffect, useState } from 'react';
import { AUTH_SLOW_EVENT, AUTH_DONE_EVENT } from '../../lib/api';

/**
 * Shown while a login request is taking longer than usual (typically the server waking up after being idle).
 * Mounted once for the whole app; the login client announces slow / finished requests as window events.
 */
const ServerWakingNotice = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const show = () => setVisible(true);
    const hide = () => setVisible(false);
    window.addEventListener(AUTH_SLOW_EVENT, show);
    window.addEventListener(AUTH_DONE_EVENT, hide);
    return () => {
      window.removeEventListener(AUTH_SLOW_EVENT, show);
      window.removeEventListener(AUTH_DONE_EVENT, hide);
    };
  }, []);

  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="server-waking"
      className="fixed inset-x-4 top-4 z-[600] mx-auto max-w-md rounded-2xl bg-slate-900 text-white px-4 py-3 shadow-2xl flex items-start gap-3"
    >
      <span className="mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 border-white/30 border-t-white animate-spin" aria-hidden="true" />
      <p className="text-xs font-semibold leading-snug">
        Waking up the server, this can take up to a minute the first time. Please keep this page open, no need to tap again.
      </p>
    </div>
  );
};

export default ServerWakingNotice;
