# KrishiHaat API

Express and TypeScript backend for a farm-to-home harvest pre-order platform.

## Local development

1. Use Node.js 24 and run `npm ci`.
2. Copy `.env.example` to `.env`. Set `MONGODB_URI` to a running local MongoDB or Atlas instance. Include a database name such as `/krishihaat` before any query string. Keep credentials out of Git.
3. Set `CLIENT_URL` to the frontend origin and `PORT` to the API port if overriding the defaults.
4. Run `npm run dev`. The HTTP listener starts after Mongoose connects.

[Health](http://localhost:5000/api/health) reports HTTP availability.
[Readiness](http://localhost:5000/api/health/ready) returns 200 while MongoDB is connected and 503 while disconnected.

## Verification

- `npm test` runs configuration and HTTP tests without MongoDB.
- `npm run test:db` uses mongodb-memory-server-core to launch an isolated temporary database. The first run downloads a MongoDB binary (about 749 MB on Windows).
- `npm run build` compiles TypeScript. Use `npm start` to run the compiled API.
