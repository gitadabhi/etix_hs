// etix-error-sync.js
require('dotenv').config();
const { pool } = require('./src/utils/mysqlLogger');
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
const { fetchOrder } = require('./src/etix/client');
const { getActivitiesCache } = require('./src/etix/activities');
const { mapContact } = require('./etixsync');
const { format } = require('date-fns');
const { formatNYTime } = require('./src/utils/helpers');
const fs = require('fs').promises;
const path = require('path');
const slackNotify = require('slack-notify');
const { sendBatchAlertIfNeeded } = require('./src/utils/notify');

// GLOBAL: Collect orders that hit 4 failed attempts
global.batchAlertOrders = new Set();

// SLACK
const slack = process.env.SLACK_WEBHOOK_URL ? slackNotify(process.env.SLACK_WEBHOOK_URL) : null;

// LOGGING
const LOGS_DIR = path.join(__dirname, 'logs');
function getLogDir() {
  const DATE_FOLDER = formatNYTime(new Date()).split(' ')[0];
  return path.join(LOGS_DIR, DATE_FOLDER);
}
function getErrorLogPath() {
  return path.join(getLogDir(), 'etix-error-sync.log');
}

async function ensureLogDir() {
  await fs.mkdir(getLogDir(), { recursive: true });
}

let errorSync = {
  startTime: null,
  totalProcessed: 0,
  totalSolved: 0,
  etix: { total: 0, success: 0, failed: 0 },
  hubspot: { total: 0, success: 0, failed: 0 },
  orderStatus: new Map()
};

async function appendLog(line) {
  await ensureLogDir();
  await fs.appendFile(getErrorLogPath(), line + '\n').catch(() => {});
  console.log(line);
}

function getActionText(endpoint) {
  const map = {
    'contact/create': 'hs contact add',
    'contact/update': 'hs contact update',
    'visit/create': 'hs visit add',
    'visit/update': 'hs visit update',
    'token_refresh': 'etix auth',
    'orders/fetch': 'etix order fetch',
  };
  return map[endpoint] || `unknown ${endpoint}`;
}

async function startErrorSync() {
  await ensureLogDir();
  // Reset stats for each run
  errorSync = {
    startTime: new Date(),
    totalProcessed: 0,
    totalSolved: 0,
    etix: { total: 0, success: 0, failed: 0 },
    hubspot: { total: 0, success: 0, failed: 0 },
    orderStatus: new Map()
  };
  const header = `Starting Error sync: ${formatNYTime(errorSync.startTime)}\n`;
  await appendLog(header);
}

async function logOrderStatus(orderId, success, endpoint) {
  const displayId = orderId || '—';
  const status = success ? 'success' : 'failed';
  const action = getActionText(endpoint);
  // Dedupe per order+endpoint+status within one run
  const key = `${displayId}|${endpoint}|${status}`;
  if (errorSync.orderStatus.has(key)) return;
  const line = `order id - ${displayId} ${action} ${status}`;
  await appendLog(line);
  errorSync.orderStatus.set(key, true);

  const isHubspot = endpoint.includes('contact') || endpoint.includes('visit');
  const type = isHubspot ? 'hubspot' : 'etix';
  errorSync[type].total += 1;
  errorSync[type][success ? 'success' : 'failed'] += 1;
  errorSync.totalProcessed += 1;
  if (success) errorSync.totalSolved += 1;
}


async function endErrorSync() {
  await sendBatchAlertIfNeeded(); // ONE CLEAN ALERT

  const endTime = new Date();
  const duration = ((endTime - errorSync.startTime) / 1000).toFixed(2);
  const summary = `\n` +
    `total etix - ${errorSync.etix.total} success - ${errorSync.etix.success} failed - ${errorSync.etix.failed}\n` +
    `total Hs   - ${errorSync.hubspot.total} success - ${errorSync.hubspot.success} failed - ${errorSync.hubspot.failed}\n` +
    `Ending Sync in ${duration}s at ${formatNYTime(endTime)}\n` +
    `${'='.repeat(50)}`;
  await appendLog(summary);
}

async function markAsSolved(id) {
  if (!pool) return false;
  try {
    await pool.execute(
      `UPDATE sync_log SET solved = 1, notified = 0, solved_at = NOW(), updated_at = NOW() WHERE id = ? AND solved = 0`,
      [id]
    );
    return true;
  } catch (err) {
    return false;
  }
}

