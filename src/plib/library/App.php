<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Per-domain application configuration.
 *
 * The configuration is stored as JSON in the domain's extension settings (the
 * source of truth for the UI and the web server hook). Applying it sends a
 * validated copy to the root helper, which mirrors it into its own state and
 * renders the systemd units. Environment variables are never stored here: they
 * may contain secrets and live only in the helper's root-only state.
 *
 * Field names are camelCase (API, settings); payload() converts them to the
 * helper's snake_case contract (docs/DESIGN.md sections 6 and 7).
 */
class Modules_Runway_App
{
    const SETTING_KEY = 'runwayApp';
    const LIMITS_KEY = 'runwayLimits';
    /**
     * Saved changes that wait for a restart or a deployment ("Pending changes", docs/DESIGN.md
     * section 6): {"level": "restart"|"build", "since": <epoch seconds>, "fields": [...]}.
     */
    const PENDING_KEY = 'runwayPending';
    /**
     * Hash of the server policy block that the last apply sent (limits, build limits and timeout,
     * the zero-downtime timeouts within the server's caps); policyDrift() compares it.
     */
    const APPLIED_KEY = 'runwayApplied';

    /**
     * What a save does to the running application (docs/DESIGN.md section 6, "Save and apply"):
     * nothing, in effect at once without touching the process, a restart, or a build and restart.
     * Ordered: the effect of a save is the highest level among the fields that changed.
     */
    const EFFECT_NONE = 'none';
    const EFFECT_LIVE = 'live';
    const EFFECT_RESTART = 'restart';
    const EFFECT_BUILD = 'build';
    const EFFECT_LEVELS = [self::EFFECT_NONE, self::EFFECT_LIVE, self::EFFECT_RESTART, self::EFFECT_BUILD];

    /**
     * Every field of a save: the level its change needs, and whether the web server configuration
     * of the domain must be regenerated for it ("web": the fields WebConfig renders, plus the ones
     * that move the application or its standby port). "mode" is live between web and path and a
     * restart when either side is worker (fieldEffect()). The table reaches the frontend through
     * api/context ("saveModel"), so both sides decide from one source. port and switchable belong
     * to the helper and are no fields of a save; documentRoot is Plesk's setting (ApiController).
     */
    const FIELD_EFFECTS = [
        'enabled' => ['level' => self::EFFECT_BUILD, 'web' => true],
        'runtime' => ['level' => self::EFFECT_BUILD, 'web' => false],
        'toolchain' => ['level' => self::EFFECT_BUILD, 'web' => false],
        'appRoot' => ['level' => self::EFFECT_BUILD, 'web' => true],
        'buildCmd' => ['level' => self::EFFECT_BUILD, 'web' => false],
        'startCmd' => ['level' => self::EFFECT_RESTART, 'web' => false],
        'env' => ['level' => self::EFFECT_RESTART, 'web' => false],
        'workers' => ['level' => self::EFFECT_RESTART, 'web' => false],
        'listen' => ['level' => self::EFFECT_RESTART, 'web' => true],
        'mode' => ['level' => self::EFFECT_LIVE, 'web' => true],
        'mountPath' => ['level' => self::EFFECT_LIVE, 'web' => true],
        'staticPaths' => ['level' => self::EFFECT_LIVE, 'web' => true],
        'proxyTimeout' => ['level' => self::EFFECT_LIVE, 'web' => true],
        'proxyBuffering' => ['level' => self::EFFECT_LIVE, 'web' => true],
        'documentRoot' => ['level' => self::EFFECT_LIVE, 'web' => true],
        'healthPath' => ['level' => self::EFFECT_LIVE, 'web' => false],
        'healthMatch' => ['level' => self::EFFECT_LIVE, 'web' => false],
        'healthWatch' => ['level' => self::EFFECT_LIVE, 'web' => false],
        'healthWatchInterval' => ['level' => self::EFFECT_LIVE, 'web' => false],
        'healthWatchFailures' => ['level' => self::EFFECT_LIVE, 'web' => false],
        'autoDeploy' => ['level' => self::EFFECT_LIVE, 'web' => false],
        'zeroDowntime' => ['level' => self::EFFECT_LIVE, 'web' => true],
        'readyTimeout' => ['level' => self::EFFECT_LIVE, 'web' => true],
        'drainSeconds' => ['level' => self::EFFECT_LIVE, 'web' => true],
        'memoryMb' => ['level' => self::EFFECT_RESTART, 'web' => false],
        'cpuPercent' => ['level' => self::EFFECT_RESTART, 'web' => false],
        'tasks' => ['level' => self::EFFECT_RESTART, 'web' => false],
    ];

    /**
     * Fields of level restart or build that may be saved without applying while the application
     * runs (apply: "defer"): nothing else on the server depends on them. The helper still writes
     * them at once; only the running web process keeps the old values until it restarts.
     */
    const DEFERRABLE = ['env', 'startCmd', 'buildCmd'];

    /** title_key of the deploy jobs that build or fetch (helper deploy_title()): they resolve every pending change. */
    const BUILD_JOB_TITLES = ['deploy_build', 'deploy_fetch', 'deploy_build_only', 'deploy_fetch_only'];

    const RUNTIME_GO = 'go';
    const RUNTIME_RUST = 'rust';
    const RUNTIME_BINARY = 'binary';

    const LISTEN_TCP = 'tcp';
    const LISTEN_UNIX = 'unix';
    const LISTEN_NONE = 'none';

    const MODE_WEB = 'web';
    const MODE_PATH = 'path';
    const MODE_WORKER = 'worker';

    const MAX_STATIC_PATHS = 20;

    /**
     * Upper limits of the resource limits an administrator may set per domain (0 = unlimited);
     * the server settings of the same names have the same ranges (Settings::ranges()).
     */
    const LIMIT_MAX = ['memoryMb' => 1048576, 'cpuPercent' => 25600, 'tasks' => 1000000];

    /** The value of a limit in api/app/save that removes the domain's own value (A12). */
    const LIMIT_DEFAULT = 'default';

    /** Seconds a one-off command of api/app/task may run (runTask()). */
    const TASK_TIMEOUT_MIN = 5;
    const TASK_TIMEOUT_MAX = 300;

    /**
     * Additional processes (docs/DESIGN.md section 6, "workers"): at most this many long-running
     * commands next to the web process; names as RE_PROCESS_NAME in the helper, commands with the
     * rules of the start command.
     */
    const MAX_WORKERS = 5;
    const RE_WORKER_NAME = '/^[a-z][a-z0-9-]{0,29}$/D';
    /**
     * The name that stands for the application's own process where one process is chosen
     * (api/app/logs?process=web): no additional process can be saved under it.
     */
    const WEB_PROCESS = 'web';

    /** Zero-downtime deployments (docs/DESIGN.md section 12): defaults and lower limits of the timeouts. */
    const READY_TIMEOUT_DEFAULT = 60;
    const DRAIN_SECONDS_DEFAULT = 10;
    const READY_TIMEOUT_MIN = 5;
    const DRAIN_SECONDS_MIN = 0;

    /** Reverse proxy tuning defaults/bounds (seconds, 0 = inherit Plesk default). */
    const PROXY_TIMEOUT_MIN = 10;
    const PROXY_TIMEOUT_MAX = 3600;

    /** Health watch (docs/DESIGN.md section 7): check interval in seconds and failed checks in a row. */
    const HEALTH_WATCH_INTERVAL_DEFAULT = 30;
    const HEALTH_WATCH_INTERVAL_MIN = 10;
    const HEALTH_WATCH_INTERVAL_MAX = 3600;
    const HEALTH_WATCH_FAILURES_DEFAULT = 3;
    const HEALTH_WATCH_FAILURES_MIN = 1;
    const HEALTH_WATCH_FAILURES_MAX = 20;

    /**
     * Expected response content of the health check (docs/DESIGN.md section 7, health_match): at
     * most this many characters after trimming, without control characters (C0, DEL and C1; the
     * same rules as v_health_match in the helper). Text that starts with "{" is a JSON object.
     */
    const MAX_HEALTH_MATCH = 200;
    const RE_HEALTH_MATCH_CTRL = '/[\x{00}-\x{1f}\x{7f}-\x{9f}]/u';

    /**
     * Plesk stores domain settings in dom_param.val, a varchar(5000); MariaDB in Plesk's default
     * (non-strict) sql_mode silently truncates longer values, which would turn the app into "not
     * configured". The encoded configuration is therefore limited to this many characters, and
     * the per-field limits below keep normal configurations far away from it.
     */
    const MAX_CONFIG_CHARS = 4500;
    const MAX_APP_ROOT = 255;
    const MAX_BUILD_CMD = 1500;
    const MAX_START_CMD = 1000;
    const MAX_HEALTH_PATH = 255;
    /** Total length of all static paths together. */
    const MAX_STATIC_CHARS = 1000;
    /** Document root of a domain, relative to the home directory (a Plesk setting, never stored by Runway). */
    const MAX_DOCUMENT_ROOT = 255;

    const RE_ENV_KEY = '/^[A-Za-z_][A-Za-z0-9_]{0,127}$/';
    // D: "$" must not match before a trailing line feed ("apps/x\n" is not a valid root).
    const RE_APP_ROOT = '#^[A-Za-z0-9._@+-]+(/[A-Za-z0-9._@+-]+)*$#D';
    /** URL prefix (mount path, static paths): docs/DESIGN.md section 5.3 */
    const RE_URL_PREFIX = '#^/[A-Za-z0-9._~-]+(/[A-Za-z0-9._~-]+)*$#';
    /** Health check path (may carry a query string); same rule as RE_HEALTH_PATH in the helper. */
    const RE_HEALTH_PATH = '#^/[A-Za-z0-9._~%/?=&+,:@-]{0,511}$#';

    /** Variables managed by Runway itself (must match RESERVED_ENV in the helper). */
    public static $reservedEnv = ['PORT', 'HOST', 'LISTEN_ADDR', 'RUNWAY_APP_ROOT', 'RUNWAY_START_CMD',
        'RUNWAY_SOCKET', 'RUNWAY_LISTEN', 'HOME', 'USER', 'LOGNAME'];

    /**
     * Variables of the dynamic loader and the C library that change what a process loads (must match
     * LOADER_ENV in the helper). They are refused in the environment file; an application that needs
     * one sets it in its start command.
     */
    public static $loaderEnv = ['LD_PRELOAD', 'LD_AUDIT', 'GCONV_PATH', 'GLIBC_TUNABLES'];

    /**
     * URL paths that always stay with Plesk (web statistics, ACME challenges). They are
     * excluded from the proxy (see WebConfig) and cannot be used as a mount path.
     */
    public static $reservedPaths = ['/.well-known/acme-challenge', '/plesk-stat', '/webstat', '/webstat-ssl',
        '/ftpstat', '/anon_ftpstat', '/awstats-icon'];

    /**
     * Fallback build and start commands per runtime (docs/DESIGN.md section 5.2). The helper's
     * app-page returns project-aware defaults; these are used when it cannot be reached and
     * for the initial configuration of a new application.
     *
     * @var array runtime => [build, start]
     */
    private static $fallbackCommands = [
        'go' => ['go build -o bin/app .', './bin/app'],
        'rust' => ['cargo build --release', './target/release/app'],
        'bun' => ['bun install', 'bun run start'],
        'java' => ['', 'java -jar target/app.jar'],
        'dotnet' => ['dotnet publish -c Release -o publish', 'dotnet publish/app.dll'],
        'python' => ['uv venv .venv && uv pip install -r requirements.txt',
            '.venv/bin/uvicorn app:app --host $HOST --port $PORT'],
        'ruby' => ['bundle install', 'bundle exec puma -b tcp://$HOST:$PORT'],
        'php' => ['composer install --no-dev --optimize-autoloader', 'php -S $LISTEN_ADDR -t public'],
        'binary' => ['', './app'],
    ];

    /**
     * Document roots that changeDocumentRoot() set in this request, by domain id: pm_Domain keeps
     * the value it read for the rest of the request (docs/DESIGN.md section 6), so
     * relativeDocumentRoot() answers these instead.
     *
     * @var string[]
     */
    private static $changedDocumentRoots = [];

    /** @var pm_Domain */
    private $domain;

    /** @var array */
    private $data;

    /** @var bool */
    private $configured;

    /** @var bool Whether an administrator changed the limits in this request */
    private $limitsChanged = false;

    /**
     * @var string[] The limits this domain sets itself (stored in LIMITS_KEY); the others follow
     *               the server defaults (adminLimits())
     */
    private $limitOverrides = [];

    /**
     * @var array|null Why the last update() refused, when the client reacts to the kind:
     *                 ['code' => plan_runtime|max_apps, 'params' => [...]] (see refusal())
     */
    private $refusal = null;

    /**
     * Environment variables (KEY => value). null = not loaded and not edited: the helper then
     * keeps the stored ones. Never persisted in the Plesk database.
     *
     * @var array|null
     */
    private $env = null;

    public function __construct(pm_Domain $domain)
    {
        $this->domain = $domain;
        $stored = self::readStored($domain);
        $this->configured = is_array($stored);
        $runtime = $this->configured && isset($stored['runtime']) ? (string)$stored['runtime'] : self::RUNTIME_GO;
        $this->data = array_merge(self::defaults($domain, $runtime), $this->configured ? $stored : []);
        unset($this->data['env']);
        // Limits always come from the admin-only storage (see adminLimits()).
        $this->data = array_merge($this->data, self::adminLimits($domain));
        $this->limitOverrides = self::storedLimitKeys($domain);
    }

