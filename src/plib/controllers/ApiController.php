<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * JSON API of the extension (docs/DESIGN.md section 6), used by the React frontend.
 *
 * URLs: <baseUrl>index.php/api/<action>. The domain actions live under api/app/<sub> and the
 * updater under api/update/<sub>: Zend's module route maps "api/app/save" to appAction() (the
 * extra segment becomes a request parameter), which dispatches on the path segment after "app".
 *
 * Responses: {"status": "success", "data": ...} or {"status": "error", "errors": ["..."]};
 * validation errors are keyed by field: {"status": "error", "errors": {"field": ["..."]}}.
 * A refusal that a client reacts to also carries "code" and "params" (deployment_running,
 * access_denied, not_found, not_configured, plan_runtime, max_apps, ...; respond()); "errors"
 * always holds the sentence in the user's language.
 * Mutations require POST with a JSON body; Plesk checks the X-Forgery-Protection-Token
 * header (CSRF) of every POST. Domain actions resolve the domain from site_id (query
 * string or body), or from its name (domain=<name>, for links from runbooks and monitoring), and
 * check access; admin-only actions check Access::requireAdmin().
 */
class ApiController extends pm_Controller_Action
{
    /** @var array|null Decoded request body */
    private $body = null;

    public function init()
    {
        parent::init();
        $this->_helper->viewRenderer->setNoRender(true);
    }

    // -----------------------------------------------------------------------
    // Everybody
    // -----------------------------------------------------------------------

    /**
     * GET api/context: who is using the UI and what the server supports, with the account's
     * interface preferences (api/prefs), so that no page needs a request more for them.
     */
    public function contextAction()
    {
        $this->respond(function () {
            $client = pm_Session::getClient();
            $prefs = null;
            try {
                $prefs = Modules_Runway_Prefs::read($client);
            } catch (Exception $e) {
                // The interface then works with the browser's copy (docs/UI-REDESIGN.md section 7.4, A4).
                Modules_Runway_Log::warn('Reading the interface preferences failed: ' . $e->getMessage());
            }
            return [
                'isAdmin' => Modules_Runway_Access::isAdmin(),
                'locale' => (string)pm_Locale::getCode(),
                'runtimes' => Modules_Runway_Runtime::all(),
                'urls' => self::urls(),
                'limits' => ['maxStaticPaths' => Modules_Runway_App::MAX_STATIC_PATHS],
                // The smallest and largest value of every number field, by endpoint (shown under the fields).
                'fieldLimits' => Modules_Runway_App::fieldLimits(),
                // What a change of each field of api/app/save needs (none|live|restart|build) and
                // which fields may wait: the client computes the effect of a save before sending it.
                'saveModel' => Modules_Runway_App::saveModel(),
                // The account in the browser's storage (an opaque hash of the client id), its
                // preferences (null where never chosen; null altogether when they could not be read)
                // and whether a write is ignored (an administrator logged in as the customer).
                'userKey' => Modules_Runway_Prefs::userKey($client),
                'prefs' => $prefs,
                'prefsReadOnly' => Modules_Runway_Prefs::readOnly(),
            ];
        });
    }

    /**
     * GET api/prefs: the interface preferences of the account ({view, homeShortcuts, pageSize,
     * confirmRestart, serverSetup, checklist}, null where the account never chose). POST api/prefs
     * {key: value, ...} changes the given keys (null forgets a choice) and answers the same object;
     * an unknown key or value is a field error and nothing is stored. While an administrator is
     * logged in as a customer the customer's preferences are read and a write is ignored.
     */
    public function prefsAction()
    {
        $this->respond(function () {
            $client = pm_Session::getClient();
            if ($this->getRequest()->isPost()) {
                return Modules_Runway_Prefs::update($client, $this->body());
            }
            return Modules_Runway_Prefs::read($client);
        });
    }

    /**
     * GET api/overview[?server=0][&server_only=1]: server facts and every domain (with hosting)
     * the user may manage. server=0 leaves the server facts out (server: null; the list's poll,
     * one helper call less); server_only=1 answers the server facts alone, without reading the
     * applications and the domains ({server, errors}; the Server page). A row carries the
     * application root (`appRoot`, null without an application) and, for a domain without an
     * application whose subscription has an application limit, `appLimit` {max, used} (null
     * otherwise; counted only while a limit can exist at all).
     */
    public function overviewAction()
    {
        $this->respond(function () {
            $isAdmin = Modules_Runway_Access::isAdmin();
            $request = $this->getRequest();
            $serverOnly = in_array((string)$request->getQuery('server_only', '0'), ['1', 'true'], true);
            $withServer = $serverOnly || (string)$request->getQuery('server', '1') !== '0';
            $errors = [];
            $states = [];
            if (!$serverOnly) {
                try {
                    $result = Modules_Runway_Helper::call('apps-list');
                    foreach ($result['apps'] as $app) {
                        $states[(int)$app['domain_id']] = $app;
                    }
                } catch (Exception $e) {
                    $errors[] = $e->getMessage();
                }
            }
            // Server facts are for administrators only (customers do not need OS or helper details).
            $server = null;
            if ($isAdmin && $withServer) {
                try {
                    $info = Modules_Runway_Helper::call('info');
                    $server = [
                        'os' => isset($info['os']) ? $info['os'] : '',
                        'arch' => isset($info['arch']) ? $info['arch'] : '',
                        'systemd' => isset($info['systemd']) ? (int)$info['systemd'] : 0,
                        'python' => isset($info['python']) ? $info['python'] : '',
                        'build_deps' => isset($info['build_deps']) ? (object)$info['build_deps'] : (object)[],
                        'isolationDeps' => isset($info['isolation_deps']) ? (object)$info['isolation_deps'] : (object)[],
                        'helperVersion' => isset($info['helper_version']) ? $info['helper_version'] : '',
                        // enforcing|permissive|null: nginx/Apache may need SELinux policy changes (README).
                        'selinux' => isset($info['selinux']) && is_string($info['selinux']) ? $info['selinux'] : null,
                    ];
                } catch (Exception $e) {
                    $errors[] = $e->getMessage();
                }
            }
            if ($serverOnly) {
                return ['server' => $server, 'errors' => $errors];
            }

            $apps = [];
            // The application limit of a domain without an application (A11 on the home: its "Add
            // application" says when the subscription has reached it). Only where a limit can exist:
            // the enabled applications are counted per system user (subscription) in this one loop.
            $limited = (int)Modules_Runway_Settings::get('maxAppsPerSubscription') > 0 || Modules_Runway_Policies::enabled();
            $enabledBy = [];
            $open = [];
            foreach (pm_Domain::getAllDomains() as $domain) {
                try {
                    if (!$domain->hasHosting() || (!$isAdmin && !Modules_Runway_Access::canManage($domain))) {
                        continue;
                    }
                } catch (Exception $e) {
                    continue;
                }
                $id = (int)$domain->getId();
                $config = Modules_Runway_App::storedConfig($domain);
                $state = isset($states[$id]) ? $states[$id] : null;
                if ($limited) {
                    $sysuser = (string)$domain->getSysUserLogin();
                    if (!isset($enabledBy[$sysuser])) {
                        $enabledBy[$sysuser] = 0;
                    }
                    if ($config !== null && !empty($config['enabled'])) {
                        $enabledBy[$sysuser]++;
                    } elseif ($config === null) {
                        $open[count($apps)] = [$domain, $sysuser];
                    }
                }
                $apps[] = [
                    'domainId' => $id,
                    'domain' => (string)$domain->getName(),
                    'displayName' => (string)$domain->getDisplayName(),
                    'configured' => $config !== null,
                    'runtime' => $config && isset($config['runtime']) ? (string)$config['runtime'] : null,
                    'toolchain' => $config && isset($config['toolchain']) ? (string)$config['toolchain'] : null,
                    'listen' => $config && isset($config['listen']) ? (string)$config['listen'] : null,
                    'mode' => $config ? (isset($config['mode']) ? (string)$config['mode'] : Modules_Runway_App::MODE_WEB) : null,
                    // Only TCP applications have a port worth showing: the live one (zero-downtime slots
                    // switch between two ports).
                    'port' => $config && !empty($config['port'])
                        && (!isset($config['listen']) || $config['listen'] === Modules_Runway_App::LISTEN_TCP)
                        ? (int)($state && !empty($state['live_port']) ? $state['live_port'] : $config['port']) : null,
                    'enabled' => $config && !empty($config['enabled']),
                    'zeroDowntime' => $config && !empty($config['zeroDowntime'])
                        && (!isset($config['listen']) || $config['listen'] !== Modules_Runway_App::LISTEN_NONE),
                    'switching' => $state && !empty($state['switching']),
                    'state' => self::appState($config, $state),
                    // What the list needs to say why an application needs attention: systemd's result
                    // of the unit (exit-code, oom-kill, ...), whether it gave up restarting, whether
                    // the user stopped it, and the enabled additional processes that do not run.
                    'result' => $state && isset($state['result']) && is_string($state['result']) && $state['result'] !== ''
                        ? $state['result'] : null,
                    'startLimitHit' => $state && !empty($state['start_limit_hit']),
                    'stopped' => $state && !empty($state['stopped']),
                    'processesFailed' => self::processesFailed($state),
                    // Saved changes that wait for a restart or a deployment: the stored level, without
                    // the comparison with the status that the application page makes (a hint that can
                    // be stale until then), and only for enabled applications.
                    'pending' => $config && !empty($config['enabled']) ? self::pendingLevel($domain) : null,
                    // memoryBytes: systemd's MemoryCurrent (page cache included); memoryUsedBytes: the
                    // application's own memory; memoryCacheBytes: the file cache (null: unknown).
                    'memoryBytes' => $state && isset($state['memory_bytes']) ? $state['memory_bytes'] : null,
                    'memoryUsedBytes' => $state && isset($state['memory_used_bytes']) ? $state['memory_used_bytes']
                        : ($state && isset($state['memory_bytes']) ? $state['memory_bytes'] : null),
                    'memoryCacheBytes' => $state && isset($state['memory_cache_bytes']) ? $state['memory_cache_bytes'] : null,
                    'url' => Modules_Runway_App::siteUrl($domain),
                    'appUrl' => Modules_Runway_App::appUrl($domain, $config),
                    // The application root, relative to the home directory: the home's search finds an
                    // application by it.
                    'appRoot' => $config ? (isset($config['appRoot']) && is_string($config['appRoot']) && $config['appRoot'] !== ''
                        ? $config['appRoot'] : Modules_Runway_App::defaultAppRoot($domain)) : null,
                    'appLimit' => null,
                ];
            }
            // One limit per system user (subscription): its domains share the plan, and the limit of
            // the plan is read from Plesk, so 500 domains of one subscription cost one read per poll.
            $maxBy = [];
            foreach ($open as $index => $entry) {
                if (!array_key_exists($entry[1], $maxBy)) {
                    $maxBy[$entry[1]] = Modules_Runway_App::maxApps($entry[0]);
                }
                $max = $maxBy[$entry[1]];
                if ($max !== null) {
                    $apps[$index]['appLimit'] = ['max' => $max, 'used' => isset($enabledBy[$entry[1]]) ? $enabledBy[$entry[1]] : 0];
                }
            }
            usort($apps, function ($a, $b) {
                if ($a['configured'] !== $b['configured']) {
                    return $a['configured'] ? -1 : 1;
                }
                return strcmp($a['displayName'], $b['displayName']);
            });
            return ['server' => $server, 'apps' => $apps, 'errors' => $errors];
        });
    }

