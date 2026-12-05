import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { ticketApi } from '../../lib/api';
import Select from './Select';
import { SUPPORT_CATEGORIES, VENDOR_SUPPORT_CATEGORIES, SUBJECT_MAX } from '../utils/supportCategories';

/**
 * THE form for raising a new support request. The Help & FAQ "Support" button, the "+" on My Assistance Requests
 * (customer / supplier) and the vendor Help & FAQ page all open this one component, so the fields, the wording and
 * the rules are the same everywhere. (Changing only a ticket's heading afterwards is a different, smaller form.)
 *
 *   <SupportTicketModal open={show} onClose={...} onCreated={(ticket) => ...}
 *       userId role="Customer|Vendor|Supplier" senderName senderPhone initial={{ subject, category, description, orderId }} />
 */
const EMPTY = { category: 'Technical Issue', subject: '', description: '', orderId: '' };
const fieldClass = 'w-full bg-slate-50 border-none rounded-2xl px-5 py-4 text-sm font-bold focus:ring-2 focus:ring-slate-900/5 outline-none';
const labelClass = 'text-[9px] font-black uppercase tracking-widest text-slate-400 ml-1';

const SupportTicketModal = ({ open, onClose, onCreated, userId, role = 'Customer', senderName, senderPhone, initial }) => {
    const [form, setForm] = useState({ ...EMPTY, ...(initial || {}) });
    const [isSubmitting, setIsSubmitting] = useState(false);

    // A fresh form every time it is opened (or opened with something pre-filled).
    useEffect(() => {
        if (open) setForm({ ...EMPTY, ...(initial || {}), category: (initial && initial.category) || EMPTY.category });
    }, [open, initial]);

    const base = role === 'Vendor' ? VENDOR_SUPPORT_CATEGORIES : SUPPORT_CATEGORIES;
    // A category handed in by another screen (for example an order problem) stays selectable.
    const categories = base.includes(form.category) ? base : [form.category, ...base];

    const subject = form.subject.trim();
    const description = form.description.trim();
    const canSubmit = !!subject && !!description && !isSubmitting;

    const submit = async () => {
        if (!canSubmit) return;
        try {
            setIsSubmitting(true);
            const ticket = await ticketApi.createTicket({
                customer: userId,
                subject,
                category: form.category,
                description,
                ...(form.orderId ? { orderId: form.orderId } : {}),
                userMetadata: { name: senderName, phone: senderPhone, role },
            });
            toast.success('Support ticket submitted. You can follow the reply under "My Support Requests".');
            onCreated?.(ticket);
            onClose?.();
        } catch {
            toast.error('Failed to submit request');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <AnimatePresence>
            {open && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
                    <motion.div
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        onClick={onClose}
                        className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
                    />
                    <motion.div
                        role="dialog" aria-label="Support Ticket" data-testid="support-ticket-modal"
                        initial={{ scale: 0.9, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0, y: 20 }}
                        className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-[3rem] p-8 shadow-2xl space-y-6"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-2xl font-black tracking-tighter uppercase">Support Ticket</h3>
                            <button type="button" aria-label="Close" onClick={onClose} className="w-10 h-10 rounded-full bg-slate-50 flex items-center justify-center text-slate-400">
                                <span className="material-symbols-outlined text-base">close</span>
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div className="space-y-2">
                                <label htmlFor="support-category" className={labelClass}>Category</label>
                                <Select id="support-category" aria-label="Category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={`${fieldClass} appearance-none`}>
                                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                                </Select>
                            </div>

                            <div className="space-y-2">
                                <label htmlFor="support-heading" className={labelClass}>Issue Heading</label>
                                <input
                                    id="support-heading" type="text" maxLength={SUBJECT_MAX}
                                    placeholder="Brief summary of your issue..."
                                    value={form.subject}
                                    onChange={(e) => setForm({ ...form, subject: e.target.value })}
                                    className={fieldClass}
                                />
                            </div>

                            <div className="space-y-2">
                                <label htmlFor="support-description" className={labelClass}>Description</label>
                                <textarea
                                    id="support-description" rows={4}
                                    placeholder="Please explain your problem in detail..."
                                    value={form.description}
                                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                                    className={`${fieldClass} resize-none`}
                                />
                            </div>

                            <div className="bg-slate-50 p-4 rounded-2xl flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center text-slate-400">
                                    <span className="material-symbols-outlined text-sm">{role === 'Vendor' ? 'store' : 'person'}</span>
                                </div>
                                <div>
                                    <p className="text-[8px] font-black uppercase tracking-widest text-slate-400">Sending as {role}</p>
                                    <p className="text-[10px] font-bold text-slate-900">{senderName || 'User'} • {senderPhone || 'N/A'}</p>
                                </div>
                            </div>
                        </div>

                        <button
                            type="button" onClick={submit} disabled={!canSubmit}
                            className="w-full bg-slate-900 text-white py-5 rounded-[2rem] font-black text-[10px] uppercase tracking-widest shadow-xl shadow-slate-900/20 active:scale-95 transition-all disabled:opacity-50"
                        >
                            {isSubmitting ? 'Submitting Request...' : 'Submit Support Request'}
                        </button>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
};

export default SupportTicketModal;
