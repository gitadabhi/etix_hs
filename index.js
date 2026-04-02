const express = require('express');
const cron = require('node-cron');
const { formatNYTime } = require('./src/utils/helpers');

const app = express();
const PORT = process.env.PORT || 3000;

// Import the main functions from your script files
const { syncEtix } = require('./etixsync');
const { syncEtixErrors } = require('./etix-error-sync');

// ---------- Helper: Run Scripts Directly ----------
const runEtixSync = async (label) => {
  console.log(`\n[${formatNYTime(new Date())}] Start Process – etixsync.js (${label})`);
  try {
    await syncEtix();
    console.log(`[${formatNYTime(new Date())}] Completed – etixsync.js (${label})`);
  } catch (error) {
    console.error(`[${formatNYTime(new Date())}] Error in etixsync.js:`, error.message);
  }
};

const runEtixErrorSync = async (label) => {
  console.log(`\n[${formatNYTime(new Date())}] Start Process – etix-error-sync.js (${label})`);
  try {
    await syncEtixErrors();
    console.log(`[${formatNYTime(new Date())}] Completed – etix-error-sync.js (${label})`);
  } catch (error) {
    console.error(`[${formatNYTime(new Date())}] Error in etix-error-sync.js:`, error.message);
  }
};

// ========== CRON JOBS ==========
// cron.schedule("0 */6 * * *", () => {
//   runEtixSync("every 6 hours");
// }, {
//   timezone: "America/New_York"
// });

// cron.schedule("30 */6 * * *", () => {
//   runEtixErrorSync("every 6 hours and 30 minutes");
// }, {
//   timezone: "America/New_York"
// });


runEtixSync("every 2 minutes");
// runEtixErrorSync("every 6 hours and 30 minutes");

// cron.schedule("*/10 * * * *", () => {
//   runEtixSync("every 10 minutes");
// }, {
//   timezone: "America/New_York"
// });  

// cron.schedule("*/2 * * * *", () => {
//   runEtixErrorSync("every 2 minutes");
// }, {
//   timezone: "America/New_York"
// });


// Start the server
app.listen(PORT, async () => {

  const date = new Date();

  console.log("UTC Time:", date.toLocaleString("en-US", { timeZone: "UTC" }));
  console.log("New York Time:", date.toLocaleString("en-US", { timeZone: "America/New_York" }));

  console.log(`[${formatNYTime(new Date())}] Server running on port ${PORT}`);
  console.log(`[${formatNYTime(new Date())}] Scheduled jobs started`);
  
  // Test API error handling on startup
  console.log(`[${formatNYTime(new Date())}] Testing API error handling...`);
});