    /**
     * "processesFailed" of an overview row: the enabled additional processes of a running
     * application whose unit does not run (failed, inactive, or waiting for systemd's next restart
     * attempt). A process that is just starting or stopping is not counted, and nothing is counted
     * while the application itself does not run: its processes are stopped with it.
     *
     * @param array|null $state Entry of the helper's apps-list
     * @return array ['count' => int, 'names' => string[]]
     */
    private static function processesFailed($state)
    {
        $names = [];
        $running = is_array($state) && isset($state['active_state']) && $state['active_state'] === 'active'
            && empty($state['stopped']) && empty($state['suspended']);
        foreach ($running && isset($state['processes']) && is_array($state['processes']) ? $state['processes'] : [] as $process) {
            if (!is_array($process) || empty($process['enabled']) || !isset($process['name']) || !is_string($process['name'])) {
                continue;
            }
            $active = isset($process['active_state']) ? (string)$process['active_state'] : '';
            $sub = isset($process['sub_state']) ? (string)$process['sub_state'] : '';
            $up = in_array($active, ['active', 'reloading', 'deactivating'], true)
                || ($active === 'activating' && $sub !== 'auto-restart');
            if (!$up) {
                $names[] = $process['name'];
            }
        }
        return ['count' => count($names), 'names' => $names];
    }

    /**
     * @param pm_Domain $domain
     * @return string|null restart|build: the level of the domain's stored pending marker
     */
    private static function pendingLevel(pm_Domain $domain)
    {
        $marker = Modules_Runway_App::storedPending($domain);
        return $marker !== null ? $marker['level'] : null;
    }

    /**
     * POST api/bulk-control {site_ids: int[], op: start|stop|restart|deploy}: applies an action
     * to multiple domain-authorized configured applications and reports per-domain results.
     */
    public function bulkControlAction()
    {
        $this->respond(function () {
            $this->requirePost();
            $body = $this->body();
            $op = isset($body['op']) && is_string($body['op']) ? $body['op'] : '';
            if (!in_array($op, ['start', 'stop', 'restart', 'deploy'], true)) {
                throw new Modules_Runway_ValidationException(['op' => [pm_Locale::lmsg('errorInvalidOperation')]]);
            }
            $rawIds = isset($body['site_ids']) && is_array($body['site_ids']) ? $body['site_ids'] : [];
            $siteIds = [];
            foreach ($rawIds as $value) {
                if (is_scalar($value) && ctype_digit((string)$value) && (int)$value > 0) {
                    $id = (int)$value;
                    if (!in_array($id, $siteIds, true)) {
                        $siteIds[] = $id;
                    }
                }
            }
            if (!$siteIds || count($siteIds) > 50) {
                throw new Modules_Runway_ValidationException(['site_ids' => [pm_Locale::lmsg('errorInvalidValue')]]);
            }
            $results = [];
            $succeeded = 0;
            $failed = 0;
            foreach ($siteIds as $id) {
                // The row of an unknown domain, or of one of another account, never names it.
                $name = '#' . $id;
                try {
                    $domain = Modules_Runway_Access::visibleDomain($id);
                    $name = (string)$domain->getName();
                    if (!Modules_Runway_Access::canManage($domain)) {
                        throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorAccessDenied'), 'access_denied');
                    }
                    $app = new Modules_Runway_App($domain);
                    $outcome = $app->control($op, false);
                    $results[] = [
                        'site_id' => $id,
                        'domain' => $name,
                        'ok' => true,
                        'message' => $outcome['message'],
                        'job' => isset($outcome['job']) ? $outcome['job'] : null,
                    ];
                    $succeeded++;
                } catch (Exception $e) {
                    $results[] = [
                        'site_id' => $id,
                        'domain' => $name,
                        'ok' => false,
                        'error' => $e->getMessage(),
                        // The kind of refusal, when it has one (deployment_running, not_found, access_denied, ...).
                        'code' => $e instanceof Modules_Runway_Exception ? $e->getApiCode() : null,
                    ];
                    $failed++;
                }
            }
            return ['op' => $op, 'results' => $results, 'succeeded' => $succeeded, 'failed' => $failed];
        });
    }

    // -----------------------------------------------------------------------
    // Administrator
    // -----------------------------------------------------------------------

    /**
     * GET api/metrics[?range=1h|24h|7d][&summary_only=1]: server-wide resource metrics.
     */
    public function metricsAction()
    {
        $this->respond(function () {
            Modules_Runway_Access::requireAdmin();
            $range = (string)$this->_getParam('range', '1h');
            $summaryOnly = in_array((string)$this->_getParam('summary_only', '0'), ['1', 'true'], true);
            return Modules_Runway_Helper::call('server-metrics', ['range' => $range, 'summary_only' => $summaryOnly]);
        });
    }

    /**
     * GET api/toolchains[?runtime=<key>][&available=0][&force=1]: installed and installable
     * toolchains per runtime, build dependencies and the admin job.
     */
    public function toolchainsAction()
    {
        $this->respond(function () {
            Modules_Runway_Access::requireAdmin();
            $request = $this->getRequest();
            $only = (string)$request->getQuery('runtime', '');
            $withAvailable = (string)$request->getQuery('available', '1') !== '0';
            $force = (string)$request->getQuery('force', '0') === '1';

            $installed = Modules_Runway_Helper::call('toolchains');
            $runtimes = [];
            foreach (Modules_Runway_Runtime::all() as $meta) {
                $key = (string)$meta['key'];
                if ($only !== '' && $only !== $key) {
                    continue;
                }
                $entry = isset($installed['runtimes'][$key]) ? $installed['runtimes'][$key] : [];
                $kind = isset($meta['toolchain']) ? (string)$meta['toolchain'] : Modules_Runway_Runtime::TOOLCHAIN_NONE;
                $available = [];
                $availableError = null;
                if ($withAvailable && $kind !== Modules_Runway_Runtime::TOOLCHAIN_NONE) {
                    try {
                        $releases = Modules_Runway_Helper::call('releases', ['runtime' => $key, 'force' => $force]);
                        $available = isset($releases['available']) ? $releases['available'] : [];
                        $availableError = isset($releases['error']) ? $releases['error'] : null;
                    } catch (Exception $e) {
                        $availableError = $e->getMessage();
                    }
                }
                $runtimes[$key] = [
                    'installed' => isset($entry['installed']) ? $entry['installed'] : [],
                    'available' => $available,
                    'availableError' => $availableError,
                    'inUse' => (object)(isset($entry['in_use']) ? $entry['in_use'] : []),
                    'toolchainKind' => $kind,
                ];
            }
            return [
                'runtimes' => (object)$runtimes,
                'buildDeps' => (object)(isset($installed['build_deps']) ? $installed['build_deps'] : []),
                'isolationDeps' => (object)(isset($installed['isolation_deps']) ? $installed['isolation_deps'] : []),
                'job' => isset($installed['job']) ? $installed['job'] : null,
            ];
        });
    }