// function objectsDiffer(a, b) {
//   const keysA = Object.keys(a).filter(k => a[k] != null && a[k] !== '');
//   const keysB = Object.keys(b).filter(k => b[k] != null && b[k] !== '');
//   if (keysA.length !== keysB.length) return true;
//   for (const k of keysA) if (a[k] !== b[k]) return true;
//   return false;
// }

async function processErrorRecord(record) {
  const { id, endpoint, contact_id, ticket_id, custom_id, order_id, call_count = 0, request_payload } = record;
  let solved = false;

  try {
    let etixOrder = null;
    if (order_id) {
      etixOrder = await fetchOrder(order_id);
      if (!etixOrder) {
        await logOrderStatus(order_id, false, endpoint);
        return { solved: false };
      }
    }

    if (endpoint === 'contact/create') {
      let contactData = {};
      if (etixOrder?.customer?.contact) {
        contactData = mapContact(etixOrder.customer.contact);
      } else if (request_payload?.properties) {
        contactData = request_payload.properties;
      } else {
        await logOrderStatus(order_id, false, endpoint);
        return { solved: false };
      }
      if (!contactData.email) {
        await logOrderStatus(order_id, false, endpoint);
        return { solved: false };
      }
      const existing = await findContactByEmail(contactData.email);      
      
      if (existing) {
        // const hsContact = {
        //   firstname: existing.properties.firstname || '',
        //   lastname: existing.properties.lastname || '',
        //   mobilephone: existing.properties.mobilephone || '',
        //   address: existing.properties.address || '',
        //   city: existing.properties.city || '',
        //   state: existing.properties.state || '',
        //   zip: existing.properties.zip || '',
        //   country: existing.properties.country || '',
        // };
        // if (!objectsDiffer(contactData, hsContact)) {
        //   solved = true;
        // } else {
        //   solved = !!(await updateContact(existing.id, contactData, order_id));
        // }
        solved = !!(await updateContact(existing.id, contactData, order_id));
      } else {
        const hsId = await createContact(contactData, order_id);
        solved = !!hsId;
      }
    }

    else if (endpoint === 'contact/update') {
      if (!contact_id) return { solved: false };
      const payload = request_payload?.properties || {};
           
      if (etixOrder?.customer?.contact) {
        const fresh = mapContact(etixOrder.customer.contact);
        // if (!objectsDiffer(payload, fresh)) {
        //   solved = true;
        // } else {
        //   solved = !!(await updateContact(contact_id, fresh, order_id));
        // }
          solved = !!(await updateContact(contact_id, fresh, order_id));

      } else {
        solved = !!(await updateContact(contact_id, payload, order_id));
      }
    }

    else if (endpoint === 'visit/create') {
     
      const tickets = etixOrder?.tickets ?? [];
      const ticket = tickets.find(t => String(t.id) === String(ticket_id));
      if (!etixOrder || tickets.length === 0 || !ticket) {
        await logOrderStatus(order_id, false, endpoint);
        return { solved: false };
      }
      const activities = await getActivitiesCache();
      const activity = activities[ticket.eventId] || {};
      const visitData = {
        ticket_id_unique: String(ticket.id),
        order_id: String(etixOrder.orderId || etixOrder.id),
        event_name: activity.name || '',
        event_id: String(ticket.eventId),
        serial_number: ticket.serialNumber || '',
        visit_date: activity.startTime || ''
      };

      const existingVisit = await findCustomByTicketId(visitData.ticket_id_unique);

      if (existingVisit) {
        solved = true;
      } else {

      // Find or create contact using etixOrder email
      let validContactId = contact_id;
      const contactEmail = etixOrder.customer?.contact?.email;
      
      console.log('Looking for contact with email:', contactEmail);
      
      if (!contactEmail) {
        console.log('No email found in etixOrder');
        await logOrderStatus(order_id, false, endpoint);
        return { solved: false };
      }
      
      // Check if contact already exists in HubSpot
      const existingContact = await findContactByEmail(contactEmail);
      
      if (existingContact) {
        validContactId = existingContact.id;
        console.log('Found existing contact:', validContactId);
      } else {
        // Create new contact if not found
        const etixContact = etixOrder?.customer?.contact || null;
        if (!etixContact?.email) {
          console.log('Cannot create contact: missing email in etix order');
          await logOrderStatus(order_id, false, endpoint);
          return { solved: false };
        }
        const contactData = mapContact(etixContact);
        validContactId = await createContact(contactData, order_id);
        console.log('Created new contact:', validContactId);
      }
      
      if (!validContactId) {
        console.log('Failed to find or create contact');
        await logOrderStatus(order_id, false, endpoint);
        return { solved: false };
      }
 
      const result = await createVisitInHubspot(visitData, validContactId, [], order_id);
     
      if (result) {
        solved = true;
      } else {
        solved = false;
      }
      }
    }

    else if (endpoint === 'visit/update') {
      if (!custom_id) return { solved: false };
      
      // Use ticket.id for checking instead of custom_id
      const tickets = etixOrder?.tickets ?? [];
      const selectedTicket = tickets.find(t => String(t.id) === String(ticket_id));
      const ticketId = selectedTicket?.id;
      if (!ticketId) return { solved: false };
      
      const existing = await findCustomByTicketId(String(ticketId));
      if (!existing) {
        console.log('Visit not found for ticket_id:', ticketId);
        await logOrderStatus(order_id, false, endpoint);
        return { solved: false };
      }
      
      const activities = await getActivitiesCache();
      const eventId = selectedTicket?.eventId;
      const activity = activities[eventId] || {};
      const fresh = {
        event_name: activity.name || '',
        visit_date: activity.startTime || '',
        // ticket_id: String(ticketId),
        // order_id: String(etixOrder.orderId || etixOrder.id),
        // event_name: activity.name || '',
        // event_id: String(ticket.eventId),
        // serial_number: ticket.serialNumber || '',
        // visit_date: activity.startTime || ''
      };
      const current = {
        event_name: existing.properties.event_name || '',
        visit_date: existing.properties.visit_date || ''
      };
      // if (!objectsDiffer(fresh, current)) {
      //   solved = true;
      // } else {
      //   solved = !!(await updateVisitInHubspot(existing.id, fresh, order_id));
      // }
        solved = !!(await updateVisitInHubspot(existing.id, fresh, order_id));
    }

    if (solved) {
      await markAsSolved(id); 
      await logOrderStatus(order_id, true, endpoint);
    } else {
      await logOrderStatus(order_id, false, endpoint);
    }

    return { solved };
  } catch (err) {
    console.error('processErrorRecord error:', err);
    await logOrderStatus(order_id, false, endpoint);
    return { solved: false };
  }
}

