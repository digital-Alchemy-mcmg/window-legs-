# Portable runtime

Install pinned dependencies with `npm ci`, validate with `npm run verify`, build with `npm run build`, and serve the generated `dist/` using a static HTTP server or supported deployment platform. Runtime configuration is documented in `.env.example`; credentials are supplied outside source control.

Platform-specific acceptance and release receipts remain separate. No deployment is production-authorized without the full gate sequence and SXV8 release authorization.