    /**
     * POST api/toolchain {runtime, op: install|update|remove, version}
     */
    public function toolchainAction()
    {
        $this->respond(function () {
            Modules_Runway_Access::requireAdmin();
            $this->requirePost();
            $body = $this->body();
            $runtime = isset($body['runtime']) && is_string($body['runtime']) ? $body['runtime'] : '';
            $op = isset($body['op']) && is_string($body['op']) ? $body['op'] : '';
            $version = isset($body['version']) && is_scalar($body['version']) ? trim((string)$body['version']) : '';
            if (!in_array($runtime, Modules_Runway_Runtime::keys(), true)) {
                throw new Modules_Runway_ValidationException(['runtime' => [pm_Locale::lmsg('errorRuntime')]]);
            }
            if ($version === '') {
                throw new Modules_Runway_ValidationException(['version' => [pm_Locale::lmsg('errorToolchain')]]);
            }
            $payload = ['runtime' => $runtime, 'version' => $version];
            switch ($op) {
                case 'install':
                case 'update':
                    $result = Modules_Runway_Helper::call('toolchain-' . $op, $payload);
                    return ['job' => $result['job'], 'message' => pm_Locale::lmsg('messageJobStarted')];
                case 'remove':
                    $result = Modules_Runway_Helper::call('toolchain-remove', $payload);
                    return [
                        'removed' => $result['removed'],
                        'message' => Modules_Runway_Text::lmsg('messageToolchainRemoved', ['version' => $version]),
                    ];
                default:
                    throw new Modules_Runway_ValidationException(['op' => [pm_Locale::lmsg('errorInvalidOperation')]]);
            }
        });
    }

    /**
     * POST api/build-deps {approveUpgrades?}: installs compilers and headers with the system
     * package manager. approveUpgrades: installed system packages the administrator allows to be
     * updated (after a job failed with code dependency_upgrade_required and listed them).
     */
    public function buildDepsAction()
    {
        $this->respond(function () {
            Modules_Runway_Access::requireAdmin();
            $this->requirePost();
            $result = Modules_Runway_Helper::call('build-deps-install', $this->dependencyApproval());
            return ['job' => $result['job'], 'message' => pm_Locale::lmsg('messageJobStarted')];
        });
    }

    /** POST api/isolation-deps {approveUpgrades?}: install the optional isolation backend as an administrator job. */
    public function isolationDepsAction()
    {
        $this->respond(function () {
            Modules_Runway_Access::requireAdmin();
            $this->requirePost();
            $result = Modules_Runway_Helper::call('isolation-deps-install', $this->dependencyApproval());
            return ['job' => $result['job'], 'message' => pm_Locale::lmsg('messageJobStarted')];
        });
    }

    /**
     * Helper payload of a dependency installation: the approved package names, if any (the
     * helper validates them again and allows nothing else to change).
     *
     * @return array
     */
    private function dependencyApproval()
    {
        $body = $this->body();
        if (!isset($body['approveUpgrades'])) {
            return [];
        }
        $names = $body['approveUpgrades'];
        if (!is_array($names) || count($names) > 64) {
            throw new Modules_Runway_ValidationException(['approveUpgrades' => [pm_Locale::lmsg('errorInvalidValue')]]);
        }
        foreach ($names as $name) {
            if (!is_string($name) || !preg_match('/^[a-z0-9][a-z0-9+.-]{0,127}$/', $name)) {
                throw new Modules_Runway_ValidationException(['approveUpgrades' => [pm_Locale::lmsg('errorInvalidValue')]]);
            }
        }
        return $names ? ['approve_upgrades' => array_values(array_unique($names))] : [];
    }

    /**
     * GET api/job?job=admin|deploy-<id>[&lines=N]: state and log tail of a background job.
     */
    public function jobAction()
    {
        $this->respond(function () {
            Modules_Runway_Access::requireAdmin();
            $request = $this->getRequest();
            $job = (string)$request->getQuery('job', 'admin');
            $lines = max(10, min(5000, (int)$request->getQuery('lines', 400)));
            return Modules_Runway_Helper::call('job-status', ['job' => $job, 'lines' => $lines]);
        });
    }

    /**
     * GET api/settings: server-wide settings and the server-wide webhook (serverNotifications).
     * POST api/settings {key: value, ...}: saves them. POST api/settings/test-notification
     * {options}: one test delivery of the server-wide webhook (saved or unsaved values).
     */
    public function settingsAction()
    {
        $this->respond(function () {
            Modules_Runway_Access::requireAdmin();
            $sub = $this->subAction('settings');
            if ($sub === 'test-notification') {
                $this->requirePost();
                $body = $this->body();
                return Modules_Runway_Settings::testServerNotification(isset($body['options']) ? $body['options'] : null);
            }
            if ($sub !== '') {
                throw new Modules_Runway_Exception(pm_Locale::lmsg('errorInvalidOperation'));
            }
            if ($this->getRequest()->isPost()) {
                $errors = Modules_Runway_Settings::update($this->body());
                if ($errors) {
                    throw new Modules_Runway_ValidationException($errors);
                }
            }
            return Modules_Runway_Settings::all() + ['serverNotifications' => Modules_Runway_Settings::serverNotifications()];
        });
    }

    /**
     * Built-in updater: GET api/update (installed version, last check, admin job and the
     * settings updateCheck/updateAuto; no network), POST api/update/check (asks GitHub now),
     * POST api/update/install {version: "X.Y.Z-R"} (starts the self-update job).
     */
    public function updateAction()
    {
        $this->respond(function () {
            Modules_Runway_Access::requireAdmin();
            switch ($this->subAction('update')) {
                case '':
                    return Modules_Runway_Updater::status();
                case 'check':
                    $this->requirePost();
                    return Modules_Runway_Updater::check(true);
                case 'install':
                    $this->requirePost();
                    $body = $this->body();
                    $version = isset($body['version']) && is_string($body['version']) ? trim($body['version']) : '';
                    if (!preg_match(Modules_Runway_Updater::VERSION_PATTERN, $version)) {
                        throw new Modules_Runway_ValidationException(['version' => [pm_Locale::lmsg('errorUpdateVersion')]]);
                    }
                    $result = Modules_Runway_Updater::install($version);
                    return [
                        'job' => isset($result['job']) ? $result['job'] : 'admin',
                        'version' => $version,
                        'message' => Modules_Runway_Text::lmsg('messageUpdateStarted', ['version' => $version]),
                    ];
                default:
                    throw new Modules_Runway_Exception(pm_Locale::lmsg('errorInvalidOperation'));
            }
        });
    }

    // -----------------------------------------------------------------------
    // Domain (administrator, or customer with the permission and access to the domain)
    // -----------------------------------------------------------------------