async function syncEtixErrors() {
  
  const now = formatNYTime(new Date());
  console.log(`\n[${now}] [Error Sync] Starting...`);
  await startErrorSync();

  if (!pool) {
    console.error('Database pool not initialized');
    await endErrorSync();
    return;
  }

  // CLEAR previous alerts
  global.batchAlertOrders.clear();

  const batchLimit = Math.min(Math.max(parseInt(process.env.ERROR_SYNC_LIMIT || process.env.SYNC_BATCH_LIMIT || '1', 10) || 1, 1), 100);
  let lastId = 0;

  while (true) {
    let rows = [];
    try {
      [rows] = await pool.execute(`
        SELECT id, endpoint, contact_id, ticket_id, custom_id, order_id, call_count, request_payload
        FROM sync_log
        WHERE solved = 0
          AND id > ${lastId}
        ORDER BY id ASC
        LIMIT ${batchLimit}
      `);
    } catch (err) {
      console.error('Query failed:', err.message);
      break;
    }

    if (!rows.length) {
      await appendLog('No unsolved errors found.');
      break;
    }

    for (const record of rows) {
      const result = await processErrorRecord(record);
      console.log('Result:', result,'record call_count:',record.call_count,'record order_id:',record.order_id);

      // Extra safety net (batch alert addition also occurs in logError when call_count cycles)
      if (!result.solved && record.call_count >= 4 && record.order_id) {
        console.log('Adding order to batch alert:', record.order_id);
        global.batchAlertOrders.add(String(record.order_id));
      }
    }

    // Advance the cursor to avoid reprocessing the same rows in this run
    lastId = rows[rows.length - 1].id;
  }

console.log('batchAlertOrders content:', Array.from(global.batchAlertOrders));
if (global.batchAlertOrders.size === 0) {
  console.log('batchAlertOrders empty — no Slack alert');
} else {
  console.log(`Will send Slack alert for ${global.batchAlertOrders.size} orders`);
}

await new Promise(resolve => setTimeout(resolve, 3000)); // 3-sec delay
console.log('batchAlertOrders size:', global.batchAlertOrders);

await endErrorSync();

  console.log(`[${formatNYTime(new Date())}] [Error Sync] Complete.`);
}

module.exports = { syncEtixErrors };