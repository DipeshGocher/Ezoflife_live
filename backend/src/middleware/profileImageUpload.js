import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryStorage } from 'multer-storage-cloudinary';
import './upload.js'; // configures the shared cloudinary client (credentials from .env)

/**
 * Profile photo upload (customer, vendor, supplier).
 *
 * Unlike the generic document upload this accepts ONLY a small JPG/PNG and fails
 * with a clear 400 (not a 500 from Cloudinary) for anything else, so the app can
 * tell the person exactly what to fix.
 */
export const MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_PROFILE_IMAGE_TYPES = ['image/jpeg', 'image/png'];

const storage = new CloudinaryStorage({
    cloudinary,
    params: async (req) => ({
        folder: 'ezoflife/profile',
        resource_type: 'image',
        allowed_formats: ['jpg', 'jpeg', 'png'],
        public_id: `${req.params.id}-${Date.now()}`,
        // Keep photos light: nobody needs more than 600px for an avatar.
        transformation: [{ width: 600, height: 600, crop: 'limit', quality: 'auto' }],
    }),
});

const uploader = multer({
    storage,
    limits: { fileSize: MAX_PROFILE_IMAGE_BYTES, files: 1 },
    fileFilter: (req, file, cb) => {
        if (ALLOWED_PROFILE_IMAGE_TYPES.includes(file.mimetype)) return cb(null, true);
        return cb(Object.assign(new Error('Only JPG or PNG images are allowed'), { code: 'INVALID_IMAGE_TYPE' }));
    },
});

export const profileImageUpload = (req, res, next) => {
    uploader.single('image')(req, res, (err) => {
        if (!err) return next();
        if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ message: 'Image must be 5 MB or smaller' });
        if (err.code === 'INVALID_IMAGE_TYPE') return res.status(400).json({ message: err.message });
        if (err.code === 'LIMIT_UNEXPECTED_FILE') return res.status(400).json({ message: 'Send exactly one image in the "image" field' });
        console.error('Profile image upload failed:', err.message);
        return res.status(502).json({ message: 'Could not upload the image right now. Please try again.' });
    });
};
