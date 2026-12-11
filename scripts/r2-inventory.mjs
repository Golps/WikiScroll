// Count storage outside this language and check whether its manifest and this
// month's ledger exist in the same listing. Never infer absence from a failed
// read. AWS_RETRY_MODE and AWS_MAX_ATTEMPTS apply to all CLI calls.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export function inventory(prefix, ledger, list, read) {
  let other = 0, live = false, hasLedger = false, token;
  const tokens = new Set();
  do {
    const page = list(token);
    const entries = page.Contents ?? [];
    if (!Array.isArray(entries) || page.KeyCount !== entries.length || typeof page.IsTruncated !== 'boolean') {
      throw Error('Invalid bucket listing');
    }
    for (const {Key, Size} of entries) {
      if (typeof Key !== 'string' || !Key || !Number.isSafeInteger(Size) || Size < 0) throw Error('Invalid object');
      if (!Key.startsWith(prefix + '/')) other += Size;
      if (Key === prefix + '/current.json') live = true;
      if (Key === ledger) hasLedger = true;
    }
    if (!page.IsTruncated) break;
    token = page.NextContinuationToken;
    if (typeof token !== 'string' || !token || tokens.has(token)) throw Error('Incomplete bucket listing');
    tokens.add(token);
  } while (token);

  const writes = hasLedger ? JSON.parse(read(ledger)).writes : 0;
  if (!Number.isSafeInteger(writes) || writes < 0 || !Number.isSafeInteger(other)) throw Error('Invalid usage');
  return {other, writes, live};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [prefix, ledger] = process.argv.slice(2);
  const {R2_BUCKET: bucket, R2_ENDPOINT: endpoint} = process.env;
  const aws = args => execFileSync('aws', [...args, '--endpoint-url', endpoint], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024,
  });
  try {
    if (!prefix || !ledger || !bucket || !endpoint) throw Error('Missing inventory settings');
    const {other, writes, live} = inventory(prefix, ledger,
      token => JSON.parse(aws(['s3api', 'list-objects-v2', '--bucket', bucket, '--no-paginate', '--output', 'json',
        ...(token ? ['--continuation-token', token] : [])])),
      key => aws(['s3', 'cp', 's3://' + bucket + '/' + key, '-', '--only-show-errors']));
    console.log(other, writes, live);
  } catch {
    // The workflow log is public. Don't print command arguments or object data.
    console.error('Not uploading: could not verify the R2 bucket listing or monthly write ledger.');
    process.exitCode = 1;
  }
}
