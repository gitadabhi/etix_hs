// src/utils/notify.js
require('dotenv').config();
const slackNotify = require('slack-notify');
const { markNotified } = require('./mysqlLogger');

const slackUrl = process.env.SLACK_WEBHOOK_URL;
const slack = slackUrl ? slackNotify(slackUrl) : null;

// Store API errors for monitoring
const apiErrors = [];

// Function to log and notify API errors
async function logApiError(apiName, error, requestPayload = null, responsePayload = null, httpCode = null, operationName = null) {
  const errorInfo = {
    apiName,
    error: error.message || error,
    requestPayload,
    responsePayload,
    httpCode,
    operationName,
    timestamp: new Date().toISOString()
  };
  
  // Add to errors array
  apiErrors.push(errorInfo);
  
  // Send immediate Slack notification for critical errors
  if (httpCode >= 400 || httpCode === null) {
    await sendApiErrorNotification(errorInfo);
  }
  
  console.error(`API Error [${apiName}]:`, error.message || error);
}

// Send Slack notification for API errors
async function sendApiErrorNotification(errorInfo) {
  if (!slack) {
    console.error("Slack webhook not configured. Cannot send API error alert.");
    return false;
  }

  // Extract actual error message from response payload if available
  let actualErrorMessage = errorInfo.error;
  
  // Try to get the real error message from response payload
  if (errorInfo.responsePayload && typeof errorInfo.responsePayload === 'object') {
    if (errorInfo.responsePayload.errorMessage) {
      actualErrorMessage = errorInfo.responsePayload.errorMessage;
    } else if (errorInfo.responsePayload.error_description) {
      actualErrorMessage = errorInfo.responsePayload.error_description;
    } else if (errorInfo.responsePayload.message) {
      actualErrorMessage = errorInfo.responsePayload.message;
    } else if (errorInfo.responsePayload.error) {
      actualErrorMessage = errorInfo.responsePayload.error;
    }
  }
  
  // Also check if the error message contains the actual API response
  if (errorInfo.error && typeof errorInfo.error === 'string') {
    // Look for JSON in the error message
    const jsonMatch = errorInfo.error.match(/\{[^}]+\}/);
    if (jsonMatch) {
      try {
        const errorData = JSON.parse(jsonMatch[0]);
        if (errorData.errorMessage) {
          actualErrorMessage = errorData.errorMessage;
        }
      } catch (e) {
        // Ignore JSON parse errors
      }
    }
  }

  // Create operation description
  let operationDescription = '';
  if (errorInfo.operationName) {
    operationDescription = ` - ${errorInfo.operationName}`;
  }

  // Create a concise one-line error message with actual error and operation
  const errorMessage = `API Error: ${errorInfo.apiName}${operationDescription} - HTTP ${errorInfo.httpCode || 'N/A'} - ${actualErrorMessage}`;
  
  // Add context for token errors vs other errors
  let contextMessage = '';
  if (errorInfo.apiName.includes('token')) {
    contextMessage = 'Token Authentication Error';
  } else if (errorInfo.httpCode >= 500) {
    contextMessage = 'Server Error';
  } else if (errorInfo.httpCode >= 400) {
    contextMessage = 'Client Error';
  }

  const message = `*${contextMessage || 'API Error'}*

${errorMessage}

*Time:* ${errorInfo.timestamp}`;

  try {
    await slack.send({ text: message, mrkdwn: true });
    console.log("API error notification sent to Slack");
    return true;
  } catch (error) {
    console.error("Failed to send API error Slack notification:", error);
    return false;
  }
}

    

// Get API errors summary
function getApiErrorsSummary() {
  return {
    totalErrors: apiErrors.length,
    recentErrors: apiErrors.slice(-10), // Last 10 errors
    errorsByApi: apiErrors.reduce((acc, error) => {
      acc[error.apiName] = (acc[error.apiName] || 0) + 1;
      return acc;
    }, {})
  };
}

async function sendBatchAlertIfNeeded() {
  if (!global.batchAlertOrders || global.batchAlertOrders.size === 0) {
    console.log("batchAlertOrders empty — no Slack alert");
    return;
  }

  const failedOrders = Array.from(global.batchAlertOrders)
    .map(id => String(id))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const count = failedOrders.length;
  const orderList = failedOrders.map(id => `\`${id}\``).join(', ');

  const message = `
*The following ${count} order(s) failed to sync after 4 attempts:*
${orderList}
*Time:* ${new Date().toISOString().replace('T', ' ').substring(0, 19)}
  `.trim();

  try {
    if (!slack) {
      console.error("Slack webhook not configured. Cannot send alert.");
      return;
    }

    console.log("Sending Slack notification...");
    await slack.send({ text: message, mrkdwn: true });
    console.log("Slack alert sent successfully!");

    // Mark DB rows as notified only after successful send
    if (global.notifyLogIds && global.notifyLogIds.size > 0) {
      try {
        const ids = Array.from(global.notifyLogIds);
        for (const id of ids) {
          await markNotified(id);
        }
      } catch (markErr) {
        console.error("Failed to mark rows as notified:", markErr);
      } finally {
        global.notifyLogIds.clear();
      }
    }

  } catch (e) {
    console.error("Slack alert failed:", e);
  }

  global.batchAlertOrders.clear();
}

async function sendSuccessSummaryNotification(startTime, endTime, duration, stats) {
  if (!slack) {
    console.error("Slack webhook not configured. Cannot send success summary.");
    return false;
  }

  const {
    totalProcessedContacts = 0,
    totalCreatedVisits = 0,
    totalFailedContacts = 0,
    totalFailedVisits = 0
  } = stats;

  const message = `*Success Summary: ${startTime}*
Total Contact Created - ${totalProcessedContacts} Total Visit Created - ${totalCreatedVisits}
Failed Contact - ${totalFailedContacts} Failed Visit - ${totalFailedVisits}
Ending Sync in ${duration}s at ${endTime}`;

  try {
    await slack.send({ text: message, mrkdwn: true });
    console.log("Success summary notification sent to Slack");
    return true;
  } catch (error) {
    console.error("Failed to send success summary Slack notification:", error);
    return false;
  }
}

module.exports = { 
  sendBatchAlertIfNeeded,
  logApiError,
  sendApiErrorNotification,
  getApiErrorsSummary,
  sendSuccessSummaryNotification
};