    /**
     * @param pm_Domain $domain
     * @param string $runtime
     * @return array
     */
    public static function defaults(pm_Domain $domain, $runtime)
    {
        $commands = self::defaultCommands($runtime);
        return [
            'enabled' => false,
            'runtime' => $runtime,
            'toolchain' => '',
            'appRoot' => self::defaultAppRoot($domain),
            'listen' => self::defaultListen($runtime),
            'mode' => self::MODE_WEB,
            'mountPath' => '',
            'staticPaths' => [],
            'healthPath' => '',
            'healthMatch' => '',
            'healthWatch' => false,
            'healthWatchInterval' => self::HEALTH_WATCH_INTERVAL_DEFAULT,
            'healthWatchFailures' => self::HEALTH_WATCH_FAILURES_DEFAULT,
            'buildCmd' => $commands['build'],
            'startCmd' => $commands['start'],
            'autoDeploy' => true,
            'port' => 0,
            'zeroDowntime' => false,
            'readyTimeout' => self::READY_TIMEOUT_DEFAULT,
            'drainSeconds' => self::DRAIN_SECONDS_DEFAULT,
            'proxyTimeout' => 0,
            'proxyBuffering' => true,
            // Additional processes: [{name, command, enabled}].
            'workers' => [],
            // Helper-owned: the web server snippet uses the zero-downtime pointer (app-apply's result).
            'switchable' => false,
        ] + self::adminLimits($domain);
    }

    /**
     * Resource limits of the domain. They are set by administrators only and are stored apart
     * from the app configuration, so a customer cannot drop them by removing and re-creating
     * the app. Falls back to the server-wide defaults.
     *
     * @param pm_Domain $domain
     * @return array memoryMb, cpuPercent, tasks
     */
    public static function adminLimits(pm_Domain $domain)
    {
        $limits = [
            'memoryMb' => Modules_Runway_Settings::get('memoryMb'),
            'cpuPercent' => Modules_Runway_Settings::get('cpuPercent'),
            'tasks' => Modules_Runway_Settings::get('tasks'),
        ];
        $raw = $domain->getSetting(self::LIMITS_KEY, '');
        $stored = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
        if (is_array($stored)) {
            foreach (array_keys($limits) as $key) {
                if (isset($stored[$key])) {
                    $limits[$key] = (int)$stored[$key];
                }
            }
        }
        return $limits;
    }

    /**
     * The server defaults of the three resource limits (api/app limitDefaults, A12): what a
     * limit without a value of its own follows.
     *
     * @return array memoryMb, cpuPercent, tasks
     */
    public static function limitDefaults()
    {
        $defaults = [];
        foreach (array_keys(self::LIMIT_MAX) as $key) {
            $defaults[$key] = (int)Modules_Runway_Settings::get($key);
        }
        return $defaults;
    }

    /**
     * The limits a domain sets itself: the keys of its stored limits (adminLimits() falls back per
     * key). Before A12 a change of one limit stored all three, so such a domain overrides all three.
     *
     * @param pm_Domain $domain
     * @return string[]
     */
    private static function storedLimitKeys(pm_Domain $domain)
    {
        $raw = $domain->getSetting(self::LIMITS_KEY, '');
        $stored = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
        if (!is_array($stored)) {
            return [];
        }
        return array_values(array_filter(array_keys(self::LIMIT_MAX), function ($key) use ($stored) {
            return isset($stored[$key]);
        }));
    }

    /**
     * Which limits this domain sets itself (api/app limitOverrides, A12).
     *
     * @return array memoryMb, cpuPercent, tasks => bool
     */
    public function limitOverrides()
    {
        $overrides = [];
        foreach (array_keys(self::LIMIT_MAX) as $key) {
            $overrides[$key] = in_array($key, $this->limitOverrides, true);
        }
        return $overrides;
    }

    /**
     * The smallest and largest value of every number field of the API (api/context fieldLimits,
     * A13), by endpoint: "app" (api/app/save), "operations" (the options of api/app/operations),
     * "schedules" (a task of api/app/schedules), "task" (api/app/task) and "settings" (the server
     * settings of api/settings, administrators: the cards of the Server page). "zero": 0 is accepted
     * as well and means "off" (the proxy timeout then follows the web server's default). The
     * readiness timeout and the drain period end at the server's zero-downtime caps.
     *
     * @return array endpoint => field => {min, max[, zero]}
     */
    public static function fieldLimits()
    {
        $range = function ($min, $max) {
            return ['min' => (int)$min, 'max' => (int)$max];
        };
        $caps = self::zeroDowntimeCaps();
        $app = [
            'healthWatchInterval' => $range(self::HEALTH_WATCH_INTERVAL_MIN, self::HEALTH_WATCH_INTERVAL_MAX),
            'healthWatchFailures' => $range(self::HEALTH_WATCH_FAILURES_MIN, self::HEALTH_WATCH_FAILURES_MAX),
            'proxyTimeout' => $range(self::PROXY_TIMEOUT_MIN, self::PROXY_TIMEOUT_MAX) + ['zero' => true],
            'readyTimeout' => $range(self::READY_TIMEOUT_MIN, $caps['ready']),
            'drainSeconds' => $range(self::DRAIN_SECONDS_MIN, $caps['drain']),
        ];
        foreach (self::LIMIT_MAX as $key => $max) {
            $app[$key] = $range(0, $max);
        }
        $operations = [];
        foreach (Modules_Runway_Settings::OPS_RANGES as $key => $bounds) {
            $operations[$key] = $range($bounds[0], $bounds[1]);
        }
        $settings = [];
        foreach (Modules_Runway_Settings::ranges() as $key => $bounds) {
            $settings[$key] = $range($bounds[0], $bounds[1]);
        }
        return [
            'app' => $app,
            'operations' => $operations,
            'schedules' => ['timeout' => $range(Modules_Runway_Schedules::TIMEOUT_MIN, Modules_Runway_Schedules::TIMEOUT_MAX)],
            'task' => ['timeout' => $range(self::TASK_TIMEOUT_MIN, self::TASK_TIMEOUT_MAX)],
            'settings' => $settings,
        ];
    }

    /**
     * Static fallback for the default commands (the helper's app-page returns the
     * project-aware defaults, see loadPage()).
     *
     * @param string $runtime
     * @return array ['build' => string, 'start' => string]
     */
    public static function defaultCommands($runtime)
    {
        $commands = isset(self::$fallbackCommands[$runtime]) ? self::$fallbackCommands[$runtime] : ['', './app'];
        return ['build' => $commands[0], 'start' => $commands[1]];
    }

    /**
     * Listen mode of a new web application of the runtime (helper metadata "default_listen").
     *
     * @param string $runtime
     * @return string tcp|unix
     */
    public static function defaultListen($runtime)
    {
        $meta = Modules_Runway_Runtime::get($runtime);
        $listen = $meta && isset($meta['default_listen']) ? (string)$meta['default_listen'] : '';
        return in_array($listen, [self::LISTEN_TCP, self::LISTEN_UNIX], true) ? $listen : self::LISTEN_TCP;
    }

    /**
     * Whether a string is a valid URL prefix for a mount path or a static path
     * (docs/DESIGN.md section 5.3, without "." and ".." segments).
     *
     * @param string $path
     * @return bool
     */
    public static function isValidUrlPrefix($path)
    {
        $path = (string)$path;
        return strlen($path) <= 200 && preg_match(self::RE_URL_PREFIX, $path) === 1
            && !preg_match('#/\.{1,2}(/|$)#', $path);
    }

    /**
     * Whether a URL path is, contains or lies inside a path that must stay with Plesk.
     *
     * @param string $path
     * @return bool
     */
    public static function isReservedPath($path)
    {
        foreach (self::$reservedPaths as $reserved) {
            if ($path === $reserved || strpos($path, $reserved . '/') === 0 || strpos($reserved, $path . '/') === 0) {
                return true;
            }
        }
        return false;
    }

    /**
     * Normalises a URL path typed by a user: surrounding blanks and trailing slashes are
     * removed and a missing leading slash is added ("api/" => "/api", "/" => "").
     *
     * @param mixed $value
     * @return string
     */
    private static function normalizeUrlPath($value)
    {
        $path = is_scalar($value) && !is_bool($value) ? trim((string)$value) : '';
        $path = rtrim($path, '/');
        if ($path !== '' && $path[0] !== '/') {
            $path = '/' . $path;
        }
        return $path;
    }

    /**
     * Document roots of the domains in the webspace of a domain (its subscription: the same home
     * directory and system user), relative to the home directory, the domain's own first. The
     * web server serves every file below a document root whenever it does not pass a request to
     * an application (application disabled or removed, worker mode, paths outside the mount path,
     * static paths), so an application root there exposes its files (docs/DESIGN.md section 6).
     *
     * @param pm_Domain $domain
     * @return array[] [['domain' => display name, 'path' => relative path, 'own' => bool], ...]
     */
    public static function documentRoots(pm_Domain $domain)
    {
        try {
            $home = rtrim((string)$domain->getHomePath(), '/');
            $sysuser = (string)$domain->getSysUserLogin();
        } catch (Exception $e) {
            return [];
        }
        $domains = [$domain];
        try {
            foreach (pm_Domain::getDomainsByClient($domain->getClient()) as $other) {
                if ((int)$other->getId() !== (int)$domain->getId()) {
                    $domains[] = $other;
                }
            }
        } catch (Exception $e) {
            Modules_Runway_Log::debug('Domains of the subscription of ' . $domain->getName() . ' unknown: ' . $e->getMessage());
        }
        $roots = [];
        foreach ($domains as $item) {
            try {
                if (!$item->hasHosting() || (string)$item->getSysUserLogin() !== $sysuser
                    || rtrim((string)$item->getHomePath(), '/') !== $home) {
                    continue;
                }
                $root = rtrim((string)$item->getDocumentRoot(), '/');
            } catch (Exception $e) {
                continue;
            }
            if ($home === '' || strpos($root, $home . '/') !== 0) {
                continue;
            }
            $roots[] = [
                'domain' => (string)$item->getDisplayName(),
                'path' => substr($root, strlen($home) + 1),
                'own' => (int)$item->getId() === (int)$domain->getId(),
            ];
        }
        return $roots;
    }

    /**
     * The domain's own document root relative to its home directory, in the format of
     * documentRoots() and of the application root ("httpdocs", "apps/example.com/wwwroot"). Plesk is
     * the source of truth: Runway never stores it (the helper keeps a copy for the step that makes
     * the files in it readable for the web server, see documentRootPayload()). pm_Domain keeps the
     * value it read for the rest of the request, so a document root that changeDocumentRoot() set in
     * this request is answered from its own record.
     *
     * @param pm_Domain $domain
     * @return string|null null when unknown or not inside the home directory
     */
    public static function relativeDocumentRoot(pm_Domain $domain)
    {
        $id = (int)$domain->getId();
        if (isset(self::$changedDocumentRoots[$id])) {
            return self::$changedDocumentRoots[$id];
        }
        try {
            $home = rtrim((string)$domain->getHomePath(), '/');
            $root = rtrim((string)$domain->getDocumentRoot(), '/');
        } catch (Exception $e) {
            return null;
        }
        if ($home === '' || strpos($root, $home . '/') !== 0) {
            return null;
        }
        return substr($root, strlen($home) + 1);
    }

    /**
     * A document root as typed: surrounding blanks and slashes removed ("/apps/x/" => "apps/x").
     * Backslashes and every other character stay, so that isValidDocumentRoot() refuses them.
     *
     * @param string $value
     * @return string
     */
    public static function normalizeDocumentRoot($value)
    {
        return trim((string)$value, " /");
    }

    /**
     * Whether a normalised document root may be handed to Plesk (docs/DESIGN.md section 6): a
     * non-empty relative path of "/"-separated segments with the characters of an application root
     * (RE_APP_ROOT: no blank, backslash or control character), no "." or ".." segment, no segment that
     * starts with "-" (the path reaches Plesk's command line), at most MAX_DOCUMENT_ROOT characters.
     *
     * @param string $path
     * @return bool
     */
    public static function isValidDocumentRoot($path)
    {
        $path = (string)$path;
        return $path !== '' && strlen($path) <= self::MAX_DOCUMENT_ROOT && preg_match(self::RE_APP_ROOT, $path) === 1
            && !preg_match('#(^|/)\.{1,2}(/|$)#', $path) && !preg_match('#(^|/)-#', $path);
    }

    /**
     * Checks a document root as the subscription's system user before Plesk is asked to use it
     * (helper docroot-check): with symbolic links resolved it must stay inside the home directory,
     * and an existing path must be a directory. A missing directory is fine: Plesk creates it.
     *
     * @param pm_Domain $domain
     * @param string $path Valid document root (isValidDocumentRoot())
     * @return array {exists, real, document_root}
     * @throws Modules_Runway_Exception With the helper code docroot_outside or docroot_not_dir
     */
    public static function checkDocumentRoot(pm_Domain $domain, $path)
    {
        return Modules_Runway_Helper::call('docroot-check', [
            'sysuser' => (string)$domain->getSysUserLogin(),
            'document_root' => (string)$path,
        ]);
    }

    /**
     * Changes the domain's document root in Plesk: "plesk bin site --update <domain> -www-root
     * /<path>" through pm_ApiCli ("site" is Plesk's utility for every kind of site; verified for main
     * domains and subdomains, docs/DESIGN.md section 6). Plesk applies its own checks (no "..", no service directory, no symbolic link
     * leading outside the webspace), creates a missing directory with its parents (<user>:psaserv
     * 0750, plus its default index.html) and regenerates the web server configuration. The
     * arguments are an array (no shell) and the path starts with "/", so Plesk never reads it as an
     * option. Afterwards the helper lets the web server pass the directories on the way
     * (docroot-access); a failure there is only logged.
     *
     * @param pm_Domain $domain
     * @param string $path Valid document root (isValidDocumentRoot()), relative to the home directory
     * @return string[] Directories on the way that the web server cannot pass and docroot-access did
     *                  not open up (other owners), relative to the home directory
     * @throws Modules_Runway_Exception With Plesk's message when Plesk refused the change
     */
    public static function changeDocumentRoot(pm_Domain $domain, $path)
    {
        if (!self::isValidDocumentRoot($path)) {
            throw new Modules_Runway_Exception(Modules_Runway_Text::lmsg('errorDocumentRoot', ['max' => self::MAX_DOCUMENT_ROOT]));
        }
        try {
            $result = pm_ApiCli::call('site', ['--update', (string)$domain->getName(), '-www-root', '/' . $path], pm_ApiCli::RESULT_FULL);
        } catch (Exception $e) {
            throw new Modules_Runway_Exception(self::pleskMessage($e->getMessage()));
        }
        $code = is_array($result) && isset($result['code']) ? (int)$result['code'] : 1;
        if ($code !== 0) {
            $output = trim((is_array($result) && isset($result['stderr']) ? (string)$result['stderr'] : '') . "\n"
                . (is_array($result) && isset($result['stdout']) ? (string)$result['stdout'] : ''));
            throw new Modules_Runway_Exception(self::pleskMessage($output !== '' ? $output : 'exit code ' . $code));
        }
        Modules_Runway_Log::info('Document root of ' . $domain->getName() . ' changed to ' . $path);
        self::$changedDocumentRoots[(int)$domain->getId()] = (string)$path;
        try {
            $access = Modules_Runway_Helper::call('docroot-access', [
                'sysuser' => (string)$domain->getSysUserLogin(),
                'document_root' => (string)$path,
            ]);
        } catch (Exception $e) {
            Modules_Runway_Log::warn('docroot-access for ' . $domain->getName() . ' failed: ' . $e->getMessage());
            return [];
        }
        $blocked = [];
        foreach (isset($access['blocked']) && is_array($access['blocked']) ? $access['blocked'] : [] as $item) {
            if (is_string($item) && $item !== '') {
                $blocked[] = $item;
            }
        }
        if ($blocked) {
            Modules_Runway_Log::warn('The web server may not reach the document root ' . $path . ' of ' . $domain->getName()
                . ': ' . implode(', ', $blocked));
        }
        return $blocked;
    }

