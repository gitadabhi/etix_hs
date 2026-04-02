// etixsync.js
require('dotenv').config();
const {
  getActivities,
  getOrdersForEvent,
} = require('./src/etix/activities');

const {
  findContactByEmail,
  createContact,
  updateContact,
} = require('./src/hubspot/contacts');

const {
  findCustomByTicketId,
  createVisitInHubspot,
  updateVisitInHubspot,
} = require('./src/hubspot/customObjects');

/* --------------------------------------------------------------
   IMPORTANT: import **all three** helpers from mysqlLogger
   -------------------------------------------------------------- */
const {
  success,
  error,
  findExistingError,          
} = require('./src/utils/mysqlLogger');

const {
  startSync,
  logSuccess,
  updateStats,
  endSync,
  logOrgStart,
  logPerformanceStart,
  logOrderDateRange,
  logOrderSummary,
  logOrderDetails,
  logOrgEnd,
  getSyncStats,
} = require('./src/utils/logger');

const { sendSuccessSummaryNotification } = require('./src/utils/notify');
const { formatNYTime } = require('./src/utils/helpers');

/* --------------------------------------------------------------
   GLOBAL counters
   -------------------------------------------------------------- */
global.callCount = 0;
let failedSyncTicketIds = [];



/* --------------------------------------------------------------
   Map Etix → HubSpot contact
   -------------------------------------------------------------- */
function mapContact(c) {
  return {
    firstname:  c.firstName ?? '',
    lastname:   c.lastName ?? '',
    email:      c.email ?? '',
    address:    `${c.address1 ?? ''} ${c.address2 ?? ''}`.trim(),
    city:       c.city ?? '',
    state:      c.state ?? '',
    zip:        c.zip ?? '',
    country:    c.country ?? '',
    // phone:      c.dayPhone ?? '',
    mobilephone: c.dayPhone ?? ''
  };
}


/* --------------------------------------------------------------
   MAIN SYNC
   -------------------------------------------------------------- */
