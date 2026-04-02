// src/hubspot/client.js
const axios = require('axios');
const config = require('../config/env');
const { logApiError } = require('../utils/notify');

const headers = {
  'Authorization': `Bearer ${config.HUBSPOT_PRIVATE_APP_TOKEN}`,
  'Content-Type': 'application/json',
};

async function request(url, method = 'GET', data = null) {
  try {
    const res = await axios({ method, url, headers, data });
    console.log('HubSpot API Response →', url, res.status);
    
    return { data: res.data, status: res.status };
  } catch (err) {
    const msg = err.response?.data?.message || err.message;   
    console.error('HubSpot API Error →', url, err.response?.status, msg);
    
    // Log to common error system for Slack notification
    // await logApiError('HubSpot', err, { method, url, data }, err.response?.data, err.response?.status, `HubSpot API request failed: ${method}`);
    
    return { data: msg, status: err.response?.status || 500 };
  }
}

module.exports = { request };