    /**
     * Hands the domain's document root to the helper's state of its application (helper
     * app-docroot, docs/DESIGN.md section 6), for the step that makes the files in a document root
     * inside the application root readable for the web server after every build and fetch. With
     * $open the step also runs now (after a change on the Runway page, so that files that exist
     * already become readable). A domain without an application changes nothing; a failure is only
     * logged.
     *
     * @param pm_Domain $domain
     * @param string $path documentRootPayload() of the domain's application ("" = none)
     * @param bool $open Run the step now
     * @return array|null The helper's answer {configured, document_root, public}, null on a failure
     */
    public static function syncDocumentRoot(pm_Domain $domain, $path, $open)
    {
        try {
            $result = Modules_Runway_Helper::call('app-docroot', [
                'domain_id' => (int)$domain->getId(),
                'document_root' => (string)$path,
                'open' => (bool)$open,
            ]);
        } catch (Exception $e) {
            Modules_Runway_Log::warn('app-docroot for ' . $domain->getName() . ' failed: ' . $e->getMessage());
            return null;
        }
        $public = isset($result['public']) && is_array($result['public']) ? $result['public'] : null;
        if ($public !== null && isset($public['error'])) {
            Modules_Runway_Log::warn('The files in the document root ' . $path . ' of ' . $domain->getName()
                . ' could not be made readable for the web server: ' . $public['error']);
        } elseif ($public !== null) {
            Modules_Runway_Log::info('Made ' . (int)(isset($public['changed']) ? $public['changed'] : 0) . ' files and folders in the document root '
                . $path . ' of ' . $domain->getName() . ' readable for the web server'
                . (!empty($public['truncated']) ? ' (stopped at the limit: the rest was not checked)' : ''));
        }
        return $result;
    }

    /**
     * The essential part of an error of a Plesk command line utility: without the generic
     * "An error occurred during ...:" prefixes and the "exit status" line, on one line.
     *
     * @param string $text
     * @return string
     */
    private static function pleskMessage($text)
    {
        $text = preg_replace('/^\s*exit status \d+\s*$/mi', '', (string)$text);
        $text = trim(preg_replace('/\s+/', ' ', (string)$text));
        $text = preg_replace('/^(An error occurred (during|while) [^:]{1,80}:\s*)+/i', '', $text);
        return substr($text !== '' ? $text : 'unknown error', 0, 500);
    }

    /**
     * Suggested document roots per runtime: the candidate directories that the inspection of the
     * application root found (helper public_dirs, real directories only), as paths relative to the
     * home directory.
     *
     * @param string $appRoot The inspected application root
     * @param array|null $inspect Inspection of app-page or app-inspect
     * @return array runtime => [path, ...]
     */
    public static function documentRootSuggestions($appRoot, $inspect)
    {
        $found = is_array($inspect) && isset($inspect['public_dirs']) && is_array($inspect['public_dirs']) ? $inspect['public_dirs'] : [];
        $base = trim((string)$appRoot, '/');
        $result = [];
        foreach (Modules_Runway_Runtime::keys() as $key) {
            $result[$key] = [];
            foreach (isset($found[$key]) && is_array($found[$key]) ? $found[$key] : [] as $name) {
                $path = $base . '/' . (is_string($name) ? $name : '');
                if (is_string($name) && preg_match('#^[A-Za-z0-9._-]+$#', $name) && self::isValidDocumentRoot($path)) {
                    $result[$key][] = $path;
                }
            }
        }
        return $result;
    }

    /**
     * The document root an application root lies in (the same directory or below it), compared
     * as text.
     *
     * @param array[] $roots documentRoots()
     * @param string $appRoot Relative to the subscription home directory
     * @return array|null The entry of $roots, or null
     */
    public static function documentRootOf(array $roots, $appRoot)
    {
        $appRoot = trim(str_replace('\\', '/', (string)$appRoot), " /");
        if ($appRoot === '') {
            return null;
        }
        foreach ($roots as $root) {
            if ($appRoot === $root['path'] || strpos($appRoot, $root['path'] . '/') === 0) {
                return $root;
            }
        }
        return null;
    }

    /**
     * The entry of documentRoots() that the helper named ("document_root" of app-inspect and
     * app-page: the document root the application root lies in once symbolic links are resolved).
     *
     * @param array[] $roots documentRoots()
     * @param mixed $path Relative path from the helper, null when none
     * @return array|null
     */
    public static function documentRootByPath(array $roots, $path)
    {
        if (!is_string($path) || $path === '') {
            return null;
        }
        foreach ($roots as $root) {
            if ($root['path'] === $path) {
                return $root;
            }
        }
        return null;
    }

    /**
     * The document root the configured application root lies in: compared as text, else with
     * symbolic links resolved by the helper as the system user (app-inspect), so that a link such
     * as apps/api -> ../httpdocs/api or httpdocs -> releases/current counts as well.
     *
     * @return array|null An entry of documentRoots(), or null
     */
    public function appRootDocumentRoot()
    {
        $roots = self::documentRoots($this->domain);
        $found = self::documentRootOf($roots, $this->data['appRoot']);
        if ($found !== null || !$roots) {
            return $found;
        }
        try {
            $inspect = $this->inspect(null, $roots);
        } catch (Exception $e) {
            Modules_Runway_Log::debug('app-inspect for the document roots failed: ' . $e->getMessage());
            return null;
        }
        return self::documentRootByPath($roots, isset($inspect['document_root']) ? $inspect['document_root'] : null);
    }

    /**
     * An application root as typed: backslashes as slashes, surrounding blanks and slashes removed
     * (a leading "/" is dropped, as it always was for api/app/save).
     *
     * @param mixed $value
     * @return string
     */
    public static function cleanAppRoot($value)
    {
        return trim(str_replace('\\', '/', is_scalar($value) ? (string)$value : ''), " /");
    }

    /**
     * Whether a cleaned application root (cleanAppRoot()) is a path inside the home directory: not
     * empty, at most MAX_APP_ROOT characters of RE_APP_ROOT, no "." or ".." segment.
     *
     * @param string $appRoot
     * @return bool
     */
    public static function isValidAppRoot($appRoot)
    {
        return is_string($appRoot) && $appRoot !== '' && strlen($appRoot) <= self::MAX_APP_ROOT
            && preg_match(self::RE_APP_ROOT, $appRoot) && !preg_match('#(^|/)\.{1,2}(/|$)#', $appRoot);
    }

    /**
     * @param pm_Domain $domain
     * @return string Path relative to the subscription home directory
     */
    public static function defaultAppRoot(pm_Domain $domain)
    {
        $name = strtolower((string)$domain->getName());
        if (!preg_match('/^[a-z0-9][a-z0-9.-]{0,200}$/', $name)) {
            $name = 'app-' . (int)$domain->getId();
        }
        return 'apps/' . $name;
    }

    /**
     * Where the web server should proxy to, or null when the domain has no enabled app that
     * serves HTTP (workers included). Used by the web server hook: cheap and never throws.
     *
     * The result has 'port' or 'socket', plus 'mode' (web|path), 'mountPath' (path mode) and
     * 'staticPaths' (URL prefixes that stay with the web server). WebConfig validates the
     * paths again before writing them into the web server configuration.
     *
     * @param pm_Domain $domain
     * @return array|null
     */
    public static function proxyTarget(pm_Domain $domain)
    {
        try {
            $data = self::readStored($domain);
            if (!is_array($data) || empty($data['enabled']) || !self::domainIsActive($domain)) {
                return null;
            }
            $listen = isset($data['listen']) ? (string)$data['listen'] : self::LISTEN_TCP;
            $mode = isset($data['mode']) ? (string)$data['mode'] : self::MODE_WEB;
            if ($listen === self::LISTEN_NONE || $mode === self::MODE_WORKER) {
                return null;
            }
            $extra = [
                'mode' => $mode === self::MODE_PATH ? self::MODE_PATH : self::MODE_WEB,
                'mountPath' => $mode === self::MODE_PATH && isset($data['mountPath']) ? (string)$data['mountPath'] : '',
                'staticPaths' => isset($data['staticPaths']) && is_array($data['staticPaths']) ? array_values($data['staticPaths']) : [],
                'documentRoot' => (string)$domain->getDocumentRoot(),
                // Zero-downtime deployments: the snippet uses the helper's pointer (root link or include).
                'switchable' => !empty($data['switchable']),
                'domainId' => (int)$domain->getId(),
                'proxyTimeout' => isset($data['proxyTimeout']) ? (int)$data['proxyTimeout'] : 0,
                'proxyBuffering' => !isset($data['proxyBuffering']) || $data['proxyBuffering'] !== false,
            ];
            if ($extra['mode'] === self::MODE_PATH && !self::isValidUrlPrefix($extra['mountPath'])) {
                return null;
            }
            if ($listen === self::LISTEN_UNIX) {
                return ['socket' => $extra['switchable'] ? self::linkPath($domain) : self::socketPath($domain)] + $extra;
            }
            $port = isset($data['port']) ? (int)$data['port'] : 0;
            return ($port >= 1024 && $port <= 65535) ? ['port' => $port] + $extra : null;
        } catch (Exception $e) {
            return null;
        }
    }

    /**
     * One display state from a stored configuration and the helper's view of the service
     * (an apps-list entry, or at least active_state + suspended).
     *
     * @param array|null $config Stored configuration
     * @param array|null $state Helper state
     * @return string notConfigured|disabled|suspended|tampered|running|starting|stopping|failed|stopped
     */
    public static function uiState($config, $state)
    {
        if ($config === null) {
            return 'notConfigured';
        }
        if (empty($config['enabled'])) {
            return 'disabled';
        }
        if ($state && !empty($state['suspended'])) {
            return 'suspended';
        }
        if ($state && !empty($state['tampered'])) {
            // Runway stopped it: its unix socket path was replaced (docs/DESIGN.md section 7).
            return 'tampered';
        }
        $map = [
            'active' => 'running',
            'activating' => 'starting',
            'reloading' => 'starting',
            'deactivating' => 'stopping',
            'failed' => 'failed',
        ];
        $active = $state && isset($state['active_state']) ? (string)$state['active_state'] : '';
        return isset($map[$active]) ? $map[$active] : 'stopped';
    }

    /**
     * URL of the application on its domain: the site for "web", the mount path for "path",
     * null for workers.
     *
     * @param pm_Domain $domain
     * @param array|null $config Stored configuration
     * @return string|null
     */
    public static function appUrl(pm_Domain $domain, $config)
    {
        if (!is_array($config)) {
            return null;
        }
        $mode = isset($config['mode']) ? (string)$config['mode'] : self::MODE_WEB;
        if ($mode === self::MODE_WORKER || (isset($config['listen']) && $config['listen'] === self::LISTEN_NONE)) {
            return null;
        }
        $base = rtrim(self::siteUrl($domain), '/');
        if ($mode === self::MODE_PATH && !empty($config['mountPath'])) {
            return $base . $config['mountPath'] . '/';
        }
        return $base . '/';
    }

    /**
     * Root URL of the domain's website: https:// when its hosting has SSL/TLS support enabled
     * (pm_Domain::hasSsl(), available in the Plesk versions Runway supports; guarded anyway),
     * else http://.
     *
     * @param pm_Domain $domain
     * @return string
     */
    public static function siteUrl(pm_Domain $domain)
    {
        $scheme = 'http';
        try {
            if (method_exists($domain, 'hasSsl') && $domain->hasSsl()) {
                $scheme = 'https';
            }
        } catch (Exception $e) {
            Modules_Runway_Log::debug('SSL status of ' . $domain->getName() . ' unknown: ' . $e->getMessage());
        }
        return $scheme . '://' . $domain->getName() . '/';
    }

    /**
     * Number of enabled applications of other domains that belong to the same system user
     * (= the same subscription). Used for the maxAppsPerSubscription limit.
     *
     * @param pm_Domain $domain
     * @return int
     */
    public static function countOtherEnabledApps(pm_Domain $domain)
    {
        $sysuser = (string)$domain->getSysUserLogin();
        $count = 0;
        foreach (pm_Domain::getAllDomains() as $other) {
            try {
                if ((int)$other->getId() === (int)$domain->getId() || !$other->hasHosting()
                    || (string)$other->getSysUserLogin() !== $sysuser) {
                    continue;
                }
                $config = self::storedConfig($other);
                if ($config !== null && !empty($config['enabled'])) {
                    $count++;
                }
            } catch (Exception $e) {
                continue;
            }
        }
        return $count;
    }

