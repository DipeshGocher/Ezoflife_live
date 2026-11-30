import Ticket from '../models/Ticket.js';

/**
 * Tickets created before the notification bubbles existed have no `awaiting` marker (and some no `userType`),
 * so a reply support had already sent never raised a bubble for the vendor / customer / supplier.
 *
 * This works the marker out from what is already stored, once, when the server starts:
 *   - resolved / closed                     -> 'None'      (nobody owes anything)
 *   - the last message was written by admin -> 'Requester' (support answered; the requester has not acted yet)
 *   - anything else                          -> 'Admin'     (the requester wrote last, so admin owes a reply)
 *
 * It only touches tickets that have no value yet, so it is safe to run on every start and never overrides a
 * marker the app has already set.
 */
export const backfillTicketMarkers = async () => {
    const tickets = Ticket.collection;

    // Who raised it: older tickets only recorded the vendor / supplier in their own field.
    const vendorType = await tickets.updateMany({ userType: { $exists: false }, vendor: { $ne: null } }, { $set: { userType: 'Vendor' } });
    const supplierType = await tickets.updateMany({ userType: { $exists: false }, supplier: { $ne: null } }, { $set: { userType: 'Supplier' } });
    const customerType = await tickets.updateMany({ userType: { $exists: false } }, { $set: { userType: 'Customer' } });

    const awaiting = await tickets.updateMany(
        { awaiting: { $exists: false } },
        [{
            $set: {
                awaiting: {
                    $switch: {
                        branches: [
                            { case: { $in: ['$status', ['Resolved', 'Closed']] }, then: 'None' },
                            { case: { $eq: [{ $arrayElemAt: ['$messages.senderRole', -1] }, 'Admin'] }, then: 'Requester' }
                        ],
                        default: 'Admin'
                    }
                }
            }
        }]
    );

    return {
        userTypeFixed: vendorType.modifiedCount + supplierType.modifiedCount + customerType.modifiedCount,
        awaitingFilled: awaiting.modifiedCount
    };
};
