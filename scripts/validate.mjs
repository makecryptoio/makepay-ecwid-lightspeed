import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();

const requiredFiles = [
  'README.md',
  'package.json',
  'ecwid-app.json',
  'src/app.js',
  'src/ecwid.js',
  'src/makepay.js',
  'src/state-store.js',
  'test/ecwid.test.js',
  'docs/SETUP.md',
  'docs/ROADMAP.md',
  'docs/REPOSITORY_PROTECTION.md',
  'SECURITY.md',
  'CONTRIBUTING.md',
  '.github/workflows/validate.yml',
  '.github/dependabot.yml',
];

const forbidden = [
  new RegExp('Jo' + 'zef', 'i'),
  new RegExp('orange' + 'btc', 'i'),
  new RegExp('vcp' + '_[A-Za-z0-9]+'),
  new RegExp('sbp' + '_[A-Za-z0-9]+'),
  new RegExp('Payments' + '2025'),
];

function walk(dir) {
  const entries = [];
  for (const name of readdirSync(dir)) {
    if (['.git', 'node_modules', 'dist'].includes(name)) {
      continue;
    }
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      entries.push(...walk(path));
    } else {
      entries.push(path);
    }
  }
  return entries;
}

for (const file of requiredFiles) {
  if (!existsSync(join(root, file))) {
    throw new Error(`Missing required file: ${file}`);
  }
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (pkg.name !== '@makepay/ecwid-lightspeed') {
  throw new Error('Unexpected package name.');
}

const app = JSON.parse(readFileSync(join(root, 'ecwid-app.json'), 'utf8'));
for (const scope of ['add_payment_method', 'read_store_profile', 'read_orders', 'update_orders']) {
  if (!app.requiredScopes.includes(scope)) {
    throw new Error(`Missing Ecwid scope: ${scope}`);
  }
}

const ecwid = readFileSync(join(root, 'src/ecwid.js'), 'utf8');
for (const needle of ['aes-128-gcm', 'paymentStatus', 'Authorization']) {
  if (!ecwid.includes(needle)) {
    throw new Error(`Ecwid helper is missing ${needle}`);
  }
}

for (const path of walk(root)) {
  const rel = relative(root, path);
  if (/\.(png|jpg|jpeg|gif|webp|zip|tar|gz)$/i.test(rel)) {
    continue;
  }
  const content = readFileSync(path, 'utf8');
  for (const pattern of forbidden) {
    if (pattern.test(content)) {
      throw new Error(`Forbidden identifier or secret-like value found in ${rel}`);
    }
  }
}

console.log('MakePay Ecwid/Lightspeed app validation passed.');