    /**
     * How many enabled applications the subscription of a domain may have: the smaller of the
     * server setting maxAppsPerSubscription and the plan's limit (app_count, with plan policies on).
     *
     * @param pm_Domain $domain
     * @return int|null null: no limit; 0: the plan allows none
     */
    public static function maxApps(pm_Domain $domain)
    {
        $max = Modules_Runway_Settings::get('maxAppsPerSubscription');
        $planMax = Modules_Runway_Policies::limit($domain, 'app_count');
        if ($planMax === 0) {
            return 0;
        }
        if ($planMax > 0) {
            $max = $max > 0 ? min($max, $planMax) : $planMax;
        }
        return $max > 0 ? (int)$max : null;
    }

    /**
     * "appLimit" of api/app: the limit of maxApps() and how much of it the other domains of the
     * subscription use, as the check of update() counts them. Without a limit nothing is counted
     * (used: null): counting reads every domain of the server.
     *
     * @return array ['max' => int|null, 'used' => int|null]
     */
    public function appLimit()
    {
        $max = self::maxApps($this->domain);
        return ['max' => $max, 'used' => $max === null ? null : self::countOtherEnabledApps($this->domain)];
    }

    /**
     * @param pm_Domain $domain
     * @return string Unix socket path used in socket mode (must match the helper)
     */
    public static function socketPath(pm_Domain $domain)
    {
        return '/run/runway/' . (int)$domain->getId() . '/app.sock';
    }

    /**
     * @param pm_Domain $domain
     * @return string The web server's path of a switchable unix application: the root-owned symlink
     *                to the live slot's socket (docs/DESIGN.md section 12.6, must match the helper)
     */
    public static function linkPath(pm_Domain $domain)
    {
        return '/run/runway/' . (int)$domain->getId() . '.sock';
    }

    /**
     * Whether the current user may turn zero-downtime deployments on: administrators always,
     * customers when the server setting zeroDowntimeCustomers allows it (docs/DESIGN.md section 12.9).
     *
     * @param bool $isAdmin
     * @return bool
     */
    public static function zeroDowntimeAllowed($isAdmin)
    {
        return $isAdmin || Modules_Runway_Settings::get('zeroDowntimeCustomers');
    }

    /**
     * @return array ['ready' => int, 'drain' => int] Upper limits of readyTimeout and drainSeconds
     */
    public static function zeroDowntimeCaps()
    {
        return [
            'ready' => Modules_Runway_Settings::get('zeroDowntimeMaxReady'),
            'drain' => Modules_Runway_Settings::get('zeroDowntimeMaxDrain'),
        ];
    }

    /**
     * Whether the domain is active in Plesk (not suspended or disabled).
     *
     * @param pm_Domain $domain
     * @return bool
     */
    public static function domainIsActive(pm_Domain $domain)
    {
        try {
            if (method_exists($domain, 'isSuspended') && $domain->isSuspended()) {
                return false;
            }
            if (method_exists($domain, 'isDisabled') && $domain->isDisabled()) {
                return false;
            }
            if (method_exists($domain, 'isActive')) {
                return (bool)$domain->isActive();
            }
        } catch (Exception $e) {
            Modules_Runway_Log::debug('Domain status check failed: ' . $e->getMessage());
        }
        return true;
    }

    /**
     * The stored configuration of a domain without building a model (cheap; for lists).
     *
     * @param pm_Domain $domain
     * @return array|null null when the domain has no application
     */
    public static function storedConfig(pm_Domain $domain)
    {
        try {
            return self::readStored($domain);
        } catch (Exception $e) {
            return null;
        }
    }

    /**
     * @param pm_Domain $domain
     * @return array|null
     */
    private static function readStored(pm_Domain $domain)
    {
        $raw = $domain->getSetting(self::SETTING_KEY, '');
        if (!is_string($raw) || $raw === '') {
            return null;
        }
        $data = json_decode($raw, true);
        return is_array($data) ? $data : null;
    }

    /**
     * @return pm_Domain
     */
    public function getDomain()
    {
        return $this->domain;
    }

    /**
     * @return bool
     */
    public function isConfigured()
    {
        return $this->configured;
    }

    /**
     * @return bool
     */
    public function isEnabled()
    {
        return $this->configured && !empty($this->data['enabled']);
    }

    /**
     * @param string $key
     * @return mixed
     */
    public function get($key)
    {
        return array_key_exists($key, $this->data) ? $this->data[$key] : null;
    }

    /**
     * Configuration fields for the API (camelCase, without env and without the admin limits).
     *
     * @return array
     */
    public function config()
    {
        $config = [];
        foreach (['enabled', 'runtime', 'toolchain', 'appRoot', 'listen', 'mode', 'mountPath', 'staticPaths',
                     'healthPath', 'healthMatch', 'healthWatch', 'healthWatchInterval', 'healthWatchFailures', 'buildCmd',
                     'startCmd', 'autoDeploy', 'port', 'zeroDowntime', 'readyTimeout', 'drainSeconds',
                     'proxyTimeout', 'proxyBuffering', 'switchable'] as $key) {
            $config[$key] = $this->get($key);
        }
        $config['enabled'] = (bool)$config['enabled'];
        $config['healthMatch'] = is_string($config['healthMatch']) ? $config['healthMatch'] : '';
        $config['autoDeploy'] = (bool)$config['autoDeploy'];
        $config['port'] = (int)$config['port'];
        $config['zeroDowntime'] = (bool)$config['zeroDowntime'];
        $config['readyTimeout'] = (int)$config['readyTimeout'];
        $config['drainSeconds'] = (int)$config['drainSeconds'];
        $config['proxyTimeout'] = (int)$config['proxyTimeout'];
        $config['proxyBuffering'] = $config['proxyBuffering'] !== false;
        $config['healthWatch'] = (bool)$config['healthWatch'];
        $config['healthWatchInterval'] = (int)$config['healthWatchInterval'];
        $config['healthWatchFailures'] = (int)$config['healthWatchFailures'];
        $config['switchable'] = (bool)$config['switchable'];
        $config['staticPaths'] = is_array($config['staticPaths']) ? array_values($config['staticPaths']) : [];
        $config['workers'] = self::workerList($this->get('workers'));
        return $config;
    }

    /**
     * The stored additional processes as a list of {name, command, enabled} (malformed entries
     * of a hand-edited setting are left out; the helper validates them again).
     *
     * @param mixed $value
     * @return array
     */
    private static function workerList($value)
    {
        $workers = [];
        foreach (is_array($value) ? array_values($value) : [] as $item) {
            if (is_array($item) && isset($item['name'], $item['command']) && is_string($item['name']) && is_string($item['command'])) {
                $workers[] = ['name' => $item['name'], 'command' => $item['command'], 'enabled' => !isset($item['enabled']) || $item['enabled'] !== false];
            }
        }
        return $workers;
    }

    /**
     * @return array memoryMb, cpuPercent, tasks
     */
    public function limits($effective = true)
    {
        $limits = [
            'memoryMb' => (int)$this->data['memoryMb'],
            'cpuPercent' => (int)$this->data['cpuPercent'],
            'tasks' => (int)$this->data['tasks'],
        ];
        return $effective ? Modules_Runway_Policies::clamp($this->domain, $limits) : $limits;
    }

    // -----------------------------------------------------------------------
    // Save and apply (docs/DESIGN.md section 6): what a save changes and what that needs
    // -----------------------------------------------------------------------

    /**
     * "saveModel" of api/context: the field table for the client, which computes the effect of a
     * save before sending it. "mode:worker" is the level of a mode change with a worker on either side.
     *
     * @return array
     */
    public static function saveModel()
    {
        $effects = [];
        foreach (self::FIELD_EFFECTS as $field => $rule) {
            $effects[$field] = $rule['level'];
            if ($field === 'mode') {
                $effects['mode:worker'] = self::EFFECT_RESTART;
            }
        }
        return ['version' => 1, 'levels' => self::EFFECT_LEVELS, 'effects' => $effects, 'deferrable' => self::DEFERRABLE];
    }

    /**
     * The values a save can change, as the model holds them now: config() without the helper-owned
     * port and switchable, and the limits as an administrator set them (not clamped by the plan).
     * With $withEnv also the variables ("env"; null when the stored ones cannot be loaded, which
     * changedFields() counts as a change). Taken before and after update() to see what a save changed.
     *
     * @param bool $withEnv
     * @return array
     */
    public function snapshot($withEnv = false)
    {
        $snapshot = $this->config() + $this->limits(false);
        unset($snapshot['port'], $snapshot['switchable']);
        if ($withEnv) {
            try {
                $snapshot['env'] = $this->getEnv();
            } catch (Exception $e) {
                $snapshot['env'] = null;
            }
        }
        return $snapshot;
    }

    /**
     * Fields whose value differs between two snapshots, in the order of FIELD_EFFECTS. A field
     * that one of them does not have is not compared ("env" when the request did not send it);
     * the variables are compared as a set, so their order and the notation of the text do not count.
     *
     * @param array $before snapshot() before update()
     * @param array $after snapshot() after it
     * @return string[]
     */
    public static function changedFields(array $before, array $after)
    {
        $changed = [];
        foreach (array_keys(self::FIELD_EFFECTS) as $field) {
            if (!array_key_exists($field, $before) || !array_key_exists($field, $after)) {
                continue;
            }
            if (self::comparable($field, $before[$field]) !== self::comparable($field, $after[$field])) {
                $changed[] = $field;
            }
        }
        return $changed;
    }

    /**
     * @param string $field
     * @param mixed $value
     * @return string A text that is equal for equal values of the field
     */
    private static function comparable($field, $value)
    {
        if ($field === 'env') {
            if (!is_array($value)) {
                // Unknown variables never equal anything, not even other unknown ones.
                return uniqid('unknown:', true);
            }
            $value = array_map('strval', $value);
            ksort($value, SORT_STRING);
            return (string)json_encode((object)$value);
        }
        if (is_bool($value) || is_int($value) || is_array($value)) {
            return (string)json_encode($value);
        }
        return (string)json_encode($value === null ? '' : (string)$value);
    }

    /**
     * The level one changed field needs: FIELD_EFFECTS, with the rule for "mode" (a restart when
     * the application is or becomes a worker, which has no listener). A name the table does not
     * know needs the highest level.
     *
     * @param string $field
     * @param array $before
     * @param array $after
     * @return string
     */
    public static function fieldEffect($field, array $before = [], array $after = [])
    {
        if (!isset(self::FIELD_EFFECTS[$field])) {
            return self::EFFECT_BUILD;
        }
        if ($field === 'mode' && ((isset($before['mode']) && $before['mode'] === self::MODE_WORKER)
                || (isset($after['mode']) && $after['mode'] === self::MODE_WORKER))) {
            return self::EFFECT_RESTART;
        }
        return self::FIELD_EFFECTS[$field]['level'];
    }

    /**
     * The effect of a save: the highest level among the changed fields (none without any).
     *
     * @param string[] $changed changedFields()
     * @param array $before
     * @param array $after
     * @return string none|live|restart|build
     */
    public static function effectOf(array $changed, array $before = [], array $after = [])
    {
        $level = 0;
        foreach ($changed as $field) {
            $level = max($level, (int)array_search(self::fieldEffect($field, $before, $after), self::EFFECT_LEVELS, true));
        }
        return self::EFFECT_LEVELS[$level];
    }

    /**
     * The changed fields that wait when a save is not applied: those of level restart or build.
     *
     * @param string[] $changed
     * @param array $before
     * @param array $after
     * @return string[]
     */
    public static function waitingFields(array $changed, array $before = [], array $after = [])
    {
        return array_values(array_filter($changed, function ($field) use ($before, $after) {
            return in_array(self::fieldEffect($field, $before, $after), [self::EFFECT_RESTART, self::EFFECT_BUILD], true);
        }));
    }

    /**
     * Whether a change of these fields needs the web server configuration regenerated.
     *
     * @param string[] $changed
     * @return bool
     */
    public static function needsWebConfig(array $changed)
    {
        foreach ($changed as $field) {
            if (!isset(self::FIELD_EFFECTS[$field]) || self::FIELD_EFFECTS[$field]['web']) {
                return true;
            }
        }
        return false;
    }

    // -----------------------------------------------------------------------
    // Pending changes: saved, rendered, and waiting for a restart or a deployment
    // -----------------------------------------------------------------------

    /**
     * The stored marker of a domain, validated.
     *
     * @param pm_Domain $domain
     * @return array|null ['level' => restart|build, 'since' => int (epoch seconds), 'fields' => string[]]
     */
    public static function storedPending(pm_Domain $domain)
    {
        try {
            $raw = $domain->getSetting(self::PENDING_KEY, '');
        } catch (Exception $e) {
            return null;
        }
        $data = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
        if (!is_array($data) || !isset($data['level'], $data['since']) || !is_numeric($data['since'])
            || !in_array($data['level'], [self::EFFECT_RESTART, self::EFFECT_BUILD], true)) {
            return null;
        }
        $fields = [];
        foreach (isset($data['fields']) && is_array($data['fields']) ? $data['fields'] : [] as $field) {
            if (is_string($field) && isset(self::FIELD_EFFECTS[$field]) && !in_array($field, $fields, true)) {
                $fields[] = $field;
            }
        }
        return ['level' => $data['level'], 'since' => (int)$data['since'], 'fields' => $fields];
    }

    /**
     * @param array|null $marker storedPending()
     * @return array|null The marker as the API reports it: since as an ISO time (UTC)
     */
    private static function pendingView($marker)
    {
        return $marker === null ? null
            : ['level' => $marker['level'], 'since' => gmdate('Y-m-d\TH:i:s+00:00', $marker['since']), 'fields' => $marker['fields']];
    }

    /**
     * @return array|null "pending" of the API: {level, since (ISO), fields}, null when nothing waits
     */
    public function pending()
    {
        return self::pendingView(self::storedPending($this->domain));
    }

    /**
     * @return string|null restart|build: the level of the stored marker, null when nothing waits
     */
    public function pendingLevel()
    {
        $marker = self::storedPending($this->domain);
        return $marker !== null ? $marker['level'] : null;
    }

    /**
     * Whether no web process of the application runs or is about to: the helper's status names
     * its unit inactive or failed, without a main process. Everything else counts as running (a
     * unit that systemd is starting or restarting, a status that cannot be read), so that a
     * marker is only ever cleared for a process that certainly starts with the saved values.
     *
     * @return bool
     */
    private function isDown()
    {
        try {
            $status = Modules_Runway_Helper::call('app-status', ['domain_id' => (int)$this->domain->getId()]);
        } catch (Exception $e) {
            return false;
        }
        $service = is_array($status) && isset($status['service']) && is_array($status['service']) ? $status['service'] : [];
        return isset($service['active_state']) && in_array($service['active_state'], ['inactive', 'failed'], true)
            && empty($service['main_pid']);
    }

