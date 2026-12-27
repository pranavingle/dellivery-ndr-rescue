// Local / long-running server. On Vercel, api/index.js is used instead.
const { createApp } = require('./src/app');

const port = Number(process.env.PORT || 3000);
createApp().listen(port, () => console.log(`NDR Rescue running on http://localhost:${port}`));