    /**
     * api/app, api/app/save, api/app/control, api/app/status (the helper's status plus "pending",
     * App::status()), api/app/logs, api/app/remove, api/app/sample, api/app/fetch,
     * api/app/operations, api/app/schedules, api/app/isolation.
     */
    public function appAction()
    {
        if ($this->subAction('app') === 'log-download') {
            try {
                $this->appLogDownload();
                return;
            } catch (Exception $e) {
                $this->respond(function () use ($e) {
                    throw $e;
                });
                return;
            }
        }
        $this->respond(function () {
            $sub = $this->subAction('app');
            switch ($sub) {
                case '':
                    $app = $this->appModel();
                    return $this->appGet($app, $this->requestedAppRoot($app->getDomain()));
                case 'save':
                    return $this->appSave();
                case 'control':
                    return $this->appControl();
                case 'status':
                    return $this->appModel()->status();
                case 'logs':
                    return $this->appLogs();
                case 'task':
                    return $this->appTask();
                case 'remove':
                    return $this->appRemove();
                case 'sample':
                    return $this->appSample();
                case 'fetch':
                    return $this->appFetch();
                case 'operations':
                    $body = $this->getRequest()->isPost() ? $this->body() : ['action' => 'status'];
                    return Modules_Runway_Operations::call($this->appModel(), $body);
                case 'schedules':
                    $write = $this->getRequest()->isPost();
                    if ($write) {
                        $this->requirePost();
                    }
                    return Modules_Runway_Schedules::call($this->appModel(), $write ? $this->body() : [], $write);
                case 'isolation':
                    $write = $this->getRequest()->isPost();
                    if ($write) {
                        $this->requirePost();
                    }
                    return Modules_Runway_Isolation::call($this->appModel(), $write ? $this->body() : [], $write);
                case 'metrics':
                    $app = $this->appModel();
                    $range = (string)$this->_getParam('range', '1h');
                    return Modules_Runway_Helper::call('app-metrics', [
                        'domain_id' => (int)$app->getDomain()->getId(),
                        'range' => $range,
                    ]);
                case 'health-ping':
                    $app = $this->appModel();
                    $body = $this->getRequest()->isPost() ? $this->body() : [];
                    $payload = [
                        'domain_id' => (int)$app->getDomain()->getId(),
                    ];
                    if (!empty($body['health_path'])) {
                        $payload['health_path'] = (string)$body['health_path'];
                    }
                    if (isset($body['health_match'])) {
                        $payload['health_match'] = (string)$body['health_match'];
                    }
                    return Modules_Runway_Helper::call('health-ping', $payload);
                default:
                    throw new Modules_Runway_Exception(pm_Locale::lmsg('errorInvalidOperation'));
            }
        });
    }

    /**
     * GET api/app: everything the domain page needs. With app_root (requestedAppRoot()) the
     * inspection, the default commands, the document root suggestions and appRootDocumentRoot
     * describe that folder instead of the stored application root ("inspectedRoot" names the
     * folder they describe); nothing is changed or stored.
     *
     * @param Modules_Runway_App|null $app Model to describe (default: the requested domain)
     * @param string|null $inspectRoot Another folder to describe (validated), null: the stored one
     * @return array
     * @throws Modules_Runway_ValidationException Field error app_root: the folder is, or lies
     *                                            below, a symbolic link (nothing was inspected)
     */
    private function appGet(?Modules_Runway_App $app = null, $inspectRoot = null)
    {
        if ($app === null) {
            $app = $this->appModel();
        }
        $domain = $app->getDomain();
        $isAdmin = Modules_Runway_Access::isAdmin();
        $page = null;
        $pageError = null;
        // Document roots of the webspace: the form warns when the application root lies in one,
        // and shows the domain's own one (Plesk's setting) in its Document root field.
        $documentRoots = Modules_Runway_App::documentRoots($domain);
        try {
            $page = $app->loadPage($documentRoots, $inspectRoot);
        } catch (Modules_Runway_Exception $e) {
            if ($inspectRoot !== null && $e->getHelperCode() === 'app_root_link') {
                throw new Modules_Runway_ValidationException(['app_root' => [pm_Locale::lmsg('errorAppRootLink')]]);
            }
            $pageError = $e->getMessage();
        } catch (Exception $e) {
            $pageError = $e->getMessage();
        }
        $inspected = $inspectRoot !== null ? $inspectRoot : (string)$app->get('appRoot');
        $home = null;
        try {
            $home = method_exists($domain, 'getHomePath') ? (string)$domain->getHomePath() : null;
        } catch (Exception $e) {
            $home = null;
        }
        if (isset($page['inspect']['home'])) {
            $home = (string)$page['inspect']['home'];
        }
        $documentRoot = null;
        foreach ($documentRoots as $root) {
            if ($root['own']) {
                $documentRoot = $root['path'];
            }
        }
        // Saved changes that wait for a restart or a deployment, checked against the status that
        // was just read (App::pendingAfter()); the status object carries it too, as api/app/status does.
        $status = isset($page['status']) && is_array($page['status']) ? $page['status'] : null;
        $pending = $app->pendingAfter($status);
        if ($status !== null) {
            $status['pending'] = $pending;
        }
        return [
            'domain' => [
                'id' => (int)$domain->getId(),
                'name' => (string)$domain->getName(),
                'displayName' => (string)$domain->getDisplayName(),
                'home' => $home,
                'sysuser' => (string)$domain->getSysUserLogin(),
                'active' => Modules_Runway_App::domainIsActive($domain),
                'documentRoot' => $documentRoot,
            ],
            'documentRoots' => $documentRoots,
            // The document root the stored application root lies in with symbolic links resolved
            // (the form compares what is typed as text).
            'appRootDocumentRoot' => Modules_Runway_App::documentRootByPath(
                $documentRoots,
                isset($page['inspect']['document_root']) ? $page['inspect']['document_root'] : null
            ),
            'defaultAppRoot' => Modules_Runway_App::defaultAppRoot($domain),
            // The document root (domain.documentRoot) is Plesk's setting: whether this user may change
            // it here, and the candidate directories of the inspected application root per runtime.
            'documentRootAllowed' => Modules_Runway_Access::canChangeDocumentRoot($domain),
            'planPolicy' => Modules_Runway_Policies::describe($domain),
            'documentRootSuggestions' => (object)Modules_Runway_App::documentRootSuggestions(
                $inspected,
                isset($page['inspect']) ? $page['inspect'] : null
            ),
            // The folder that inspect, defaults, documentRootSuggestions and appRootDocumentRoot
            // describe: the stored (or default) application root, or the app_root of the request.
            'inspectedRoot' => $inspected,
            'configured' => $app->isConfigured(),
            'config' => $app->config(),
            // null when the stored variables could not be loaded: omit "env" when saving then.
            'env' => $page !== null ? Modules_Runway_App::formatEnv($app->getEnv()) : null,
            'limits' => $app->limits(),
            // Administrators: what each of the three limits is while this domain follows the
            // server default (that default, capped by the plan's limit like "limits": a default of
            // 0, unlimited, under a plan cap is the cap), and which of them this domain sets
            // itself; api/app/save accepts "default" for a limit to follow the server.
            'limitDefaults' => $isAdmin ? Modules_Runway_Policies::clamp($domain, Modules_Runway_App::limitDefaults()) : null,
            'limitOverrides' => $isAdmin ? $app->limitOverrides() : null,
            'status' => $status,
            'pending' => $pending,
            // The limit of enabled applications of the subscription and how much of it the other
            // domains use ({max, used}; max null: no limit, then used is not counted).
            'appLimit' => $app->appLimit(),
            // Whether the server-wide webhook is on (it already reports this application's events).
            'serverWebhook' => Modules_Runway_Settings::serverWebhookEnabled(),
            // true: the next apply also brings the units up to changed server limits or plan caps.
            'policyDrift' => $app->policyDrift(),
            'inspect' => isset($page['inspect']) ? $page['inspect'] : null,
            'toolchains' => (object)self::pageToolchains($page, $isAdmin),
            'defaults' => (object)self::pageDefaults($page),
            'buildDeps' => isset($page['build_deps']) ? (object)$page['build_deps'] : null,
            'appUrl' => Modules_Runway_App::appUrl($domain, $app->isConfigured() ? $app->config() : null),
            'isAdmin' => $isAdmin,
            // Zero-downtime deployments: whether this user may turn them on, and the caps of the timeouts.
            'zeroDowntimeAllowed' => Modules_Runway_App::zeroDowntimeAllowed($isAdmin),
            'zeroDowntimeCaps' => Modules_Runway_App::zeroDowntimeCaps(),
            'pageError' => $pageError,
        ];
    }

    /**
     * Installed toolchains per runtime from the helper's app-page (an empty list for every
     * runtime it did not report). Usage lists name other customers' domains: only
     * administrators get them.
     *
     * @param array|null $page
     * @param bool $isAdmin
     * @return array runtime => list
     */
    private static function pageToolchains($page, $isAdmin)
    {
        $toolchains = isset($page['toolchains']) && is_array($page['toolchains']) ? $page['toolchains'] : [];
        $result = [];
        foreach (Modules_Runway_Runtime::keys() as $key) {
            $list = isset($toolchains[$key]) && is_array($toolchains[$key]) ? $toolchains[$key] : [];
            if (!$isAdmin) {
                unset($list['in_use'], $list['inUse'], $list['used_by']);
                foreach ($list as $index => $entry) {
                    if (is_array($entry)) {
                        unset($list[$index]['in_use'], $list[$index]['inUse'], $list[$index]['used_by']);
                    }
                }
            }
            $result[$key] = $list;
        }
        return $result;
    }

    /**
     * Default build/start commands per runtime: the helper's project-aware defaults, with the
     * static fallback for runtimes it did not report.
     *
     * @param array|null $page
     * @return array runtime => {build_cmd, start_cmd}
     */
    private static function pageDefaults($page)
    {
        $defaults = isset($page['defaults']) && is_array($page['defaults']) ? $page['defaults'] : [];
        $result = [];
        foreach (Modules_Runway_Runtime::keys() as $key) {
            if (isset($defaults[$key]) && is_array($defaults[$key])) {
                $result[$key] = $defaults[$key];
                continue;
            }
            $commands = Modules_Runway_App::defaultCommands($key);
            $result[$key] = ['build_cmd' => $commands['build'], 'start_cmd' => $commands['start']];
        }
        return $result;
    }

