// src/utils/logger.js
const fs = require('fs');
const fsPromises = require('fs').promises;
const path = require('path');
const { format } = require('date-fns');
const { formatNYTime } = require('./helpers');

const LOGS_DIR = path.join(__dirname, '../../logs');
function getLogDir() {
  const DATE_FOLDER = formatNYTime(new Date()).split(' ')[0];
  return path.join(LOGS_DIR, DATE_FOLDER);
}
// success log
function getSuccessLogPath() {
  return path.join(getLogDir(), 'etixsync.log');
}
// Error sync log
function getErrorSyncLogPath() {
  return path.join(getLogDir(), 'etix-error-sync.log');
}

async function ensureLogDir() {
  await fsPromises.mkdir(getLogDir(), { recursive: true });
}

// === SYNC STATS (SUCCESS) ===
let syncStats = {
  etix: { orgs: 0, activities: 0, tickets: 0, contacts: 0, orders: 0, visits: 0 },
  hubspot: { contacts: 0, visits: 0, failedContacts: 0, failedVisits: 0 },
  startTime: null,
  currentOrg: null,
  currentPerformance: null
};

// === SYNC STATS (ERROR) ===
let errorSyncStats = {
  startTime: null,
  currentOrderId: null,
  etix: { success: 0, failed: 0 },
  hubspot: { success: 0, failed: 0 },
  totalEtix: 0,
  totalHubspot: 0
};

// === SUCCESS LOG FUNCTIONS ===
function startSync() {
  syncStats.startTime = new Date();
  const header = `\n${'='.repeat(50)}\nStarting sync: ${formatNYTime(syncStats.startTime)}\n${'='.repeat(50)}\n`;
  try {
    fs.appendFileSync(getSuccessLogPath(), header, 'utf8');
  } catch (err) {
    // Silently handle errors
  }
  console.log(header.trim());
}

async function logSuccess(data) {
  await ensureLogDir();
  const timestamp = formatNYTime(new Date());
  const line = `[${timestamp}] SUCCESS ${data.endpoint || 'unknown'}: ${data.message || ''}\n`;
  await fsPromises.appendFile(getSuccessLogPath(), line);
  console.log(line.trim());
}

function logOrgStart(orgName, orgId) {
  syncStats.currentOrg = { name: orgName, id: orgId };
  const line = `\n\nStart Etix Org: ${orgName} ${orgId}\n`;
  try {
    // Ensure directory exists before writing
    fs.mkdirSync(getLogDir(), { recursive: true });
    fs.appendFileSync(getSuccessLogPath(), line, 'utf8');
  } catch (err) {
    console.error('Error writing org start log:', err.message);
  }
  console.log(line.trim());
}

function logPerformanceStart(perfName, perfId) {
  syncStats.currentPerformance = { name: perfName, id: perfId };
  const line = `\nStart Performance: ${perfName} ${perfId}\n`;
  try {
    // Ensure directory exists before writing
    fs.mkdirSync(getLogDir(), { recursive: true });
    fs.appendFileSync(getSuccessLogPath(), line, 'utf8');
  } catch (err) {
    console.error('Error writing performance start log:', err.message);
  }
  console.log(line.trim());
}

function logOrderDateRange(minDate, maxDate) {
  const line = `getOrdersForEvent: ${minDate} ${maxDate}\n`;
  try {
    fs.appendFileSync(getSuccessLogPath(), line, 'utf8');
  } catch (err) {
    // Silently handle errors
  }
  console.log(line.trim());
}

function logOrderDetails(order, hsContactId, visitIds) {
  const etixOrderId = order.orderId;
  const etixContactId = order.customer?.id;
  const etixTicketIds = order.tickets?.map(t => t.id).join(',') || 'none';
  const hsVisitIds = Array.isArray(visitIds) ? visitIds.join(',') : visitIds;
  const line = `Etix OrderID: ${etixOrderId}, Etix Contact ID: ${etixContactId}, Etix Tickets ID: ${etixTicketIds}, HS ContactID: ${hsContactId}, HS VisitID: ${hsVisitIds}\n`;
  try {
    fs.appendFileSync(getSuccessLogPath(), line, 'utf8');
  } catch (err) {
    // Silently handle errors
  }
  console.log(line.trim());
}

