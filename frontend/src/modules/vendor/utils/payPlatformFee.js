import { b2bOrderApi } from '../../../lib/api';

const loadRazorpayScript = () => new Promise((resolve) => {
  if (window.Razorpay) return resolve(true);
  const script = document.createElement('script');
  script.src = 'https://checkout.razorpay.com/v1/checkout.js';
  script.onload = () => resolve(true);
  script.onerror = () => resolve(false);
  document.body.appendChild(script);
});

/**
 * Open Razorpay for the platform fee of an order that is still "Awaiting Fee Payment" (an abandoned checkout, or a
 * repeat order that was placed automatically). Resolves to 'paid', 'dismissed' or 'failed'; throws if the server
 * refuses (e.g. the order is no longer waiting for payment).
 */
export const payPlatformFee = async (order, vendor = {}) => {
  const checkout = await b2bOrderApi.getFeeCheckout(order._id);
  if (!(await loadRazorpayScript())) return 'failed';

  return new Promise((resolve) => {
    const razorpay = new window.Razorpay({
      key: checkout.razorpayKeyId || import.meta.env.VITE_RAZORPAY_KEY_ID,
      amount: Math.round(checkout.platformFeeAmount * 100),
      currency: 'INR',
      name: 'SPINZYT',
      description: 'B2B Procurement Platform Fee',
      order_id: checkout.razorpayOrderId,
      handler: async (payment) => {
        try {
          await b2bOrderApi.verifyPlatformFeePayment({
            razorpay_order_id: payment.razorpay_order_id,
            razorpay_payment_id: payment.razorpay_payment_id,
            razorpay_signature: payment.razorpay_signature,
            orderIds: checkout.orderIds,
          });
          resolve('paid');
        } catch {
          resolve('failed');
        }
      },
      prefill: { name: vendor.displayName || vendor.name || '', email: vendor.email || '', contact: vendor.phone || '' },
      theme: { color: '#0f172a' },
      modal: { ondismiss: () => resolve('dismissed') },
    });
    razorpay.open();
  });
};
