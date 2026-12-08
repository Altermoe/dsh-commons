import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { HOSTING_STEPS, type HostingStep } from '../../onboarding.js';
import type { StatusPayload } from '../types.js';
import { copyText } from '../im/chat/context-menu.js';
import { useImApp } from '../im/context.js';
import { communitySiteOrigin } from '../im/discovery.js';
import { PrimaryButton, SelectField, TextButton, TextField } from '../im/primitives.js';
import {
  accountId,
  bootstrapCommand,
  INITIAL_PACKAGE_TITLE,
  READY_COMPONENTS,
  READY_EXAMPLE,
  readReadyResult,
} from './hosting-model.js';
import { GuideDiagram, GuideScreen, GuideSteps } from './shared.js';
import type { GuideSession } from './use-guide.js';

const titles: Record<HostingStep, string> = {
  prepare: 'Prepare your computer',
  ready: 'Start the community site',
  package: 'Open your first service package',
  operations: 'Verify package operations',
  admin: 'Verify node administration',
};

const nodeDownload = 'https://nodejs.org/en/download';
const dockerDownloads = {
  windows: 'https://docs.docker.com/desktop/setup/install/windows-install/',
  mac: 'https://docs.docker.com/desktop/setup/install/mac-install/',
  linux: 'https://docs.docker.com/engine/install/',
};
type Platform = keyof typeof dockerDownloads;
const platforms = { windows: 'Windows', mac: 'macOS', linux: 'Linux' };

function computerPlatform(): Platform {
  const platform = navigator.platform.toLowerCase();
  if (platform.startsWith('win')) return 'windows';
  return platform.startsWith('mac') ? 'mac' : 'linux';
}

