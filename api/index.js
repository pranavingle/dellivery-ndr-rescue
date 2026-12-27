// Entry point on Vercel: the whole Express app runs as one serverless function.
const { createApp } = require('../src/app');

module.exports = createApp();
