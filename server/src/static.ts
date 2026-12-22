import express, { type Express } from 'express';
import path from 'node:path';

/**
 * Serves the built client and falls back to index.html for any other GET, so deep links such as
 * /match/demo load the single-page app. Mount it after the API routes: those answer first.
 */
export function serveClient(app: Express, dir: string): void {
  app.use(
    express.static(dir, {
      index: false,
      setHeaders: (res, file) => {
        // Vite fingerprints everything in assets/; the service worker and HTML must always revalidate.
        const fingerprinted = file.startsWith(path.join(dir, 'assets') + path.sep);
        res.setHeader(
          'Cache-Control',
          fingerprinted ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    }),
  );
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile('index.html', { root: dir }, (err) => err && next(err));
  });
}
