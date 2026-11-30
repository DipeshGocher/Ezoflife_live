import React from 'react';

const TONES = {
  // support replies waiting on you
  support: 'bg-rose-500',
  // order activity (black, matching the app theme; only support replies are red): something new to look at (a new order, a job to open, a finished order)
  activity: 'bg-slate-950',
};

const CORNERS = {
  right: 'absolute -top-1.5 -right-1.5',
  left: 'absolute -top-1.5 -left-1.5',
};

/**
 * Small coloured bubble for "something needs your attention".
 * - `count` > 0 shows the number (99+ capped); `count` of 0 / undefined renders nothing.
 * - `inline` places it in the flow of a row; otherwise it sits on a corner of a `relative` parent
 *   (`corner` = 'right' (default) or 'left', so two bubbles can share one tab).
 * - `tone` = 'support' (red, default) for support replies, 'activity' (black, the app's dark theme colour) for new orders / things to open.
 * - `dot` shows a plain dot instead of the number (the count is still read out to screen readers).
 */
const NotificationBubble = ({
  count = 0,
  inline = false,
  tone = 'support',
  corner = 'right',
  dot = false,
  label = 'new support reply',
  labelPlural = 'new support replies',
  className = '',
}) => {
  const n = Number(count) || 0;
  if (n <= 0) return null;
  const position = inline ? '' : (CORNERS[corner] || CORNERS.right);
  return (
    <span
      data-testid="notification-bubble"
      data-tone={tone}
      role="status"
      aria-label={`${n} ${n === 1 ? label : labelPlural}`}
      data-dot={dot ? 'true' : undefined}
      className={`${position} ${dot ? 'w-3 h-3' : 'min-w-[18px] h-[18px] px-1'} inline-flex items-center justify-center rounded-full ${TONES[tone] || TONES.support} text-white text-[10px] font-black leading-none tabular-nums shadow ring-2 ring-white ${className}`}
    >
      {dot ? null : (n > 99 ? '99+' : n)}
    </span>
  );
};

export default NotificationBubble;
