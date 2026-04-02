// src/utils/mysqlLogger.js
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.MYSQL_HOST || 'localhost',
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || 'rootpass',
  database: process.env.MYSQL_DB || 'hubspot_sync',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

/* -------------------------------------------------
   MARK NOTIFIED (Slack)
   ------------------------------------------------- */
async function markNotified(logId) {
  if (!logId) return;
  try {
    await pool.execute(
      `UPDATE sync_log SET notified = 1, notified_at = NOW() WHERE id = ?`,
      [logId]
    );
  } catch (err) {
    console.error('markNotified failed →', err.message);
  }
}

/* -------------------------------------------------
   FIND EXISTING ERROR
   ------------------------------------------------- */
async function findExistingError(endpoint, identifier) {
  const { field, value } = identifier;
  const conditions = ['endpoint = ?'];
  const params = [endpoint];

  if (field === 'order_id') {
    conditions.push('order_id = ?');
    params.push(value);
  } else {
    conditions.push(`${field} = ?`);
    params.push(value);
  }

  const [rows] = await pool.execute(
    `SELECT id, call_count FROM sync_log
     WHERE ${conditions.join(' AND ')}
     ORDER BY id DESC`,
    params
  );
  return rows;
}

/* -------------------------------------------------
   CLEAN ERROR MESSAGE
   ------------------------------------------------- */
function extractErrorMessage(response) {
  if (!response) return 'Unknown error';
  if (typeof response === 'string') return response;
  if (response.message) return response.message;
  if (response.errors?.[0]?.message) return response.errors[0].message;
  if (response.error) return response.error;
  return JSON.stringify(response);
}

/* -------------------------------------------------
   LOG ERROR – Collect for batch alert when call_count = 4
   ------------------------------------------------- */

async function logError(data) {
  const {
    source_name = 'System',
    endpoint = 'unknown',
    contact_id = null,
    custom_id = null,
    ticket_id = null,
    order_id = null,
    message = 'An error occurred',
    request_payload = null,
    response_payload = null,
    http_code = null,
    api_url = null
  } = data;

  let identifier;
  if(endpoint === 'visit/create' || endpoint === 'visit/update'){
    identifier = { field: 'ticket_id', value: ticket_id };
  }
  else{
    if (order_id) identifier = { field: 'order_id', value: order_id };
    else if (contact_id) identifier = { field: 'contact_id', value: contact_id };
    else if (custom_id) identifier = { field: 'custom_id', value: custom_id };
    else if (ticket_id) identifier = { field: 'ticket_id', value: ticket_id };
    else identifier = { field: 'endpoint', value: endpoint };
  }

  const existingRows = await findExistingError(endpoint, identifier);
  
  const cleanMessage = message && String(message).includes('Property')
    ? extractErrorMessage(response_payload)
    : message;

  const actionValue = api_url || '';

  if (existingRows && existingRows.length > 0) {

    const row = existingRows[0]; // most recent
    const currentCount = row.call_count;
    let newCount = currentCount + 1;
    let shouldNotify = false;
    
    // When it reaches 4 → alert + reset to 1
    if (currentCount >= 3) {
      newCount = 1;
      shouldNotify = true; // alert exactly once when failing the 3rd retry
    }

    const reqPayloadStr = request_payload ? JSON.stringify(request_payload) : null;
    const resPayloadStr = response_payload ? JSON.stringify(response_payload) : null;

    await pool.execute(`
      UPDATE sync_log
         SET call_count = ?,
             message = ?,
             action = ?,
             request_payload = ?,
             response_payload = ?,
             http_code = ?,
             updated_at = NOW(),
             notified = 0,
             notified_at = NULL
       WHERE id = ?
    `, [
      newCount,
      cleanMessage,
      actionValue,
      reqPayloadStr,
      resPayloadStr,
      http_code,
      row.id
    ]);

    // Trigger Slack alert only ONCE per failure cycle (when count was 3 → becomes 1)
    if (shouldNotify && order_id && global.batchAlertOrders) {
      global.batchAlertOrders.add(String(order_id));
    }
    
  } else {
    // First time error
    const [result] = await pool.execute(`
      INSERT INTO sync_log
        (level, source_name, endpoint, action,
         contact_id, custom_id, ticket_id, order_id,
         call_count, message, request_payload, response_payload,
         http_code, solved, notified)
      VALUES ('ERROR', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 0, 0)
    `, [
      source_name,
      endpoint,
      actionValue,
      contact_id,
      custom_id,
      ticket_id,
      order_id,
      cleanMessage,
      request_payload ? JSON.stringify(request_payload) : null,
      response_payload ? JSON.stringify(response_payload) : null,
      http_code
    ]);
  }
}

/* -------------------------------------------------
   MARK AS SOLVED
   ------------------------------------------------- */
async function markAsSolved(data) {
  const {
    source_name = 'HubSpot',
    endpoint,
    contact_id = null,
    custom_id = null,
    ticket_id = null,
    order_id = null
  } = data;

  let identifier;
  if(endpoint === 'visit/create' || endpoint === 'visit/update'){
    identifier = { field: 'ticket_id', value: ticket_id };
  }
  else{
    if (order_id) identifier = { field: 'order_id', value: order_id };
    else if (contact_id) identifier = { field: 'contact_id', value: contact_id };
    else if (custom_id) identifier = { field: 'custom_id', value: custom_id };
    else if (ticket_id) identifier = { field: 'ticket_id', value: ticket_id };
    else return;
  }

  // Only mark as solved when the SAME endpoint succeeds for the same identifier
  await pool.execute(
    `UPDATE sync_log
       SET solved = 1, solved_at = NOW()
     WHERE endpoint = ? AND ${identifier.field} = ?
       AND solved = 0`,
    [endpoint, identifier.value]
  );

  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  console.log(`[${ts}] SOLVED [${source_name}] ${endpoint} (ID:${identifier.value})`);
}

/* -------------------------------------------------
   SUCCESS LOG
   ------------------------------------------------- */
function logSuccess(data) {
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const id = data.contact_id || data.custom_id || data.ticket_id_unique || data.order_id || '';
  console.log(`[${ts}] SUCCESS ${data.endpoint} (ID:${id})`);
}

/* -------------------------------------------------
   EXPORT
   ------------------------------------------------- */
module.exports = {
  error: logError,
  success: async (data) => {
    await markAsSolved(data);
    logSuccess(data);
  },
  findExistingError,
  pool,
};