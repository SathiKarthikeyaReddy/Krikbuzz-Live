import express from 'express';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveClient } from './static.js';

let dir: string;
const app = express();

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'client-'));
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'index.html'), '<div id="root"></div>');
  writeFileSync(path.join(dir, 'sw.js'), '// worker');
  writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  serveClient(app, dir);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('serveClient', () => {
  it('serves index.html at the root and for deep links', async () => {
    for (const url of ['/', '/match/demo', '/login']) {
      const res = await request(app).get(url);
      expect(res.status).toBe(200);
      expect(res.text).toBe('<div id="root"></div>');
      expect(res.headers['cache-control']).toBe('no-cache');
    }
  });

  it('caches fingerprinted assets forever and revalidates the service worker', async () => {
    const asset = await request(app).get('/assets/app-abc123.js');
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const worker = await request(app).get('/sw.js');
    expect(worker.text).toBe('// worker');
    expect(worker.headers['cache-control']).toBe('no-cache');
  });

  it('leaves API routes alone', async () => {
    const res = await request(app).get('/api/health');
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('does not answer non-GET requests with the page', async () => {
    const res = await request(app).post('/match/demo');
    expect(res.status).toBe(404);
  });
});