    /**
     * POST api/app/sample {runtime, listen, force?}: writes the runtime's sample application into the
     * application root (as the subscription's system user), points the configuration at it
     * (runtime, listen mode, installed toolchain, default commands), applies it like
     * api/app/save and answers like api/app plus {written, build, buildError, message}.
     *
     * @return array
     */
    private function appSample()
    {
        $this->requirePost();
        $app = $this->appModel();
        $body = $this->body();
        $runtime = isset($body['runtime']) && is_string($body['runtime']) && $body['runtime'] !== ''
            ? $body['runtime'] : (string)$app->get('runtime');
        if (!in_array($runtime, Modules_Runway_Runtime::keys(), true)) {
            throw new Modules_Runway_ValidationException(['runtime' => [pm_Locale::lmsg('errorRuntime')]]);
        }
        if (!Modules_Runway_Access::isAdmin() && !Modules_Runway_Policies::allows($app->getDomain(), $runtime)) {
            $error = new Modules_Runway_ValidationException(['runtime' => [pm_Locale::lmsg('errorPlanRuntime')]]);
            throw $error->setApiCode('plan_runtime', ['runtime' => $runtime]);
        }
        $listen = isset($body['listen']) && is_string($body['listen']) && $body['listen'] !== ''
            ? $body['listen'] : Modules_Runway_App::defaultListen($runtime);
        if (!in_array($listen, [Modules_Runway_App::LISTEN_TCP, Modules_Runway_App::LISTEN_UNIX, Modules_Runway_App::LISTEN_NONE], true)) {
            throw new Modules_Runway_ValidationException(['listen' => [pm_Locale::lmsg('errorListen')]]);
        }

        $force = false;
        if (isset($body['force'])) {
            $force = in_array($body['force'], [true, 1, '1', 'true', 'on', 'yes'], true);
        }
        // Keep the configured toolchain when the runtime stays the same; else the helper picks one.
        $current = (string)$app->get('toolchain');
        $wanted = $app->get('runtime') === $runtime && $current !== '' && Modules_Runway_Runtime::isValidVersion($runtime, $current)
            ? $current : '';
        if ($listen === Modules_Runway_App::LISTEN_UNIX && $wanted !== '' && !Modules_Runway_Runtime::unixSupported($runtime, $wanted)) {
            // e.g. PHP: the configured Plesk PHP cannot serve a socket, let the helper pick FrankenPHP.
            $wanted = '';
        }

        try {
            $sample = $app->writeSample($runtime, $listen, $wanted, $force);
        } catch (Modules_Runway_Exception $e) {
            // Expected refusals of the helper become field errors: the drawer then asks to
            // overwrite (force) or to choose TCP.
            if ($e->getHelperCode() === 'not_empty') {
                throw new Modules_Runway_ValidationException(['force' => [Modules_Runway_Text::lmsg('errorSampleNotEmpty', ['details' => $e->getMessage()])]]);
            }
            if ($e->getHelperCode() === 'unix_unsupported') {
                throw new Modules_Runway_ValidationException(['listen' => [pm_Locale::lmsg('errorSampleUnix')]]);
            }
            throw $e;
        }

        // The helper answers with the toolchain and the commands of the sample; older helpers
        // did not, then the project-aware defaults of app-page (or the static ones) are used.
        $defaults = $sample['defaults'];
        $toolchain = $sample['toolchain'];
        if ($defaults === null || $toolchain === null) {
            $page = null;
            try {
                $page = $app->loadPage();
            } catch (Exception $e) {
                Modules_Runway_Log::debug('app-page after app-sample failed: ' . $e->getMessage());
            }
            if ($defaults === null) {
                $all = self::pageDefaults($page);
                $defaults = $all[$runtime];
            }
            if ($toolchain === null) {
                $toolchain = self::pickToolchain($app, $runtime, isset($page['toolchains'][$runtime]) ? $page['toolchains'][$runtime] : []);
            }
        }
        $mode = $listen === Modules_Runway_App::LISTEN_NONE
            ? Modules_Runway_App::MODE_WORKER
            : ($app->get('mode') === Modules_Runway_App::MODE_PATH ? Modules_Runway_App::MODE_PATH : Modules_Runway_App::MODE_WEB);
        $enable = isset($body['enable']) && in_array($body['enable'], [true, 1, '1', 'true', 'on', 'yes'], true);
        $values = [
            'runtime' => $runtime,
            'listen' => $listen,
            'mode' => $mode,
            'toolchain' => $toolchain,
            'buildCmd' => isset($defaults['build_cmd']) ? (string)$defaults['build_cmd'] : '',
            'startCmd' => isset($defaults['start_cmd']) ? (string)$defaults['start_cmd'] : '',
        ];
        if ($enable) {
            $values['enabled'] = true;
        }
        $errors = $app->update($values, Modules_Runway_Access::isAdmin());
        if ($errors) {
            throw self::validationError($errors, $app);
        }
        $result = $app->applyAndDeploy();
        // The sample replaced the runtime and the commands that changes were waiting on.
        $app->clearPending();

        $data = $this->appGet($app);
        $data['written'] = $sample['written'];
        $data['build'] = $result['build'];
        $data['buildError'] = $result['buildError'];
        $message = count($sample['written']) === 1
            ? pm_Locale::lmsg('messageSampleWrittenOne')
            : Modules_Runway_Text::lmsg('messageSampleWritten', ['count' => count($sample['written'])]);
        if ($result['buildError'] !== null) {
            $message .= ' ' . Modules_Runway_Text::lmsg('messageSavedBuildNotStarted', ['details' => $result['buildError']]);
        } elseif ($result['build']) {
            $message .= ' ' . pm_Locale::lmsg('messageDeployStarted');
        }
        $data['message'] = $message;
        return $data;
    }

    /**
     * Toolchain for a runtime: the configured one when it is installed, else the newest
     * installed one ('' when none is installed or the runtime needs none).
     *
     * @param Modules_Runway_App $app
     * @param string $runtime
     * @param mixed $installed Installed toolchains of the runtime (helper entries with "id")
     * @return string
     */
    private static function pickToolchain(Modules_Runway_App $app, $runtime, $installed)
    {
        if (Modules_Runway_Runtime::toolchainKind($runtime) === Modules_Runway_Runtime::TOOLCHAIN_NONE) {
            return '';
        }
        $ids = [];
        foreach (is_array($installed) ? $installed : [] as $entry) {
            if (is_array($entry) && isset($entry['id']) && is_scalar($entry['id'])
                && Modules_Runway_Runtime::isValidVersion($runtime, (string)$entry['id'])) {
                $ids[] = (string)$entry['id'];
            }
        }
        $current = (string)$app->get('toolchain');
        if ($app->get('runtime') === $runtime && $current !== '' && ($ids === [] || in_array($current, $ids, true))) {
            return $current;
        }
        if ($ids === []) {
            return '';
        }
        usort($ids, function ($a, $b) {
            return version_compare($b, $a);
        });
        return $ids[0];
    }

    /**
     * POST api/app/fetch {url, sha256?, extract?, filename?, build?}: starts a deploy job that downloads a
     * prebuilt binary or archive into the application root (helper app-deploy with fetch).
     *
     * @return array {job, message}
     */
    private function appFetch()
    {
        $this->requirePost();
        $app = $this->appModel();
        if (!$app->isConfigured()) {
            throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorNotConfigured'), 'not_configured');
        }
        $errors = [];
        $fetch = Modules_Runway_App::validateFetch($this->body(), $errors);
        if ($fetch === null) {
            throw new Modules_Runway_ValidationException($errors);
        }
        return ['job' => $app->fetch($fetch), 'message' => pm_Locale::lmsg('messageFetchStarted')];
    }

