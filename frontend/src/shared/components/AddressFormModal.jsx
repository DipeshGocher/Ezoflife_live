import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Autocomplete } from '@react-google-maps/api';
import toast from 'react-hot-toast';
import { parsePlace } from '../../lib/addressUtils';

const THEMES = {
  primary: {
    label: 'text-primary',
    accentWord: 'text-primary',
    activeType: 'bg-primary text-white shadow-xl shadow-primary/20',
    idleType: 'hover:border-primary/30',
    focus: 'focus:ring-primary/10',
    searchFocus: 'focus:ring-primary/20',
  },
  black: {
    label: 'text-slate-400',
    accentWord: 'text-primary',
    activeType: 'bg-black text-white shadow-xl shadow-black/20',
    idleType: 'hover:border-primary/30',
    focus: 'focus:ring-primary/10',
    searchFocus: 'focus:ring-primary/20',
  },
  slate: {
    label: 'text-slate-950',
    accentWord: 'text-slate-950',
    activeType: 'bg-black text-white shadow-xl shadow-black/20',
    idleType: 'hover:border-slate-950/30',
    focus: 'focus:ring-slate-950/10',
    searchFocus: 'focus:ring-slate-950/20',
  },
};

const Field = ({ label, required, theme, className = '', children }) => (
  <div className={`space-y-1.5 px-1 text-left ${className}`}>
    <p className={`text-[9px] font-black uppercase tracking-widest ml-1 ${theme.label}`}>
      {label}
      {required && <span className="text-red-500 ml-0.5" aria-hidden="true">*</span>}
    </p>
    {children}
  </div>
);

/**
 * One add / edit address sheet for customer, vendor and supplier.
 *
 * Layout: header + scrollable form + a footer that is ALWAYS visible, so the
 * Save button never ends up below the fold on short screens.
 */
const AddressFormModal = ({
  isOpen,
  onClose,
  isEditing = false,
  isMapsLoaded,
  addressTypes,
  isTypeDisabled = () => false,
  type,
  onTypeChange,
  formData,
  onChange,
  onPatch,
  onSave,
  isSaving = false,
  theme: themeName = 'primary',
}) => {
  const theme = THEMES[themeName] || THEMES.primary;
  const [autocomplete, setAutocomplete] = useState(null);

  const inputClass = `w-full bg-slate-50 border border-black/5 rounded-2xl px-5 py-4 text-xs font-bold outline-none focus:ring-4 ${theme.focus} transition-all`;

  const handlePlaceChanged = () => {
    const parsed = autocomplete ? parsePlace(autocomplete.getPlace()) : null;
    if (!parsed) return; // user typed text but did not pick a suggestion
    onPatch(parsed);
    toast.success('Location detected!');
  };

  const canSave = !!formData.line1?.trim() && !!formData.pincode?.toString().trim() && !isSaving;

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center pointer-events-none md:items-center md:px-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-md pointer-events-auto"
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            role="dialog"
            aria-modal="true"
            aria-label={isEditing ? 'Modify address' : 'Add address'}
            data-testid="address-modal"
            className="bg-white w-full max-w-lg rounded-t-[3rem] md:rounded-[3rem] relative z-10 shadow-2xl pointer-events-auto max-h-[calc(100dvh-5rem)] flex flex-col overflow-hidden text-left"
          >
            {/* Header (fixed) */}
            <div className="px-8 pt-6 shrink-0">
              <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto mb-6 md:hidden" />
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-4xl font-black tracking-tighter italic uppercase leading-none mb-2">
                    {isEditing ? 'Modify' : 'Locate'} <br />
                    <span className={`${theme.accentWord} tracking-tighter`}>Address.</span>
                  </h3>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest opacity-70 pb-4">
                    Details for accurate delivery
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="w-10 h-10 shrink-0 flex items-center justify-center rounded-full bg-slate-50 text-slate-400 hover:text-slate-900 transition-colors"
                >
                  <span className="material-symbols-outlined text-xl">close</span>
                </button>
              </div>
            </div>

            {/* Scrollable form */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-8 pb-6 space-y-6" data-testid="address-modal-scroll">
              <Field label="Search Your Location" theme={theme}>
                {isMapsLoaded ? (
                  <Autocomplete onLoad={setAutocomplete} onPlaceChanged={handlePlaceChanged}>
                    <input
                      placeholder="Search for your house/building..."
                      spellCheck={false}
                      className={`w-full bg-slate-900 text-white placeholder:text-white/30 border-none rounded-2xl px-5 py-4 text-xs font-bold outline-none focus:ring-4 ${theme.searchFocus} transition-all shadow-xl`}
                    />
                  </Autocomplete>
                ) : (
                  <div className="w-full h-14 bg-slate-50 rounded-2xl animate-pulse" />
                )}
              </Field>

              {addressTypes.length > 1 && (
                <div className="flex gap-3">
                  {addressTypes.map((t) => {
                    const disabled = isTypeDisabled(t);
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={disabled}
                        onClick={() => onTypeChange(t)}
                        className={`flex-1 py-4 rounded-2xl text-[9px] font-black uppercase tracking-widest transition-all ${
                          type === t
                            ? theme.activeType
                            : disabled
                              ? 'bg-slate-50 text-slate-200 border border-slate-100 cursor-not-allowed opacity-50'
                              : `bg-slate-50 text-slate-400 border border-black/5 ${theme.idleType}`
                        }`}
                      >
                        <div className="flex flex-col items-center gap-1">
                          {disabled && <span className="material-symbols-outlined text-[10px]">lock</span>}
                          {t}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4">
                <Field label="Address Line 1" required theme={theme}>
                  <input className={inputClass} spellCheck placeholder="Flat/House No, Building Name" value={formData.line1} onChange={(e) => onChange('line1', e.target.value)} />
                </Field>
                <Field label="Address Line 2" theme={theme}>
                  <input className={inputClass} spellCheck placeholder="Street, Area Name" value={formData.line2} onChange={(e) => onChange('line2', e.target.value)} />
                </Field>

                <div className="grid grid-cols-2 gap-4">
                  <Field label="Floor / Apt" theme={theme}>
                    <input className={inputClass} spellCheck placeholder="e.g. 4th Floor" value={formData.floor} onChange={(e) => onChange('floor', e.target.value)} />
                  </Field>
                  <Field label="Landmark" theme={theme}>
                    <input className={inputClass} spellCheck placeholder="Near Temple/Gym" value={formData.landmark} onChange={(e) => onChange('landmark', e.target.value)} />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <Field label="Pincode" required theme={theme}>
                    <input className={inputClass} spellCheck={false} inputMode="numeric" placeholder="6-digit ZIP" value={formData.pincode} onChange={(e) => onChange('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))} />
                  </Field>
                  <Field label="City" theme={theme}>
                    <input className={inputClass} spellCheck placeholder="City Name" value={formData.city} onChange={(e) => onChange('city', e.target.value)} />
                  </Field>
                </div>

                <Field label="State" theme={theme}>
                  <input className={inputClass} spellCheck placeholder="State Name" value={formData.state} onChange={(e) => onChange('state', e.target.value)} />
                </Field>
              </div>
            </div>

            {/* Footer (fixed, always visible) */}
            <div className="shrink-0 px-8 pt-4 pb-6 border-t border-slate-100 bg-white/95 backdrop-blur">
              <button
                type="button"
                onClick={onSave}
                disabled={!canSave}
                className="w-full bg-black text-white py-5 rounded-[1.5rem] font-black text-[10px] uppercase tracking-widest shadow-xl shadow-black/20 hover:shadow-black/30 transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100"
              >
                {isSaving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default AddressFormModal;
