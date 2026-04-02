// src/utils/helpers.js

// const getLast24Hours = () => {
//   const now = new Date();
//   const past24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

//   return {
//     minDate: past24h.toISOString(),
//     maxDate: now.toISOString(),
//   };
// };

// module.exports = { getLast24Hours };

// const getLast24Hours = () => {
//   // Step 1: Get current NY time as string
//   const nowStr = new Date().toLocaleString("en-US", {
//     timeZone: "America/New_York"
//   });

//   // Step 2: Convert to real Date object
//   const nowNY = new Date(nowStr);

//   // Step 3: Subtract 24 hours
//   const past24NY = new Date(nowNY.getTime() - 24 * 60 * 60 * 1000);

//   // Step 4: Return ISO strings
//   return {
//     minDate: past24NY.toISOString(),
//     maxDate: nowNY.toISOString(),
//   };
// };

// NEW: Proper timezone handling
// const getLast24Hours = () => {
//   // Get current UTC time
//   const nowUTC = new Date();
  
//   // Convert to New York time (UTC-5 in winter, UTC-4 in summer)
//   // UsingtoLocaleString to get proper NY time components
//   const nyTimeStr = nowUTC.toLocaleString('en-US', {
//     timeZone: 'America/New_York',
//     year: 'numeric',
//     month: '2-digit',
//     day: '2-digit',
//     hour: '2-digit',
//     minute: '2-digit',
//     second: '2-digit',
//     hour12: false
//   });
  
//   // Parse the NY time string to create a proper Date object
//   const [datePart, timePart] = nyTimeStr.split(', ');
//   const [month, day, year] = datePart.split('/');
//   const [hour, minute, second] = timePart.split(':');
  
//   // Create NY time in ISO format
//   const nyISOString = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:${minute.padStart(2, '0')}:${second.padStart(2, '0')}.000Z`;
//   const nowNY = new Date(nyISOString);
  
//   // Subtract 24 hours from NY time
//   const past24NY = new Date(nowNY.getTime() - 24 * 60 * 60 * 1000);
  
//   return {
//     minDate: past24NY.toISOString(),
//     maxDate: nowNY.toISOString(),
//   };
// };


const getLast24Hours = () => {
  // Current time in UTC
  const nowUTC = new Date();

  // Subtract 24 hours
  const past24UTC = new Date(nowUTC.getTime() - 24 * 60 * 60 * 1000);

  return {
    minDate: past24UTC.toISOString(), // 24 hours ago (UTC)
    maxDate: nowUTC.toISOString(),    // Current time (UTC)
  };
};

/**                                                                                                                                  
 * Format date in America/New_York timezone
 * @param {Date} date - Date object to format
 * @returns {string} Formatted date string in 'yyyy-MM-dd HH:mm:ss' format
 */
// function formatNYTime(date) {
//   return date.toLocaleString('en-US', { 
//     timeZone: 'America/New_York',
//     year: 'numeric',
//     month: '2-digit',
//     day: '2-digit',
//     hour: '2-digit',
//     minute: '2-digit',
//     second: '2-digit',
//     hour12: false
//   }).replace(/\//g, '-').replace(',', '');
// }

function formatNYTime(date) {
  const d = new Date(date);

  const YYYY = d.getUTCFullYear();
  const MM = String(d.getUTCMonth() + 1).padStart(2, '0');
  const DD = String(d.getUTCDate()).padStart(2, '0');

  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');

  return `${MM}-${DD}-${YYYY} ${hh}:${mm}:${ss}`;
}


module.exports = { getLast24Hours, formatNYTime };


