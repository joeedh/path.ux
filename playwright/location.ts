/** The port `pnpm serv` listens on for these specs. PLAYWRIGHT_PORT moves it off a server another checkout runs. */
export const PLAYWRIGHT_PORT = Number(process.env.PLAYWRIGHT_PORT ?? 5050);
export const PLAYWRIGHT_HOST = `http://localhost:${PLAYWRIGHT_PORT}`;
/** The paint app's page in the browser. */
export const PAINT_PAGE = `${PLAYWRIGHT_HOST}/paint/index.html`;
export const SCEENSHOTS = "playwright/screenshots/";
/** The showcase app's page in the browser. */
export const SHOWCASE_PAGE = `${PLAYWRIGHT_HOST}/showcase/index.html`;