async function syncEtix() {
  /* --------------------------------------------------------------
   Start logging
   -------------------------------------------------------------- */
startSync();
  let totalProcessedOrders   = 0;
  let totalProcessedContacts = 0;
  let totalCreatedVisits     = 0;
  let totalFailedContacts    = 0;
  let totalFailedVisits      = 0;

  try {
    const venues = await getActivities();
    updateStats('etix', 'orgs', venues.length);
    const contactCache = new Map();

    for (const venue of venues) {
      const orgName = venue.name || 'Unknown Org';
      const orgId   = venue.id   || 'unknown';
      logOrgStart(orgName, orgId);

      for (const activity of venue.activities ?? []) {
        // for (const activity of (venue.activities ?? []).slice(0, 1)) { // Process only first activity for testing

        const perfName = activity.name || 'Unknown Performance';
        const perfId   = activity.id   || 'unknown';
        logPerformanceStart(perfName, perfId);
        updateStats('etix', 'activities', 1);

        /* ---- per-performance counters ---- */
        let perfOrderCount       = 0;
        let perfEtixContactCount = 0;
        let perfHsContactCount   = 0;
        let perfEtixVisitCount   = 0;
        let perfHsVisitCount     = 0;
        let perfCreatedVisits    = 0;

        const orders = await getOrdersForEvent(activity.id, logOrderDateRange);
        perfOrderCount = orders.length;        
        totalProcessedOrders += perfOrderCount;
        
        console.log(`DEBUG: Processing ${orders.length} orders for performance ${perfId}`);

        for (const order of orders) {
          const c = order.customer?.contact;
          console.log(`DEBUG: Order ${order.orderId} - has email: ${!!c?.email}, email: ${c?.email}`);
          if (!c?.email) {
            console.log(`DEBUG: Skipping order ${order.orderId} - no email`);
            continue;
          }
          const email = c.email.toLowerCase();

          /* ---------- CONTACT ---------- */
          if (!contactCache.has(email)) {
            updateStats('etix', 'contacts', 1);
            perfEtixContactCount++;
          }

          let contactId = contactCache.get(email);
          if (!contactId) {
            const existing = await findContactByEmail(email);
            global.callCount++;

            if (existing?.id) {
              contactId = existing.id;
              const updateRes = await updateContact(contactId, mapContact(c), String(order.orderId ?? order.id));
              global.callCount++;

              if (updateRes) {
                perfHsContactCount++;
              } else {
                totalFailedContacts++;
              }
            } else {
              contactId = await createContact(mapContact(c), String(order.orderId ?? order.id));
              global.callCount++;

              if (contactId) {
                totalProcessedContacts++;
                perfHsContactCount++;
              } else {
                totalFailedContacts++;
              }
            }
            if (contactId) contactCache.set(email, contactId);
          }

          /* ---------- TICKETS / VISITS ---------- */
          const visitIds = [];
          for (const ticket of order.tickets ?? []) {
          // for (const ticket of (order.tickets ?? []).slice(0, 1)) { // Process only first ticket for testing

            const ticketId = String(ticket.id);
            const orderId = String(ticket.orderId ?? order.id);

            updateStats('etix', 'tickets', 1);
            perfEtixVisitCount++;

            const existing = await findCustomByTicketId(ticketId);
            global.callCount++;

            const visitPayload = {
              event_name:    activity.name,
              ticket_id_unique:     ticketId,
              order_id:      orderId,
              event_id:      String(activity.id),
              serial_number: ticket.serialNumber ?? '',
              visit_date:    activity.startTime,
            };

            let visitId;
            if (existing?.id) {
              const updateRes = await updateVisitInHubspot(existing.id, visitPayload, orderId);
              visitId = existing.id;

              if (updateRes) {
                perfHsVisitCount++;
              } else {
                totalFailedVisits++;
                failedSyncTicketIds.push(ticketId);
              }
            } else {
              visitId = await createVisitInHubspot(visitPayload, contactId, failedSyncTicketIds, orderId);
              if (!visitId) {
                totalFailedVisits++;
                failedSyncTicketIds.push(ticketId);
              } else {
                perfHsVisitCount++;
                perfCreatedVisits++;
                totalCreatedVisits++;
              }
            }
            if (visitId) visitIds.push(visitId);
          }

          logOrderDetails(order, contactId, visitIds);
        }

        logOrderSummary(
          perfOrderCount,
          perfEtixContactCount,
          perfHsContactCount,
          perfEtixVisitCount,
          perfHsVisitCount
        );
      }
      logOrgEnd();
    }

    await logSuccess({
      endpoint: 'SYNC_DONE',
      message: `${totalCreatedVisits} Visit${totalCreatedVisits === 1 ? '' : 's'} → Contact linked!`,
      processed_orders:   totalProcessedOrders,
      processed_contacts: totalProcessedContacts,
      processed_visits:   totalCreatedVisits,
      call_count:         global.callCount,
    });
  } catch (e) {
    console.error('FATAL ERROR →', e.message);
    process.exitCode = 1;
    // process.exit(1);
  } finally {
    updateStats('hubspot', 'contacts', totalProcessedContacts);
    updateStats('hubspot', 'visits',   totalCreatedVisits);
    updateStats('hubspot', 'failedContacts', totalFailedContacts);
    updateStats('hubspot', 'failedVisits',   totalFailedVisits);
    
    // Send Slack success summary notification
    const endTime = new Date();
    const syncStats = getSyncStats();
    const startTime = syncStats.startTime || new Date();
    
    const duration = ((endTime - startTime) / 1000).toFixed(2);
    
    await sendSuccessSummaryNotification(
      formatNYTime(startTime),
      formatNYTime(endTime),
      duration,
      {
        totalProcessedContacts,
        totalCreatedVisits,
        totalFailedContacts,
        totalFailedVisits
      }
    );
    
    endSync();
  }
}

module.exports = { mapContact, syncEtix };