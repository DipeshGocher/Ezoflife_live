/** Rules for a profile photo. Kept in step with backend/src/middleware/profileImageUpload.js. */
export const MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_PROFILE_IMAGE_TYPES = ['image/jpeg', 'image/png'];

/** Returns a human message when the file cannot be used, otherwise null. */
export const validateProfileImage = (file) => {
  if (!file) return 'Choose a photo first';
  if (!ALLOWED_PROFILE_IMAGE_TYPES.includes(file.type)) return 'Only JPG or PNG photos are allowed';
  if (file.size > MAX_PROFILE_IMAGE_BYTES) return 'Photo must be 5 MB or smaller';
  if (file.size === 0) return 'That file is empty';
  return null;
};

const STORAGE_KEYS = ['user', 'userData', 'vendorData', 'supplierData'];

/**
 * After the server returns the updated account, refresh every cached copy of the
 * logged-in user, so the new photo shows on every screen without a reload.
 * Only keys that already exist are touched (never creates a session).
 */
export const syncStoredUser = (updated) => {
  if (!updated) return;
  for (const key of STORAGE_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const merged = parsed && parsed.user ? { ...parsed, user: { ...parsed.user, ...updated } } : { ...parsed, ...updated };
      localStorage.setItem(key, JSON.stringify(merged));
    } catch { /* an unreadable cache entry is not worth failing the save for */ }
  }
};

export const GENDER_OPTIONS = ['Male', 'Female'];
