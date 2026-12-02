const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { gzipSync } = require('node:zlib');

const [variant, folderId, expectedFolderName, option] = process.argv.slice(2);
assert.ok(['baseline', 'candidate'].includes(variant) && /^[\w-]+$/.test(folderId ?? '') && expectedFolderName,
    'Usage: node web/tests/prepare-live-gas.cjs baseline|candidate DRIVE_FOLDER_ID EXPECTED_FOLDER_NAME [--benchmark|--startup]');
assert.ok(!option || ['--benchmark', '--startup'].includes(option), 'Unknown option.');
const repository = path.resolve(__dirname, '../..');
const readWebFile = file => variant === 'baseline'
    ? execFileSync('git', ['show', `0ad6a03:web/${file}`], { cwd: repository, encoding: 'utf8' })
    : readFileSync(path.join(repository, 'web', file), 'utf8');
const source = readWebFile('gas/Code.gs');

const defaultFolder = "const DATA_FOLDER = 'MP-LogManager-Data';";
assert.ok(source.includes(defaultFolder), 'Production folder declaration changed.');
assert.match(source, /const FILES = \{\s*tasks: '',\s*journals: ''\s*\}/, 'Test scripts must use a separate folder.');
const defaultFolderLookup = "  const folders = DriveApp.getFoldersByName(DATA_FOLDER);\n"
    + "  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(DATA_FOLDER);\n"
    + "  if (folders.hasNext()) throw new Error('Multiple data folders. Set the file IDs in FILES.');";
assert.ok(source.includes(defaultFolderLookup), 'Production folder lookup changed.');
const testFolder = `const DATA_FOLDER = ${JSON.stringify(expectedFolderName)};\nconst TEST_FOLDER_ID = ${JSON.stringify(folderId)};`;
const testFolderLookup = `  const folder = DriveApp.getFolderById(TEST_FOLDER_ID);
  const parents = folder.getParents();
  if (folder.isTrashed() || folder.getName() !== DATA_FOLDER || !parents.hasNext()
      || parents.next().getName() !== 'MP-LogManager-PR26-Test') {
    throw new Error('Test folder is missing or outside MP-LogManager-PR26-Test.');
  }`;
