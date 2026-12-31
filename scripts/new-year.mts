// Sets up a new year's Firebase project, so moving the site to a new year is the same few commands
// every time. Create the empty project first (Firebase console, on the Blaze plan), then run the
// steps in order:
//
//   project   Turns on the APIs, then creates the web app, Realtime Database, Storage bucket and
//             sign-in providers. Deploys the security rules, and saves the first admin and settings.
//   code      Points the repository at the new project: the environment, Firebase and Angular
//             config, links to the site's address, and last year's ticket sales. Review and commit it.
//   backend   Creates the App Hosting backend, deploying a branch of the GitHub repository. The first
//             run prints a link to authorize GitHub in a browser; open it, then run the step again.
//   secrets   Copies the App Hosting secrets from last year's project, without showing them.
//   ci        Lets the Buildkite pipeline deploy the security rules when main changes (see
//             scripts/deploy-rules.mts), without a stored key.
//   domain    Connects <year>.devfest.mn to the backend and adds its DNS records.
//   status    Shows what exists, the domain's state and the latest rollouts. Changes nothing.
//
// Usage (needs `gcloud auth login` and `npx firebase login`, as an owner of the projects):
//   node scripts/new-year.mts <step> --year 2027 [--apply]
//
// Options: --site https://devfest.mn (code; default https://<year>.devfest.mn), --branch main,
// --from-year <last year>, --admin <email, default your gcloud account>.
//
// Without --apply a step prints what it would do and changes nothing. Every step skips what's
// already there, so any of them can be run again safely.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [step, ...args] = process.argv.slice(2);
const option = (name: string, fallback = '') => {
  const index = args.indexOf(name);
  return index >= 0 ? (args[index + 1] ?? '') : fallback;
};
const year = option('--year');
const STEPS = ['project', 'code', 'backend', 'secrets', 'ci', 'domain', 'status'];
if (!STEPS.includes(step) || !/^20\d\d$/.test(year)) {
  console.error(`Usage: node scripts/new-year.mts <${STEPS.join('|')}> --year <year> [--apply]`);
  process.exit(1);
}
const apply = args.includes('--apply');
const branch = option('--branch', 'main');
const lastYear = option('--from-year', String(Number(year) - 1));

const project = `devfestmn-${year}`;
const backendId = `${project}-webapp`;
const database = `${project}-default-rtdb`;
const bucket = `${project}.firebasestorage.app`;
const domain = `${year}.devfest.mn`;
const region = 'us-central1';
const location = `projects/${project}/locations/${region}`;
const backendName = `${location}/backends/${backendId}`;
const serviceAccount = `firebase-app-hosting-compute@${project}.iam.gserviceaccount.com`;
const REPO = 'https://github.com/StephenFluin/devfest-mn.git';
const REPO_ID = 'StephenFluin-devfest-mn';
/** Where the devfest.mn DNS zone lives, whichever year's project serves the site. */
const DNS_PROJECT = 'fluindotio';
const DNS_ZONE = 'devfest-mn';
const SECRETS = ['eventbriteToken', 'resendApiKey'];

const SERVICES = [
  'apikeys',
  'artifactregistry',
  'cloudbilling',
  'cloudbuild',
  'developerconnect',
  'firebase',
  'firebaseapphosting',
  'firebasedatabase',
  'firebaserules',
  'firebasestorage',
  'iam',
  'iamcredentials',
  'identitytoolkit',
  'run',
  'secretmanager',
  'storage',
  'sts',
  // Browser error reporting (src/app/crashlytics.ts).
  'clienttelemetry',
  'firebasecrashlytics',
  'firebasetelemetry',
  'firebasetelemetryadmin',
];

type Json = any;

const HOSTING = 'https://firebaseapphosting.googleapis.com/v1beta';
const CONNECT = 'https://developerconnect.googleapis.com/v1';
const IDENTITY = 'https://identitytoolkit.googleapis.com';
const DATABASE = 'https://firebasedatabase.googleapis.com/v1beta';
const STORAGE = 'https://firebasestorage.googleapis.com/v1beta';