    /**
     * POST api/app/save: configuration fields (partial update), the optional documentRoot and the
     * optional "apply" (docs/DESIGN.md section 6, "Save and apply").
     *
     * Order: everything is validated first (the apply mode, the configuration, the document root,
     * whose symbolic links the helper resolves as the system user, and whether the changes may be
     * deferred); on any error nothing changes. Then the document root is changed in Plesk (only
     * when it differs from the current one); when Plesk refuses, the answer is a field error on
     * documentRoot and the configuration is not saved. Then the configuration is applied:
     *  - apply absent or "full": as always, applyAndDeploy(): an explicit start that builds or
     *    restarts the application, whatever changed;
     *  - "auto": the smallest sufficient level for the fields that changed (App::effectOf()):
     *    nothing, a render without touching the process, a restart, or a build. It does not start
     *    an application the user stopped. A first save is a full apply;
     *  - "defer": stored and rendered, neither restarted nor built; changes of level restart or
     *    build are recorded as pending (App::deferPending()) when the application was enabled
     *    before (a first save and a disabled application write no marker: nothing runs). Refused
     *    (field error "apply") when the application was enabled before and a changed field of
     *    those levels may not wait.
     * A save that changes nothing calls no helper, unless the server policy drifted since the last
     * apply (App::policyDrift()): then it is rendered like a live save, so the limits follow.
     * A request that carries the document root and no configuration field ("apply" is none) leaves
     * the application alone. After a change the helper's state of the application gets the new
     * document root and makes the files in it readable for the web server when it lies inside the
     * application root (App::syncDocumentRoot(), after the configuration was applied).
     *
     * The answer adds effect (the level of what changed, for every mode), changed (the field
     * names), applied (false only when changes were deferred) and pending (the marker after this save).
     *
     * @return array
     */
    private function appSave()
    {
        $this->requirePost();
        $app = $this->appModel();
        $body = $this->body();
        $domain = $app->getDomain();
        $mode = self::applyMode($body);
        // "apply" says how to save; it is no configuration field (also for the document-root-only test).
        unset($body['apply']);
        $current = Modules_Runway_App::relativeDocumentRoot($domain);
        $documentRootSent = array_key_exists('documentRoot', $body) && $body['documentRoot'] !== null;
        // The domain's name (A14) names the domain like site_id: no configuration field either.
        $onlyDocumentRoot = $documentRootSent && !array_diff(array_keys($body), ['site_id', 'domain', 'documentRoot']);

        $first = !$app->isConfigured();
        $wasEnabled = $app->isEnabled();
        // The stored variables are read (one helper call) only when the request sends new ones.
        $withEnv = array_key_exists('env', $body) && $body['env'] !== null;
        $before = $onlyDocumentRoot ? [] : $app->snapshot($withEnv);
        $errors = $onlyDocumentRoot ? [] : $app->update($body, Modules_Runway_Access::isAdmin());
        $newRoot = $documentRootSent ? self::documentRootChange($domain, $body['documentRoot'], $current, $errors) : null;
        $changed = [];
        $waiting = [];
        $effect = Modules_Runway_App::EFFECT_NONE;
        if (!$errors && !$onlyDocumentRoot) {
            $after = $app->snapshot($withEnv);
            $changed = Modules_Runway_App::changedFields($before, $after);
            $effect = Modules_Runway_App::effectOf($changed, $before, $after);
            $waiting = Modules_Runway_App::waitingFields($changed, $before, $after);
            // A running application can only wait with what nothing else on the server depends on.
            if ($mode === 'defer' && $wasEnabled && array_diff($waiting, Modules_Runway_App::DEFERRABLE)) {
                $errors['apply'][] = pm_Locale::lmsg('errorApplyDefer');
            }
        }
        if ($errors) {
            throw self::validationError($errors, $app);
        }
        $blocked = [];
        if ($newRoot !== null) {
            try {
                $blocked = Modules_Runway_App::changeDocumentRoot($domain, $newRoot);
            } catch (Modules_Runway_Exception $e) {
                Modules_Runway_Log::warn('Changing the document root of ' . $domain->getName() . ' to ' . $newRoot . ' failed: ' . $e->getMessage());
                throw new Modules_Runway_ValidationException(['documentRoot' => [
                    Modules_Runway_Text::lmsg('errorDocumentRootChange', ['details' => $e->getMessage()]),
                ]]);
            }
        }
        $documentRoot = [
            'documentRoot' => $newRoot !== null ? $newRoot : $current,
            'documentRootChanged' => $newRoot !== null,
        ];
        // What the user has to know about a changed document root: the new path and the directories
        // on the way that the web server cannot pass (docroot-access could not open them up).
        $rootNote = '';
        if ($newRoot !== null) {
            $rootNote = Modules_Runway_Text::lmsg('messageDocumentRootChanged', ['path' => $newRoot]);
            if ($blocked) {
                $rootNote .= ' ' . Modules_Runway_Text::lmsg('messageDocumentRootBlocked', ['paths' => implode(', ', $blocked)]);
            }
        }
        if ($onlyDocumentRoot) {
            if ($newRoot !== null) {
                // The application's state learns the new document root, and files that exist there
                // already become readable for the web server (inside the application root only).
                Modules_Runway_App::syncDocumentRoot($domain, $app->documentRootPayload(), true);
            }
            return [
                'config' => $app->config(),
                'limits' => $app->limits(),
                'build' => false,
                'buildError' => null,
                'job' => null,
                'message' => $newRoot !== null
                    ? $rootNote
                    : Modules_Runway_Text::lmsg('messageDocumentRootUnchanged', ['path' => (string)$current]),
                'effect' => $newRoot !== null ? Modules_Runway_App::EFFECT_LIVE : Modules_Runway_App::EFFECT_NONE,
                'changed' => $newRoot !== null ? ['documentRoot'] : [],
                'applied' => true,
                'pending' => $app->pending(),
                'limitOverrides' => Modules_Runway_Access::isAdmin() ? $app->limitOverrides() : null,
            ] + $documentRoot;
        }
        $deferred = false;
        try {
            if ($mode === 'full' || ($first && $mode === 'auto')) {
                $result = $app->applyAndDeploy();
                $app->settlePending($result, Modules_Runway_App::EFFECT_BUILD);
            } elseif ($mode === 'defer' && ($first || $waiting)) {
                // Stored and rendered only. A marker is written only for an application that was
                // enabled before this save: a first save and a disabled application have no
                // process that could keep old values (every field of a first save would count as
                // waiting), and whatever starts later starts with the stored ones.
                $result = $app->applyChanges(Modules_Runway_App::EFFECT_LIVE, false, $first ? null : $changed);
                $deferred = (bool)$waiting;
                if ($wasEnabled) {
                    $app->deferPending($effect, $waiting);
                }
            } elseif ($effect === Modules_Runway_App::EFFECT_NONE && !$app->policyDrift()) {
                // Nothing differs from what is stored and rendered: no helper call. A limit that
                // follows the server default again with the same value is only stored (A12).
                $app->storeLimits();
                $result = ['build' => false, 'buildError' => null, 'job' => null, 'active' => true];
            } else {
                // Enabling is an explicit start (it clears "stopped"); nothing else is. A save that
                // changes nothing is still rendered while the server policy drifted: the interface
                // said that this save applies the server's current limits (policyDrift).
                $level = $effect === Modules_Runway_App::EFFECT_NONE ? Modules_Runway_App::EFFECT_LIVE : $effect;
                $result = $app->applyChanges($level, !$wasEnabled && $app->isEnabled(), $changed);
                $app->settlePending($result, $level);
            }
        } catch (Modules_Runway_Exception $e) {
            Modules_Runway_Log::warn('Applying the configuration of ' . $domain->getName() . ' failed: ' . $e->getMessage());
            if ($newRoot === null) {
                throw $e;
            }
            // The document root has changed already: the error must not read as "nothing happened".
            $error = new Modules_Runway_Exception($e->getMessage() . ' ' . $rootNote, (int)$e->getCode(), $e);
            $error->setHelperCode($e->getHelperCode());
            $error->setApiCode($e->getApiCode(), $e->getApiParams());
            throw $error;
        }
        if ($newRoot !== null) {
            // app-apply stored the new document root; the files that exist there already become
            // readable for the web server, with the application root that was just applied.
            Modules_Runway_App::syncDocumentRoot($domain, $app->documentRootPayload(), true);
            $changed[] = 'documentRoot';
            if ($effect === Modules_Runway_App::EFFECT_NONE) {
                $effect = Modules_Runway_App::EFFECT_LIVE;
            }
        }
        $message = $mode === 'full'
            ? self::fullSaveMessage($app, $result)
            : self::savedMessage($app, $result, $effect, $deferred, !$wasEnabled);
        if ($rootNote !== '') {
            $message .= ' ' . $rootNote;
        }
        return [
            'config' => $app->config(),
            'limits' => $app->limits(),
            'build' => $result['build'],
            'buildError' => $result['buildError'],
            'job' => $result['job'],
            'message' => $message,
            'effect' => $effect,
            'changed' => $changed,
            'applied' => !$deferred,
            'pending' => $app->pending(),
            'limitOverrides' => Modules_Runway_Access::isAdmin() ? $app->limitOverrides() : null,
        ] + $documentRoot;
    }

