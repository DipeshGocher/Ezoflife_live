// The categories a person can pick when raising a support request. Each one is a value the server accepts
// (backend/src/models/Ticket.js TICKET_CATEGORIES); anything else would be stored as "Others".
export const SUPPORT_CATEGORIES = ['Technical Issue', 'Billing & Payments', 'Onboarding Help', 'Service Quality', 'Others'];
// Vendors can also raise a problem about an order.
export const VENDOR_SUPPORT_CATEGORIES = ['Technical Issue', 'Billing & Payments', 'Onboarding Help', 'Order Dispute', 'Service Quality', 'Others'];
export const SUBJECT_MAX = 150;