const fixtureDate = '2026-12-02';
const setup = String.raw`

// Run from the editor once in this standalone test project.
function preparePr26TestData() {
  const dates = ['2025-01-01', '${fixtureDate}', '2025-02-01', '2025-03-01'];
  withDataLock(() => {
    const targets = ['tasks', 'journals'].map(type => ({ type, file: getRoot(type) }));
    if (targets.some(({ file }) => file.getBlob().getDataAsString('UTF-8').trim() !== '[]')) {
      throw new Error('Test roots must be empty. Existing data has been retained.');
    }
    for (const { type, file } of targets) {
      const records = dates.map((date, index) => {
        const id = index + 1;
        const title = 'PR26 synthetic ' + type + ' #' + id;
        const text = id === 2 ? 'Short entry for the edit timing.' : ('Archive sample ' + id + ' ').repeat(64000);
        return type === 'journals' ? { id, title, date, content: text } : {
          id, title, details: text, status: 'TODO', priority: 'Medium', category: 'QA', due_date: date
        };
      });
      saveCollection(file, type, records);
      if (typeof readRecordView === 'function') {
        const view = readRecordView(file, type);
        const [id, expected] = view.revisions.find(([id]) => id === 2);
        const result = mutateRecord(file, { collection: type, id, expected, record: records.find(row => row.id === id) });
        if (result.status !== 'success') throw new Error('Test collection migration failed: ' + type);
      }
      const result = readCollection(file, type);
      if (JSON.stringify(result) !== JSON.stringify(records)) throw new Error('Test readback failed: ' + type);
      console.log(type + ': ' + result.length + ' synthetic records verified.');
    }
    console.log('Test Drive folder: ' + DATA_FOLDER);
  });
}
`;
let script = source.replace(defaultFolder, testFolder).replace(defaultFolderLookup, testFolderLookup) + setup;
if (option) {
    const entry = 'function doGet(e) {';
    assert.ok(script.includes(entry), 'The web app entry point changed.');
    const html = readFileSync(path.join(__dirname, 'live-gas-benchmark.html'), 'utf8')
        .replace('PR26_VARIANT', variant)
        .replace('PR26_FIXTURE_DATE', fixtureDate);
    script = script.replace(entry, entry + '\n  if (e.parameter.type === "benchmark") return HtmlService.createHtmlOutput(PR26_BENCHMARK_HTML);');
    script += '\nconst PR26_BENCHMARK_HTML = ' + JSON.stringify(html) + ';\n';
    script += String.raw`
function pr26BenchmarkRequest(operation, json) {
  const start = Date.now();
  let result;
  if (operation === 'get') result = doGet({ parameter: JSON.parse(json) });
  else if (operation === 'post') result = doPost({ postData: { contents: json } });
  else throw new Error('Unknown benchmark operation.');
  const body = result.getContent();
  return { body, ms: Date.now() - start };
}
`;
}
if (option === '--startup') {
    const assets = 'https://inata169.github.io/MP-LogManager-GAS/web/';
    const endpoint = "localStorage.getItem('gas_url') || ''";
    const api = readWebFile('js/api.js');
    assert.ok(api.includes(endpoint), 'The app endpoint initialization changed.');
    const app = readWebFile('index.html')
        .replace(/<(?:link[^>]+rel="manifest"[^>]*|link[^>]+rel="apple-touch-icon"[^>]*)>/g, '')
        .replace(/<script src="(js\/[^"?]+)(?:\?[^"\n]*)?"><\/script>/g, (_, file) => {
            let body = file === 'js/api.js' ? api.replace(endpoint, 'window.pr26TestEndpoint') : readWebFile(file);
            if (file === 'js/app.js') body = body.replace("if ('serviceWorker' in navigator)", 'if (false)');
            return `<script>\n${body.replace(/<\/script/gi, '<\\/script')}\n</script>`;
        })
        .replace(/\b(href|src)="((?:css|vendor)\/[^"\n]+)"/g, (_, attribute, file) => `${attribute}="${assets}${file}"`)
        .replace(/(<script src="[^"\n]+purify\.min\.js")/, '$1 crossorigin="anonymous"');
    assert.ok(app.includes('<head>') && !/<script src="js\//.test(app), 'Unexpected app asset markup.');
    const page = readFileSync(path.join(__dirname, 'live-gas-startup.html'), 'utf8')
        .replace('PR26_VARIANT', variant)
        .replace(/<script data-runner>([\s\S]+?)<\/script>/, (_, body) =>
            `<pre id="runner-data" hidden>${Buffer.from(body).toString('base64')}</pre>`);
    script = script.replace('  if (e.parameter.type === "benchmark")', '  if (e.parameter.type === "startup") return pr26StartupPage();\n  if (e.parameter.type === "benchmark")');
    script += `\nconst PR26_STARTUP_APP = ${JSON.stringify(gzipSync(app).toString('base64'))};\n`;
    script += `const PR26_STARTUP_PAGE = ${JSON.stringify(page)};\n`;
    script += String.raw`
function pr26StartupPage() {
  const compressed = Utilities.newBlob(Utilities.base64Decode(PR26_STARTUP_APP), 'application/x-gzip');
  const app = Utilities.base64Encode(Utilities.ungzip(compressed).getBytes());
  return HtmlService.createHtmlOutput(PR26_STARTUP_PAGE.replace('PR26_APP_BASE64', app))
    .setTitle('MP-LogManager startup test')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function pr26StartupRead(json) {
  const parameter = JSON.parse(json);
  if (!isCollection(parameter.type)) throw new Error('Only test Tasks and Journals can be read.');
  return doGet({ parameter }).getContent();
}
`;
}
process.stdout.write(script);
