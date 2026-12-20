# KrishiHaat API

Express and TypeScript backend for a farm-to-home harvest pre-order platform.

## Local development

Use Node.js 24 and run `npm ci`, then `npm run dev`.
Copy `.env.example` to `.env` to override the default port or allowed frontend origin.

Check [GET /api/health](http://localhost:5000/api/health) for server availability.
This endpoint checks only the HTTP service.

Run `npm test` for HTTP checks. Run `npm run build` followed by `npm start` to serve the compiled application.