function logOrderSummary(orderCount, etixContactCount, hsContactCount, etixVisitCount, hsVisitCount) {
  const line = `Etix Order: ${orderCount}, Etix Contact: ${etixContactCount}, HS Contact: ${hsContactCount}, Etix Tickets: ${etixVisitCount}, HS Visit: ${hsVisitCount}\n`;
  try {
    fs.appendFileSync(getSuccessLogPath(), line, 'utf8');
  } catch (err) {
    // Silently handle errors
  }
  console.log(line.trim());
}

function logOrgEnd() {
  if (syncStats.currentOrg) {
    const line = `End Org ${syncStats.currentOrg.name} ${syncStats.currentOrg.id}\n`;
    try {
      fs.appendFileSync(getSuccessLogPath(), line, 'utf8');
    } catch (err) {
      // Silently handle errors
    }
    console.log(line.trim());
    syncStats.currentOrg = null;
  }
}

function updateStats(type, key, value = 1) {
  if (type === 'etix') syncStats.etix[key] += value;
  if (type === 'hubspot') syncStats.hubspot[key] += value;
}

function endSync() {
  const endTime = new Date();
  const duration = ((endTime - syncStats.startTime) / 1000).toFixed(2);
  const summary = `
Success Etix
Organization Total - ${syncStats.etix.orgs}
Contact Total - ${syncStats.etix.contacts}
Activity - ${syncStats.etix.activities}
Ticket/Visit - ${syncStats.etix.tickets}
Success HubSpot
Total Contact Created - ${syncStats.hubspot.contacts} Total Visit Created - ${syncStats.hubspot.visits}
Failed Contact - ${syncStats.hubspot.failedContacts} Failed Visit - ${syncStats.hubspot.failedVisits}
Ending Sync in ${duration}s at ${formatNYTime(endTime)}
${'='.repeat(50)}\n`;
  try {
    fs.appendFileSync(getSuccessLogPath(), summary, 'utf8');
  } catch (err) {
    // Silently handle errors
  }
  console.log(summary.trim());
  // Reset
  Object.keys(syncStats.etix).forEach(k => syncStats.etix[k] = 0);
  Object.keys(syncStats.hubspot).forEach(k => syncStats.hubspot[k] = 0);
  syncStats.startTime = null;
  syncStats.currentOrg = null;
  syncStats.currentPerformance = null;
}

// === ERROR SYNC LOG FUNCTIONS ===
function startErrorSync() {
  errorSyncStats.startTime = new Date();
  const header = `Starting Error sync: ${formatNYTime(errorSyncStats.startTime)}\n\n`;
  fs.appendFile(getErrorSyncLogPath(), header).catch(() => {});
  console.log(header.trim());
}

function setCurrentOrder(orderId) {
  errorSyncStats.currentOrderId = orderId;
  const line = `order id - ${orderId}\n`;
  fs.appendFile(getErrorSyncLogPath(), line).catch(() => {});
  console.log(line.trim());
}

function incrementErrorStat(type, status) {
  if (!['etix', 'hubspot'].includes(type)) return;
  if (!['success', 'failed'].includes(status)) return;

  errorSyncStats[type][status] += 1;
  errorSyncStats[`total${type.charAt(0).toUpperCase() + type.slice(1)}`] += 1;
}

function endErrorSync() {
  const endTime = new Date();
  const duration = ((endTime - errorSyncStats.startTime) / 1000).toFixed(2);

  const summary = `
total etix - ${errorSyncStats.totalEtix} success - ${errorSyncStats.etix.success} failed - ${errorSyncStats.etix.failed}
total Hs - ${errorSyncStats.totalHubspot} success - ${errorSyncStats.hubspot.success} failed - ${errorSyncStats.hubspot.failed}

Ending Error Sync in ${duration}s at ${formatNYTime(endTime)}
${'='.repeat(35)}\n`;

  fs.appendFile(getErrorSyncLogPath(), summary).catch(() => {});
  console.log(summary.trim());

  // Reset
  errorSyncStats = {
    startTime: null,
    currentOrderId: null,
    etix: { success: 0, failed: 0 },
    hubspot: { success: 0, failed: 0 },
    totalEtix: 0,
    totalHubspot: 0
  };
}

// Export all
module.exports = {
  // Success sync
  startSync,
  logSuccess,
  updateStats,
  endSync,
  logOrgStart,
  logPerformanceStart,
  logOrderDateRange,
  logOrderDetails,
  logOrderSummary,
  logOrgEnd,
  getSyncStats: () => syncStats,

  // Error sync
  startErrorSync,
  setCurrentOrder,
  incrementErrorStat,
  endErrorSync,
  ensureLogDir
};