const gcloud = (...command: string[]) =>
  execFileSync('gcloud', [...command, '--quiet'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const firebase = (...command: string[]) =>
  execFileSync('npx', ['firebase', ...command, '--project', project], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const token = gcloud('auth', 'print-access-token');

/** Calls a Google API. A GET of something that doesn't exist gives undefined; other errors throw. */
async function api(url: string, method = 'GET', body?: object): Promise<Json> {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-goog-user-project': project,
    },
    body: body && JSON.stringify(body),
  });
  if (method === 'GET' && response.status === 404) return undefined;
  const json = (await response.json()) as Json;
  if (!response.ok) {
    throw new Error(`${method} ${url}: ${response.status} ${json.error?.message}`);
  }
  return json;
}

/** Waits for a long-running operation, given the API it came from, and returns its result. */
async function finish(base: string, operation: Json): Promise<Json> {
  while (!operation.done) {
    await sleep(3000);
    operation = await api(`${base}/${operation.name}`);
  }
  if (operation.error) throw new Error(operation.error.message);
  return operation.response;
}

/** Says what's already done, or does it (with --apply), or says it would (without). */
async function ensure(what: string, done: boolean, make: () => unknown) {
  if (done) {
    console.log(`  ok      ${what}`);
  } else if (apply) {
    console.log(`  doing   ${what}`);
    await make();
  } else {
    console.log(`  would   ${what}`);
  }
}

/**
 * New projects take a little while to notice new APIs and service accounts, so try a few times when
 * that's the problem. Anything else fails right away.
 */
async function retry<T>(attempt: () => T | Promise<T>, tries = 6): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await attempt();
    } catch (error) {
      const settling = /has not been used|is disabled|does not exist|40[39]|permission/i;
      if (i >= tries || !settling.test(`${error.message} ${error.stderr ?? ''}`)) throw error;
      console.log(`          not ready yet, trying again (${i} of ${tries - 1})`);
      await sleep(5000);
    }
  }
}

const webApp = (): Json =>
  JSON.parse(firebase('apps:list', 'WEB', '--json')).result.find(
    (app: Json) => app.displayName === backendId,
  );

async function setUpProject() {
  const enabled = new Set(
    gcloud(
      'services',
      'list',
      '--enabled',
      `--project=${project}`,
      '--format=value(config.name)',
    ).split('\n'),
  );
  const missing = SERVICES.map((name) => `${name}.googleapis.com`).filter(
    (name) => !enabled.has(name),
  );
  await ensure(`APIs${missing.length ? `: ${missing.join(', ')}` : ''}`, !missing.length, () =>
    gcloud('services', 'enable', ...missing, `--project=${project}`),
  );
  if (missing.length && !apply) {
    console.log(
      '\nThe rest can only be checked once those APIs are on. With --apply this creates:',
    );
    console.log(`  web app ${backendId}, database ${database}, bucket ${bucket},`);
    console.log('  Google and anonymous sign-in, security rules, first admin and settings.');
    return;
  }

  await ensure(`Web app ${backendId}`, !!webApp(), () => firebase('apps:create', 'WEB', backendId));

  // The CLI can't create a project's first database, so this asks the API for it.
  const instances = `${DATABASE}/projects/${project}/locations/${region}/instances`;
  const hasDatabase = !!(await retry(() => api(`${instances}/${database}`)));
  await ensure(`Realtime Database ${database}`, hasDatabase, () =>
    retry(() => api(`${instances}?databaseId=${database}`, 'POST', { type: 'DEFAULT_DATABASE' })),
  );

  const defaultBucket = `${STORAGE}/projects/${project}/defaultBucket`;
  const hasBucket = !!(await retry(() => api(defaultBucket)));
  await ensure(`Storage bucket ${bucket}`, hasBucket, () =>
    retry(() => api(defaultBucket, 'POST', { location: region })),
  );

  await setUpSignIn();

  // Rules deploys replace whatever is there, so this runs every time.
  await ensure('Database and Storage security rules', false, () =>
    firebase('deploy', '--only', 'database,storage'),
  );

  await seedDatabase();
}