    /**
     * The app_root of GET api/app (API addition A5): another folder of the home directory to
     * describe, validated like the application root of a save (Modules_Runway_App::cleanAppRoot()
     * and isValidAppRoot()). An absolute path is taken relative to the home directory when it
     * lies inside it, written as Plesk names the home directory or with its symbolic links
     * resolved (a path pasted from a shell where /var/www/vhosts is a link); any other absolute
     * path is refused, and so is a "." or ".." segment. The helper refuses a symbolic link on the
     * way (appGet()). null: not given.
     *
     * @param pm_Domain $domain
     * @return string|null The folder, relative to the home directory
     * @throws Modules_Runway_ValidationException Field error app_root (nothing is inspected)
     */
    private function requestedAppRoot(pm_Domain $domain)
    {
        $raw = $this->getRequest()->getParam('app_root');
        if ($raw === null) {
            return null;
        }
        $value = is_string($raw) ? trim(str_replace('\\', '/', $raw)) : '';
        if ($value !== '' && $value[0] === '/') {
            $home = '';
            try {
                $home = method_exists($domain, 'getHomePath') ? rtrim((string)$domain->getHomePath(), '/') : '';
            } catch (Exception $e) {
                $home = '';
            }
            $homes = [];
            if ($home !== '') {
                $homes[] = $home;
                $real = @realpath($home);
                if (is_string($real) && $real !== '' && $real !== '/' && rtrim($real, '/') !== $home) {
                    $homes[] = rtrim($real, '/');
                }
            }
            $inside = null;
            foreach ($homes as $candidate) {
                if (strpos($value . '/', $candidate . '/') === 0) {
                    $inside = $candidate;
                    break;
                }
            }
            if ($inside === null) {
                throw new Modules_Runway_ValidationException(['app_root' => [pm_Locale::lmsg('errorAppRoot')]]);
            }
            $value = (string)substr($value, strlen($inside));
        }
        $value = Modules_Runway_App::cleanAppRoot($value);
        if (!Modules_Runway_App::isValidAppRoot($value)) {
            throw new Modules_Runway_ValidationException(['app_root' => [pm_Locale::lmsg('errorAppRoot')]]);
        }
        return $value;
    }

    /**
     * The "apply" of api/app/save: absent (or null) is "full", today's behaviour.
     *
     * @param array $body
     * @return string full|auto|defer
     * @throws Modules_Runway_ValidationException For anything else (nothing is saved)
     */
    private static function applyMode(array $body)
    {
        if (!array_key_exists('apply', $body) || $body['apply'] === null) {
            return 'full';
        }
        if (!is_string($body['apply']) || !in_array($body['apply'], ['full', 'auto', 'defer'], true)) {
            throw new Modules_Runway_ValidationException(['apply' => [pm_Locale::lmsg('errorApplyMode')]]);
        }
        return $body['apply'];
    }

    /**
     * Field errors as an exception, with the code of the refusal when App::update() named one
     * (plan_runtime, max_apps).
     *
     * @param array $errors field => string[]
     * @param Modules_Runway_App|null $app
     * @return Modules_Runway_ValidationException
     */
    private static function validationError(array $errors, ?Modules_Runway_App $app = null)
    {
        $error = new Modules_Runway_ValidationException($errors);
        $refusal = $app !== null ? $app->refusal() : null;
        if ($refusal !== null) {
            $error->setApiCode($refusal['code'], $refusal['params']);
        }
        return $error;
    }

    /**
     * The message of a full save (no "apply"): unchanged since 1.0.
     *
     * @param Modules_Runway_App $app
     * @param array $result App::applyAndDeploy()
     * @return string
     */
    private static function fullSaveMessage(Modules_Runway_App $app, array $result)
    {
        if ($result['buildError'] !== null) {
            return Modules_Runway_Text::lmsg('messageSavedBuildNotStarted', ['details' => $result['buildError']]);
        }
        if ($result['build']) {
            return pm_Locale::lmsg('messageSavedBuilding');
        }
        if ($result['job'] !== null) {
            // Zero-downtime: the new version starts next to the running one (deploy job).
            return pm_Locale::lmsg('messageSavedSwitching');
        }
        return pm_Locale::lmsg($app->isEnabled() ? 'messageSavedEnabled' : 'messageSavedDisabled');
    }

    /**
     * The message of a save with apply "auto" or "defer": what happened, in one sentence for the toast.
     *
     * @param Modules_Runway_App $app
     * @param array $result App::applyChanges()
     * @param string $effect none|live|restart|build
     * @param bool $deferred Changes wait for a restart or a deployment
     * @param bool $idle The application was not enabled before this save (a first save, or one of
     *                   a disabled application): nothing ran that a marker could wait behind
     * @return string
     */
    private static function savedMessage(Modules_Runway_App $app, array $result, $effect, $deferred, $idle)
    {
        if ($result['buildError'] !== null) {
            return Modules_Runway_Text::lmsg('messageSavedBuildNotStarted', ['details' => $result['buildError']]);
        }
        if ($deferred) {
            if (!$app->isEnabled()) {
                return pm_Locale::lmsg('messageSavedDisabled');
            }
            if ($idle) {
                // Stored and rendered, not started: no marker, there is nothing it could wait behind.
                return pm_Locale::lmsg('messageSavedStopped');
            }
            return pm_Locale::lmsg($effect === Modules_Runway_App::EFFECT_BUILD ? 'messageSavedPendingBuild' : 'messageSavedPendingRestart');
        }
        if ($result['build']) {
            return pm_Locale::lmsg($result['active'] ? 'messageSavedBuilding' : 'messageSavedBuildingStopped');
        }
        if ($result['job'] !== null) {
            return pm_Locale::lmsg('messageSavedSwitching');
        }
        if (in_array($effect, [Modules_Runway_App::EFFECT_NONE, Modules_Runway_App::EFFECT_LIVE], true)) {
            return pm_Locale::lmsg('messageSavedLive');
        }
        if (!$app->isEnabled()) {
            return pm_Locale::lmsg('messageSavedDisabled');
        }
        return pm_Locale::lmsg($result['active'] ? 'messageSavedEnabled' : 'messageSavedStopped');
    }

    /**
     * Validates the documentRoot of api/app/save. The current value (as typed with surrounding
     * blanks or slashes) is not a change and is never refused. A change needs the permission
     * (Access::canChangeDocumentRoot()), a valid path (App::isValidDocumentRoot()) and passes the
     * helper's check as the system user (inside the home directory with symbolic links resolved; an
     * existing path must be a directory).
     *
     * @param pm_Domain $domain
     * @param mixed $value
     * @param string|null $current The current document root (App::relativeDocumentRoot())
     * @param array $errors Validation errors keyed by field (output)
     * @return string|null The new document root, null when it does not change (or on an error)
     */
    private static function documentRootChange(pm_Domain $domain, $value, $current, array &$errors)
    {
        if (!is_string($value)) {
            $errors['documentRoot'][] = pm_Locale::lmsg('errorInvalidValue');
            return null;
        }
        // A full path pasted from a shell: relative to the home directory, as everywhere else.
        $value = trim($value);
        try {
            $home = rtrim((string)$domain->getHomePath(), '/');
        } catch (Exception $e) {
            $home = '';
        }
        if ($home !== '' && ($value === $home || strpos($value, $home . '/') === 0)) {
            $value = (string)substr($value, strlen($home));
        }
        $path = Modules_Runway_App::normalizeDocumentRoot($value);
        if ($current !== null && $path === $current) {
            return null;
        }
        if (!Modules_Runway_Access::canChangeDocumentRoot($domain)) {
            $errors['documentRoot'][] = pm_Locale::lmsg('errorDocumentRootDenied');
            return null;
        }
        if (!Modules_Runway_App::isValidDocumentRoot($path)) {
            $errors['documentRoot'][] = Modules_Runway_Text::lmsg('errorDocumentRoot', ['max' => Modules_Runway_App::MAX_DOCUMENT_ROOT]);
            return null;
        }
        try {
            Modules_Runway_App::checkDocumentRoot($domain, $path);
        } catch (Modules_Runway_Exception $e) {
            switch ($e->getHelperCode()) {
                case 'docroot_outside':
                    $errors['documentRoot'][] = Modules_Runway_Text::lmsg('errorDocumentRootOutside', ['path' => $path]);
                    break;
                case 'docroot_not_dir':
                    $errors['documentRoot'][] = Modules_Runway_Text::lmsg('errorDocumentRootNotDir', ['path' => $path]);
                    break;
                default:
                    $errors['documentRoot'][] = Modules_Runway_Text::lmsg('errorDocumentRootChange', ['details' => $e->getMessage()]);
            }
            return null;
        }
        return $path;
    }

    /**
     * POST api/app/control {op: start|stop|restart|deploy, plain?: bool}. A restart of a running
     * zero-downtime application is a switch (deploy job); plain: true restarts it in place.
     *
     * @return array
     */
    private function appControl()
    {
        $this->requirePost();
        $app = $this->appModel();
        $body = $this->body();
        $op = isset($body['op']) && is_string($body['op']) ? $body['op'] : '';
        $plain = isset($body['plain']) && in_array($body['plain'], [true, 1, '1', 'true', 'on', 'yes'], true);
        return $app->control($op, $plain);
    }

