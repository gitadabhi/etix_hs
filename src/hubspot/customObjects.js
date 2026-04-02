// src/hubspot/customObjects.js
const { request } = require('./client.js');
const { error, success } = require('../utils/mysqlLogger.js');

const OBJECT = process.env.CUSTOM_OBJECT_TYPE;
const ASSOC_TYPE_ID = Number(process.env.ASSOCIATION_TYPE_ID);

async function findCustomByTicketId(ticketId) {
  const res = await request(
    `https://api.hubapi.com/crm/v3/objects/${OBJECT}/search`,
    'POST',
    {
      filterGroups: [{
        filters: [{
          value: ticketId,
          // propertyName: 'hs_object_id',
          propertyName: 'ticket_id_unique',
          operator: 'EQ'
        }]
      }],
      properties: ['hs_object_id', 'event_name', 'visit_date','ticket_id_unique']
    }
  );

  if (res.status !== 200 || res.data.total === 0) return null;
  return res.data.results[0];
}

async function createVisitInHubspot(data, contactId, failedSyncTicketIds = [], order_id) {
  const body = {
    properties: data,
    associations: [{
      to: { id: String(contactId) },
      types: [{
        associationCategory: "USER_DEFINED",
        associationTypeId: ASSOC_TYPE_ID 
      }]
    }]
  };

  const res = await request(
    `https://api.hubapi.com/crm/v3/objects/${OBJECT}`,
    'POST',
    body
  );

  if (res.status !== 201) {
    await error({
      source_name: 'HubSpot',
      endpoint: 'visit/create',
      ticket_id: data.ticket_id_unique,
      contact_id: contactId,
      message: 'Visit create failed',
      request_payload: body,
      response_payload: res.data,
      http_code: res.status,
      order_id: order_id
    });

    failedSyncTicketIds.push(data.ticket_id_unique);
    return null;
  } else {
    success({
      source_name: 'HubSpot',
      endpoint: 'visit/create',
      ticket_id: data.ticket_id_unique,
      contact_id: contactId,
      order_id: order_id
    });
    return res.data.id;
  }
}

async function updateVisitInHubspot(id, data, order_id) {
  const res = await request(
    `https://api.hubapi.com/crm/v3/objects/${OBJECT}/${id}`,
    'PATCH',
    { properties: data }
  );
  if (res.status !== 200) {
    await error({
      source_name: 'HubSpot',
      endpoint: 'visit/update',
      custom_id: id,
      ticket_id: data.ticket_id_unique,
      message: `Visit update failed: ${JSON.stringify(res.data)}`,
      request_payload: data,
      response_payload: res.data,
      http_code: res.status,
      order_id: order_id
    });
    return null;
  } else {
    success({
      source_name: 'HubSpot',
      endpoint: 'visit/update',
      custom_id: id,
      ticket_id: data.ticket_id_unique,
      order_id: order_id
    });
    return id;
  }
}

module.exports = { findCustomByTicketId, createVisitInHubspot, updateVisitInHubspot };