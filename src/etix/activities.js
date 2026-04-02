// src/etix/activities.js
const { request } = require('./client');
const { getLast24Hours } = require('../utils/helpers');
const config = require('../config/env');
const { error } = require('../utils/mysqlLogger');
const { logApiError } = require('../utils/notify');

/* -------------------------------------------------
   GET ACTIVITIES (venues)
   ------------------------------------------------- */
async function getActivities() {
  try {
    const res = await request(config.ACTIVITIES_URL);

    // 200 + any payload → success (even if empty)
    if (res.status === 200) {
      return res.data?.venues || [];
    }else{
      error({
        source_name: 'Etix',
        endpoint: 'activities/fetch',
        message: 'Failed to fetch venues',
        request_payload: config.ACTIVITIES_URL,
        response_payload: res.data,
        http_code: res.status,
      });
      
      // Send Slack notification for activities fetch error
      await logApiError('Etix', new Error('Failed to fetch venues'), config.ACTIVITIES_URL, res.data, res.status, 'Error while fetching activities');
      
      return [];
    }   
  } catch (err) {
    // Network / JSON parse / timeout
    error({
      source_name: 'Etix',
      endpoint: 'activities/fetch',
      message: 'Exception while fetching venues',
      request_payload: config.ACTIVITIES_URL,
      response_payload: err.response?.data || err.message,
      http_code: err.response?.status || 500,
    });
    
    // Send Slack notification for activities fetch exception
    await logApiError('Etix', err, config.ACTIVITIES_URL, err.response?.data || err.message, err.response?.status || 500, 'Error while fetching activities');
    
    return [];
  }
}

/* -------------------------------------------------
   GET ORDERS FOR EVENT (paginated)
   ------------------------------------------------- */
async function getOrdersForEvent(eventId, logOrderDateRange) {
  const { minDate, maxDate } = getLast24Hours();

  // const minDate = '2026-03-19T05:00:00Z';
  // const maxDate = '2026-03-20T05:00:00Z';

  if (logOrderDateRange) {
    logOrderDateRange(minDate, maxDate);
  }

  const baseUrl = `https://api.etix.com/v3/organizations/${config.ORGANIZATION_ID}/orders`;

  const allOrders = [];
  let page = 1;
  let hasMore = true;

  while (hasMore) {

     if (hasMore) {
        await new Promise(resolve => setTimeout(resolve, 1000)); // 1 second delay between pages
      }

    const url = `${baseUrl}?eventId=${eventId}&minDate=${minDate}&maxDate=${maxDate}&page=${page}&pageSize=${config.PAGE_SIZE}`;  
    // const url = `https://api.etix.com/v3/organizations/193309/orders?eventId=35255365&minDate=2026-03-19T05:00:00Z&maxDate=2026-03-20T05:00:00Z&page=1&pageSize=1`;

    let res;
    try {
      res = await request(url);
        
    } catch (err) {
      error({
        source_name: 'Etix',
        endpoint: 'orders/fetch',
        message: `Network exception for event ${eventId}, page ${page}`,
        request_payload: url,
        response_payload: err.response?.data || err.message,
        http_code: err.response?.status || 500,
      });
      
      // Send Slack notification for orders fetch network exception
      // await logApiError('Etix', err, url, err.response?.data || err.message, err.response?.status || 500, `Network exception while fetching orders for event ${eventId}, page ${page}`);
      
      break; // stop pagination
    }

    // ----- 200 OK -----
    if (res.status === 200) {
      const orders = res.data?.createdOrders || [];

      // Empty page is NOT an error → just stop pagination
      if (orders.length === 0) {
        hasMore = false;
        break;
      }

      allOrders.push(...orders);
     
      hasMore = orders.length === config.PAGE_SIZE;
      page++;
      continue;
    } else {
        error({
          source_name: 'Etix',
          endpoint: 'orders/fetch',
          message: `API error for event ${eventId}, page ${page}`,
          request_payload: url,
          response_payload: res.data,
          http_code: res.status,
        });
        
        // Send Slack notification for orders fetch API error
        // await logApiError('Etix', new Error(`API error for event ${eventId}, page ${page}`), url, res.data, res.status, `API error while fetching orders for event ${eventId}, page ${page}`);
        
      break; // stop pagination on real error
    }   
  }
//  console.log(JSON.stringify(allOrders));
//  process.exit(0);
  return allOrders;
}

// -------------------
// GLOBAL CACHE (for error-checker)
// -------------------
let activitiesCache = null; 

async function getActivitiesCache() {
  if (activitiesCache) return activitiesCache;

  try {
    const venues = await getActivities();
    activitiesCache = {};

    for (const venue of venues) {
      for (const act of venue.activities || []) {
        activitiesCache[act.id] = {
          name: act.name || '',
          startTime: act.startTime || ''
        };
      }
    }

    console.log(`[CACHE] Loaded ${Object.keys(activitiesCache).length} activities`);
    return activitiesCache;
  } catch (err) {
    console.error('[CACHE] Failed to build activities cache:', err.message);
    return {};
  }
}

/* -------------------------------------------------
   EXPORT
   ------------------------------------------------- */
module.exports = { getActivities, getOrdersForEvent, getActivitiesCache };