    /**
     * GET api/app/logs?kind=app|deploy&lines=N[&process=web|<name>]: without process the
     * application log is the merge of every unit; process=web is the application's own process
     * (both zero-downtime instances), any other value the additional process of that name.
     *
     * @return array
     */
    private function appLogs()
    {
        $app = $this->appModel();
        $request = $this->getRequest();
        $kind = (string)$request->getQuery('kind', 'app') === 'deploy' ? 'deploy' : 'app';
        $lines = max(10, min(5000, (int)$request->getQuery('lines', 200)));
        $process = $this->logProcess($app);
        if (!$app->isConfigured()) {
            return ['log' => '', 'kind' => $kind, 'process' => $process];
        }
        $payload = [
            'domain_id' => (int)$app->getDomain()->getId(),
            'kind' => $kind,
            'lines' => $lines,
        ];
        if ($process !== null && $kind === 'app') {
            $payload['process'] = $process;
        }
        $result = Modules_Runway_Helper::call('app-logs', $payload);
        return ['log' => isset($result['log']) ? (string)$result['log'] : '', 'kind' => $kind, 'process' => $process];
    }

    /**
     * The "process" of api/app/logs and api/app/log-download: null (every unit), "web" or the name
     * of a configured additional process. The helper checks the name again.
     *
     * @param Modules_Runway_App $app
     * @return string|null
     * @throws Modules_Runway_ValidationException Field error "process" for any other value
     */
    private function logProcess(Modules_Runway_App $app)
    {
        $process = $this->getRequest()->getQuery('process', null);
        if ($process === null || $process === '') {
            return null;
        }
        $names = array_column($app->config()['workers'], 'name');
        if (!is_string($process) || ($process !== Modules_Runway_App::WEB_PROCESS && !in_array($process, $names, true))) {
            throw new Modules_Runway_ValidationException(['process' => [pm_Locale::lmsg('errorInvalidValue')]]);
        }
        return $process;
    }

    /**
     * GET api/app/log-download?site_id=N&kind=app|deploy[&process=web|<name>]: downloads the full
     * bounded log as text/plain (process as for api/app/logs; it is part of the file name).
     */
    private function appLogDownload()
    {
        $app = $this->appModel();
        $request = $this->getRequest();
        $kind = (string)$request->getQuery('kind', 'app') === 'deploy' ? 'deploy' : 'app';
        $process = $kind === 'app' ? $this->logProcess($app) : null;
        $text = '';
        if ($app->isConfigured()) {
            $payload = [
                'domain_id' => (int)$app->getDomain()->getId(),
                'kind' => $kind,
                'lines' => 5000,
                'full' => true,
            ];
            if ($process !== null) {
                $payload['process'] = $process;
            }
            $result = Modules_Runway_Helper::call('app-logs', $payload);
            $text = isset($result['log']) ? (string)$result['log'] : '';
        }
        $domainName = preg_replace('/[^A-Za-z0-9._-]+/', '_', (string)$app->getDomain()->getName());
        // $process is "web" or a validated process name (lowercase letters, digits, hyphens).
        $filename = $domainName . '-' . $kind . ($process !== null ? '-' . $process : '') . '.log';
        $layout = class_exists('Zend_Layout', false) ? Zend_Layout::getMvcInstance() : null;
        if ($layout !== null) {
            $layout->disableLayout();
        }
        $response = $this->getResponse();
        $response->clearBody();
        $response->setHeader('Content-Type', 'text/plain; charset=utf-8', true);
        $response->setHeader('Content-Disposition', 'attachment; filename="' . $filename . '"', true);
        $response->setHeader('X-Content-Type-Options', 'nosniff', true);
        $response->setBody($text);
    }

    /**
     * POST api/app/task {command, timeout?}: runs a one-off bounded command inside the app environment.
     *
     * @return array
     */
    private function appTask()
    {
        $this->requirePost();
        $app = $this->appModel();
        $body = $this->body();
        $command = array_key_exists('command', $body) ? $body['command'] : '';
        $timeout = array_key_exists('timeout', $body) ? $body['timeout'] : 60;
        $actor = 'panel';
        try {
            $login = pm_Session::getClient()->getProperty('login');
            if (is_string($login) && $login !== '') {
                $actor = $login;
            }
        } catch (Exception $e) {
            $actor = 'panel';
        }
        return $app->runTask($command, $timeout, $actor);
    }

    /**
     * POST api/app/remove: stops the service and deletes the configuration (files are kept).
     *
     * @return array
     */
    private function appRemove()
    {
        $this->requirePost();
        $app = $this->appModel();
        if ($app->isConfigured()) {
            $app->remove();
        }
        return ['message' => pm_Locale::lmsg('messageRemoved')];
    }

    // -----------------------------------------------------------------------
    // Plumbing
    // -----------------------------------------------------------------------

    /**
     * @return Modules_Runway_App The app of the requested domain (access checked)
     */
    private function appModel()
    {
        $domain = Modules_Runway_Access::domainFromRequest($this->getRequest(), $this->body());
        return new Modules_Runway_App($domain);
    }

    /**
     * The path segment after "api/<action>" ('' for api/<action> itself), e.g. "save" of
     * api/app/save or "check" of api/update/check.
     *
     * @param string $action
     * @return string
     */
    private function subAction($action)
    {
        $parts = array_values(array_filter(explode('/', (string)$this->getRequest()->getPathInfo()), 'strlen'));
        $index = array_search('api', $parts, true);
        if ($index === false || !isset($parts[$index + 1]) || $parts[$index + 1] !== $action) {
            return '';
        }
        return isset($parts[$index + 2]) ? strtolower($parts[$index + 2]) : '';
    }

    /**
     * Decoded JSON body (form-encoded POST data is accepted as well).
     *
     * @return array
     */
    private function body()
    {
        if ($this->body === null) {
            $request = $this->getRequest();
            $data = null;
            if ($request->isPost()) {
                $raw = (string)$request->getRawBody();
                $data = $raw !== '' ? json_decode($raw, true) : null;
                if (!is_array($data)) {
                    $data = $request->getPost();
                }
            }
            $this->body = is_array($data) ? $data : [];
        }
        return $this->body;
    }

    /**
     * @throws Modules_Runway_Exception
     */
    private function requirePost()
    {
        if (!$this->getRequest()->isPost()) {
            throw new Modules_Runway_Exception(pm_Locale::lmsg('errorPostRequired'));
        }
    }

    /**
     * Runs the callback and sends its result, or the error, as JSON.
     *
     * @param callable $callback
     */
    private function respond(callable $callback)
    {
        try {
            $data = $callback();
            $response = ['status' => 'success', 'data' => $data];
        } catch (Modules_Runway_ValidationException $e) {
            $response = ['status' => 'error', 'errors' => $e->getErrors()] + self::errorCode($e);
        } catch (pm_Exception $e) {
            // Modules_Runway_Exception and pm_Exception messages are safe to show.
            $response = ['status' => 'error', 'errors' => [$e->getMessage()]] + self::errorCode($e);
        } catch (Exception $e) {
            Modules_Runway_Log::err('API ' . $this->getRequest()->getPathInfo() . ' failed: ' . get_class($e) . ': ' . $e->getMessage());
            $response = ['status' => 'error', 'errors' => [pm_Locale::lmsg('errorInternal')]];
        }
        $this->_helper->json($response);
    }

    /**
     * "code" and "params" of the error envelope, for an exception that names the kind of refusal
     * (Modules_Runway_Exception::setApiCode()); nothing for every other error. The message in
     * "errors" stays the sentence for the user: the code only lets a client choose a reaction.
     *
     * @param Exception $e
     * @return array [] or ['code' => string, 'params' => object]
     */
    private static function errorCode(Exception $e)
    {
        if (!($e instanceof Modules_Runway_Exception) || $e->getApiCode() === null) {
            return [];
        }
        return ['code' => $e->getApiCode(), 'params' => (object)$e->getApiParams()];
    }

    /**
     * Mapping of a stored configuration + helper state to one UI state.
     *
     * @param array|null $config Stored configuration
     * @param array|null $state Entry of the helper's apps-list
     * @return string notConfigured|disabled|suspended|running|starting|stopping|failed|stopped
     */
    private static function appState($config, $state)
    {
        return Modules_Runway_App::uiState($config, $state);
    }

    /**
     * @return array URLs the frontend needs (absolute paths)
     */
    private static function urls()
    {
        $base = pm_Context::getBaseUrl();
        return [
            'base' => $base,
            'api' => $base . 'index.php/api',
            'overview' => $base . 'index.php/overview',
            'toolchains' => $base . 'index.php/toolchains',
            'settings' => $base . 'index.php/settings',
            'domain' => $base . 'index.php/domain',
            'add' => $base . 'index.php/add',
            'logo' => $base . 'images/logo.png',
        ];
    }
}
