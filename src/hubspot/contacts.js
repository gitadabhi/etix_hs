// src/hubspot/contacts.js
const { request } = require('./client');
const { error, success } = require('../utils/mysqlLogger');

function formatPhone(raw) {
  if (!raw) return '';

  const d = String(raw).replace(/\D/g, ''); // remove non-digit characters
  const len = d.length;

  if (len <= 3) return d; // If the number has 3 or fewer digits, return as-is.
  
  // Format as 3-3-rest for 4 to 15 digits
  return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}



function normalizeContactData(contactData) {
  const normalized = { ...(contactData || {}) };
  if (normalized.email) normalized.email = String(normalized.email).toLowerCase();
  
  // Only handle mobilephone field, ignore phone field
  if (normalized.mobilephone) {
    normalized.mobilephone = formatPhone(normalized.mobilephone);
  }
  
  // Remove phone field if it exists to avoid sending to HubSpot
  delete normalized.phone;
  
  return normalized;
}

async function findContactByEmail(email) {
  const url = 'https://api.hubapi.com/crm/v3/objects/contacts/search';
  const normalizedEmail = email ? String(email).toLowerCase() : '';
  const payload = {
    filterGroups: [{ filters: [{ value: normalizedEmail, propertyName: 'email', operator: 'EQ' }] }],
  };
  const res = await request(url, 'POST', payload);
  return res.status === 200 && res.data.total > 0 ? res.data.results[0] : null;
}

async function createContact(contactData, orderId) {  
  const url = 'https://api.hubapi.com/crm/v3/objects/contacts';
  const normalized = normalizeContactData(contactData);
  const res = await request(url, 'POST', { properties: normalized });
  if (res.status !== 201) {
    error({
      source_name: 'HubSpot',
      endpoint: 'contact/create',
      contact_id: res.data && res.data.id ? String(res.data.id) : null,
      message: 'Contact create failed',
      request_payload: { properties: normalized },
      response_payload: res.data,
      http_code: res.status,
      api_url: url,
      order_id: orderId
    });
    return null;
  }
  else {
    // Verify email in response matches the request (case-insensitive)
    const responseEmail = res.data.properties?.email || '';
    const requestEmail = normalized.email || '';
    
    if (responseEmail && requestEmail && responseEmail.toLowerCase() !== requestEmail.toLowerCase()) {
      console.warn(`Email mismatch - Request: ${requestEmail}, Response: ${responseEmail}`);
    }
    success({
      source_name: 'HubSpot',
      endpoint: 'contact/create',
      order_id: orderId,
      contact_id: res.data.id
    });
    return res.data.id;
  }
}

async function updateContact(id, contactData, orderId) {
  const url = `https://api.hubapi.com/crm/v3/objects/contacts/${id}`;
  const normalized = normalizeContactData(contactData);
  const res = await request(url, 'PATCH', { properties: normalized });
  if (res.status !== 200) {
    error({
      source_name: 'HubSpot',
      endpoint: 'contact/update',
      order_id: orderId,
      contact_id: id,
      message: 'Contact update failed',
      request_payload: { properties: normalized },
      response_payload: res.data,
      http_code: res.status,
      api_url: url
    });
    return null;
  }
  else {
    success({
      source_name: 'HubSpot',
      endpoint: 'contact/update',
      order_id: orderId,
      contact_id: id
    });
    return id;
  }
}

module.exports = { findContactByEmail, createContact, updateContact };