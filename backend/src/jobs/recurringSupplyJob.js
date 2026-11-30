import cron from 'node-cron';
import { runRecurringSupplyPass } from '../services/recurringSupply.js';

/**
 * Every hour: place the repeat supply orders that have come due.
 * Off under NODE_ENV=test (tests trigger a pass explicitly).
 */
export const startRecurringSupplyJob = () => {
    if (process.env.NODE_ENV === 'test') return;
    let running = false;
    cron.schedule('10 * * * *', async () => {
        if (running) return;
        running = true;
        try {
            const summary = await runRecurringSupplyPass();
            if (summary.due) console.log('🔁 [RECURRING_SUPPLY]', summary);
        } catch (error) {
            console.error('❌ [RECURRING_SUPPLY] pass failed:', error.message);
        } finally {
            running = false;
        }
    });
};
