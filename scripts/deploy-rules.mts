// Makes the live Database and Storage security rules match this checkout's database.rules.json and
// storage.rules, in the Firebase project .firebaserc names. Rules that already match are left alone.
//
//   node scripts/deploy-rules.mts --check   Says whether they match. Changes nothing.
//   node scripts/deploy-rules.mts           Deploys what differs.
//
// Buildkite runs it on every merge to main (.buildkite/pipeline.yml). There it signs in to Google
// with the job's own short-lived identity, so no key is stored anywhere: `new-year.mts ci` sets up
// which jobs Google accepts. On your own computer it uses `gcloud auth login`.
//
// It needs nothing installed but Node, and calls Google directly rather than through the Firebase CLI,
// which would need several more permissions.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const run = (command: string, ...args: string[]) =>
  execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim();
const check = process.argv.includes('--check');
const onBuildkite = !!process.env['BUILDKITE'];

type Json = any;

const project: string = JSON.parse(read('.firebaserc')).projects.default;
// A Firebase app's sender ID is its project's number.
const projectNumber = read('src/environments/environment.ts').match(
  /messagingSenderId: '(\d+)'/,
)?.[1];

async function request(url: string, init: RequestInit = {}): Promise<Json> {
  const response = await fetch(url, init);
  const text = await response.text();
  // Not the request itself, which can hold a token.
  if (!response.ok) {
    throw new Error(`${new URL(url).hostname} answered ${response.status}: ${text}`);
  }
  return text ? JSON.parse(text) : undefined;
}

const post = (url: string, body: object, token?: string) =>
  request(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });

/** Trades the Buildkite job's identity for ten minutes as the rules deployer service account. */
async function buildkiteToken(): Promise<string> {
  const audience = `//iam.googleapis.com/projects/${projectNumber}/locations/global/workloadIdentityPools/buildkite/providers/buildkite`;
  const scope = 'https://www.googleapis.com/auth/cloud-platform';
  const job = run('buildkite-agent', 'oidc', 'request-token', '--audience', `https:${audience}`);
  const { access_token } = await post('https://sts.googleapis.com/v1/token', {
    grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
    requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
    subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
    subjectToken: job,
    audience,
    scope,
  });
  const account = `rules-deployer@${project}.iam.gserviceaccount.com`;
  const { accessToken } = await post(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${account}:generateAccessToken`,
    {
      scope: [
        scope,
        'https://www.googleapis.com/auth/firebase.database',
        'https://www.googleapis.com/auth/userinfo.email',
      ],
      lifetime: '600s',
    },
    access_token,
  );
  return accessToken;
}

if (onBuildkite) {
  // Retrying an old build mustn't put old rules back.
  const branch = process.env['BUILDKITE_BRANCH'];
  const latest = run('git', 'ls-remote', 'origin', `refs/heads/${branch}`).split(/\s/)[0];
  if (latest !== run('git', 'rev-parse', 'HEAD')) {
    console.log(`${branch} has moved on, so its latest build deploys the rules.`);
    process.exit(0);
  }
}

const token = onBuildkite ? await buildkiteToken() : run('gcloud', 'auth', 'print-access-token');
const headers = {
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
  ...(!onBuildkite && { 'x-goog-user-project': project }),
};
let differs = false;

/** Says whether the rules match, and deploys them if they don't (unless it's only a check). */
async function sync(name: string, matches: boolean, deploy: () => Promise<unknown>) {
  if (matches) {
    console.log(`${name} rules on ${project} are up to date.`);
  } else if (check) {
    differs = true;
    console.log(`${name} rules on ${project} differ from this checkout.`);
  } else {
    await deploy();
    console.log(`Deployed the ${name} rules to ${project}.`);
  }
}

const databaseUrl = `https://${project}-default-rtdb.firebaseio.com/.settings/rules.json`;
const databaseRules = read('database.rules.json');
const liveDatabase = await request(databaseUrl, { headers });
await sync(
  'Database',
  JSON.stringify(liveDatabase) === JSON.stringify(JSON.parse(databaseRules)),
  () => request(databaseUrl, { method: 'PUT', headers, body: databaseRules }),
);

const RULES = 'https://firebaserules.googleapis.com/v1';
const release = `projects/${project}/releases/firebase.storage/${project}.firebasestorage.app`;
const storageRules = read('storage.rules');
const { rulesetName } = await request(`${RULES}/${release}`, { headers });
const liveStorage = await request(`${RULES}/${rulesetName}`, { headers });
await sync('Storage', liveStorage.source.files[0]?.content === storageRules, async () => {
  const ruleset = await request(`${RULES}/projects/${project}/rulesets`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ source: { files: [{ name: 'storage.rules', content: storageRules }] } }),
  });
  await request(`${RULES}/${release}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ release: { name: release, rulesetName: ruleset.name } }),
  });
});

if (differs) process.exitCode = 1;
