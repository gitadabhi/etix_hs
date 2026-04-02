// src/config/env.js
const dotenv = require('dotenv');
dotenv.config();

const required = (key, fallback) => {
  const value = process.env[key];
  if (!value && !fallback) throw new Error(`Missing required env: ${key}`);
  return value || fallback;
};

module.exports = {
  ORGANIZATION_ID: required('ORGANIZATION_ID', '193309'),
  ACTIVITIES_URL: required('ACTIVITIES_URL'),
  BASIC_AUTH: required('BASIC_AUTH'),
  REFRESH_TOKEN: required('REFRESH_TOKEN'), // Will be updated in-memory
  HUBSPOT_PRIVATE_APP_TOKEN: required('HUBSPOT_PRIVATE_APP_TOKEN'),
  CUSTOM_OBJECT_TYPE: required('CUSTOM_OBJECT_TYPE'),
  CONTACT_TO_CUSTOM_ASSOC_TYPE_ID: required('CONTACT_TO_CUSTOM_ASSOC_TYPE_ID', '1'),
  PAGE_SIZE: parseInt(required('PAGE_SIZE', '50'), 10),
};