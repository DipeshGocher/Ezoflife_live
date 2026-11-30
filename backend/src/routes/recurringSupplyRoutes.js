import express from 'express';
import { verifyUser } from '../middleware/authMiddleware.js';
import * as recurring from '../controllers/recurringSupplyController.js';

const router = express.Router();

router.get('/', verifyUser, recurring.listMyPlans);
router.patch('/:id', verifyUser, recurring.updatePlan);
router.delete('/:id', verifyUser, recurring.cancelPlan);

export default router;
