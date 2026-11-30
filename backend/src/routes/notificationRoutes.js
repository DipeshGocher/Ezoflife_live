import express from 'express';
import { getNotifications, markAsRead, clearAll, broadcastNotification } from '../controllers/notificationController.js';
import { verifyAdmin, verifyUser } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', verifyUser, getNotifications);
router.patch('/:id/read', verifyUser, markAsRead);
router.delete('/clear', verifyUser, clearAll);

// Admin only: send a real message to a whole audience (optionally with a promo code).
router.post('/broadcast', verifyAdmin, broadcastNotification);

export default router;
