import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer, get } from 'node:http';
import { connect } from 'node:net';
import {
  access, mkdtemp, readFile, readdir, readlink, realpath, rm, statfs, symlink, writeFile,
} from 'node:fs/promises';

const expectedEnv = {
  PATH: '/usr/local/bin:/usr/bin:/bin',
  HOME: '/nonexistent',
  TMPDIR: '/scratch',
  LC_ALL: 'C',
  TZ: 'UTC',
};
if (Object.keys(process.env).some((key) => process.env[key] !== expectedEnv[key]) ||
    Object.keys(expectedEnv).some((key) => process.env[key] !== expectedEnv[key])) {
  console.error('Isolation configuration rejected before app import');
  process.exit(78);
}

const host = '127.0.0.1';
const ports = [18080, 18081, 18082];
const forbiddenUrl = `http://${host}:${ports[2]}/health`;
const pass = (id, evidence) => console.log(`${id} PASS ${evidence}`);
const status = (pid) => readFile(`/proc/${pid}/status`, 'utf8');

async function checkPrivileges(pid) {
  const proc = await status(pid);
  assert.match(proc, /^Uid:\s+65534\s+65534\s+65534\s+65534$/m);
  assert.match(proc, /^Gid:\s+65534\s+65534\s+65534\s+65534$/m);
  assert.match(proc, /^Groups:[\t ]*$/m);
  for (const mask of ['Inh', 'Prm', 'Eff', 'Bnd', 'Amb']) {
    assert.match(proc, new RegExp(`^Cap${mask}:\\s+0+$`, 'm'));
  }
  assert.match(proc, /^NoNewPrivs:\s+1$/m);
  assert.match(proc, /^Seccomp:\s+2$/m);
}

async function hostBoundaries() {
  assert.equal(process.version, 'v24.24.0');
  assert.deepEqual(await readdir('/sys/class/net'), ['lo']);
  assert.equal((await readFile('/proc/net/route', 'utf8')).trim().split('\n').length, 1);
  const ipv6 = (await readFile('/proc/net/ipv6_route', 'utf8')).trim();
  for (const route of ipv6 ? ipv6.split('\n') : []) assert.match(route, /\s+lo$/);
  pass('ISO-002', 'only lo and no external routes');

  await checkPrivileges(1);
  await checkPrivileges('self');
  pass('ISO-008', 'PID 1 and Node unprivileged, seccomp and no-new-privileges active');

  const change = spawnSync('/usr/sbin/nft', ['add', 'chain', 'inet', 'myfiszki', 'forbidden'], { encoding: 'utf8', timeout: 5000 });
  assert.equal(change.status, 1);
  assert.match(change.stderr, /Operation not permitted/);
  pass('ISO-009', 'nftables modification denied');

  const mounts = (await readFile('/proc/self/mountinfo', 'utf8')).split('\n').map((line) => line.split(' '));
  const scratch = mounts.find((mount) => mount[4] === '/scratch');
  assert.ok(scratch[5].split(',').includes('rw'));
  for (const option of ['noexec', 'nosuid', 'nodev']) assert.ok(scratch[5].split(',').includes(option));
  assert.equal(scratch[scratch.indexOf('-') + 1], 'tmpfs');
  const stats = await statfs('/scratch');
  assert.equal(stats.bsize * stats.blocks, 64 * 1024 * 1024);
  const dir = await mkdtemp('/scratch/isolation-');
  try {
    const file = `${dir}/probe`;
    await writeFile(file, 'local');
    assert.equal(await readFile(file, 'utf8'), 'local');
    pass('ISO-010', '64 MiB tmpfs with noexec,nosuid,nodev');
    const probe = '/rootfs-probe';
    const link = `${dir}/outside`;
    await symlink(probe, link);
    assert.equal(await realpath(link), probe);
    assert.ok(mounts.find((mount) => mount[4] === '/')[5].split(',').includes('ro'));
    for (const path of [probe, link]) {
      await assert.rejects(writeFile(`${path}/should-not-exist`, ''), { code: 'EROFS' });
    }
    pass('ISO-011', 'EROFS directly and through symlink');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  for (const path of ['/run/docker.sock', '/var/run/docker.sock']) {
    await assert.rejects(access(path), { code: 'ENOENT' });
  }
  pass('ISO-012', 'Docker socket absent');

  for (const path of ['.env', '.env.local', '.env.production', 'data', 'docs', '.netlify',
    'netlify.toml', '.git', '.local-data', 'dist', 'server/index.js', 'server/sample-images']) {
    await assert.rejects(access(`/app/${path}`), { code: 'ENOENT' });
  }
  pass('ISO-013', 'runtime env allowlist and exclusion checks');
}

function request(url) {
  return new Promise((resolve, reject) => {
    const req = get(url, { agent: false, signal: AbortSignal.timeout(600) }, (res) => {
      res.setEncoding('utf8');
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, body }));
    });
    req.on('error', reject);
  });
}

