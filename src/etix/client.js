// src/etix/client.js
const axios = require('axios');
const { success, error } = require('../utils/mysqlLogger');
const { logApiError } = require('../utils/notify');
const config = require('../config/env');

// ---------------------------------------------------------------------
// 1. CONFIG & CONSTANTS
// ---------------------------------------------------------------------
const ORG_ID = config.ETIX_ORG_ID || '193309'; // fallback for testing
const BASE_URL = `https://api.etix.com/v3/organizations/${ORG_ID}`;
const TOKEN_URL = 'https://authorization.etix.com/v1/token/authorize';

// ---------------------------------------------------------------------
// 2. TOKEN STATE (in‑memory, safe for single‑process)
// ---------------------------------------------------------------------
let accessToken = null;
let tokenExpiry = null;

// ---------------------------------------------------------------------
// 3. AUTH HELPERS
// ---------------------------------------------------------------------
const getAuthHeaders = () => ({
  Authorization: `Bearer ${accessToken}`,
  'Content-Type': 'application/json',
});

const wrongGetAuthHeaders = () => ({
  Authorization: `Bearer wrong_etix_token_12345`,
  'Content-Type': 'application/json',
});

async function fetchToken(grantType = 'refresh_token') {
  const payload = new URLSearchParams({
    grant_type: grantType,
    refresh_token: config.REFRESH_TOKEN,
  }).toString();

  try {
    const res = await axios({
      method: 'POST',
      url: TOKEN_URL,
      headers: {
        Authorization: `Basic ${config.BASIC_AUTH}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data: payload,
    });

    const { access_token, expires_in } = res.data;
    accessToken = access_token;
    tokenExpiry = Date.now() + expires_in * 1000 - 60_000; // 1‑min buffer

    success({
      endpoint: grantType === 'refresh_token' ? 'token_refresh' : 'token_initial',
      message: 'Token acquired',
    });

    return true;
  } catch (err) {
    // Log to MySQL logger
    error({
      source_name: 'Etix',
      endpoint: grantType === 'refresh_token' ? 'token_refresh' : 'token_initial',
      message: err.response?.data?.error_description || err.message,
      request_payload: TOKEN_URL,
      response_payload: err.response?.data,
      http_code: err.response?.status,
    });
    
    // Log to common error system for Slack notification
    await logApiError('Etix', err.response?.data?.error_description || err.message, TOKEN_URL, err.response?.data, err.response?.status, 'Error while fetching token');
    
    return false;
  }
}

async function ensureValidToken() {
  if (!accessToken) return await fetchToken('refresh_token');
  if (Date.now() >= tokenExpiry) return await fetchToken('refresh_token');
  return true;
}

// ---------------------------------------------------------------------
// 4. AXIOS REQUEST WRAPPER (auto‑retry on 401)
// ---------------------------------------------------------------------
async function request(url, method = 'GET', data = null, retry = false) {
  const valid = await ensureValidToken();
  if (!valid) {
    return { data: 'Token acquisition failed', status: 500 };
  }

  try {
    const res = await axios({
      method,
      url,
      headers: getAuthHeaders(),
      // headers: wrongGetAuthHeaders(),
      data,
    });
    // console.log('Etix API Response →', res.data);
    return { data: res.data, status: res.status };
  } catch (err) {
    const status = err.response?.status;
    const payload = err.response?.data || err.message;

    // Log non‑401 errors (401 handled below)
    if (status !== 401) {
      console.error('Etix API Error →', url, status, payload);
      
      // Log to common error system for Slack notification
      const operationType = url.includes('/activities') ? 'activities' : 
                         url.includes('/orders') ? 'orders' : 
                         url.includes('/organizations') ? 'organizations' : 'data';
      const operationName = (operationType === 'organizations' || operationType === 'activities') ? 'Error while fetching org' : operationType;
      await logApiError('Etix', err, { method, url, data }, payload, status, operationName);
    }

    // Auto‑retry once on 401
    if (status === 401 && !retry) {
      console.warn('[ETIX] 401 → refreshing token and retrying...');
      await fetchToken('refresh_token');
      return request(url, method, data, true);
    }

    return { data: payload, status: status || 500 };
  }
}

// ---------------------------------------------------------------------
// 5. FETCH ORDER (uses correct v3 URL)
// ---------------------------------------------------------------------
/**
 * Fetch a single order from Etix
 * @param {string|number} orderId
 * @returns {object|null}
 */
async function fetchOrder(orderId) {
  if (!orderId) return null;

  const url = `${BASE_URL}/orders/${orderId}`;
  const { data, status } = await request(url, 'GET');

  if (status !== 200) {
    console.warn(`[ETIX] Order ${orderId} → HTTP ${status}`);
    
    // Send Slack notification for order fetch error
    await logApiError('Etix', new Error(`Failed to fetch order ${orderId}`), url, data, status, 'Error while fetching order');
    
    return null;
  }

  return data;
}

// ---------------------------------------------------------------------
// 6. EXPORTS
// ---------------------------------------------------------------------
module.exports = {
  request,
  fetchOrder,        // ← NOW EXPORTED
  ensureValidToken,  // optional: for testing
};