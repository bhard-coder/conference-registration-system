import { getEnv } from './config/env.js';
import { createApp } from './app.js';

const env = getEnv();
const app = createApp({ env });

app.listen(env.PORT, () => {
  console.log(`Server listening on port ${env.PORT} (${env.NODE_ENV})`);
});