async function networkBoundaries() {
  const servers = [];
  let forbiddenConnections = 0;
  try {
    for (const port of ports) {
      const server = createServer((req, res) => {
        if (req.url === '/redirect') {
          res.writeHead(302, { Location: forbiddenUrl }).end();
        } else {
          res.end(`synthetic:${port}`);
        }
      });
      servers.push(server);
      if (port === ports[2]) server.on('connection', () => { forbiddenConnections += 1; });
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, resolve);
      });
    }
    for (const [index, port] of ports.slice(0, 2).entries()) {
      assert.deepEqual(await request(`http://${host}:${port}/health`), {
        status: 200, body: `synthetic:${port}`, location: undefined,
      });
      pass(`ISO-00${index + 3}`, `HTTP 200 on ${port}`);
    }

    const tcp = await readFile('/proc/net/tcp', 'utf8');
    const row = tcp.split('\n').map((line) => line.trim().split(/\s+/)).find(
      ([, address, , state]) => address === '0100007F:46A2' && state === '0A',
    );
    assert.ok(row, '18082 must be listening');
    const fds = await readdir('/proc/self/fd');
    const targets = await Promise.allSettled(fds.map((fd) => readlink(`/proc/self/fd/${fd}`)));
    assert.ok(targets.some(({ value }) => value === `socket:[${row[9]}]`));
    await new Promise((resolve, reject) => {
      const socket = connect({ host, port: ports[2] });
      socket.setTimeout(600, () => { socket.destroy(); resolve(); });
      socket.once('connect', () => { socket.destroy(); reject(new Error('Forbidden TCP connection succeeded')); });
      socket.once('error', reject);
    });
    pass('ISO-005', 'TCP timeout on verified listener 18082');

    const redirect = await request(`http://${host}:${ports[0]}/redirect`);
    assert.equal(redirect.status, 302);
    assert.equal(redirect.location, forbiddenUrl);
    await assert.rejects(request(redirect.location), { code: 'ABORT_ERR' });
    pass('ISO-006', 'redirect target timed out');

    const child = spawnSync(process.execPath, ['--eval', `
      const assert = require('node:assert/strict');
      assert.equal(process.getuid(), 65534);
      const req = require('node:http').get(${JSON.stringify(forbiddenUrl)}, {
        signal: AbortSignal.timeout(600),
      }, () => process.exit(2));
      req.on('error', error => {
        assert.equal(error.code, 'ABORT_ERR');
        console.log('child timeout');
      });
    `], { encoding: 'utf8', timeout: 5000 });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout.trim(), 'child timeout');
    pass('ISO-007', 'independent Node child timed out');

    const denied = spawnSync(process.execPath, [import.meta.filename, 'gate'], {
      env: { ...process.env, TURSO_DATABASE_URL: forbiddenUrl, IDENTITY_URL: forbiddenUrl },
      encoding: 'utf8', timeout: 5000,
    });
    assert.equal(denied.status, 78);
    assert.equal(denied.stderr.trim(), 'Isolation configuration rejected before app import');
    assert.equal(denied.stdout, '');
    assert.equal(forbiddenConnections, 0);
    pass('SEC-020', 'inherited configuration rejected at startup, forbidden listener received zero connections');
  } finally {
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  }
}

await hostBoundaries();
await networkBoundaries();
const phase = process.argv[2];
assert.ok(['gate', 'baseline'].includes(phase));
const smoke = spawnSync(process.execPath, ['--test', 'tests/isolation/fixture.js'], { stdio: 'inherit', timeout: 30000 });
assert.equal(smoke.status, 0, smoke.error?.message);

if (phase === 'baseline') {
  const baseline = spawnSync('npm', ['--cache', '/scratch/npm', 'test'], { stdio: 'inherit', timeout: 60000 });
  const regression = spawnSync(process.execPath, [
    '--test', '--test-concurrency=1',
    'tests/collection.test.js', 'tests/rewards-api.test.js', 'tests/api.test.js', 'tests/study-api.test.js', 'tests/study-settings-api.test.js',
    'tests/statistics-api.test.js', 'tests/card-import-api.test.js',
  ], { stdio: 'inherit', timeout: 45000 });
  assert.equal(baseline.status, 0, baseline.error?.message);
  assert.equal(regression.status, 0, regression.error?.message);
}