    /**
     * Records changes that were saved without applying them. Levels and fields add up over several
     * deferred saves; "since" is the time of the latest one, so only a restart (or build) after it
     * resolves the marker.
     *
     * @param string $level restart|build
     * @param string[] $fields The fields that wait (waitingFields())
     */
    public function deferPending($level, array $fields)
    {
        $current = self::storedPending($this->domain);
        $build = $level === self::EFFECT_BUILD || ($current !== null && $current['level'] === self::EFFECT_BUILD);
        $this->domain->setSetting(self::PENDING_KEY, json_encode([
            'level' => $build ? self::EFFECT_BUILD : self::EFFECT_RESTART,
            'since' => time(),
            'fields' => array_values(array_unique(array_merge($current !== null ? $current['fields'] : [], array_values($fields)))),
        ]));
    }

    /**
     * Something restarted or built the application through the panel: a restart resolves a
     * restart-level marker and keeps a build-level one (the build command still waits for a
     * build); a build resolves both.
     *
     * @param string $event restart|build
     */
    public function resolvePending($event)
    {
        $marker = self::storedPending($this->domain);
        if ($marker !== null && ($event === self::EFFECT_BUILD || $marker['level'] === self::EFFECT_RESTART)) {
            $this->clearPending();
        }
    }

    /** Forgets the marker (a build, a fetch, a sample, a recovery import, an isolation rebuild, removal). */
    public function clearPending()
    {
        try {
            if ((string)$this->domain->getSetting(self::PENDING_KEY, '') !== '') {
                $this->domain->setSetting(self::PENDING_KEY, '');
            }
        } catch (Exception $e) {
            Modules_Runway_Log::debug('The pending marker of ' . $this->domain->getName() . ' could not be cleared: ' . $e->getMessage());
        }
    }

    /**
     * After applyChanges(): clears the marker as far as that apply resolved it. A build that
     * started resolves everything; a restart resolves the restart level, but only when the helper
     * runs the application (a stopped, suspended or disabled one keeps its marker: the changes
     * apply at its next start, which resolves it then); a build that could not start, and a
     * render without a restart, resolve nothing.
     *
     * @param array $result applyChanges()
     * @param string $level The level that was applied (live|restart|build)
     */
    public function settlePending(array $result, $level)
    {
        if (!empty($result['build'])) {
            if ($result['buildError'] === null) {
                $this->resolvePending(self::EFFECT_BUILD);
            }
        } elseif ($level !== self::EFFECT_LIVE && !empty($result['active'])) {
            $this->resolvePending(self::EFFECT_RESTART);
        }
    }

    /**
     * The marker after a look at the helper's status, which makes it honest when a restart or a
     * build happened outside the panel (CLI, trigger file, crash restart, reboot): a succeeded
     * build or fetch job that finished after "since" resolves it, and so does, for a restart-level
     * marker, a web process that started after "since". Only the marker that was compared is
     * deleted: when a deferred save wrote a newer one meanwhile, that one stays.
     *
     * @param mixed $status Helper app-status (anything else: the marker is reported as stored)
     * @return array|null "pending" of the API
     */
    public function pendingAfter($status)
    {
        $marker = self::storedPending($this->domain);
        if ($marker === null || !is_array($status) || !self::statusResolves($marker, $status)) {
            return self::pendingView($marker);
        }
        try {
            // A fresh read: the request's own object may hold the settings it loaded earlier.
            $fresh = self::storedPending(pm_Domain::getByDomainId((int)$this->domain->getId()));
        } catch (Exception $e) {
            return self::pendingView($marker);
        }
        if ($fresh !== null && $fresh['since'] !== $marker['since']) {
            return self::pendingView($fresh);
        }
        $this->clearPending();
        return null;
    }

    /**
     * @param array $marker storedPending()
     * @param array $status Helper app-status
     * @return bool
     */
    private static function statusResolves(array $marker, array $status)
    {
        $deploy = isset($status['deploy']) && is_array($status['deploy']) ? $status['deploy'] : [];
        if (isset($deploy['state'], $deploy['title_key']) && $deploy['state'] === 'succeeded'
            && in_array($deploy['title_key'], self::BUILD_JOB_TITLES, true)
            && self::isoEpoch(isset($deploy['finished_at']) ? $deploy['finished_at'] : null) > $marker['since']) {
            return true;
        }
        $started = isset($status['service']['started_iso']) ? $status['service']['started_iso'] : null;
        return $marker['level'] === self::EFFECT_RESTART && self::isoEpoch($started) > $marker['since'];
    }

    /**
     * @param mixed $value ISO 8601 time of the helper ("2026-11-13T07:00:00+00:00")
     * @return int Epoch seconds, 0 when it is not a time
     */
    private static function isoEpoch($value)
    {
        $epoch = is_string($value) && $value !== '' ? strtotime($value) : false;
        return $epoch === false ? 0 : (int)$epoch;
    }

    // -----------------------------------------------------------------------
    // Server policy that rides along with every apply
    // -----------------------------------------------------------------------

    /**
     * @param array $payload payload()
     * @return string Hash of what the payload takes from the server settings and the plan
     */
    private static function policyHash(array $payload)
    {
        return hash('sha256', (string)json_encode([
            $payload['limits'], $payload['build_limits'], $payload['build_timeout'],
            $payload['ready_timeout'], $payload['drain_seconds'],
        ]));
    }

    /**
     * Whether the next apply would also change the unit's limits because a server default, a plan
     * cap or a zero-downtime cap changed since the last apply (every apply renders the whole unit).
     * False while nothing was recorded yet (an application applied by an older version).
     *
     * @return bool
     */
    public function policyDrift()
    {
        if (!$this->configured) {
            return false;
        }
        try {
            $applied = (string)$this->domain->getSetting(self::APPLIED_KEY, '');
            return $applied !== '' && $applied !== self::policyHash($this->payload());
        } catch (Exception $e) {
            return false;
        }
    }

