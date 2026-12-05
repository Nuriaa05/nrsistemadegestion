const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, cpSync, readFileSync, readdirSync, symlinkSync, rmSync, rmdirSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { resolve, join, relative, isAbsolute } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');

const backendDir = resolve(__dirname, '../../backend');

async function withDirectory(run) {
  const directory = mkdtempSync(join(tmpdir(), 'nr-gestion-installer-test-'));
  try {
    await run(directory);
  } finally {
    const target = resolve(directory);
    const withinTemp = relative(resolve(tmpdir()), target);
    assert.ok(withinTemp && !withinTemp.startsWith('..') && !isAbsolute(withinTemp));
    rmSync(target, { recursive: true, force: true });
  }
}

test('keeps the logo colors and transparency in Windows icon sizes', { skip: process.platform !== 'win32' }, async () => {
  await withDirectory(async (directory) => {
    const iconPath = join(directory, 'nr-sistema-de-gestion.ico');
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', join(__dirname, 'build-icon.ps1')], {
      windowsHide: true,
      env: {
        ...process.env,
        NR_BUILD_LOGO_PATH: resolve(__dirname, '../../frontend/public/brand/nr-logo.png'),
        NR_BUILD_ICON_PATH: iconPath,
      },
    });
    const bytes = readFileSync(iconPath);
    const sizes = [];
    for (let index = 0; index < bytes.readUInt16LE(4); index++) {
      const offset = 6 + index * 16;
      assert.equal(bytes.readUInt16LE(offset + 6), 32, 'the icon must retain 32-bit color and alpha');
      sizes.push(bytes[offset] || 256);
    }
    for (const size of [16, 32, 48, 256]) assert.ok(sizes.includes(size), `missing ${size}px icon`);

    const rendered = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
      Add-Type -AssemblyName System.Drawing
      $icon = New-Object System.Drawing.Icon($env:NR_BUILD_ICON_PATH, 32, 32)
      $bitmap = $icon.ToBitmap()
      try {
        $colors = @{}
        $warmPixels = 0
        $coolPixels = 0
        $whitePixels = 0
        $transparentPixels = 0
        for ($x = 0; $x -lt $bitmap.Width; $x++) {
          for ($y = 0; $y -lt $bitmap.Height; $y++) {
            $color = $bitmap.GetPixel($x, $y)
            if ($color.A -eq 0) { $transparentPixels++ }
            else {
              $colors[$color.ToArgb()] = $true
              if ($color.A -gt 200 -and $color.R -gt 170 -and $color.R -gt ($color.B + 50) -and $color.R -gt ($color.G + 35)) { $warmPixels++ }
              if ($color.A -gt 200 -and $color.B -gt 135 -and $color.B -gt ($color.R + 40)) { $coolPixels++ }
              if ($color.A -gt 200 -and $color.R -gt 225 -and $color.G -gt 225 -and $color.B -gt 225) { $whitePixels++ }
            }
          }
        }
        @{ colors = $colors.Count; warmPixels = $warmPixels; coolPixels = $coolPixels; whitePixels = $whitePixels; transparentPixels = $transparentPixels } | ConvertTo-Json -Compress
      } finally { $bitmap.Dispose(); $icon.Dispose() }
    `], { windowsHide: true, encoding: 'utf8', env: { ...process.env, NR_BUILD_ICON_PATH: iconPath } }));
    assert.ok(rendered.colors > 8, 'Windows must render the antialiased logo');
    assert.ok(rendered.warmPixels > 30, 'the warm logo colors must remain visible at shortcut size');
    assert.ok(rendered.coolPixels > 30, 'the cool logo colors must remain visible at shortcut size');
    assert.ok(rendered.whitePixels > 12, 'the white lettering must remain visible at shortcut size');
    assert.ok(rendered.transparentPixels > 100, 'the icon background must remain transparent');
  });
});

function olderBackend(directory) {
  const root = join(directory, 'previous-backend');
  mkdirSync(join(root, 'prisma/migrations'), { recursive: true });
  cpSync(join(backendDir, 'prisma/schema.prisma'), join(root, 'prisma/schema.prisma'));
  cpSync(join(backendDir, 'prisma/migrations/migration_lock.toml'), join(root, 'prisma/migrations/migration_lock.toml'));
  for (const migration of readdirSync(join(backendDir, 'prisma/migrations'), { withFileTypes: true })) {
    if (migration.isDirectory() && migration.name < '20261006000000_daily_backups') {
      cpSync(join(backendDir, 'prisma/migrations', migration.name), join(root, 'prisma/migrations', migration.name), { recursive: true });
    }
  }
  symlinkSync(join(backendDir, 'node_modules'), join(root, 'node_modules'), 'junction');
  return root;
}

function saveProduct(databasePath) {
  const database = new DatabaseSync(databasePath);
  try {
    database.exec(`
      INSERT INTO Category (id, name, updatedAt) VALUES ('saved-category', 'General', CURRENT_TIMESTAMP);
      INSERT INTO Product (id, name, categoryId, costAmountCents, priceAmountCents, marginPct, physicalStock, updatedAt)
      VALUES ('saved-product', 'Producto conservado', 'saved-category', 100000, 150000, 50, 8, CURRENT_TIMESTAMP);
    `);
  } finally {
    database.close();
  }
}

test('creates an independent empty database and preserves records on the next launch', async () => {
  const { prepareDatabase } = require('./runtime.cjs');
  await withDirectory(async (directory) => {
    const dataDir = join(directory, 'datos con espacios y acentos á');
    const databasePath = await prepareDatabase({ backendDir, dataDir });
    assert.equal(databasePath, join(dataDir, 'core.db'));
    const database = new DatabaseSync(databasePath, { readOnly: true });
    try {
      for (const table of ['Product', 'Sale', 'Category', 'Purchase']) {
        assert.equal(database.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count, 0);
      }
    } finally { database.close(); }
    saveProduct(databasePath);
    await prepareDatabase({ backendDir, dataDir });
    const reopened = new DatabaseSync(databasePath, { readOnly: true });
    try { assert.equal(reopened.prepare('SELECT physicalStock FROM Product').get().physicalStock, 8); }
    finally { reopened.close(); }
    assert.deepEqual(readdirSync(join(dataDir, 'backups')), []);
  });
});

test('backs up an older database before applying pending migrations without losing products', async () => {
  const { prepareDatabase } = require('./runtime.cjs');
  await withDirectory(async (directory) => {
    const dataDir = join(directory, 'data');
    const databasePath = await prepareDatabase({ backendDir: olderBackend(directory), dataDir });
    saveProduct(databasePath);
    const calendarDateUtc = Date.UTC(2026, 9, 1);
    const previous = new DatabaseSync(databasePath);
    try {
      previous.exec(`
        INSERT INTO Supplier (id, name, phone, email, lastPurchase, updatedAt)
        VALUES ('saved-supplier', 'Proveedor conservado', '', '', ${calendarDateUtc}, CURRENT_TIMESTAMP);
        INSERT INTO Purchase (id, supplierId, date, status, totalAmountCents, updatedAt)
        VALUES ('saved-purchase', 'saved-supplier', ${calendarDateUtc}, 'Registrada', 100000, CURRENT_TIMESTAMP);
        INSERT INTO PurchaseItem (id, purchaseId, productId, productName, qty, unitCostAmountCents, lineTotalAmountCents)
        VALUES ('saved-item', 'saved-purchase', 'saved-product', 'Producto conservado', 1, 100000, 100000);
      `);
    } finally { previous.close(); }
    await prepareDatabase({ backendDir, dataDir });
    const backups = readdirSync(join(dataDir, 'backups'));
    assert.equal(backups.length, 1);
    const snapshot = new DatabaseSync(join(dataDir, 'backups', backups[0]), { readOnly: true });
    const current = new DatabaseSync(databasePath, { readOnly: true });
    try {
      assert.equal(snapshot.prepare('SELECT name FROM Product').get().name, 'Producto conservado');
      assert.ok(!snapshot.prepare('PRAGMA table_info(AppSettings)').all().some(column => column.name === 'dailyBackupEnabled'));
      assert.ok(current.prepare('PRAGMA table_info(AppSettings)').all().some(column => column.name === 'dailyBackupEnabled'));
      assert.equal(current.prepare('SELECT physicalStock FROM Product').get().physicalStock, 8);
      assert.equal(snapshot.prepare('SELECT date FROM Purchase').get().date, calendarDateUtc);
      assert.equal(current.prepare('SELECT date FROM Purchase').get().date, calendarDateUtc + 10800000);
      assert.equal(current.prepare('SELECT lastPurchase FROM Supplier').get().lastPurchase, calendarDateUtc + 10800000);
      assert.equal(current.prepare('SELECT totalAmountCents FROM Purchase').get().totalAmountCents, 100000);
      assert.deepEqual(current.prepare('SELECT * FROM PurchaseItem').all(), snapshot.prepare('SELECT * FROM PurchaseItem').all());
    } finally { snapshot.close(); current.close(); }
  });
});

test('leaves an older database intact when the pre-update backup cannot be created', async () => {
  const { prepareDatabase } = require('./runtime.cjs');
  await withDirectory(async (directory) => {
    const dataDir = join(directory, 'data');
    const databasePath = await prepareDatabase({ backendDir: olderBackend(directory), dataDir });
    saveProduct(databasePath);
    const backupDir = join(dataDir, 'backups');
    rmdirSync(backupDir);
    writeFileSync(backupDir, 'This path is a file, not a directory.', 'utf8');
    await assert.rejects(prepareDatabase({ backendDir, dataDir }));
    const database = new DatabaseSync(databasePath, { readOnly: true });
    try {
      assert.equal(database.prepare('SELECT COUNT(*) AS count FROM _prisma_migrations').get().count, 3);
      assert.equal(database.prepare('SELECT physicalStock FROM Product').get().physicalStock, 8);
    } finally { database.close(); }
  });
});
