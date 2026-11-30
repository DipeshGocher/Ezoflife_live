import express from 'express';
import { 
    getAllServices, 
    createService, 
    updateService, 
    deleteService 
} from '../controllers/serviceController.js';
import { verifyAdmin, verifyAdminOrVendor, verifyUser } from '../middleware/authMiddleware.js';
import { getAvailableServices, requestCatalogService, getMyServiceRequests } from '../controllers/vendorServiceCatalogController.js';

const router = express.Router();

// Publicly available
router.get('/', getAllServices);

// Vendor: browse the live catalogue, ask to provide a service, follow the status of every request
router.get('/vendor/available', verifyUser, getAvailableServices);
router.get('/vendor/requests', verifyUser, getMyServiceRequests);
router.post('/vendor/request', verifyUser, requestCatalogService);

// Service modification routes (accessible to admins, and vendors for their custom services)
router.post('/', verifyAdminOrVendor, createService);
router.put('/:id', verifyAdminOrVendor, updateService);
router.delete('/:id', verifyAdminOrVendor, deleteService);


export default router;