    /**
     * Validates API input and merges it into the configuration (does not persist).
     * Fields missing from $values keep their current value; "env" is only changed when
     * present. Booleans accept true/false, 1/0 and "1"/"0"/"true"/"false"/"on"/"off".
     *
     * @param array $values Decoded JSON body (camelCase fields)
     * @param bool $isAdmin Whether resource limits may be changed
     * @return array Validation errors keyed by field: ['field' => ['message', ...]] (empty on success)
     */
    public function update(array $values, $isAdmin)
    {
        $errors = [];
        $data = $this->data;
        $has = function ($key) use ($values) {
            return array_key_exists($key, $values) && $values[$key] !== null;
        };

        if ($has('runtime')) {
            $runtime = is_string($values['runtime']) ? $values['runtime'] : '';
            if (!in_array($runtime, Modules_Runway_Runtime::keys(), true)) {
                $errors['runtime'][] = pm_Locale::lmsg('errorRuntime');
            } else {
                $data['runtime'] = $runtime;
            }
        }
        if (!in_array($data['runtime'], Modules_Runway_Runtime::keys(), true)) {
            $errors['runtime'][] = pm_Locale::lmsg('errorRuntime');
        } elseif ($data['runtime'] !== $this->data['runtime']) {
            // Commands that were not customised follow the runtime (API and CLI clients may
            // change the runtime without sending commands).
            $old = self::defaultCommands($this->data['runtime']);
            $new = self::defaultCommands($data['runtime']);
            foreach (['buildCmd' => 'build', 'startCmd' => 'start'] as $field => $kind) {
                if (!$has($field) && (string)$data[$field] === $old[$kind]) {
                    $data[$field] = $new[$kind];
                }
            }
        }

        foreach (['enabled', 'autoDeploy', 'healthWatch', 'proxyBuffering'] as $key) {
            if ($has($key)) {
                $bool = self::toBool($values[$key]);
                if ($bool === null) {
                    $errors[$key][] = pm_Locale::lmsg('errorInvalidValue');
                } else {
                    $data[$key] = $bool;
                }
            }
        }
        if ($has('proxyTimeout')) {
            $raw = is_scalar($values['proxyTimeout']) && !is_bool($values['proxyTimeout']) ? trim((string)$values['proxyTimeout']) : 'x';
            if ($raw === '') {
                $raw = '0';
            }
            if (!ctype_digit($raw) || ((int)$raw !== 0 && ((int)$raw < self::PROXY_TIMEOUT_MIN || (int)$raw > self::PROXY_TIMEOUT_MAX))) {
                $errors['proxyTimeout'][] = Modules_Runway_Text::lmsg('errorProxyTimeout', ['min' => self::PROXY_TIMEOUT_MIN, 'max' => self::PROXY_TIMEOUT_MAX]);
            } else {
                $data['proxyTimeout'] = (int)$raw;
            }
        }

        // Zero-downtime deployments (docs/DESIGN.md section 12.9): customers may turn them on only
        // when the administrator allows it; anybody may turn them off. The timeouts are capped by
        // the server settings.
        if ($has('zeroDowntime')) {
            $bool = self::toBool($values['zeroDowntime']);
            if ($bool === null) {
                $errors['zeroDowntime'][] = pm_Locale::lmsg('errorInvalidValue');
            } elseif ($bool && empty($this->data['zeroDowntime']) && !self::zeroDowntimeAllowed($isAdmin)) {
                $errors['zeroDowntime'][] = pm_Locale::lmsg('errorZeroDowntimeAdmin');
            } else {
                $data['zeroDowntime'] = $bool;
            }
        }
        $caps = self::zeroDowntimeCaps();
        foreach (['readyTimeout' => [self::READY_TIMEOUT_MIN, $caps['ready'], 'errorReadyTimeout'],
                     'drainSeconds' => [self::DRAIN_SECONDS_MIN, $caps['drain'], 'errorDrainSeconds'],
                     'healthWatchInterval' => [self::HEALTH_WATCH_INTERVAL_MIN, self::HEALTH_WATCH_INTERVAL_MAX, 'errorHealthWatchInterval'],
                     'healthWatchFailures' => [self::HEALTH_WATCH_FAILURES_MIN, self::HEALTH_WATCH_FAILURES_MAX, 'errorHealthWatchFailures']]
                 as $key => $rule) {
            if (!$has($key)) {
                continue;
            }
            $raw = is_scalar($values[$key]) && !is_bool($values[$key]) ? trim((string)$values[$key]) : 'x';
            if (!ctype_digit($raw) || (int)$raw < $rule[0] || (int)$raw > $rule[1]) {
                $errors[$key][] = Modules_Runway_Text::lmsg($rule[2], ['min' => $rule[0], 'max' => $rule[1]]);
                continue;
            }
            $data[$key] = (int)$raw;
        }

        // A toolchain id only makes sense for its runtime: reset it when the runtime changes.
        if ($has('toolchain') || $data['runtime'] !== $this->data['runtime']) {
            $toolchain = $has('toolchain') && is_scalar($values['toolchain']) ? trim((string)$values['toolchain']) : '';
            if (Modules_Runway_Runtime::toolchainKind($data['runtime']) === Modules_Runway_Runtime::TOOLCHAIN_NONE) {
                $toolchain = '';
            } elseif ($toolchain !== '' && !Modules_Runway_Runtime::isValidVersion($data['runtime'], $toolchain)) {
                $errors['toolchain'][] = pm_Locale::lmsg('errorToolchain');
            }
            $data['toolchain'] = $toolchain;
        }

        if ($has('appRoot')) {
            $appRoot = self::cleanAppRoot($values['appRoot']);
            if (!self::isValidAppRoot($appRoot)) {
                $errors['appRoot'][] = pm_Locale::lmsg('errorAppRoot');
            }
            $data['appRoot'] = $appRoot;
        }

        $listenSent = false;
        if ($has('listen')) {
            $listen = is_string($values['listen']) ? $values['listen'] : '';
            if (!in_array($listen, [self::LISTEN_TCP, self::LISTEN_UNIX, self::LISTEN_NONE], true)) {
                $errors['listen'][] = pm_Locale::lmsg('errorListen');
            } else {
                $data['listen'] = $listen;
                $listenSent = true;
            }
        }
        $modeSent = false;
        if ($has('mode')) {
            $mode = is_string($values['mode']) ? $values['mode'] : '';
            if (!in_array($mode, [self::MODE_WEB, self::MODE_PATH, self::MODE_WORKER], true)) {
                $errors['mode'][] = pm_Locale::lmsg('errorMode');
            } else {
                $data['mode'] = $mode;
                $modeSent = true;
            }
        }
        // A worker has no listener, and an app without a listener is a worker. When the two
        // disagree, the one that was changed by this request decides (a form may send both).
        $isWorker = $data['mode'] === self::MODE_WORKER;
        $noListener = $data['listen'] === self::LISTEN_NONE;
        if ($isWorker !== $noListener) {
            $modeChanged = $modeSent && $data['mode'] !== $this->data['mode'];
            $listenChanged = $listenSent && $data['listen'] !== $this->data['listen'];
            if ($modeChanged && $listenChanged) {
                $errors['listen'][] = pm_Locale::lmsg('errorListenMode');
            } elseif ($modeChanged) {
                $data['listen'] = $isWorker ? self::LISTEN_NONE : self::defaultListen($data['runtime']);
            } else {
                $data['mode'] = $noListener ? self::MODE_WORKER : self::MODE_WEB;
            }
        }

        if ($has('mountPath')) {
            $data['mountPath'] = self::normalizeUrlPath($values['mountPath']);
        }
        $mountPath = (string)$data['mountPath'];
        if ($mountPath !== '' || $data['mode'] === self::MODE_PATH) {
            if (!self::isValidUrlPrefix($mountPath)) {
                $errors['mountPath'][] = pm_Locale::lmsg('errorMountPath');
            } elseif (self::isReservedPath($mountPath)) {
                $errors['mountPath'][] = Modules_Runway_Text::lmsg('errorMountPathReserved', ['path' => $mountPath]);
            }
        }

        if ($has('staticPaths')) {
            $raw = $values['staticPaths'];
            if (is_string($raw)) {
                $raw = preg_split('/[\r\n,]+/', $raw);
            }
            $paths = [];
            if (!is_array($raw)) {
                $errors['staticPaths'][] = pm_Locale::lmsg('errorStaticPaths');
            } else {
                foreach ($raw as $path) {
                    $path = self::normalizeUrlPath($path);
                    if ($path === '') {
                        continue;
                    }
                    if (!self::isValidUrlPrefix($path)) {
                        $errors['staticPaths'][] = Modules_Runway_Text::lmsg('errorStaticPath', ['path' => substr($path, 0, 100)]);
                        continue;
                    }
                    $paths[$path] = true;
                }
                if (count($paths) > self::MAX_STATIC_PATHS) {
                    $errors['staticPaths'][] = Modules_Runway_Text::lmsg('errorStaticPathsTooMany', ['max' => self::MAX_STATIC_PATHS]);
                } elseif (strlen(implode('', array_keys($paths))) > self::MAX_STATIC_CHARS) {
                    $errors['staticPaths'][] = Modules_Runway_Text::lmsg('errorStaticPathsTooLong', ['max' => self::MAX_STATIC_CHARS]);
                }
            }
            $data['staticPaths'] = array_keys($paths);
        }

        if ($has('healthPath')) {
            $health = is_scalar($values['healthPath']) && !is_bool($values['healthPath']) ? trim((string)$values['healthPath']) : '';
            if ($health !== '' && $health[0] !== '/') {
                $health = '/' . $health;
            }
            if ($health !== '' && (strlen($health) > self::MAX_HEALTH_PATH || !preg_match(self::RE_HEALTH_PATH, $health))) {
                $errors['healthPath'][] = pm_Locale::lmsg('errorHealthPath');
            }
            $data['healthPath'] = $health;
        }

        // Expected response content of the health check (docs/DESIGN.md section 7, health_match):
        // text, or a JSON object when it starts with "{". The same rules as v_health_match.
        if ($has('healthMatch')) {
            if (!is_string($values['healthMatch'])) {
                $errors['healthMatch'][] = pm_Locale::lmsg('errorInvalidValue');
            } else {
                $expected = trim($values['healthMatch']);
                $length = preg_match('//u', $expected) === 1 ? self::utf8Length($expected) : -1;
                if ($length < 0 || $length > self::MAX_HEALTH_MATCH || preg_match(self::RE_HEALTH_MATCH_CTRL, $expected) !== 0) {
                    $errors['healthMatch'][] = Modules_Runway_Text::lmsg('errorHealthMatch', ['max' => self::MAX_HEALTH_MATCH]);
                } elseif ($expected !== '' && $expected[0] === '{' && !self::isJsonObject($expected)) {
                    $errors['healthMatch'][] = pm_Locale::lmsg('errorHealthMatchJson');
                }
                $data['healthMatch'] = $expected;
            }
        }

        if ($has('buildCmd')) {
            $buildCmd = trim(str_replace("\r\n", "\n", is_scalar($values['buildCmd']) ? (string)$values['buildCmd'] : ''));
            if (strlen($buildCmd) > self::MAX_BUILD_CMD || preg_match('/[\x00-\x09\x0b-\x1f\x7f]/', $buildCmd)) {
                $errors['buildCmd'][] = pm_Locale::lmsg('errorBuildCmd');
            }
            $data['buildCmd'] = $buildCmd;
        }

        if ($has('startCmd')) {
            $startCmd = trim(is_scalar($values['startCmd']) ? (string)$values['startCmd'] : '');
            if (strlen($startCmd) > self::MAX_START_CMD || preg_match('/[\x00-\x1f\x7f]/', $startCmd)) {
                $errors['startCmd'][] = pm_Locale::lmsg('errorStartCmd');
            }
            $data['startCmd'] = $startCmd;
        }
        if (!isset($errors['startCmd']) && trim((string)$data['startCmd']) === '' && $data['enabled']) {
            $errors['startCmd'][] = pm_Locale::lmsg('errorStartCmdEmpty');
        }

        // Additional processes: whoever may set the start command may set them (also for workers).
        // Field errors workers[<i>][name|command|enabled]; workers for the list itself.
        if ($has('workers')) {
            $data['workers'] = self::validateWorkers($values['workers'], $errors);
        }
        // A runtime without builds (prebuilt binary) never runs a build command, also not a hidden
        // one left over from another runtime.
        $runtimeMeta = Modules_Runway_Runtime::get($data['runtime']);
        if ($runtimeMeta && isset($runtimeMeta['supports_build']) && $runtimeMeta['supports_build'] === false) {
            $data['buildCmd'] = '';
            unset($errors['buildCmd']);
        }

        // Health watch (docs/DESIGN.md section 7): it requests the health check path, so it needs one.
        // Workers have none: the form hides the field and the payload keeps the watch off for them.
        if (!empty($data['healthWatch']) && $data['listen'] !== self::LISTEN_NONE && trim((string)$data['healthPath']) === ''
            && !isset($errors['healthPath'])) {
            $errors['healthWatch'][] = pm_Locale::lmsg('errorHealthWatchPath');
        }
        // The expected response content is checked in the answer of the health check path.
        if (is_string($data['healthMatch']) && $data['healthMatch'] !== '' && $data['listen'] !== self::LISTEN_NONE
            && trim((string)$data['healthPath']) === '' && !isset($errors['healthPath']) && !isset($errors['healthMatch'])) {
            $errors['healthMatch'][] = pm_Locale::lmsg('errorHealthMatchPath');
        }

        $env = null;
        if (array_key_exists('env', $values) && $values['env'] !== null) {
            if (!is_string($values['env'])) {
                // Never treat a malformed value (array, object, boolean) as "no variables".
                $errors['env'][] = pm_Locale::lmsg('errorInvalidValue');
            } else {
                $envErrors = [];
                $env = self::parseEnv($values['env'], $envErrors);
                if ($envErrors) {
                    $errors['env'] = $envErrors;
                }
            }
        }

        $limitsChanged = false;
        $overrides = $this->limitOverrides;
        if ($isAdmin) {
            foreach (self::LIMIT_MAX as $key => $max) {
                if (!$has($key)) {
                    continue;
                }
                // "default" (A12): the domain follows the server default of this limit again. Only
                // the exact word: " default " or "Default" is the field error of a number.
                if ($values[$key] === self::LIMIT_DEFAULT) {
                    $data[$key] = (int)Modules_Runway_Settings::get($key);
                    $overrides = array_values(array_diff($overrides, [$key]));
                    $limitsChanged = true;
                    continue;
                }
                $raw = is_scalar($values[$key]) && !is_bool($values[$key]) ? trim((string)$values[$key]) : 'x';
                if ($raw === '') {
                    $raw = '0';
                }
                if (!ctype_digit($raw) || (int)$raw > $max) {
                    $errors[$key][] = Modules_Runway_Text::lmsg('errorLimit', ['name' => pm_Locale::lmsg('field' . ucfirst($key))]);
                    continue;
                }
                $data[$key] = (int)$raw;
                if (!in_array($key, $overrides, true)) {
                    $overrides[] = $key;
                }
                $limitsChanged = true;
            }
        }

        // The stored JSON must fit into Plesk's domain setting (see MAX_CONFIG_CHARS). Reported on the
        // longest variable field that this request sent, so the form can show it next to that field.
        if (!$errors) {
            $length = self::encodedLength($data);
            if ($length > self::MAX_CONFIG_CHARS) {
                $field = 'buildCmd';
                $longest = -1;
                foreach (['buildCmd', 'startCmd', 'staticPaths', 'healthPath', 'healthMatch', 'appRoot', 'mountPath', 'workers'] as $candidate) {
                    $size = strlen(json_encode(isset($data[$candidate]) ? $data[$candidate] : ''));
                    if ($has($candidate) && $size > $longest) {
                        $field = $candidate;
                        $longest = $size;
                    }
                }
                $errors[$field][] = Modules_Runway_Text::lmsg('errorConfigTooLarge', ['length' => $length, 'max' => self::MAX_CONFIG_CHARS]);
            }
        }

        // Applications per subscription: checked when an application gets enabled, so lowering
        // the limit never blocks saving applications that already run.
        $refusal = null;
        if (!$errors && !empty($data['enabled']) && !$this->isEnabled()) {
            $max = self::maxApps($this->domain);
            if ($max !== null && ($max === 0 || self::countOtherEnabledApps($this->domain) >= $max)) {
                $errors['enabled'][] = Modules_Runway_Text::lmsg('errorMaxApps', ['max' => $max]);
                $refusal = ['code' => 'max_apps', 'params' => ['max' => $max]];
            }
        }

        if (!$isAdmin && (!$this->configured || $data['runtime'] !== $this->data['runtime']
                || (!empty($data['enabled']) && !$this->isEnabled()))
            && !Modules_Runway_Policies::allows($this->domain, $data['runtime'])) {
            $errors['runtime'][] = pm_Locale::lmsg('errorPlanRuntime');
            $refusal = ['code' => 'plan_runtime', 'params' => ['runtime' => (string)$data['runtime']]];
        }
        $this->refusal = $errors ? $refusal : null;

        if (!$errors) {
            $this->data = $data;
            $this->limitsChanged = $this->limitsChanged || $limitsChanged;
            $this->limitOverrides = $overrides;
            if ($env !== null) {
                $this->env = $env;
            }
        }
        return $errors;
    }

    /**
     * Why the last update() refused, when it is a refusal a client reacts to: the plan does not
     * allow the runtime (plan_runtime) or the subscription has its maximum number of enabled
     * applications (max_apps, params max). The field errors of update() carry the sentence.
     *
     * @return array|null ['code' => string, 'params' => array]
     */
    public function refusal()
    {
        return $this->refusal;
    }

    /**
     * Validates the additional processes of api/app/save: a list of at most MAX_WORKERS
     * {name, command, enabled?}. Names are unique, a lowercase letter followed by lowercase letters,
     * digits and hyphens (at most 30 characters); commands follow the rules of the start command
     * (one line, no control characters, at most MAX_START_CMD characters, not empty).
     *
     * @param mixed $raw
     * @param array $errors Field errors (workers, workers[<i>][<field>])
     * @return array The processes as stored
     */
    public static function validateWorkers($raw, array &$errors)
    {
        if (!is_array($raw) || ($raw !== [] && array_keys($raw) !== range(0, count($raw) - 1))) {
            $errors['workers'][] = pm_Locale::lmsg('errorInvalidValue');
            return [];
        }
        if (count($raw) > self::MAX_WORKERS) {
            $errors['workers'][] = Modules_Runway_Text::lmsg('errorWorkersCount', ['max' => self::MAX_WORKERS]);
            return [];
        }
        $workers = [];
        $names = [];
        foreach ($raw as $index => $item) {
            $field = 'workers[' . $index . ']';
            if (!is_array($item)) {
                $errors[$field . '[name]'][] = pm_Locale::lmsg('errorInvalidValue');
                continue;
            }
            $name = isset($item['name']) && is_string($item['name']) ? trim($item['name']) : '';
            if (!preg_match(self::RE_WORKER_NAME, $name)) {
                $errors[$field . '[name]'][] = Modules_Runway_Text::lmsg('errorWorkerName', ['max' => 30]);
            } elseif ($name === self::WEB_PROCESS) {
                $errors[$field . '[name]'][] = Modules_Runway_Text::lmsg('errorWorkerNameReserved', ['name' => self::WEB_PROCESS]);
            } elseif (isset($names[$name])) {
                $errors[$field . '[name]'][] = pm_Locale::lmsg('errorWorkerNameDuplicate');
            }
            $names[$name] = true;
            $command = isset($item['command']) && is_scalar($item['command']) && !is_bool($item['command'])
                ? trim((string)$item['command']) : '';
            if ($command === '' || strlen($command) > self::MAX_START_CMD || preg_match('/[\x00-\x1f\x7f]/', $command)) {
                $errors[$field . '[command]'][] = Modules_Runway_Text::lmsg('errorWorkerCmd', ['max' => self::MAX_START_CMD]);
            }
            $enabled = array_key_exists('enabled', $item) && $item['enabled'] !== null ? self::toBool($item['enabled']) : true;
            if ($enabled === null) {
                $errors[$field . '[enabled]'][] = pm_Locale::lmsg('errorInvalidValue');
            }
            $workers[] = ['name' => $name, 'command' => $command, 'enabled' => $enabled !== false];
        }
        return $workers;
    }

    /**
     * Length in characters of the configuration as stored by save() (dom_param.val counts characters).
     *
     * @param array $data
     * @return int
     */
    private static function encodedLength(array $data)
    {
        $json = (string)json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        return function_exists('mb_strlen') ? mb_strlen($json, 'UTF-8') : strlen($json);
    }

    /**
     * Length in characters (code points) of a valid UTF-8 string, as Python's len() counts them.
     *
     * @param string $text
     * @return int
     */
    private static function utf8Length($text)
    {
        return function_exists('mb_strlen') ? mb_strlen($text, 'UTF-8') : (int)preg_match_all('/./su', $text);
    }

    /**
     * Whether a text is one JSON object (the JSON mode of the expected response content; the helper
     * parses it with json.loads and refuses NaN and Infinity, which json_decode refuses too).
     *
     * @param string $text
     * @return bool
     */
    private static function isJsonObject($text)
    {
        $value = json_decode($text);
        return json_last_error() === JSON_ERROR_NONE && $value instanceof stdClass;
    }

    /**
     * @param mixed $value
     * @return bool|null null when the value is not a boolean
     */
    private static function toBool($value)
    {
        if (is_bool($value)) {
            return $value;
        }
        if (is_int($value) && ($value === 0 || $value === 1)) {
            return $value === 1;
        }
        if (is_string($value)) {
            $value = strtolower(trim($value));
            if (in_array($value, ['1', 'true', 'on', 'yes'], true)) {
                return true;
            }
            if (in_array($value, ['0', 'false', 'off', 'no', ''], true)) {
                return false;
            }
        }
        return null;
    }