/** Google sign-in for admins, anonymous for speakers' edit links, and the domains allowed to use them. */
async function setUpSignIn() {
  const configUrl = `${IDENTITY}/admin/v2/projects/${project}/config`;
  const google = `${IDENTITY}/admin/v2/projects/${project}/defaultSupportedIdpConfigs/google.com`;
  let config = await api(configUrl);
  const ready = !!config?.signIn?.anonymous?.enabled && !!(config && (await api(google))?.enabled);
  await ensure('Google and anonymous sign-in', ready, () => {
    // The CLI creates the OAuth client, but only from a firebase.json. Use a temporary one, so the
    // support email (a person's Google account) stays out of the repository.
    const folder = mkdtempSync(join(tmpdir(), 'new-year-'));
    try {
      const file = join(folder, 'firebase.json');
      const googleSignIn = { oAuthBrandDisplayName: `DevFestMN ${year}`, supportEmail: account() };
      writeFileSync(
        file,
        JSON.stringify({ auth: { providers: { anonymous: true, googleSignIn } } }),
      );
      firebase('deploy', '--only', 'auth', '--config', file);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
  config = await api(configUrl);
  const domains: string[] = config?.authorizedDomains ?? [];
  const wanted = [...new Set([...domains, 'localhost', domain, 'devfest.mn'])];
  await ensure(
    `Sign-in allowed on ${domain} and devfest.mn`,
    wanted.length === domains.length,
    () => api(`${configUrl}?updateMask=authorizedDomains`, 'PATCH', { authorizedDomains: wanted }),
  );
}

const account = () => gcloud('config', 'get-value', 'account');

const readDatabase = (path: string): Json =>
  JSON.parse(firebase('database:get', path, '--instance', database) || 'null');

/** The first admin, and a site that doesn't sell last year's tickets. Leaves saved values alone. */
async function seedDatabase() {
  const write = (path: string, value: object) =>
    firebase('database:update', path, '-d', JSON.stringify(value), '--instance', database, '-f');

  const email = option('--admin') || account();
  // The same key the database rules work out: the lowercase address with its dots as commas.
  const key = email.toLowerCase().replaceAll('.', ',');
  const admins = readDatabase('/adminEmails') ?? {};
  await ensure(`Admin invite for ${email}`, !!admins[key], () =>
    write(`/adminEmails/${key}`, { email, addedAt: Date.now() }),
  );

  const settingsPath = `/devfest${year}/settings`;
  const settings = readDatabase(settingsPath) ?? {};
  const defaults = { showRegister: false, showPreviewBanner: true };
  const unset = Object.fromEntries(
    Object.entries(defaults).filter(([name]) => !(name in settings)),
  );
  await ensure(
    'Settings: tickets off and the preview banner on, until an admin changes them',
    !Object.keys(unset).length,
    () => write(settingsPath, unset),
  );
}

/**
 * The files that name the year's project. Values are found by what surrounds them rather than by
 * last year's value, so it can run twice, or again at launch with another --site.
 */
async function updateCode() {
  const app = webApp();
  if (!app) throw new Error('Run the project step first.');
  const { sdkConfig } = JSON.parse(firebase('apps:sdkconfig', 'WEB', app.appId, '--json')).result;
  const site = option('--site', `https://${domain}`).replace(/\/$/, '');

  const edit = async (path: string, change: (text: string) => string) => {
    const file = join(root, path);
    const before = readFileSync(file, 'utf8');
    const after = change(before);
    await ensure(path, after === before, () => writeFileSync(file, after));
  };

  await edit('src/environments/environment.ts', (text) => {
    const value = (name: string, to: string) => {
      const line = new RegExp(`(\\n\\s+${name}: )'[^']*'`);
      if (!line.test(text)) throw new Error(`environment.ts has no ${name} to change.`);
      text = text.replace(line, `$1'${to}'`);
    };
    // Last year's tickets and sponsor sheet; the new ones are filled in once they exist.
    if (!text.includes(`year: '${year}'`)) {
      value('eventbriteEventId', '');
      value('sponsorPacket', '');
    }
    value('year', year);
    value('siteUrl', site);
    for (const name of [
      'apiKey',
      'authDomain',
      'databaseURL',
      'projectId',
      'storageBucket',
      'messagingSenderId',
      'appId',
    ]) {
      value(name, sdkConfig[name]);
    }
    return text;
  });
  await edit('.firebaserc', (text) => text.replace(/devfestmn-20\d\d/g, project));
  await edit('firebase.json', (text) => text.replace(/devfestmn-20\d\d-webapp/g, backendId));
  // The names the server answers to; anything else gets an error.
  await edit('angular.json', (text) =>
    text
      .replace(/devfestmn-20\d\d-webapp--devfestmn-20\d\d/g, `${backendId}--${project}`)
      .replace(/"20\d\d\.devfest\.mn"/g, `"${domain}"`),
  );
  await edit('package.json', (text) =>
    text.replace(
      /--project devfestmn-20\d\d --app \S+/g,
      `--project ${project} --app ${app.appId}`,
    ),
  );
  const siteAddress = /https:\/\/(20\d\d\.)?devfest\.mn(?=\/)/g;
  await edit('src/index.html', (text) => text.replace(siteAddress, site));
  await edit('src/robots.txt', (text) => text.replace(siteAddress, site));
  await edit('src/app/past/past.component.ts', (text) =>
    text.includes(`${lastYear}.devfest.mn`)
      ? text
      : text.replace(
          /( *)<li><a href="https:\/\/20/,
          `$1<li><a href="https://${lastYear}.devfest.mn">DevFestMN ${lastYear}</a></li>\n$&`,
        ),
  );
  await addTicketHistory();
}

/** Adds last year's ticket sales, with nothing about the buyers, to data/burndown-history.json. */
async function addTicketHistory() {
  const file = join(root, 'data/burndown-history.json');
  const history = JSON.parse(readFileSync(file, 'utf8'));
  await ensure(
    `Ticket sales of ${lastYear} in data/burndown-history.json`,
    !!history[lastYear],
    () => {
      const old = `devfestmn-${lastYear}`;
      const path = `/burndown/${lastYear}`;
      const { eventDate, orders } = JSON.parse(
        execFileSync(
          'npx',
          ['firebase', 'database:get', path, '--project', old, '--instance', `${old}-default-rtdb`],
          { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
        ),
      );
      history[lastYear] = {
        eventDate,
        orders: Object.values<Json>(orders ?? {}).map(({ day, time, tickets, price }) => ({
          day,
          time,
          tickets,
          price,
        })),
      };
      // One order per line, as the file has always been.
      const json = JSON.stringify(history, null, 2).replace(
        /\{\s+("day"[^}]*?)\s+\}/g,
        (_, order) => `{ ${order.replace(/\s*\n\s*/g, ' ')} }`,
      );
      writeFileSync(file, `${json}\n`);
    },
  );
  const saved = Object.keys(readDatabase('/burndown') ?? {});
  await ensure(
    'Past ticket sales in the new database',
    Object.keys(history).every((past) => saved.includes(past)),
    () => firebase('database:update', '/burndown', file, '--instance', database, '-f'),
  );
}

async function setUpBackend() {
  const app = webApp();
  if (!app) throw new Error('Run the project step first.');

  const accounts = gcloud(
    'iam',
    'service-accounts',
    'list',
    `--project=${project}`,
    '--format=value(email)',
  );
  await ensure(`Service account ${serviceAccount}`, accounts.includes(serviceAccount), () =>
    gcloud(
      'iam',
      'service-accounts',
      'create',
      'firebase-app-hosting-compute',
      '--display-name=Firebase App Hosting compute service account',
      `--project=${project}`,
    ),
  );
  const policy: Json = JSON.parse(
    gcloud('projects', 'get-iam-policy', project, '--format=json'),
  ).bindings;
  const member = `serviceAccount:${serviceAccount}`;
  // What the Firebase CLI gives a new backend's service account.
  for (const role of [
    'roles/firebaseapphosting.computeRunner',
    'roles/firebase.sdkAdminServiceAgent',
    'roles/developerconnect.readTokenAccessor',
    'roles/storage.objectViewer',
  ]) {
    const has = policy.some((b: Json) => b.role === role && b.members.includes(member));
    await ensure(`  ${role}`, has, () =>
      retry(() =>
        gcloud(
          'projects',
          'add-iam-policy-binding',
          project,
          `--member=${member}`,
          `--role=${role}`,
          '--condition=None',
        ),
      ),
    );
  }
  // Speakers' photo uploads are written by the server.
  const bucketPolicy: Json = JSON.parse(
    gcloud('storage', 'buckets', 'get-iam-policy', `gs://${bucket}`, '--format=json'),
  ).bindings;
  const creator = 'roles/storage.objectCreator';
  await ensure(
    `  ${creator} on ${bucket}`,
    bucketPolicy.some((b: Json) => b.role === creator && b.members.includes(member)),
    () =>
      gcloud(
        'storage',
        'buckets',
        'add-iam-policy-binding',
        `gs://${bucket}`,
        `--member=${member}`,
        `--role=${creator}`,
      ),
  );

  // The backend can exist, and have its domain set up, before GitHub is connected.
  const existing = await api(`${HOSTING}/${backendName}`);
  await ensure(`Backend ${backendId}`, !!existing, async () =>
    finish(
      HOSTING,
      await api(`${HOSTING}/${location}/backends?backendId=${backendId}`, 'POST', {
        servingLocality: 'GLOBAL_ACCESS',
        serviceAccount,
        appId: app.appId,
      }),
    ),
  );
  if (!existing?.codebase?.repository) {
    const repository = await connectGitHub();
    if (!repository) return;
    await ensure('Backend builds from the repository', false, async () =>
      finish(
        HOSTING,
        await api(`${HOSTING}/${backendName}?updateMask=codebase`, 'PATCH', {
          codebase: { repository, rootDirectory: '/' },
        }),
      ),
    );
  }

  const traffic = await api(`${HOSTING}/${backendName}/traffic`);
  await ensure(
    `Deploys ${branch} when it changes`,
    traffic?.rolloutPolicy?.codebaseBranch === branch,
    async () =>
      finish(
        HOSTING,
        await api(`${HOSTING}/${backendName}/traffic?updateMask=rolloutPolicy`, 'PATCH', {
          rolloutPolicy: { codebaseBranch: branch },
        }),
      ),
  );
}

/**
 * The project's link to the GitHub repository. GitHub has to be authorized by a person in a browser,
 * so this prints the link and gives undefined until that's been done.
 */
async function connectGitHub(): Promise<string | undefined> {
  const connections: Json[] =
    (await api(`${CONNECT}/${location}/connections?pageSize=1000`))?.connections ?? [];
  let connection =
    connections.find((c) => c.installationState.stage === 'COMPLETE') ??
    connections.find((c) => c.installationState.stage !== 'PENDING_USER_OAUTH') ??
    // Otherwise the one still waiting for someone to open its link.
    connections[0];
  await ensure('GitHub connection', !!connection, async () => {
    // Developer Connect keeps the GitHub token in Secret Manager. An hour is long enough to connect.
    const number = gcloud('projects', 'describe', project, '--format=value(projectNumber)');
    gcloud(
      'beta',
      'services',
      'identity',
      'create',
      '--service=developerconnect.googleapis.com',
      `--project=${project}`,
    );
    const expires = new Date(Date.now() + 3_600_000).toISOString();
    await retry(() =>
      gcloud(
        'projects',
        'add-iam-policy-binding',
        project,
        `--member=serviceAccount:service-${number}@gcp-sa-devconnect.iam.gserviceaccount.com`,
        '--role=roles/secretmanager.admin',
        `--condition=title=developer-connect-connection-setup,expression=request.time < timestamp("${expires}")`,
      ),
    );
    const id = `apphosting-github-conn-${Math.random().toString(36).slice(2, 9)}`;
    connection = await retry(async () =>
      finish(
        CONNECT,
        await api(`${CONNECT}/${location}/connections?connectionId=${id}`, 'POST', {
          githubConfig: { githubApp: 'FIREBASE' },
        }),
      ),
    );
  });
  if (!connection) return undefined;
  if (connection.installationState.stage === 'PENDING_USER_OAUTH') {
    console.log('\nOpen this link, and authorize GitHub. Then run this step again:');
    console.log(`  ${connection.installationState.actionUri}`);
    return undefined;
  }
  if (
    connection.installationState.stage !== 'COMPLETE' ||
    !connection.githubConfig.appInstallationId
  ) {
    // Authorized, but not yet pointed at the GitHub account that has the repository.
    const { installations = [] } = await api(
      `${CONNECT}/${connection.name}:fetchGitHubInstallations`,
    );
    const owner = REPO.split('/')[3];
    const installation = installations.find((item: Json) => item.name === owner);
    if (!installation) {
      console.log(
        `\nThe Firebase App Hosting GitHub app isn't installed for ${owner}. Install it at`,
      );
      console.log('  https://github.com/apps/firebase-app-hosting/installations/new');
      console.log('then run this step again.');
      return undefined;
    }
    await ensure(`GitHub app installation for ${owner}`, false, async () =>
      finish(
        CONNECT,
        await api(
          `${CONNECT}/${connection.name}?updateMask=githubConfig.appInstallationId`,
          'PATCH',
          { githubConfig: { appInstallationId: installation.id } },
        ),
      ),
    );
  }
  const link = `${connection.name}/gitRepositoryLinks/${REPO_ID}`;
  await ensure(`Repository ${REPO}`, !!(await api(`${CONNECT}/${link}`)), async () =>
    finish(
      CONNECT,
      await api(
        `${CONNECT}/${connection.name}/gitRepositoryLinks?gitRepositoryLinkId=${REPO_ID}`,
        'POST',
        { cloneUri: REPO },
      ),
    ),
  );
  return link;
}

async function copySecrets() {
  const names = gcloud('secrets', 'list', `--project=${project}`, '--format=value(name)').split(
    '\n',
  );
  for (const name of SECRETS) {
    await ensure(`Secret ${name}, from devfestmn-${lastYear}`, names.includes(name), () => {
      const value = execFileSync('gcloud', [
        'secrets',
        'versions',
        'access',
        'latest',
        `--secret=${name}`,
        `--project=devfestmn-${lastYear}`,
      ]);
      execFileSync(
        'gcloud',
        [
          'secrets',
          'create',
          name,
          '--replication-policy=automatic',
          '--data-file=-',
          `--project=${project}`,
        ],
        { input: value },
      );
    });
  }
  await ensure(`Let ${backendId} read them`, false, () =>
    firebase('apphosting:secrets:grantaccess', SECRETS.join(','), '--backend', backendId),
  );
}

/**
 * Trusts one job, the pipeline's deploy-rules step on main, to act as a service account that can
 * change the security rules. Google checks the identity Buildkite signs for each job.
 */
async function setUpCi() {
  const services = ['iam', 'iamcredentials', 'sts'].map((name) => `${name}.googleapis.com`);
  const enabled = gcloud(
    'services',
    'list',
    '--enabled',
    `--project=${project}`,
    '--format=value(config.name)',
  ).split('\n');
  const missing = services.filter((name) => !enabled.includes(name));
  await ensure(`APIs ${services.join(', ')}`, !missing.length, () =>
    gcloud('services', 'enable', ...missing, `--project=${project}`),
  );

  const deployer = `rules-deployer@${project}.iam.gserviceaccount.com`;
  const IAM = 'https://iam.googleapis.com/v1';
  const number = gcloud('projects', 'describe', project, '--format=value(projectNumber)');
  const hasAccount = !!(await api(`${IAM}/projects/${project}/serviceAccounts/${deployer}`));
  await ensure(`Service account ${deployer}`, hasAccount, () =>
    gcloud(
      'iam',
      'service-accounts',
      'create',
      'rules-deployer',
      '--display-name=Deploys security rules from Buildkite',
      `--project=${project}`,
    ),
  );
  const policy: Json = JSON.parse(
    gcloud('projects', 'get-iam-policy', project, '--format=json'),
  ).bindings;
  // The smallest predefined roles that can change each kind of rules. The database one can also
  // read and write the data, which is why only one step on main may use it.
  for (const role of ['roles/firebasedatabase.admin', 'roles/firebaserules.admin']) {
    const member = `serviceAccount:${deployer}`;
    const has = policy.some((b: Json) => b.role === role && b.members.includes(member));
    await ensure(`  ${role}`, has, () =>
      retry(() =>
        gcloud(
          'projects',
          'add-iam-policy-binding',
          project,
          `--member=${member}`,
          `--role=${role}`,
          '--condition=None',
        ),
      ),
    );
  }

  const where = ['--location=global', `--project=${project}`];
  const poolName = `projects/${number}/locations/global/workloadIdentityPools/buildkite`;
  await ensure('Identity pool buildkite', !!(await findPool(`${IAM}/${poolName}`)), () =>
    gcloud(
      'iam',
      'workload-identity-pools',
      'create',
      'buildkite',
      '--display-name=Buildkite',
      ...where,
    ),
  );
  const provider = `${IAM}/${poolName}/providers/buildkite`;
  await ensure('Trust in the deploy-rules step on main', !!(await findPool(provider)), () =>
    retry(() =>
      gcloud(
        'iam',
        'workload-identity-pools',
        'providers',
        'create-oidc',
        'buildkite',
        '--workload-identity-pool=buildkite',
        '--issuer-uri=https://agent.buildkite.com',
        // Buildkite's own subject has the commit in it, and is longer than Google allows.
        '--attribute-mapping=google.subject=assertion.pipeline_slug',
        "--attribute-condition=assertion.organization_slug == 'stephen-fluin' && " +
          "assertion.pipeline_slug == 'devfest-mn' && assertion.build_branch == 'main' && " +
          "assertion.step_key == 'deploy-rules'",
        ...where,
      ),
    ),
  );
  const principal = `principal://iam.googleapis.com/${poolName}/subject/devfest-mn`;
  const user = 'roles/iam.workloadIdentityUser';
  const accountPolicy: Json[] = hasAccount
    ? (JSON.parse(
        gcloud(
          'iam',
          'service-accounts',
          'get-iam-policy',
          deployer,
          `--project=${project}`,
          '--format=json',
        ),
      ).bindings ?? [])
    : [];
  await ensure(
    'That step may act as the service account',
    accountPolicy.some((b) => b.role === user && b.members.includes(principal)),
    () =>
      retry(() =>
        gcloud(
          'iam',
          'service-accounts',
          'add-iam-policy-binding',
          deployer,
          `--member=${principal}`,
          `--role=${user}`,
          `--project=${project}`,
        ),
      ),
  );
}

/** An identity pool or provider, or undefined if there isn't one; Google answers 403 for some. */
async function findPool(url: string): Promise<Json> {
  try {
    return await api(url);
  } catch (error) {
    if (/: 403 .*may not exist/.test(error.message)) return undefined;
    throw error;
  }
}

interface DnsRecord {
  domainName: string;
  type: string;
  rdata: string;
  requiredAction?: string;
}

async function setUpDomain() {
  const url = `${HOSTING}/${backendName}/domains/${domain}`;
  // Not waited for: App Hosting only finishes creating the domain once its DNS records exist.
  await ensure(`Domain ${domain} on ${backendId}`, !!(await api(url)), () =>
    api(`${HOSTING}/${backendName}/domains?domainId=${domain}`, 'POST', {}),
  );
  let state = await api(url);
  if (!state && !apply) {
    console.log('  would   add the DNS records App Hosting asks for');
    return;
  }
  // The records take a moment to appear after the domain is created.
  for (let i = 0; i < 12 && !state?.customDomainStatus?.requiredDnsUpdates && apply; i++) {
    if (state?.customDomainStatus?.hostState === 'HOST_ACTIVE') break;
    await sleep(5000);
    state = await api(url);
  }
  const updates: Json[] = state?.customDomainStatus?.requiredDnsUpdates ?? [];
  const records: DnsRecord[] = updates
    .flatMap((update) => update.desired ?? [])
    .flatMap((set: Json) => set.records ?? [])
    .filter((record: DnsRecord) => record.requiredAction !== 'REMOVE');
  const groups = new Map<string, DnsRecord[]>();
  for (const record of records) {
    const name = `${record.domainName.replace(/\.$/, '')}.`;
    // Only this year's names. devfest.mn itself is switched over by hand, at launch.
    if (
      name !== `${domain}.` &&
      !name.endsWith(`.${domain}.`) &&
      !name.startsWith('_acme-challenge')
    ) {
      throw new Error(`App Hosting asked for a record on ${name}, which this script won't change.`);
    }
    groups.set(`${name} ${record.type}`, [...(groups.get(`${name} ${record.type}`) ?? []), record]);
  }
  for (const [key, group] of groups) {
    const [name, type] = key.split(' ');
    const values = group.map(({ rdata }) =>
      type === 'TXT' && !rdata.startsWith('"')
        ? `"${rdata}"`
        : type === 'CNAME' && !rdata.endsWith('.')
          ? `${rdata}.`
          : rdata,
    );
    const zone = [`--zone=${DNS_ZONE}`, `--project=${DNS_PROJECT}`];
    const current: Json[] = JSON.parse(
      gcloud(
        'dns',
        'record-sets',
        'list',
        ...zone,
        `--name=${name}`,
        `--type=${type}`,
        '--format=json',
      ),
    );
    const now: string[] = current[0]?.rrdatas ?? [];
    if (now.length && !values.every((value) => now.includes(value))) {
      throw new Error(
        `${name} already has a ${type} record (${now.join(', ')}), and App Hosting wants ` +
          `${values.join(', ')}. Sort that out by hand, so nothing gets replaced by accident.`,
      );
    }
    await ensure(`DNS ${name} ${type} ${values.join(', ')}`, !!now.length, () =>
      gcloud(
        'dns',
        'record-sets',
        'create',
        name,
        `--type=${type}`,
        '--ttl=300',
        `--rrdatas=${values.join(',')}`,
        ...zone,
      ),
    );
  }
  showDomain(await api(url));
}

function showDomain(state: Json) {
  const { hostState, ownershipState, certState, issues = [] } = state?.customDomainStatus ?? {};
  console.log(`\n${domain}: ${[hostState, ownershipState, certState].join(', ')}`);
  for (const issue of issues) console.log(`  ${issue.message}`);
}

async function showStatus() {
  const backend = await api(`${HOSTING}/${backendName}`);
  console.log(`Backend: ${backend ? `https://${backend.uri}` : 'none yet'}`);
  if (!backend) return;
  const traffic = await api(`${HOSTING}/${backendName}/traffic`);
  console.log(`Deploys: ${traffic?.rolloutPolicy?.codebaseBranch ?? 'no branch'}`);
  const { rollouts = [] } = (await api(`${HOSTING}/${backendName}/rollouts`)) ?? {};
  rollouts
    .sort((a: Json, b: Json) => b.createTime.localeCompare(a.createTime))
    .slice(0, 5)
    .forEach((rollout: Json) =>
      console.log(
        `  ${rollout.createTime.slice(0, 16)}  ${rollout.state}  ${rollout.error?.message ?? ''}`,
      ),
    );
  showDomain(await api(`${HOSTING}/${backendName}/domains/${domain}`));
}

const steps: Record<string, () => Promise<void>> = {
  project: setUpProject,
  code: updateCode,
  backend: setUpBackend,
  secrets: copySecrets,
  ci: setUpCi,
  domain: setUpDomain,
  status: showStatus,
};
console.log(`${project}: ${step}${apply || step === 'status' ? '' : ' (dry run; add --apply)'}`);
await steps[step]();
