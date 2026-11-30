import React from 'react';

/** The three statuses a vendor sees on a request. */
const REQUEST_STATUS = {
  awaiting: { label: 'Awaiting Admin response', className: 'text-amber-600 bg-amber-50 border-amber-100' },
  approved: { label: 'Approved', className: 'text-emerald-600 bg-emerald-50 border-emerald-100' },
  denied: { label: 'Denied', className: 'text-rose-600 bg-rose-50 border-rose-100' },
};

export const StatusBadge = ({ status }) => {
  const s = REQUEST_STATUS[status] || REQUEST_STATUS.awaiting;
  return (
    <span
      data-testid="request-status"
      data-status={status}
      className={`inline-block text-[9px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border whitespace-nowrap ${s.className}`}
    >
      {s.label}
    </span>
  );
};

const unitLabel = (u) => (u === 'per_kg' ? '/ kg' : u === 'per_item' ? '/ item' : u ? `/ ${String(u).replace(/^per[ _]/i, '')}` : '');
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

const Empty = ({ icon, title, hint }) => (
  <div className="py-16 text-center opacity-60" data-testid="panel-empty">
    <span className="material-symbols-outlined text-5xl mb-3">{icon}</span>
    <p className="text-[11px] font-black uppercase tracking-widest">{title}</p>
    {hint && <p className="text-[10px] font-bold text-slate-400 mt-1 max-w-xs mx-auto">{hint}</p>}
  </div>
);

/** Every ACTIVE catalogue service the vendor does not provide yet, each with a "Provide" button. */
export const AvailableServicesPanel = ({ services, onProvide, busyId }) => {
  if (!services.length) {
    return <Empty icon="task_alt" title="You already have every available service" hint="New services added by the admin will show up here." />;
  }
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="available-services">
      {services.map((s) => (
        <div key={s.id} data-testid="available-service" className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-black text-slate-900 uppercase tracking-tight">{s.name}</p>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">{s.category} · {s.subCategory}</p>
            <p className="text-[11px] font-black text-slate-700">₹{s.basePrice} <span className="text-slate-400 font-bold">{unitLabel(s.unit)}</span></p>
            {s.offeredByAdmin && <span className="inline-block text-[8px] font-black uppercase tracking-wider text-sky-600 bg-sky-50 border border-sky-100 px-2 py-0.5 rounded">Offered by admin</span>}
            {s.previouslyDenied && (
              <p className="text-[9px] font-bold text-rose-500">Denied earlier{s.deniedReason ? `: ${s.deniedReason}` : ''}. You can ask again.</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onProvide(s.id)}
            disabled={busyId === s.id}
            className="shrink-0 px-3 py-2 bg-slate-900 text-white rounded-xl text-[9px] font-black uppercase tracking-widest hover:bg-emerald-600 active:scale-95 transition-all disabled:opacity-50"
          >
            {busyId === s.id ? 'Sending…' : 'Provide this service'}
          </button>
        </div>
      ))}
    </div>
  );
};

/** Everything the vendor asked for, with Awaiting Admin response / Approved / Denied. */
export const ServiceRequestsPanel = ({ requests }) => {
  if (!requests.length) {
    return <Empty icon="inbox" title="No service requests yet" hint="Ask to provide a service from Available Services, or create a new one." />;
  }
  return (
    <div className="space-y-3" data-testid="service-requests">
      {requests.map((r) => (
        <div key={`${r.kind}-${r.requestId}`} data-testid="service-request" className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-black text-slate-900 uppercase tracking-tight">{r.name}</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">
                {r.category}{r.subCategory ? ` · ${r.subCategory}` : ''} · {r.kind === 'custom' ? 'New service you proposed' : 'From the catalogue'}
              </p>
            </div>
            <StatusBadge status={r.status} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-bold text-slate-500">
            <span>₹{r.price} {unitLabel(r.unit)}</span>
            {r.requestedAt && <span>Requested {fmtDate(r.requestedAt)}</span>}
          </div>
          {r.adminMessage && (
            <p className={`text-[10px] font-bold px-3 py-2 rounded-lg border ${r.status === 'denied' ? 'text-rose-600 bg-rose-50 border-rose-100' : 'text-slate-600 bg-slate-50 border-slate-100'}`}>
              Admin: {r.adminMessage}
            </p>
          )}
        </div>
      ))}
    </div>
  );
};
