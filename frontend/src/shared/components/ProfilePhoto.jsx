import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { authApi } from '../../lib/api';
import { validateProfileImage, syncStoredUser } from '../../lib/profilePhoto';

/** Neutral silhouette shown until the person adds their own photo (no stock photo of a stranger). */
const Silhouette = () => (
  <svg viewBox="0 0 100 100" className="w-full h-full text-slate-300" aria-hidden="true" data-testid="photo-placeholder">
    <rect width="100" height="100" className="fill-slate-100" />
    <circle cx="50" cy="38" r="17" fill="currentColor" />
    <path d="M14 100c0-20 16-34 36-34s36 14 36 34z" fill="currentColor" />
  </svg>
);

/**
 * The profile picture, with a pencil button on it. Choosing a photo from the device
 * shows a preview with Save / Cancel; Save uploads it and updates every cached copy
 * of the account. Used on the customer, vendor and supplier profile pages — the photo
 * is never asked for during registration.
 *
 *   <ProfilePhoto user={user} onUpdated={setUser} sizeClass="w-24 h-24" roundedClass="rounded-3xl" />
 */
const ProfilePhoto = ({
  user,
  onUpdated,
  editable = true,
  sizeClass = 'w-20 h-20',
  roundedClass = 'rounded-[1.8rem]',
  className = '',
  children, // extra badges rendered on the photo corner (e.g. verified tick)
}) => {
  const inputRef = useRef(null);
  const [pending, setPending] = useState(null); // { file, url }
  const [saving, setSaving] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => () => { if (pending?.url) URL.revokeObjectURL(pending.url); }, [pending]);
  useEffect(() => { setImageFailed(false); }, [user?.image]);

  const userId = user?._id || user?.id;
  const shown = pending?.url || (!imageFailed && user?.image) || '';

  const choose = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // so choosing the same file again still fires
    if (!file) return;
    const problem = validateProfileImage(file);
    if (problem) { toast.error(problem); return; }
    setPending({ file, url: URL.createObjectURL(file) });
  };

  const cancel = () => setPending(null);

  const save = async () => {
    if (!pending || !userId) return;
    setSaving(true);
    try {
      const form = new FormData();
      form.append('image', pending.file);
      const updated = await authApi.updateProfileImage(userId, form);
      syncStoredUser(updated);
      onUpdated?.(updated);
      setPending(null);
      toast.success('Profile photo updated');
    } catch (err) {
      toast.error(err?.message || 'Could not update your photo. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`inline-flex flex-col items-start gap-2 ${className}`}>
      <div className="relative">
        <div className={`${sizeClass} ${roundedClass} bg-slate-100 border-2 border-white shadow-lg overflow-hidden`} data-testid="profile-photo">
          {shown ? (
            <img src={shown} alt="Profile" onError={() => setImageFailed(true)} className="w-full h-full object-cover" />
          ) : (
            <Silhouette />
          )}
        </div>

        {editable && (
          <>
            <input ref={inputRef} type="file" accept="image/png,image/jpeg" className="hidden" data-testid="profile-photo-input" onChange={choose} />
            <button
              type="button"
              aria-label="Edit profile photo"
              data-testid="profile-photo-edit"
              onClick={() => inputRef.current?.click()}
              disabled={saving}
              className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-full bg-slate-950 text-white border-2 border-white shadow-md flex items-center justify-center active:scale-95 transition-transform disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">edit</span>
            </button>
          </>
        )}
        {children}
      </div>

      {pending && (
        <div className="flex items-center gap-2" data-testid="profile-photo-actions">
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="px-4 py-1.5 rounded-lg bg-slate-950 text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            onClick={cancel}
            disabled={saving}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-500 text-[10px] font-black uppercase tracking-widest disabled:opacity-60"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
};

export default ProfilePhoto;