    /**
     * Parses KEY=VALUE lines (dotenv style). Lines starting with # are comments.
     * One level of matching surrounding quotes is removed from values.
     *
     * @param string $text
     * @param string[] $errors
     * @return array
     */
    public static function parseEnv($text, array &$errors)
    {
        $env = [];
        $lines = preg_split('/\r\n|\r|\n/', (string)$text);
        foreach ($lines as $index => $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || $trimmed[0] === '#') {
                continue;
            }
            if (strpos($trimmed, 'export ') === 0) {
                $trimmed = ltrim(substr($trimmed, 7));
            }
            $pos = strpos($trimmed, '=');
            if ($pos === false) {
                $errors[] = Modules_Runway_Text::lmsg('errorEnvLine', ['line' => $index + 1]);
                continue;
            }
            $key = trim(substr($trimmed, 0, $pos));
            $value = trim(substr($trimmed, $pos + 1));
            if (strlen($value) >= 2 && $value[0] === '"' && substr($value, -1) === '"') {
                $value = preg_replace_callback('/\\\\(["\\\\])/', function ($match) {
                    return $match[1];
                }, substr($value, 1, -1));
            } elseif (strlen($value) >= 2 && $value[0] === "'" && substr($value, -1) === "'") {
                $value = substr($value, 1, -1);
            }
            if (!preg_match(self::RE_ENV_KEY, $key)) {
                $errors[] = Modules_Runway_Text::lmsg('errorEnvKey', ['key' => $key, 'line' => $index + 1]);
                continue;
            }
            if (in_array($key, self::$reservedEnv, true)) {
                $errors[] = Modules_Runway_Text::lmsg('errorEnvReserved', ['key' => $key]);
                continue;
            }
            if (in_array($key, self::$loaderEnv, true)) {
                $errors[] = Modules_Runway_Text::lmsg('errorEnvLoader', ['key' => $key]);
                continue;
            }
            if (strlen($value) > 8192 || preg_match('/[\x00-\x08\x0a-\x1f\x7f]/', $value)) {
                $errors[] = Modules_Runway_Text::lmsg('errorEnvValue', ['key' => $key]);
                continue;
            }
            $env[$key] = $value;
        }
        if (count($env) > 200) {
            $errors[] = pm_Locale::lmsg('errorEnvTooMany');
        }
        return $env;
    }

    /**
     * @param array $env
     * @return string
     */
    public static function formatEnv(array $env)
    {
        $lines = [];
        foreach ($env as $key => $value) {
            $value = (string)$value;
            $needsQuotes = $value !== trim($value)
                || ($value !== '' && ($value[0] === '"' || $value[0] === "'"))
                || strpos($value, '"') !== false
                || strpos($value, '\\') !== false;
            if ($needsQuotes) {
                $escaped = str_replace(['\\', '"'], ['\\\\', '\\"'], $value);
                $lines[] = $key . '="' . $escaped . '"';
            } else {
                $lines[] = $key . '=' . $value;
            }
        }
        return implode("\n", $lines);
    }

    /**
     * Payload for the root helper (snake_case, docs/DESIGN.md section 7).
     *
     * @param bool $restart
     * @return array
     */
    public function payload($restart = true)
    {
        list($portMin, $portMax) = Modules_Runway_Settings::portRange();
        $limits = $this->limits();
        $payload = [
            'domain_id' => (int)$this->domain->getId(),
            'domain' => (string)$this->domain->getName(),
            'sysuser' => (string)$this->domain->getSysUserLogin(),
            'app_root' => (string)$this->data['appRoot'],
            'runtime' => (string)$this->data['runtime'],
            'toolchain' => (string)$this->data['toolchain'],
            'build_cmd' => (string)$this->data['buildCmd'],
            'start_cmd' => (string)$this->data['startCmd'],
            'port' => (int)$this->data['port'],
            'port_range' => [$portMin, $portMax],
            'enabled' => (bool)$this->data['enabled'],
            'suspended' => !self::domainIsActive($this->domain),
            'auto_deploy' => (bool)$this->data['autoDeploy'],
            'listen' => (string)$this->data['listen'],
            'mode' => (string)$this->data['mode'],
            // Only meaningful in path mode / for applications that listen.
            'mount_path' => $this->data['mode'] === self::MODE_PATH ? (string)$this->data['mountPath'] : '',
            'static_paths' => is_array($this->data['staticPaths']) ? array_values($this->data['staticPaths']) : [],
            // The domain's document root: the deploy job makes the files in it readable for the web
            // server when it lies inside the application root (never for workers).
            'document_root' => $this->documentRootPayload(),
            'health_path' => $this->data['listen'] !== self::LISTEN_NONE ? (string)$this->data['healthPath'] : '',
            // Expected response content of the health check: only with a health check path (never for workers).
            'health_match' => $this->data['listen'] !== self::LISTEN_NONE && (string)$this->data['healthPath'] !== ''
                && is_string($this->data['healthMatch']) ? $this->data['healthMatch'] : '',
            // Zero-downtime deployments (docs/DESIGN.md section 12): never for workers; the
            // timeouts within the current caps of the server settings.
            'zero_downtime' => $this->data['listen'] !== self::LISTEN_NONE && !empty($this->data['zeroDowntime']),
            'ready_timeout' => self::clampSetting($this->data, 'readyTimeout', self::READY_TIMEOUT_MIN, self::zeroDowntimeCaps()['ready'], self::READY_TIMEOUT_DEFAULT),
            'drain_seconds' => self::clampSetting($this->data, 'drainSeconds', self::DRAIN_SECONDS_MIN, self::zeroDowntimeCaps()['drain'], self::DRAIN_SECONDS_DEFAULT),
            // Health watch: only with a health check path (never for workers).
            'health_watch' => $this->data['listen'] !== self::LISTEN_NONE && (string)$this->data['healthPath'] !== ''
                && !empty($this->data['healthWatch']),
            'health_interval' => self::clampSetting($this->data, 'healthWatchInterval', self::HEALTH_WATCH_INTERVAL_MIN,
                self::HEALTH_WATCH_INTERVAL_MAX, self::HEALTH_WATCH_INTERVAL_DEFAULT),
            'health_failures' => self::clampSetting($this->data, 'healthWatchFailures', self::HEALTH_WATCH_FAILURES_MIN,
                self::HEALTH_WATCH_FAILURES_MAX, self::HEALTH_WATCH_FAILURES_DEFAULT),
            // Additional processes (also for workers): rendered and run by the helper next to the
            // application's service.
            'workers' => self::workerList($this->data['workers'] ?? []),
            'build_timeout' => Modules_Runway_Settings::get('buildTimeout'),
            'limits' => [
                'memory_mb' => $limits['memoryMb'],
                'cpu_percent' => $limits['cpuPercent'],
                'tasks' => $limits['tasks'],
            ],
            'build_limits' => [
                'memory_mb' => Modules_Runway_Settings::get('buildMemoryMb'),
                'cpu_percent' => Modules_Runway_Settings::get('buildCpuPercent'),
                'tasks' => Modules_Runway_Settings::get('buildTasks'),
            ],
            'restart' => (bool)$restart,
        ];
        // When the variables were neither loaded nor edited, the helper keeps the stored ones.
        if ($this->env !== null) {
            $payload['env'] = (object)$this->env;
        }
        return $payload;
    }

    /**
     * The document root the helper keeps in the application's state ("document_root" of app-apply
     * and app-docroot, docs/DESIGN.md section 6): relativeDocumentRoot() when it is valid
     * (isValidDocumentRoot(), the helper's rules), "" when it is unknown or invalid and for workers,
     * which serve nothing.
     *
     * @return string
     */
    public function documentRootPayload()
    {
        if ($this->data['listen'] === self::LISTEN_NONE || $this->data['mode'] === self::MODE_WORKER) {
            return '';
        }
        $root = self::relativeDocumentRoot($this->domain);
        return $root !== null && self::isValidDocumentRoot($root) ? $root : '';
    }

    /**
     * @param array $data Configuration
     * @param string $key
     * @param int $min
     * @param int $max
     * @param int $default Used when the stored value is missing
     * @return int The stored value within [$min, $max]
     */
    private static function clampSetting(array $data, $key, $min, $max, $default)
    {
        $value = isset($data[$key]) && is_numeric($data[$key]) ? (int)$data[$key] : $default;
        return max($min, min($max, $value));
    }

    /**
     * @return array Environment variables (loaded from the root helper on first use)
     * @throws Modules_Runway_Exception
     */
    public function getEnv()
    {
        if ($this->env === null) {
            $env = [];
            if ($this->configured) {
                // Assign only after success: a failed load must leave env null, otherwise a
                // later save would send an empty set and wipe the stored variables.
                $result = Modules_Runway_Helper::call('app-config', ['domain_id' => (int)$this->domain->getId()]);
                if (isset($result['config']['env']) && is_array($result['config']['env'])) {
                    $env = $result['config']['env'];
                }
            }
            $this->env = $env;
        }
        return $this->env;
    }

    /**
     * Sends the configuration to the helper, persists it and refreshes the web server config.
     *
     * @param bool $restart Restart the service even if it is already running
     * @param bool $start Start the service at all (false when a deploy job builds and starts it)
     * @param bool $resume An explicit save by the user: clears a "stopped" application (Stop) so it
     *                     runs again. Reconcile and other automatic re-applies keep it stopped.
     * @param bool $web Regenerate the web server configuration of the domain. false (a save whose
     *                  changed fields do not touch it, applyChanges()) still regenerates it when
     *                  the application was not configured before or the helper answers another
     *                  port or another "switchable" than the stored ones.
     * @return array Helper response
     * @throws Modules_Runway_Exception
     */
    public function apply($restart = true, $start = true, $resume = false, $web = true)
    {
        $payload = $this->payload($restart);
        $payload['start'] = (bool)$start;
        $payload['resume'] = (bool)$resume;
        $rendered = [$this->configured, (int)$this->data['port'], !empty($this->data['switchable'])];
        $result = Modules_Runway_Helper::call('app-apply', $payload);
        $this->data['port'] = isset($result['port']) ? (int)$result['port'] : 0;
        // The web server snippet follows the helper: the zero-downtime pointer while a slot runs.
        $this->data['switchable'] = !empty($result['switchable']);
        $this->configured = true;
        $this->domain->setSetting('runwayPolicyApplied', Modules_Runway_Policies::enabled() ? '1' : '0');
        // The policy block this apply rendered into the units (policyDrift()).
        $this->domain->setSetting(self::APPLIED_KEY, self::policyHash($payload));
        $this->save();
        if ($web || $rendered !== [true, (int)$this->data['port'], (bool)$this->data['switchable']]) {
            Modules_Runway_WebConfig::reconfigure($this->domain);
        }
        return $result;
    }

    /**
     * Applies the configuration saved in the panel. When the application is enabled and
     * has a build command, it is built first; the deploy job (re)starts it only after a
     * successful build, so a running app keeps serving the previous version meanwhile.
     *
     * @return array ['build' => bool (a build was requested), 'buildError' => string|null,
     *               'job' => string|null (the deploy job of a build or of a zero-downtime switch)]
     * @throws Modules_Runway_Exception When the configuration could not be applied
     */
    public function applyAndDeploy()
    {
        return $this->applyChanges(self::EFFECT_BUILD, true);
    }

    /**
     * applyAndDeploy() for a save that knows what it changed (api/app/save with apply: "auto" or
     * "defer", docs/DESIGN.md section 6). The configuration is always stored and rendered; the
     * level says what happens to the process:
     *  - live: nothing (app-apply with restart and start false);
     *  - restart: it restarts (a zero-downtime application switches where it can);
     *  - build: an enabled application with a build command on an active domain is rendered
     *    without starting and built by a deploy job that restarts it after a successful build;
     *    any other one takes the restart path.
     * $resume as in apply(): true only for an explicit start (enabling), which clears "stopped";
     * without it a stopped application stays stopped (a build then builds and does not start it).
     * The web server configuration is regenerated only when a changed field needs it
     * (needsWebConfig()) or apply() finds another port or pointer; $changed null regenerates it.
     *
     * @param string $level live|restart|build
     * @param bool $resume
     * @param string[]|null $changed changedFields(), null when unknown
     * @return array ['build' => bool (a build was requested), 'buildError' => string|null,
     *               'job' => string|null (the deploy job of a build or of a zero-downtime switch),
     *               'active' => bool (the helper runs the application: enabled, the domain active,
     *               not stopped by the user or for safety)]
     * @throws Modules_Runway_Exception When the configuration could not be applied
     */
    public function applyChanges($level, $resume, $changed = null)
    {
        $web = $changed === null || self::needsWebConfig($changed);
        $live = $level === self::EFFECT_LIVE;
        $build = $level === self::EFFECT_BUILD
            && !empty($this->data['enabled'])
            && trim((string)$this->data['buildCmd']) !== ''
            && self::domainIsActive($this->domain);
        $result = $live ? $this->apply(false, false, false, $web) : $this->apply(!$build, !$build, (bool)$resume, $web);
        // Without a build, the restart of a zero-downtime application is a switch job of app-apply.
        $job = isset($result['job']) && is_string($result['job']) && $result['job'] !== '' ? $result['job'] : null;
        $buildError = null;
        if ($build) {
            try {
                $deploy = Modules_Runway_Helper::call('app-deploy', ['domain_id' => (int)$this->domain->getId(), 'build' => true]);
                $job = isset($deploy['job']) ? (string)$deploy['job'] : null;
            } catch (Modules_Runway_Exception $e) {
                // The configuration is saved at this point; only the build could not start.
                $buildError = $e->getMessage();
            }
        }
        $state = isset($result['state']) && is_array($result['state']) ? $result['state'] : [];
        $active = !empty($this->data['enabled']) && empty($state['stopped']) && empty($state['tampered'])
            && empty($state['suspended']) && self::domainIsActive($this->domain);
        return ['build' => $build, 'buildError' => $buildError, 'job' => $job, 'active' => $active];
    }

    /**
     * Stops and deletes the service and forgets the configuration. The web server config is
     * regenerated first, so the port is only released once no vhost points to it anymore.
     * Admin-set resource limits are kept.
     *
     * @throws Modules_Runway_Exception
     */
    public function remove()
    {
        $this->domain->setSetting(self::SETTING_KEY, '');
        $this->domain->setSetting('runwayRecoveryBackup', '0');
        // Nothing waits and nothing is rendered any more.
        $this->domain->setSetting(self::PENDING_KEY, '');
        $this->domain->setSetting(self::APPLIED_KEY, '');
        Modules_Runway_WebConfig::reconfigure($this->domain);
        Modules_Runway_Helper::call('app-remove', ['domain_id' => (int)$this->domain->getId()]);
        $this->configured = false;
        $this->data = self::defaults($this->domain, self::RUNTIME_GO);
        $this->env = null;
    }

    /**
     * Persists the configuration in the domain settings (limits only when an admin set them).
     */
    public function save()
    {
        $stored = $this->data;
        if (empty($stored['proxyTimeout'])) {
            unset($stored['proxyTimeout']);
        }
        if (!isset($stored['proxyBuffering']) || $stored['proxyBuffering'] !== false) {
            unset($stored['proxyBuffering']);
        }
        if (empty($stored['workers'])) {
            unset($stored['workers']);
        }
        $this->domain->setSetting(self::SETTING_KEY, json_encode($stored, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
        $this->storeLimits();
    }

    /**
     * Stores the limits an administrator changed in this request: only the ones the domain sets
     * itself (A12; the others follow the server defaults), nothing when none is left. Also called
     * alone by a save that changes no value (a "default" equal to the domain's own value).
     *
     * @return bool Whether anything was written
     */
    public function storeLimits()
    {
        if (!$this->limitsChanged) {
            return false;
        }
        $own = array_intersect_key($this->limits(false), array_flip($this->limitOverrides));
        $this->domain->setSetting(self::LIMITS_KEY, $own ? json_encode($own) : '');
        $this->limitsChanged = false;
        return true;
    }

    /** Recovery always allocates destination ports and rebuilds helper-owned service state. */
    public function prepareRecovery()
    {
        Modules_Runway_Helper::call('app-remove', ['domain_id' => (int)$this->domain->getId()]);
        $this->data['port'] = 0;
        $this->data['switchable'] = false;
    }

    /**
     * Loads everything the domain page needs with one helper call (installed toolchains,
     * stored variables, service status, project inspection, default commands) and primes
     * the environment variable cache.
     *
     * @param array[] $documentRoots documentRoots(): the inspection names the one the
     *                               application root lies in with symbolic links resolved
     * @param string|null $appRoot Another folder to inspect instead of the stored application root
     *                             (api/app?app_root=, validated by the caller: cleanAppRoot() and
     *                             isValidAppRoot()). The helper then refuses a folder that is, or
     *                             lies below, a symbolic link (code app_root_link) before it
     *                             reads anything.
     * @return array
     * @throws Modules_Runway_Exception
     */
    public function loadPage(array $documentRoots = [], $appRoot = null)
    {
        $payload = [
            'domain_id' => (int)$this->domain->getId(),
            'sysuser' => (string)$this->domain->getSysUserLogin(),
            'app_root' => $appRoot !== null ? (string)$appRoot : (string)$this->data['appRoot'],
            'runtime' => (string)$this->data['runtime'],
            'document_roots' => array_column($documentRoots, 'path'),
        ];
        if ($appRoot !== null) {
            $payload['no_links'] = true;
        }
        $result = Modules_Runway_Helper::call('app-page', $payload);
        if ($this->env === null) {
            $this->env = isset($result['config']['env']) && is_array($result['config']['env'])
                ? $result['config']['env']
                : [];
        }
        return $result;
    }

    /**
     * @return array Service status from the helper, plus "pending": the changes that wait for a
     *               restart or a deployment after comparing the marker with this status (pendingAfter())
     */
    public function status()
    {
        $status = Modules_Runway_Helper::call('app-status', ['domain_id' => (int)$this->domain->getId()]);
        $status['pending'] = $this->pendingAfter($status);
        return $status;
    }

    /**
     * Starts, stops, restarts or deploys a configured application and returns the localized UI payload.
     *
     * @param string $op start|stop|restart|deploy
     * @param bool $plain In-place restart when zero-downtime is on
     * @return array ['message' => string, 'job'?: string]
     * @throws Modules_Runway_Exception|Modules_Runway_ValidationException
     */
    public function control($op, $plain = false)
    {
        if (!$this->isConfigured()) {
            throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorNotConfigured'), 'not_configured');
        }
        $domainId = (int)$this->domain->getId();
        switch ($op) {
            case 'start':
            case 'stop':
            case 'restart':
                $payload = ['domain_id' => $domainId, 'action' => $op];
                if ($op === 'restart' && $plain) {
                    $payload['plain'] = true;
                }
                // Start does nothing to an application that runs already: only the start of one
                // that did not run puts the saved values into effect. Asked before the action,
                // and only while a restart-level marker waits (one more helper call).
                $wasDown = $op === 'start' && $this->pendingLevel() === self::EFFECT_RESTART && $this->isDown();
                $result = Modules_Runway_Helper::call('app-action', $payload);
                if ($op === 'restart' || $wasDown) {
                    // The process starts with the saved values: changes that waited for a restart
                    // are in effect (a build-level marker waits for a build). Stop keeps the marker,
                    // and so does Start of a running application (the status read resolves it once
                    // the process really starts again, pendingAfter()).
                    $this->resolvePending(self::EFFECT_RESTART);
                }
                if (!empty($result['job'])) {
                    return ['message' => pm_Locale::lmsg('messageSwitchStarted'), 'job' => (string)$result['job']];
                }
                if ($op === 'restart' && $plain) {
                    return ['message' => pm_Locale::lmsg('messageAction_restartPlain')];
                }
                return ['message' => pm_Locale::lmsg('messageAction_' . $op)];
            case 'deploy':
                $result = Modules_Runway_Helper::call('app-deploy', ['domain_id' => $domainId, 'build' => true, 'start' => true]);
                // Cleared when the job starts, not when it succeeds: a failed build is reported by the status.
                $this->resolvePending(self::EFFECT_BUILD);
                return ['message' => pm_Locale::lmsg('messageDeployStarted'), 'job' => $result['job']];
            default:
                throw new Modules_Runway_ValidationException(['op' => [pm_Locale::lmsg('errorInvalidOperation')]]);
        }
    }

    /**
     * Runs a one-off bounded command inside the application's environment and isolation policy.
     *
     * @param mixed $command
     * @param mixed $timeout Seconds (5-300, default 60)
     * @param string $actor Audit actor name
     * @return array
     * @throws Modules_Runway_Exception|Modules_Runway_ValidationException
     */
    public function runTask($command, $timeout = 60, $actor = 'panel')
    {
        if (!$this->isConfigured()) {
            throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorNotConfigured'), 'not_configured');
        }
        $cmd = is_scalar($command) && !is_bool($command) ? trim((string)$command) : '';
        if ($cmd === '' || strlen($cmd) > 1000 || preg_match('/[\x00-\x1f\x7f]/', $cmd)) {
            throw new Modules_Runway_ValidationException(['command' => [pm_Locale::lmsg('errorTaskCmd')]]);
        }
        $seconds = 60;
        if ($timeout !== null && $timeout !== '') {
            $raw = is_scalar($timeout) && !is_bool($timeout) ? trim((string)$timeout) : 'x';
            if (!ctype_digit($raw) || (int)$raw < self::TASK_TIMEOUT_MIN || (int)$raw > self::TASK_TIMEOUT_MAX) {
                throw new Modules_Runway_ValidationException(['timeout' => [pm_Locale::lmsg('errorTaskTimeout')]]);
            }
            $seconds = (int)$raw;
        }
        return Modules_Runway_Helper::call('app-task', [
            'domain_id' => (int)$this->domain->getId(),
            'command' => $cmd,
            'timeout' => $seconds,
            'actor' => (string)$actor !== '' ? (string)$actor : 'panel',
        ]);
    }

    /**
     * Writes the minimal sample application of a runtime into the application root, as the
     * subscription's system user (helper app-sample). The configuration is not changed.
     * The helper refuses a non-empty application root unless $force is set.
     *
     * @param string $runtime
     * @param string $listen tcp|unix|none
     * @param string $toolchain Toolchain the sample should target ('' = the helper picks one)
     * @param bool $force Overwrite files in a non-empty application root
     * @return array ['written' => string[] (relative paths), 'toolchain' => string|null (chosen by
     *               the helper), 'defaults' => array|null ({build_cmd, start_cmd} for the sample)]
     * @throws Modules_Runway_Exception
     */
    public function writeSample($runtime, $listen, $toolchain = '', $force = false)
    {
        $payload = [
            'domain_id' => (int)$this->domain->getId(),
            'sysuser' => (string)$this->domain->getSysUserLogin(),
            'app_root' => (string)$this->data['appRoot'],
            'runtime' => (string)$runtime,
            'listen' => (string)$listen,
            'force' => (bool)$force,
        ];
        if ((string)$toolchain !== '') {
            $payload['toolchain'] = (string)$toolchain;
        }
        $result = Modules_Runway_Helper::call('app-sample', $payload);
        $written = isset($result['written']) && is_array($result['written']) ? $result['written'] : [];
        return [
            'written' => array_values(array_map('strval', array_filter($written, 'is_scalar'))),
            'toolchain' => isset($result['toolchain']) && is_scalar($result['toolchain']) ? (string)$result['toolchain'] : null,
            'defaults' => isset($result['defaults']) && is_array($result['defaults']) ? $result['defaults'] : null,
        ];
    }

    /**
     * Starts a deploy job in fetch mode: the helper downloads the URL as the subscription's
     * system user into the application root, verifies the checksum, makes the file executable
     * or extracts the archive, and restarts the application.
     *
     * @param array $fetch Output of validateFetch(): url, sha256 ('' = no check), extract,
     *                     filename ('' = the helper derives it), build (run the build command after
     *                     the download)
     * @return string Job id (deploy-<domain id>)
     * @throws Modules_Runway_Exception
     */
    public function fetch(array $fetch)
    {
        $result = Modules_Runway_Helper::call('app-deploy', [
            'domain_id' => (int)$this->domain->getId(),
            'fetch' => [
                'url' => (string)$fetch['url'],
                'sha256' => (string)$fetch['sha256'],
                'extract' => (bool)$fetch['extract'],
                'filename' => (string)$fetch['filename'],
                'build' => (bool)$fetch['build'],
            ],
        ]);
        // The job restarts the application with what is stored (and builds when asked to).
        $this->resolvePending(self::EFFECT_BUILD);
        return isset($result['job']) ? (string)$result['job'] : 'deploy-' . (int)$this->domain->getId();
    }

    /**
     * Validates the input of a fetch request (api/app/fetch).
     *
     * @param array $values url, sha256, extract, filename, build (all but url optional)
     * @param array $errors Validation errors keyed by field (output)
     * @return array|null url, sha256, extract, filename, build; null when invalid
     */
    public static function validateFetch(array $values, array &$errors)
    {
        $filename = isset($values['filename']) && is_scalar($values['filename']) && !is_bool($values['filename'])
            ? trim((string)$values['filename']) : '';
        if ($filename !== '' && !preg_match('/^[A-Za-z0-9_+-][A-Za-z0-9._+-]{0,127}$/', $filename)) {
            $errors['filename'][] = pm_Locale::lmsg('errorFetchFilename');
        }
        $build = false;
        if (isset($values['build'])) {
            $build = self::toBool($values['build']);
            if ($build === null) {
                $errors['build'][] = pm_Locale::lmsg('errorInvalidValue');
            }
        }
        $url = isset($values['url']) && is_string($values['url']) ? trim($values['url']) : '';
        $parts = $url !== '' ? parse_url($url) : false;
        if ($url === '' || strlen($url) > 2048 || preg_match('/[\x00-\x20\x7f]/', $url) || !is_array($parts)
            || !isset($parts['scheme'], $parts['host']) || $parts['host'] === '') {
            $errors['url'][] = pm_Locale::lmsg('errorFetchUrl');
        } elseif (strtolower($parts['scheme']) !== 'https'
            && !(strtolower($parts['scheme']) === 'http' && self::insecureFetchAllowed())) {
            // The helper downloads over https only (plain http only with its root-only test flag).
            $errors['url'][] = pm_Locale::lmsg('errorFetchHttps');
        }
        $sha256 = isset($values['sha256']) && is_scalar($values['sha256']) && !is_bool($values['sha256'])
            ? strtolower(trim((string)$values['sha256'])) : '';
        if ($sha256 !== '' && !preg_match('/^[0-9a-f]{64}$/', $sha256)) {
            $errors['sha256'][] = pm_Locale::lmsg('errorFetchSha256');
        }
        $extract = false;
        if (isset($values['extract'])) {
            $extract = self::toBool($values['extract']);
            if ($extract === null) {
                $errors['extract'][] = pm_Locale::lmsg('errorInvalidValue');
            }
        }
        return $errors
            ? null
            : ['url' => $url, 'sha256' => $sha256, 'extract' => (bool)$extract, 'filename' => $filename, 'build' => (bool)$build];
    }

    /**
     * True when the helper accepts plain http:// downloads (root-only test flag
     * /etc/runway/allow-insecure-fetch, never set on production servers).
     *
     * @return bool
     */
    private static function insecureFetchAllowed()
    {
        try {
            $info = Modules_Runway_Helper::call('info');
        } catch (Exception $e) {
            return false;
        }
        return !empty($info['fetch_insecure']);
    }

    /**
     * Inspects the application root as the subscription's system user.
     *
     * @param string|null $appRoot Relative path, defaults to the configured one
     * @param array[] $documentRoots documentRoots(): "document_root" of the result names the one
     *                               the application root lies in with symbolic links resolved
     * @return array
     */
    public function inspect($appRoot = null, array $documentRoots = [])
    {
        return Modules_Runway_Helper::call('app-inspect', [
            'sysuser' => (string)$this->domain->getSysUserLogin(),
            'app_root' => (string)($appRoot !== null ? $appRoot : $this->data['appRoot']),
            'document_roots' => array_column($documentRoots, 'path'),
        ]);
    }
}
