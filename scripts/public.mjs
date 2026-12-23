#!/usr/bin/env node
/**
 * Lyra public mode launcher.
 *
 * Starts the Lyra server with LYRA_PUBLIC=1 (if it is not already running),
 * opens a Serveo HTTPS tunnel to it, and writes the public URL to
 * data/public-url.txt so the Windows and Android builds can pick it up.
 *
 * Serveo URLs are ephemeral: restarting this script or the tunnel produces a
 * new address. For a permanent address use a domain plus a named tunnel
 * (Cloudflare Tunnel, ngrok reserved domain, or a VPS reverse proxy).
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');
const URL_FILE = path.join(DATA_DIR, 'public-url.txt');
const LOG_FILE = path.join(DATA_DIR, 'public.log');
const PID_FILE = path.join(DATA_DIR, 'public.pid');
const LOCAL_HEALTH = 'http://127.0.0.1:4322/api/health';

fs.mkdirSync(DATA_DIR, { recursive: true });

const children = new Set();
let shuttingDown = false;
let lastUrl = '';
let tunnel;
let tunnelBuffer = '';

function stamp() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function log(message) {
  const line = `[${stamp()}] ${message}`;
  console.log(line);
  try {
    fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
  } catch { /* logging must never break the launcher */ }
}

function fail(message) {
  log('ERROR: ' + message);
  shutdown(1);
}

async function health() {
  try {
    const response = await fetch(LOCAL_HEALTH, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

async function ensureServer() {
  const running = await health();
  if (running) {
    if (running.public) {
      log('Using the Lyra server already running on port 4322 (public mode).');
    } else {
      log('A Lyra server is already running on port 4322, but without LYRA_PUBLIC=1.');
      log('Demo accounts will not be blocked. Stop that server and run this script again to enable public mode.');
    }
    return;
  }

  log('Starting the Lyra server with LYRA_PUBLIC=1...');
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'server.mjs')], {
    cwd: ROOT,
    env: { ...process.env, LYRA_PUBLIC: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.add(child);

  child.stdout.on('data', (chunk) => {
    process.stdout.write(chunk);
    fs.appendFileSync(LOG_FILE, chunk);
  });
  child.stderr.on('data', (chunk) => {
    process.stderr.write(chunk);
    fs.appendFileSync(LOG_FILE, chunk);
  });
  child.on('exit', (code) => {
    children.delete(child);
    if (!shuttingDown) {
      log(`Lyra server exited (${code ?? 'signal'}).`);
      shutdown(code ?? 1);
    }
  });

  for (let attempt = 0; attempt < 60; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const status = await health();
    if (status) {
      log(`Lyra server is healthy on http://localhost:4322${status.public ? ' (public mode)' : ''}.`);
      return;
    }
  }
  fail('Lyra server did not become healthy within 30 seconds.');
}

function recordUrl(text) {
  tunnelBuffer = (tunnelBuffer + text.replace(/\u001b\[[0-9;]*m/g, '')).slice(-4000);
  const matches = tunnelBuffer.match(/https:\/\/[a-z0-9][a-z0-9.-]*/gi);
  if (!matches) return;
  const candidate = matches.find((url) => /trycloudflare\.com$/i.test(url))
    || matches.find((url) => /serveousercontent\.com|serveo\.net/i.test(url));
  if (!candidate || candidate === lastUrl) return;
  lastUrl = candidate;
  fs.writeFileSync(URL_FILE, candidate + '\n', 'utf8');
  log('');
  log('  Public URL: ' + candidate);
  log('  Share this address with the people you want to invite.');
  log('  Rebuild clients after the URL changes so they ship the new default.');
  log('');
}

function startTunnel() {
  const cloudflared = path.join(ROOT, 'tools', process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  const useCloudflared = fs.existsSync(cloudflared);

  let ssh;
  let args;
  if (useCloudflared) {
    log('Opening a Cloudflare quick tunnel to http://127.0.0.1:4322...');
    ssh = cloudflared;
    args = ['tunnel', '--url', 'http://127.0.0.1:4322', '--no-autoupdate'];
  } else {
    log('Opening a Serveo HTTPS tunnel to 127.0.0.1:4322...');
    ssh = process.platform === 'win32' ? 'ssh.exe' : 'ssh';
    args = [
      '-o', 'StrictHostKeyChecking=no',
      '-o', 'ServerAliveInterval=30',
      '-o', 'ServerAliveCountMax=3',
      '-o', 'ExitOnForwardFailure=yes',
      '-R', '80:127.0.0.1:4322',
      'serveo.net',
    ];
  }

  tunnel = spawn(ssh, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(tunnel);

  const onData = (chunk) => {
    const text = chunk.toString();
    process.stderr.write(text);
    recordUrl(text);
  };
  tunnel.stdout.on('data', onData);
  tunnel.stderr.on('data', onData);
  tunnel.on('error', (error) => fail(`Could not start ${useCloudflared ? 'cloudflared' : 'ssh'}: ` + error.message));
  tunnel.on('exit', (code) => {
    children.delete(tunnel);
    tunnel = null;
    if (shuttingDown) return;
    log(`Tunnel exited (${code ?? 'signal'}). Reconnecting in 3 seconds...`);
    setTimeout(() => {
      if (!shuttingDown) startTunnel();
    }, 3000);
  });
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    try { child.kill(); } catch { /* already gone */ }
  }
  try { fs.unlinkSync(PID_FILE); } catch { /* no lock file */ }
  setTimeout(() => process.exit(code), 600);
}

process.on('SIGINT', () => {
  log('Stopping Lyra public mode.');
  shutdown(0);
});
process.on('SIGTERM', () => shutdown(0));
process.on('exit', () => {
  try { fs.unlinkSync(PID_FILE); } catch { /* no lock file */ }
});

try {
  const previous = Number(fs.readFileSync(PID_FILE, 'utf8').trim());
  if (previous && previous !== process.pid) {
    process.kill(previous, 0);
    console.log(`Lyra public mode is already running as PID ${previous}.`);
    console.log('Stop that process first, or delete data/public.pid if it is stale.');
    process.exit(0);
  }
} catch { /* no previous launcher */ }

fs.writeFileSync(PID_FILE, String(process.pid), 'utf8');
log('Lyra public mode starting. Press Ctrl+C to stop.');

await ensureServer();
if (!shuttingDown) startTunnel();
