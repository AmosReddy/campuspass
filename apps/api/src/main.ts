import { createApp } from "./bootstrap.js";
import { loadConfig } from "./config/config.js";

const config = loadConfig();
const app = await createApp(config);
await app.listen(config.API_PORT);
// eslint-disable-next-line no-console
console.log(`CampusPass API listening on http://localhost:${config.API_PORT}/api/v1`);