function ExternalLink({ href, label }: { href: string; label: string }): ReactNode {
  return (
    <a className="dshc-im-guide__link" href={href} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}

function CommandLine({ command }: { command: string }): ReactNode {
  const { t } = useImApp();
  const [feedback, setFeedback] = useState('');
  return (
    <div className="dshc-im-guide__command">
      <code>{command}</code>
      <TextButton
        label={t('Copy command')}
        onClick={() =>
          void copyText(command).then((copied) =>
            setFeedback(t(copied ? 'Copied' : 'Select the command to copy it manually.')),
          )
        }
      />
      <span role="status">{feedback}</span>
    </div>
  );
}

export function HostingIntro({ guide }: { guide: GuideSession }): ReactNode {
  const { t, ui } = useImApp();
  const open = (branch: 'hosting-demo' | 'hosting-live') => {
    guide.update({ action: 'select', branch });
    ui.push({ name: 'onboarding', page: branch });
  };
  return (
    <GuideScreen
      title={t('Beginner guide')}
      heading={t('Learn to host a community')}
      stepKey="hosting"
      onBack={ui.back}
    >
      <p>
        {t(
          'To join a community someone else runs, go to Chats. To serve your own community from your computer, start here.',
        )}
      </p>
      <p>
        {t(
          'Members connect to a site address. A Commons node on your computer runs the site. A service package groups the communities and rooms managed by one account.',
        )}
      </p>
      <GuideDiagram kind="hosting" />
      <PrimaryButton label={t('Walk through a demo')} onClick={() => open('hosting-demo')} />
      <TextButton label={t('Work on my computer')} onClick={() => open('hosting-live')} />
    </GuideScreen>
  );
}

function HostingDemo({ step, next }: { step: HostingStep; next?: () => void }): ReactNode {
  const { t } = useImApp();
  const examples: Record<HostingStep, ReactNode> = {
    prepare: (
      <p>
        {t(
          'On the computer running DSH, install Node.js and Docker, then open a terminal in the project folder.',
        )}
      </p>
    ),
    ready: (
      <>
        <strong>{t('Site ready')}</strong>
        <code className="dshc-im-guide__sample">{READY_EXAMPLE}</code>
        <p>{t('Database, chat and attachments are all reachable.')}</p>
      </>
    ),
    package: (
      <>
        <strong>{t('Your service package is visible')}</strong>
        <p>
          {t('Garden community service')} · {t('Owner account')} {t('Garden keeper')}
        </p>
        <p>
          {t(
            'A new package can be empty. Create communities and rooms after verifying operations.',
          )}
        </p>
      </>
    ),
    operations: (
      <>
        <strong>{t('Package operations verified')}</strong>
        <p>
          {t(
            'The owner verifies a passkey on the community site. The package then offers an operations audit and community creation.',
          )}
        </p>
        <DelegationLesson />
      </>
    ),
    admin: (
      <>
        <strong>{t('Trusted nodes')}</strong>
        <p>{t('Read succeeded · 0 trusted nodes')}</p>
        <p>
          {t(
            'The node uses its own admin credential. A community operator verifies separately on the site.',
          )}
        </p>
      </>
    ),
  };
  return (
    <>
      <div className="dshc-im-guide__result">
        <span className="dshc-im-guide__note">{t('Demo')}</span>
        {examples[step]}
      </div>
      {next && <PrimaryButton label={t('Next demo step')} onClick={next} />}
    </>
  );
}

function Prepare({
  next,
  platform,
  setPlatform,
}: {
  next: () => void;
  platform: Platform;
  setPlatform: (platform: Platform) => void;
}): ReactNode {
  const { t } = useImApp();
  return (
    <>
      <p>
        {t(
          'Use a computer you manage that runs both DSH and the community services. When it is off, members cannot reach the site.',
        )}
      </p>
      <SelectField
        label={t('Operating system')}
        value={platform}
        options={Object.entries(platforms).map(([id, title]) => ({ id, title }))}
        onChange={(id) => setPlatform(id as Platform)}
      />
      <p>{t('Node.js runs the deployment commands. Docker runs the background services.')}</p>
      <ExternalLink href={nodeDownload} label={t('Download Node.js')} />
      <ExternalLink
        href={dockerDownloads[platform]}
        label={t('Install Docker for {platform}', { platform: platforms[platform] })}
      />
      <p>
        {t(
          'Extract the full project that matches your plugin version. Open a terminal in the folder containing deploy. Copy a command below, paste it into the terminal, then press Enter.',
        )}
      </p>
      <CommandLine command="node --version" />
      <CommandLine command="docker compose version" />
      <CommandLine command="docker info" />
      <details className="dshc-im-guide__details">
        <summary>{t('Fix a preparation problem')}</summary>
        <p>
          {t(
            'Check the Node.js version against engines.node in the project’s package.json. If a command is missing, install it and reopen the terminal. If Docker cannot connect, start Docker and retry docker info.',
          )}
        </p>
        <p>
          {t(
            'If the deployment script is missing, open the terminal one level above the deploy folder.',
          )}
        </p>
      </details>
      <PrimaryButton label={t('My tools are ready')} onClick={next} />
    </>
  );
}

function Readiness({ guide, next }: { guide: GuideSession; next: () => void }): ReactNode {
  const { t } = useImApp();
  const { hosting, setHosting } = guide;
  const site = communitySiteOrigin(hosting.address);
  const [output, setOutput] = useState('');
  const result = readReadyResult(output);
  const mismatch =
    output.trim() !== '' &&
    (!result ||
      result.status !== 'ready' ||
      READY_COMPONENTS.some((item) => result[item] !== 'ok'));
  return (
    <>
      <p>
        {t(
          'Initialize private deployment settings, then download and start the services. Run one line at a time from your project folder.',
        )}
      </p>
      <CommandLine command="node deploy/community.mjs init" />
      <CommandLine command="node deploy/community.mjs up" />
      <TextField
        label={t('Community site address')}
        value={hosting.address}
        onChange={(address) => {
          setHosting({ address });
          setOutput('');
        }}
        maxLength={2_048}
        hint={
          site === null ? t('Use an HTTPS site address or a local loopback address.') : undefined
        }
      />
      {site && (
        <ExternalLink
          href={site + '/v1/community/ready'}
          label={t('Open or retry the readiness page')}
        />
      )}
      <p>
        {t(
          'Compare the browser response to this result. The three fields report database, chat and attachment access.',
        )}
      </p>
      <code className="dshc-im-guide__sample">{READY_EXAMPLE}</code>
      <details className="dshc-im-guide__details">
        <summary>{t('If the site is still starting')}</summary>
        <TextField
          label={t('Paste the readiness result to check each service')}
          value={output}
          onChange={setOutput}
          multiline
          maxLength={2_048}
        />
        {result ? (
          <div role="status">
            {result.status !== 'ready' && <p>{t('The overall status is still waiting.')}</p>}
            <ul className="dshc-im-guide__steps">
              {READY_COMPONENTS.map((item) => (
                <li key={item}>
                  <code>{item}</code> · {t(result[item] === 'ok' ? 'Ready' : 'Waiting')}
                </li>
              ))}
            </ul>
          </div>
        ) : output.trim() === '' ? null : (
          <p role="status">{t('Copy the JSON result from the readiness page.')}</p>
        )}
        <p>
          {t(
            'For database, chat or attachment errors, check the corresponding container logs, then retry the readiness page.',
          )}
        </p>
        <CommandLine command="node deploy/community.mjs logs --tail 100 node postgres" />
        <CommandLine command="node deploy/community.mjs logs --tail 100 node synapse" />
        <CommandLine command="node deploy/community.mjs logs --tail 100 node rustfs" />
      </details>
      <p>
        {t(
          'localhost means the computer opening the address. To invite friends, configure an HTTPS domain using docs/guides/community-docker.md and try the readiness page from another device. Keep the site address stable after creating accounts.',
        )}
      </p>
      <details className="dshc-im-guide__details">
        <summary>{t('Pause the local services')}</summary>
        <CommandLine command="node deploy/community.mjs down" />
        <p>{t('The volumes keep your data. Run up to start the services again.')}</p>
      </details>
      <PrimaryButton
        label={t('I saw the ready result')}
        disabled={site === null || mismatch}
        onClick={() => {
          if (site === null) return;
          setHosting((attempt) => ({ ...attempt, readyOrigin: site }));
          next();
        }}
      />
    </>
  );
}

function DelegationLesson(): ReactNode {
  const { t } = useImApp();
  return (
    <details className="dshc-im-guide__details">
      <summary>{t('Optional · Delegate package operations')}</summary>
      <p>
        {t(
          'In Accounts, choose the site and service package, then check your helper’s account ID for the same site. For example, a helper named Robin might give you account ID {id}.',
          { id: '63a2f898-3179-45d3-acbb-9a08acb2da0b' },
        )}
      </p>
      <p>
        {t(
          'Choose Delegate operations for seven days. To end it early, select the same account and choose Revoke delegation.',
        )}
      </p>
    </details>
  );
}

function PackageOrOperations({
  guide,
  step,
  reloadStatus,
  goto,
}: {
  guide: GuideSession;
  step: 'package' | 'operations';
  reloadStatus: (signal?: AbortSignal) => Promise<StatusPayload | null>;
  goto: (step: HostingStep) => void;
}): ReactNode {
  const { t, ui, capability } = useImApp();
  const { hosting, setHosting } = guide;
  const site = communitySiteOrigin(hosting.address);
  const [checked, setChecked] = useState(false);
  const [confirm, setConfirm] = useState<string>();
  const checkRequest = useRef<AbortController>();
  const check = useCallback(async () => {
    checkRequest.current?.abort();
    const controller = new AbortController();
    checkRequest.current = controller;
    setChecked(false);
    const status = await reloadStatus(controller.signal);
    if (!controller.signal.aborted) setChecked(status !== null);
  }, [reloadStatus]);
  useEffect(() => {
    void check();
    return () => checkRequest.current?.abort();
  }, [check]);
  const status = capability.status;
  const snapshot = checked && status.phase === 'ready' ? status.data?.community : undefined;
  const account = snapshot?.discovery?.accounts?.find(
    (entry) => entry.origin === site && entry.signedIn && !entry.issue,
  );
  const owner = accountId(account?.accountId);
  const binding = owner && `${site}/${owner}`;
  const packageId = accountId(hosting.packageId);
  const pack =
    owner !== undefined && packageId !== undefined
      ? snapshot?.servicePackages?.find(
          (entry) => entry.site === site && entry.owner && entry.packageId === packageId,
        )
      : undefined;
  const command = bootstrapCommand(owner);
  const openAccounts = () => ui.push({ name: 'community-accounts', origin: site ?? undefined });

  return (
    <>
      <p>
        <strong>{t('Community site address')}</strong> · {site ?? hosting.address}
      </p>
      {hosting.readyOrigin === site && site !== null ? (
        <p className="dshc-im-guide__note">{t('Readiness compared by you in the browser')}</p>
      ) : (
        <TextButton
          label={t('Recheck the site address and readiness')}
          onClick={() => goto('ready')}
        />
      )}
      {step === 'package' ? (
        <>
          <p>
            {t(
              'For a local site, open Plugin settings → Advanced settings, add this exact address under Allowed private community origins and save.',
            )}
          </p>
          <TextButton
            label={t('Plugin settings')}
            onClick={() => ui.push({ name: 'settings', page: 'plugin' })}
          />
          <p>
            {t(
              'Open Browse by domain, enter the site address, and verify your account on that site. Then open My profile → Account, choose the same site and copy your Community account ID.',
            )}
          </p>
          <TextButton
            label={t('Browse by domain')}
            disabled={site === null || status.data?.community?.discovery === undefined}
            onClick={() =>
              ui.push({ name: 'discovery-address', mode: 'site', address: site ?? undefined })
            }
          />
          <TextButton label={t('Community accounts')} onClick={openAccounts} />
          {binding && command ? (
            <>
              <p>
                {t('This package will belong to {name} ({account}) on {site}.', {
                  name: account?.name ?? owner,
                  account: owner,
                  site: site ?? '',
                })}
              </p>
              <p>{t('The example package name is {name}.', { name: INITIAL_PACKAGE_TITLE })}</p>
              {confirm === binding ? (
                <CommandLine command={command} />
              ) : (
                <PrimaryButton
                  label={t('Confirm the owner account')}
                  onClick={() => setConfirm(binding)}
                />
              )}
              <p>
                {t(
                  'Keep the same bootstrap key and owner account when retrying. If the key already belongs to another account, return to Accounts and check the owner.',
                )}
              </p>
            </>
          ) : (
            <p>{t('Sign in to this site, then refresh to read your account ID.')}</p>
          )}
          <TextField
            label={t('Package ID returned by the terminal')}
            value={hosting.packageId ?? ''}
            onChange={(packageId) => setHosting((attempt) => ({ ...attempt, packageId }))}
            maxLength={36}
          />
        </>
      ) : (
        <>
          <p>
            {t(
              'In Accounts, choose this site and select Verify for community operations. Use a passkey on the site, then open the package’s Operations audit or use the package to create a community.',
            )}
          </p>
          <TextButton label={t('Community accounts')} onClick={openAccounts} />
          {pack === undefined && (
            <TextButton
              label={t('Check the package ID and owner')}
              onClick={() => goto('package')}
            />
          )}
          <DelegationLesson />
        </>
      )}
      <TextButton
        label={t('Refresh site and account data')}
        disabled={status.phase === 'loading'}
        onClick={() => void check()}
      />
      {status.phase === 'loading' ? (
        <p role="status">{t('Loading…')}</p>
      ) : status.phase === 'error' || status.data?.communityError ? (
        <p role="status">
          {t('The Host could not read the site and account data. Try refreshing.')}
        </p>
      ) : null}
      {pack ? (
        <div className="dshc-im-guide__result">
          <strong>{t('Your service package is visible')}</strong>
          <span>
            {pack.title} · {pack.packageId}
          </span>
          <span className="dshc-im-guide__note">
            {t('Read back by the Host for this site and account')}
          </span>
          {step === 'operations' && pack.operator ? (
            <>
              <span>{t('Package operations verified')}</span>
              <TextButton
                label={t('Operations audit')}
                onClick={() => ui.push({ name: 'package-audit', packageId: pack.id })}
              />
            </>
          ) : null}
        </div>
      ) : packageId && snapshot ? (
        <p role="status">
          {t('The Host has not found this package for the current site account.')}
        </p>
      ) : null}
      <PrimaryButton
        label={t('Continue')}
        disabled={pack === undefined || (step === 'operations' && !pack.operator)}
        onClick={() => goto(step === 'package' ? 'operations' : 'admin')}
      />
    </>
  );
}

const windowsKeyCommands = [
  '$commonsKeyDir = New-Item -ItemType Directory (Join-Path $env:LOCALAPPDATA ("DSH-Commons-key-" + [guid]::NewGuid()))',
  'icacls $commonsKeyDir.FullName /inheritance:r /grant:r "$([System.Security.Principal.WindowsIdentity]::GetCurrent().Name):(OI)(CI)F"',
  'node deploy/community.mjs cp node:/data/node-key.json (Join-Path $commonsKeyDir.FullName "node-key.json")',
  'Join-Path $commonsKeyDir.FullName "node-key.json"',
];
const posixKeyCommands = [
  'commonsKeyDir=$(mktemp -d "$HOME/dsh-commons-key.XXXXXX")',
  'node deploy/community.mjs cp node:/data/node-key.json "$commonsKeyDir/node-key.json"',
  'chmod 600 "$commonsKeyDir/node-key.json"',
  'printf "%s\\n" "$commonsKeyDir/node-key.json"',
];

function AdminSetup({
  guide,
  platform,
  backToReady,
}: {
  guide: GuideSession;
  platform: Platform;
  backToReady: () => void;
}): ReactNode {
  const { t, ui, capability } = useImApp();
  const site = communitySiteOrigin(guide.hosting.address);
  const endpoint = communitySiteOrigin(capability.status.data?.node?.endpoint ?? '');
  const canRead =
    capability.status.phase === 'ready' &&
    site !== null &&
    site === endpoint &&
    capability.admin?.enabled === true &&
    capability.admin.tokenConfigured === true;
  const commands = platform === 'windows' ? windowsKeyCommands : posixKeyCommands;
  return (
    <>
      <p>
        <strong>{t('Local node address')}</strong> · {site ?? guide.hosting.address}
      </p>
      <TextButton label={t('Change the site address')} onClick={backToReady} />
      <p>
        {t(
          'The signing key proves that you manage this node. Put the path to the file in Node signing key file. Keep the file itself in a private directory on the computer running DSH.',
        )}
      </p>
      <details className="dshc-im-guide__details">
        <summary>{t('Copy the signing key to a new private file')}</summary>
        <p>
          {t(
            'Run these lines in the same terminal from the project folder. Verify the directory permissions command succeeded before copying the key. The last line prints the full file path.',
          )}
        </p>
        {commands.map((command) => (
          <CommandLine key={command} command={command} />
        ))}
      </details>
      <p>
        {t(
          'In Plugin settings, enter the site address and the full key path. Under Advanced settings, enable node administration. For the default deployment choose Admin token and keep the credential name DSH_COMMONS_ADMIN_TOKEN. Then save the settings.',
        )}
      </p>
      <p>{t('A credential name identifies where this profile stores the token.')}</p>
      <p>
        {t(
          'After settings reload, expand Admin token. Privately open .data/community/compose.env in a local editor and copy the value after DSH_ADMIN_TOKEN=. Paste it into New admin token and choose Save token.',
        )}
      </p>
      <details className="dshc-im-guide__details">
        <summary>{t('Example credential name and token')}</summary>
        <p>
          {t('Admin credential name')} · <code>DSH_COMMONS_ADMIN_TOKEN</code>
        </p>
        <p>
          {t('New admin token')} · <code>sample-token-for-the-guide</code>
        </p>
      </details>
      <details className="dshc-im-guide__details">
        <summary>{t('If the node uses IAM')}</summary>
        <p>
          {t(
            'Select IAM for admin authentication and save the settings. In the same token form, save a short-lived token issued by your administrator with dsh.admin permission.',
          )}
        </p>
      </details>
      <TextButton
        label={t('Plugin settings')}
        onClick={() => ui.push({ name: 'settings', page: 'plugin' })}
      />
      <p>
        {t(
          'After Token configured appears, go to My profile → Commons → Manage node → Local node → Trusted nodes. The Host must successfully read the list, even if the list is empty.',
        )}
      </p>
      {capability.status.data?.node && site !== endpoint ? (
        <p role="status">
          {t(
            'The configured local node differs from the guide’s site address. Check the address before reading Trusted nodes.',
          )}
        </p>
      ) : null}
      <TextButton
        label={t('Refresh node and credential status')}
        onClick={() => capability.refresh()}
      />
      <PrimaryButton
        label={t('Trusted nodes')}
        disabled={!canRead}
        onClick={() => ui.push({ name: 'admin', tab: 'peers' })}
      />
      <p className="dshc-im-guide__note">
        {t(
          'If the settings or credential store is read-only, ask the administrator of this DSH installation. Disable node administration to close the local controls. Remove token clears the value stored in this profile. The issuer handles revocation and rotation.',
        )}
      </p>
    </>
  );
}

export function HostingScreen({
  guide,
  demo,
  step: requested,
  reloadStatus,
}: {
  guide: GuideSession;
  demo: boolean;
  step?: HostingStep;
  reloadStatus: (signal?: AbortSignal) => Promise<StatusPayload | null>;
}): ReactNode {
  const { t, ui } = useImApp();
  const [platform, setPlatform] = useState(computerPlatform);
  const page = demo ? 'hosting-demo' : 'hosting-live';
  const action = demo ? 'demo' : 'hosting';
  const step = requested ?? guide.progress[action];
  const index = HOSTING_STEPS.indexOf(step);
  const goto = (step: HostingStep) => {
    guide.update({ action, step });
    ui.replace({ name: 'onboarding', page, step });
  };
  const back = () => (index === 0 ? ui.back() : goto(HOSTING_STEPS[index - 1]!));
  const next = () => goto(HOSTING_STEPS[index + 1]!);
  let body: ReactNode;
  if (demo) body = <HostingDemo step={step} next={step === 'admin' ? undefined : next} />;
  else if (step === 'prepare')
    body = <Prepare next={next} platform={platform} setPlatform={setPlatform} />;
  else if (step === 'ready') body = <Readiness guide={guide} next={next} />;
  else if (step === 'admin')
    body = <AdminSetup guide={guide} platform={platform} backToReady={() => goto('ready')} />;
  else
    body = (
      <PackageOrOperations
        key={step}
        guide={guide}
        step={step}
        reloadStatus={reloadStatus}
        goto={goto}
      />
    );

  return (
    <GuideScreen
      title={t(demo ? 'Hosting demo' : 'Host on my computer')}
      heading={t(titles[step])}
      stepKey={step}
      onBack={back}
    >
      {body}
      {demo && step === 'admin' && (
        <PrimaryButton
          label={t('Work on my computer')}
          onClick={() => {
            guide.update({ action: 'select', branch: 'hosting-live' });
            ui.replace({ name: 'onboarding', page: 'hosting-live' });
          }}
        />
      )}
      <GuideSteps
        labels={HOSTING_STEPS.map((step) => titles[step])}
        current={demo && step === 'admin' ? -1 : index}
        completed={demo && step === 'admin' ? HOSTING_STEPS.length : index}
      />
      <TextButton
        label={t(demo && step === 'admin' ? 'Finish' : 'Leave guide for now')}
        onClick={() => ui.exitGuide()}
      />
    </GuideScreen>
  );
}
