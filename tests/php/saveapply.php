<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.
// Pure fixtures: the save/apply model, pending changes, error codes, the overview rows and the
// log filter (docs/DESIGN.md section 6; docs/UI-REDESIGN.md section 7), through the real library
// classes and the real ApiController. No Plesk server and no helper process: Plesk's classes are
// stand-ins, and the helper is a scripted answer behind pm_ApiCli::callSbin().

class pm_Settings
{
    public static $values = [];
    public static function get($key, $default = null) { return array_key_exists($key, self::$values) ? self::$values[$key] : $default; }
    public static function set($key, $value) { self::$values[$key] = $value; }
}
class pm_Locale
{
    public static function lmsg($key, $params = []) { return $key; }
    public static function getCode() { return 'en-US'; }
}
class pm_Exception extends Exception {}
class pm_Context
{
    public static function getBaseUrl() { return '/modules/runway/'; }
}
class pm_Client
{
    public $admin = true;
    /** @var int[] Domains a customer may reach */
    public $domains = [];
    public function isAdmin() { return $this->admin; }
    public function hasAccessToDomain($id) { return in_array((int)$id, $this->domains, true); }
    /** @var bool Whether the account holds Runway's permission on its domains */
    public $permission = true;
    public function hasPermission($perm, $domain = null) { return $this->permission; }
    public function hasCorePermission($perm, $domain = null) { return true; }
    public function getProperty($name) { return 'tester'; }
    public function getId() { return 1; }
}
class pm_Session
{
    public static $client;
    public static function getClient() { return self::$client; }
}
class pm_Domain
{
    /** @var pm_Domain[] id => domain */
    public static $all = [];
    /** @var callable|null Stands in for "another request wrote meanwhile": answers getByDomainId() */
    public static $fresh = null;
    public $id;
    public $name;
    public $settings = [];
    public $limits = [];
    public $permissions = [];
    public $active = true;
    public function __construct($id, $name)
    {
        $this->id = $id;
        $this->name = $name;
        self::$all[$id] = $this;
    }
    public function getId() { return $this->id; }
    public function getName() { return $this->name; }
    public function getDisplayName() { return $this->name; }
    public function getHomePath() { return '/srv/customer'; }
    public function getDocumentRoot() { return '/srv/customer/httpdocs'; }
    public function getSysUserLogin() { return 'customer'; }
    public function getClient() { return pm_Session::getClient(); }
    public function getSetting($key, $default = '') { return isset($this->settings[$key]) ? $this->settings[$key] : $default; }
    public function setSetting($key, $value) { $this->settings[$key] = $value; }
    /** @var string[] The limits read from Plesk (getLimit), in their order */
    public static $limitReads = [];
    public function getLimit($key)
    {
        self::$limitReads[] = $key;
        return array_key_exists($key, $this->limits) ? $this->limits[$key] : false;
    }
    public function hasPermission($key) { return !empty($this->permissions[$key]); }
    public function hasHosting() { return true; }
    public function isActive() { return $this->active; }
    public static function getAllDomains() { return array_values(self::$all); }
    public static function getDomainsByClient($client) { return array_values(self::$all); }
    public static function getByDomainId($id)
    {
        if (self::$fresh !== null) {
            return call_user_func(self::$fresh, $id);
        }
        if (!isset(self::$all[$id])) {
            throw new pm_Exception('Domain not found');
        }
        return self::$all[$id];
    }
}
class pm_WebServer
{
    /** @var int How often the web server configuration of a domain was regenerated */
    public static $updates = 0;
    public function updateDomainConfiguration($domain) { self::$updates++; }
}
abstract class pm_Hook_Permissions { const PLACE_MAIN = 'main'; const PLACE_ADDITIONAL = 'additional'; }
class Modules_Runway_Log
{
    public static function info($message) {}
    public static function debug($message) {}
    public static function warn($message) {}
    public static function err($message) {}
}

/**
 * The helper: every command the panel starts lands here (pm_ApiCli::callSbin() of the real
 * Modules_Runway_Helper), is recorded and answered from the fields below.
 */
class pm_ApiCli
{
    const RESULT_FULL = 1;
    /** @var array[] [command, payload] of every helper call */
    public static $calls = [];
    /** @var array[] Calls of Plesk's own utilities (pm_ApiCli::call) */
    public static $utilities = [];
    /** @var array command => error answer of the helper: ['error' => text, 'code' => string|null] */
    public static $fail = [];
    /** @var array|null Runtime metadata (null: the helper cannot answer) */
    public static $runtimes = [];
    public static $env = ['TOKEN' => 'one', 'MODE' => 'prod'];
    public static $port = 25001;
    public static $switchable = false;
    public static $job = null;
    /** @var array Flags of the helper's state of the application (stopped, tampered, suspended) */
    public static $flags = [];
    public static $status = [];
    public static $apps = [];
    public static $webhook = false;

    public static function call($command, $args = [], $mode = 0)
    {
        self::$utilities[] = [$command, $args];
        return ['code' => 0, 'stdout' => '', 'stderr' => ''];
    }

    public static function callSbin($script, $args = [], $mode = 0, $env = [], $stdin = null)
    {
        $command = $args[0];
        $payload = json_decode((string)$stdin, true);
        unset($payload['actor']);
        self::$calls[] = [$command, $payload];
        if (isset(self::$fail[$command])) {
            return ['stdout' => json_encode(['ok' => false] + self::$fail[$command]), 'stderr' => ''];
        }
        return ['stdout' => json_encode(['ok' => true] + self::answer($command, $payload)), 'stderr' => ''];
    }

    private static function answer($command, array $payload)
    {
        switch ($command) {
            case 'runtimes':
                return ['runtimes' => self::$runtimes];
            case 'app-apply':
                if (array_key_exists('env', $payload)) {
                    self::$env = (array)$payload['env'];
                }
                return ['port' => self::$port, 'switchable' => self::$switchable, 'job' => self::$job, 'state' => self::$flags];
            case 'app-config':
                return ['config' => ['env' => self::$env]];
            case 'app-page':
                return ['status' => self::$status, 'config' => ['env' => self::$env], 'toolchains' => [], 'defaults' => [],
                    'inspect' => ['exists' => true], 'build_deps' => []];
            case 'app-status':
                return self::$status;
            case 'app-deploy':
                return ['job' => 'deploy-' . $payload['domain_id']];
            case 'app-action':
                return ['action' => $payload['action']] + (self::$job !== null ? ['job' => self::$job] : []);
            case 'app-sample':
                return ['written' => ['main.go'], 'toolchain' => '', 'defaults' => ['build_cmd' => 'go build -o bin/app .', 'start_cmd' => './bin/app']];
            case 'apps-list':
                return ['apps' => self::$apps];
            case 'info':
                return ['os' => 'Test OS 1', 'arch' => 'x86_64', 'systemd' => 255, 'python' => '3.12', 'helper_version' => '1.6.0'];
            case 'app-logs':
                return ['log' => 'log of ' . (isset($payload['process']) ? $payload['process'] : 'every unit')];
            case 'server-notifications':
                if ($payload['action'] === 'save') {
                    self::$webhook = !empty($payload['options']['notifications']);
                }
                return ['options' => ['notifications' => self::$webhook, 'notification_secret' => ''], 'last' => null];
            case 'docroot-check':
                return ['document_root' => $payload['document_root']];
            case 'docroot-access':
                return ['blocked' => []];
            case 'app-docroot':
                return ['configured' => true, 'document_root' => $payload['document_root'], 'public' => null];
            default:
                // operations, isolation, schedules, app-remove, ...: an answer without content.
                return ['options' => []];
        }
    }

    /** @return string[] The helper commands since the last reset(), in order */
    public static function commands()
    {
        return array_column(self::$calls, 0);
    }

    /** @return array|null The payload of the last call of a command */
    public static function last($command)
    {
        foreach (array_reverse(self::$calls) as $call) {
            if ($call[0] === $command) {
                return $call[1];
            }
        }
        return null;
    }
}

/** The request of one API call: path below index.php, query string and JSON body. */
class FakeRequest
{
    public $path;
    public $query;
    public $raw;
    public function __construct($path, array $query, $body)
    {
        $this->path = '/api/' . $path;
        $this->query = $query;
        $this->raw = $body === null ? null : json_encode($body);
    }
    public function isPost() { return $this->raw !== null; }
    public function getRawBody() { return (string)$this->raw; }
    public function getPost() { return []; }
    public function getPathInfo() { return $this->path; }
    public function getQuery($key = null, $default = null) { return array_key_exists($key, $this->query) ? $this->query[$key] : $default; }
    public function getParam($key, $default = null) { return $this->getQuery($key, $default); }
}
class FakeHelperBroker
{
    public $sent = null;
    public function json($data) { $this->sent = $data; }
}
abstract class pm_Controller_Action
{
    public $_helper;
    private $request;
    public function __construct($request)
    {
        $this->request = $request;
        $this->_helper = new FakeHelperBroker();
    }
    public function getRequest() { return $this->request; }
    public function _getParam($key, $default = null) { return $this->request->getParam($key, $default); }
}

$root = dirname(__DIR__, 2) . '/src/plib/';
foreach (['library/Text.php', 'library/Exception.php', 'library/ValidationException.php', 'library/Helper.php', 'library/Runtime.php',
             'library/Settings.php', 'library/Access.php', 'library/Policies.php', 'library/WebConfig.php', 'library/App.php',
             'library/Operations.php', 'library/Isolation.php', 'library/Schedules.php', 'library/Prefs.php',
             'hooks/Permissions.php', 'controllers/ApiController.php'] as $file) {
    require $root . $file;
}

function check($condition, $message)
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}
/** One API call through the real controller: the decoded envelope it sent. */
function api($path, array $query = [], $body = null)
{
    $controller = new ApiController(new FakeRequest($path, $query, $body));
    $action = explode('/', $path)[0];
    $controller->{str_replace('-', '', lcfirst(ucwords($action, '-'))) . 'Action'}();
    // What goes over the wire, for the checks that depend on the JSON notation itself.
    $GLOBALS['lastJson'] = json_encode($controller->_helper->sent);
    return json_decode($GLOBALS['lastJson'], true);
}
function get($path, array $query = []) { return api($path, $query); }
function post($path, array $body) { return api($path, [], $body); }
/** A save of the application under test; the answer's data, or the whole envelope on an error. */
function save(array $body)
{
    $answer = post('app/save', ['site_id' => 42] + $body);
    return $answer['status'] === 'success' ? $answer['data'] : $answer;
}
/** Forgets the recorded helper calls and web server regenerations. */
function reset_calls()
{
    pm_ApiCli::$calls = [];
    pm_ApiCli::$utilities = [];
    pm_WebServer::$updates = 0;
}
/** restart, start and resume of the last app-apply. */
function applied()
{
    $payload = pm_ApiCli::last('app-apply');
    return $payload === null ? null : [$payload['restart'], $payload['start'], $payload['resume']];
}
function marker(pm_Domain $domain)
{
    return Modules_Runway_App::storedPending($domain);
}
function set_marker(pm_Domain $domain, $level, array $fields, $since = null)
{
    $domain->setSetting(Modules_Runway_App::PENDING_KEY, json_encode(['level' => $level, 'since' => $since === null ? time() - 60 : $since, 'fields' => $fields]));
}
function iso($epoch) { return gmdate('Y-m-d\TH:i:s+00:00', $epoch); }

pm_Session::$client = new pm_Client();
$meta = function ($key, $build) {
    return ['key' => $key, 'label' => ucfirst($key), 'toolchain' => 'none', 'version_re' => '', 'hint' => '', 'docs_url' => '',
        'default_listen' => 'tcp', 'supports_build' => $build, 'install_help' => ''];
};

// ---------------------------------------------------------------------------------------------
// 1. The runtime list of the plan permissions follows the helper, through a remembered copy
// ---------------------------------------------------------------------------------------------
check(Modules_Runway_Runtime::knownKeys() === [], 'Before the helper was asked no runtime key is remembered');
check(Modules_Runway_Policies::runtimes(false) === Modules_Runway_Policies::RUNTIMES, 'The built-in runtimes have their permission without the helper');
check(pm_ApiCli::$calls === [], 'Reading the permissions must never start the helper');
// "zig" is invented: nothing in the panel is keyed on today's nine runtimes.
pm_ApiCli::$runtimes = [$meta('go', true), $meta('binary', false), $meta('zig', true), ['key' => 'Not A Key']];
check(Modules_Runway_Runtime::keys() === ['go', 'binary', 'zig'], 'Runtime metadata comes from the helper, malformed entries dropped');
check(Modules_Runway_Runtime::knownKeys() === ['go', 'binary', 'zig'], 'The helper\'s keys are remembered for the Permissions hook');
check(json_decode(pm_Settings::get(Modules_Runway_Runtime::KEYS_SETTING), true) === ['go', 'binary', 'zig'], 'They are stored as a server setting');
reset_calls();
$permissions = (new Modules_Runway_Permissions())->getPermissions();
check(isset($permissions['runtime_zig']) && count($permissions) === 11, 'A runtime the helper adds gets its plan permission');
check(pm_ApiCli::$calls === [], 'The Permissions hook must not start the helper');
check(Modules_Runway_Policies::runtimes() === ['go', 'binary', 'zig', 'rust', 'bun', 'java', 'dotnet', 'python', 'ruby', 'php'],
    'Policies derives its runtime list from Runtime::keys(), the built-in keys behind it');
pm_Settings::set(Modules_Runway_Runtime::KEYS_SETTING, json_encode(['go', 'Bad Key', 7, 'go', 'zig']));
check(Modules_Runway_Runtime::knownKeys() === ['go', 'zig'], 'A stored list is validated when it is read');
pm_Settings::set(Modules_Runway_Runtime::KEYS_SETTING, json_encode(['go', 'binary', 'zig']));

// ---------------------------------------------------------------------------------------------
// 2. The field table: coverage, levels, the mode rule, what may wait
// ---------------------------------------------------------------------------------------------
$domain = new pm_Domain(42, 'app.example.test');
$app = new Modules_Runway_App($domain);
$table = Modules_Runway_App::FIELD_EFFECTS;
$fields = array_merge(array_keys($app->config()), array_keys($app->limits()));
foreach ($fields as $field) {
    if (in_array($field, ['port', 'switchable'], true)) {
        check(!isset($table[$field]), "$field belongs to the helper and is no field of a save");
        continue;
    }
    check(isset($table[$field]), "Every field of config() and limits() needs an effect: $field has none");
}
check(array_values(array_diff(array_keys($table), $fields)) === ['env', 'documentRoot'], 'Besides the configuration only env and documentRoot have an effect');
foreach ($table as $field => $rule) {
    check(array_keys($rule) === ['level', 'web'] && in_array($rule['level'], Modules_Runway_App::EFFECT_LEVELS, true)
        && $rule['level'] !== 'none' && is_bool($rule['web']), "The rule of $field must be a level and a web flag");
}
check(Modules_Runway_App::EFFECT_LEVELS === ['none', 'live', 'restart', 'build'], 'The levels are ordered none, live, restart, build');
$expected = [
    'build' => ['enabled', 'runtime', 'toolchain', 'appRoot', 'buildCmd'],
    'restart' => ['startCmd', 'env', 'workers', 'listen', 'memoryMb', 'cpuPercent', 'tasks'],
    'live' => ['mode', 'mountPath', 'staticPaths', 'proxyTimeout', 'proxyBuffering', 'documentRoot', 'healthPath', 'healthMatch',
        'healthWatch', 'healthWatchInterval', 'healthWatchFailures', 'autoDeploy', 'zeroDowntime', 'readyTimeout', 'drainSeconds'],
];
foreach ($expected as $level => $names) {
    foreach ($names as $field) {
        check(Modules_Runway_App::effectOf([$field]) === $level, "A change of $field alone must need $level");
    }
}
check(count($table) === array_sum(array_map('count', $expected)), 'Every field of the table is covered by the expectation above');
$web = array_keys(array_filter($table, function ($rule) { return $rule['web']; }));
check($web === ['enabled', 'appRoot', 'listen', 'mode', 'mountPath', 'staticPaths', 'proxyTimeout', 'proxyBuffering', 'documentRoot',
    'zeroDowntime', 'readyTimeout', 'drainSeconds'], 'These fields, and no others, regenerate the web server configuration');
check(Modules_Runway_App::effectOf([]) === 'none', 'Nothing changed: no effect');
check(Modules_Runway_App::effectOf(['healthPath', 'mountPath']) === 'live', 'Live fields together stay live');
check(Modules_Runway_App::effectOf(['healthPath', 'env']) === 'restart', 'The highest level decides (restart)');
check(Modules_Runway_App::effectOf(['env', 'buildCmd', 'healthPath']) === 'build', 'The highest level decides (build)');
check(Modules_Runway_App::effectOf(['invented']) === 'build', 'A field the table does not know needs the highest level');
foreach ([['web', 'path', 'live'], ['path', 'web', 'live'], ['web', 'worker', 'restart'], ['worker', 'web', 'restart'], ['worker', 'path', 'restart']] as $case) {
    check(Modules_Runway_App::effectOf(['mode'], ['mode' => $case[0]], ['mode' => $case[1]]) === $case[2],
        "mode {$case[0]} to {$case[1]} must need {$case[2]}");
}
check(Modules_Runway_App::waitingFields(['healthPath', 'env', 'buildCmd', 'mode'], ['mode' => 'web'], ['mode' => 'path']) === ['env', 'buildCmd'],
    'Only fields of level restart or build wait');
check(Modules_Runway_App::waitingFields(['mode'], ['mode' => 'web'], ['mode' => 'worker']) === ['mode'], 'A mode change with a worker waits like a restart field');
check(Modules_Runway_App::DEFERRABLE === ['env', 'startCmd', 'buildCmd'], 'Only variables and the two commands may wait');
check(!Modules_Runway_App::needsWebConfig(['healthPath', 'env', 'buildCmd']) && Modules_Runway_App::needsWebConfig(['healthPath', 'mountPath'])
    && Modules_Runway_App::needsWebConfig(['invented']), 'needsWebConfig() follows the web flags');
$model = get('context')['data']['saveModel'];
check($model['version'] === 1 && $model['levels'] === Modules_Runway_App::EFFECT_LEVELS && $model['deferrable'] === Modules_Runway_App::DEFERRABLE,
    'api/context carries the save model');
check($model['effects']['mode'] === 'live' && $model['effects']['mode:worker'] === 'restart' && $model['effects']['env'] === 'restart'
    && count($model['effects']) === count($table) + 1, 'saveModel.effects is the field table plus the worker rule of mode');
// The interface preferences (tests/php/apiadditions.php) on a panel whose pm_Client keeps no
// settings of its own (this stand-in has none): an extension setting per client and key,
// "uiPrefs.<client id>.<key>".
check(post('prefs', ['view' => 'advanced', 'pageSize' => 50])['data']['pageSize'] === 50 && pm_Settings::get('uiPrefs.1.view') === '"advanced"'
    && pm_Settings::get('uiPrefs.1.pageSize') === '50', 'Without client settings the preferences are extension settings per client and key');
check(get('context')['data']['prefs']['view'] === 'advanced' && post('prefs', ['view' => null])['data']['view'] === null
    && pm_Settings::get('uiPrefs.1.view') === null && pm_Settings::get('uiPrefs.1.pageSize') === '50', 'They are read and forgotten there, one key at a time');
Modules_Runway_Prefs::forget(1);
check(pm_Settings::get('uiPrefs.1.pageSize') === null && get('prefs')['data']['pageSize'] === null, 'A deleted client loses them');
// changedFields(): what differs between two snapshots, variables as a set.
$before = $app->snapshot();
check(!array_key_exists('port', $before) && !array_key_exists('switchable', $before) && !array_key_exists('env', $before)
    && array_key_exists('memoryMb', $before), 'A snapshot holds the fields of a save: no port, no switchable, env only on request');
check(Modules_Runway_App::changedFields($before, $before) === [], 'Equal snapshots: nothing changed');
$after = ['healthPath' => '/up', 'staticPaths' => ['/a', '/b'], 'memoryMb' => 512] + $before;
check(Modules_Runway_App::changedFields($before, $after) === ['staticPaths', 'healthPath', 'memoryMb'], 'Changed fields come in the order of the table');
check(Modules_Runway_App::changedFields(['staticPaths' => ['/a', '/b']], ['staticPaths' => ['/b', '/a']]) === ['staticPaths'], 'The order of a list counts');
check(Modules_Runway_App::changedFields(['env' => ['A' => '1', 'B' => '2']], ['env' => ['B' => '2', 'A' => '1']]) === [], 'The order of the variables does not count');
check(Modules_Runway_App::changedFields(['env' => ['A' => '1']], ['env' => ['A' => '2']]) === ['env'], 'A changed value counts');
check(Modules_Runway_App::changedFields(['env' => null], ['env' => []]) === ['env'], 'Variables that could not be loaded count as changed');
check(Modules_Runway_App::changedFields(['healthPath' => '/a'], ['env' => ['A' => '1'], 'healthPath' => '/a']) === [], 'A field that one snapshot lacks is not compared');

// ---------------------------------------------------------------------------------------------
// 3. api/app/save: full, auto, defer
// ---------------------------------------------------------------------------------------------
// A first save with "defer" (the wizard's prebuilt binary): stored and rendered, not started, no marker.
reset_calls();
$first = save(['enabled' => true, 'runtime' => 'binary', 'startCmd' => './app', 'apply' => 'defer']);
check(applied() === [false, false, false], 'A deferred first save renders without starting');
check($first['applied'] === false && $first['pending'] === null && marker($domain) === null, 'A first save never writes a pending marker');
check($first['effect'] === 'build' && in_array('enabled', $first['changed'], true) && $first['message'] === 'messageSavedStopped',
    'It reports what changed and says that the application does not run yet');
check(pm_WebServer::$updates === 1, 'A first apply always regenerates the web server configuration');
check((new Modules_Runway_App($domain))->isEnabled(), 'The configuration is stored');
// A first save with "auto" is a full apply (another domain, so this one stays as it is).
$other = new pm_Domain(43, 'first.example.test');
reset_calls();
$answer = post('app/save', ['site_id' => 43, 'enabled' => true, 'runtime' => 'binary', 'startCmd' => './app', 'apply' => 'auto'])['data'];
check(applied() === [true, true, true] && $answer['applied'] === true && pm_WebServer::$updates === 1, 'A first save with auto is today\'s full apply');
unset(pm_Domain::$all[43]);

// No "apply", and "full": exactly the old behaviour, whatever changed.
foreach ([[], ['apply' => 'full'], ['apply' => null]] as $index => $mode) {
    reset_calls();
    $answer = save(['healthPath' => '/health' . $index] + $mode);
    check(applied() === [true, true, true], 'A save without apply (or with full) restarts with resume, as it always did');
    check(pm_WebServer::$updates === 1, 'A full save always regenerates the web server configuration');
    check($answer['effect'] === 'live' && $answer['changed'] === ['healthPath'] && $answer['applied'] === true && $answer['pending'] === null
        && $answer['message'] === 'messageSavedEnabled' && $answer['build'] === false && $answer['job'] === null,
        'A full save answers as before and also reports the effect of what changed');
}

// auto, live: rendered, the process is not touched, no web server regeneration.
reset_calls();
$answer = save(['healthPath' => '/up', 'healthWatch' => true, 'apply' => 'auto']);
check(applied() === [false, false, false], 'A live save renders without restarting or starting');
check(pm_WebServer::$updates === 0, 'A health check change must not regenerate the web server configuration');
check($answer['effect'] === 'live' && $answer['changed'] === ['healthPath', 'healthWatch'] && $answer['applied'] === true
    && $answer['message'] === 'messageSavedLive', 'A live save says that the changes are in effect');
check(pm_ApiCli::commands() === ['app-apply'], 'A live save is one helper call');
// auto, live with a web field: regenerated.
reset_calls();
$answer = save(['mode' => 'path', 'mountPath' => '/api', 'apply' => 'auto']);
check(applied() === [false, false, false] && pm_WebServer::$updates === 1 && $answer['effect'] === 'live' && $answer['changed'] === ['mode', 'mountPath'],
    'A changed URL path is live and regenerates the web server configuration');
// auto, live: the helper answers another port or pointer than the stored one.
reset_calls();
pm_ApiCli::$port = 25002;
save(['healthPath' => '/up2', 'apply' => 'auto']);
check(pm_WebServer::$updates === 1, 'Another port from the helper regenerates the web server configuration');
reset_calls();
pm_ApiCli::$switchable = true;
save(['healthPath' => '/up3', 'apply' => 'auto']);
check(pm_WebServer::$updates === 1, 'Another "switchable" from the helper regenerates the web server configuration');
reset_calls();
save(['healthPath' => '/up', 'apply' => 'auto']);
check(pm_WebServer::$updates === 0, 'With the same port and pointer nothing is regenerated');
pm_ApiCli::$switchable = false;
save(['healthPath' => '/up', 'healthWatch' => false, 'apply' => 'auto']);
// auto, none: nothing differs, nothing is called.
reset_calls();
$answer = save(['healthPath' => '/up', 'mode' => 'path', 'apply' => 'auto']);
check(pm_ApiCli::$calls === [] && pm_WebServer::$updates === 0, 'A save that changes nothing calls neither the helper nor the web server');
check($answer['effect'] === 'none' && $answer['changed'] === [] && $answer['applied'] === true && $answer['message'] === 'messageSavedLive',
    'It answers the effect none');
// The variables: compared as parsed, and read from the helper only when the request sends some.
reset_calls();
$answer = save(['env' => "MODE=prod\n# a comment\nTOKEN=\"one\"\n", 'apply' => 'auto']);
check(pm_ApiCli::commands() === ['app-config'] && $answer['effect'] === 'none' && $answer['changed'] === [],
    'The same variables in another notation are no change (one read of the stored ones)');
reset_calls();
$answer = save(['env' => "MODE=prod\nTOKEN=two", 'apply' => 'auto']);
check($answer['effect'] === 'restart' && $answer['changed'] === ['env'] && applied() === [true, true, false] && pm_WebServer::$updates === 0,
    'Changed variables restart the application, without resume and without a web server regeneration');
check(pm_ApiCli::$env === ['MODE' => 'prod', 'TOKEN' => 'two'] && $answer['message'] === 'messageSavedEnabled', 'The helper got the new variables');
reset_calls();
pm_ApiCli::$fail['app-config'] = ['error' => 'The state cannot be read'];
$answer = save(['env' => "MODE=prod\nTOKEN=two", 'apply' => 'auto']);
check($answer['effect'] === 'restart' && $answer['changed'] === ['env'], 'Stored variables that cannot be read count as changed');
unset(pm_ApiCli::$fail['app-config']);
// auto, restart: a stopped application stays stopped; the helper's flags decide the message.
reset_calls();
pm_ApiCli::$flags = ['stopped' => true];
$answer = save(['startCmd' => './app --stopped', 'apply' => 'auto']);
check(applied() === [true, true, false] && $answer['message'] === 'messageSavedStopped' && $answer['effect'] === 'restart',
    'auto never resumes: a stopped application is rendered and stays stopped');
pm_ApiCli::$flags = [];
// A zero-downtime application answers with its switch job.
pm_ApiCli::$job = 'deploy-42';
$answer = save(['startCmd' => './app', 'apply' => 'auto']);
check($answer['job'] === 'deploy-42' && $answer['message'] === 'messageSavedSwitching', 'A restart that is a switch answers the job');
pm_ApiCli::$job = null;
// auto, build: rendered without starting, then the build job; without a build command the restart path.
reset_calls();
$answer = save(['runtime' => 'go', 'buildCmd' => 'go build -o bin/app .', 'startCmd' => './bin/app', 'apply' => 'auto']);
check($answer['effect'] === 'build' && applied() === [false, false, false] && pm_ApiCli::last('app-deploy') === ['domain_id' => 42, 'build' => true]
    && $answer['build'] === true && $answer['job'] === 'deploy-42' && $answer['message'] === 'messageSavedBuilding',
    'A build-level save renders without starting and starts the build job');
reset_calls();
pm_ApiCli::$flags = ['stopped' => true];
$answer = save(['buildCmd' => 'go build -o bin/app ./cmd', 'apply' => 'auto']);
check(applied() === [false, false, false] && $answer['build'] === true && $answer['message'] === 'messageSavedBuildingStopped',
    'A stopped application is built and stays stopped');
pm_ApiCli::$flags = [];
reset_calls();
pm_ApiCli::$fail['app-deploy'] = ['error' => 'errorDeploymentRunning', 'code' => 'deployment_running'];
$answer = save(['buildCmd' => 'go build -o bin/app .', 'apply' => 'auto']);
check($answer['buildError'] === 'errorDeploymentRunning' && $answer['message'] === 'messageSavedBuildNotStarted', 'A build that cannot start is reported, the save stands');
unset(pm_ApiCli::$fail['app-deploy']);
reset_calls();
$answer = save(['buildCmd' => '', 'apply' => 'auto']);
check($answer['effect'] === 'build' && $answer['build'] === false && applied() === [true, true, false] && !in_array('app-deploy', pm_ApiCli::commands(), true),
    'Without a build command a build-level save takes the restart path');
// Disabling and enabling: always applied in full; enabling is the one explicit start of auto.
reset_calls();
$answer = save(['enabled' => false, 'apply' => 'auto']);
check($answer['effect'] === 'build' && applied() === [true, true, false] && pm_WebServer::$updates === 1 && $answer['message'] === 'messageSavedDisabled',
    'Disabling is applied at once and regenerates the web server configuration');
reset_calls();
$answer = save(['enabled' => true, 'apply' => 'auto']);
check(applied() === [true, true, true] && $answer['message'] === 'messageSavedEnabled', 'Enabling with auto resumes: it is an explicit start');
save(['buildCmd' => 'go build -o bin/app .', 'apply' => 'auto']);

// defer: what may wait is stored, rendered and recorded; the rest is refused before anything is saved.
reset_calls();
$since = time();
$answer = save(['env' => "MODE=prod\nTOKEN=three", 'apply' => 'defer']);
check(applied() === [false, false, false] && pm_WebServer::$updates === 0, 'A deferred save renders without touching the process');
check($answer['applied'] === false && $answer['effect'] === 'restart' && $answer['changed'] === ['env'] && $answer['message'] === 'messageSavedPendingRestart',
    'It answers applied: false and names the restart it waits for');
check($answer['pending']['level'] === 'restart' && $answer['pending']['fields'] === ['env'] && strtotime($answer['pending']['since']) >= $since
    && preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$/', $answer['pending']['since']) === 1, 'pending: level, fields and an ISO time');
check(pm_ApiCli::$env['TOKEN'] === 'three', 'The helper has the new values at once: only the running process keeps the old ones');
$answer = save(['buildCmd' => 'go build -o bin/app ./cmd', 'healthPath' => '/later', 'apply' => 'defer']);
check($answer['pending']['level'] === 'build' && $answer['pending']['fields'] === ['env', 'buildCmd'] && $answer['message'] === 'messageSavedPendingBuild'
    && $answer['changed'] === ['buildCmd', 'healthPath'], 'Levels and fields add up over deferred saves; live fields do not wait');
$answer = save(['startCmd' => './bin/app --flag', 'apply' => 'defer']);
check($answer['pending']['level'] === 'build' && $answer['pending']['fields'] === ['env', 'buildCmd', 'startCmd'], 'A later restart-level save keeps the build level');
$stored = $domain->getSetting(Modules_Runway_App::SETTING_KEY);
$waiting = $domain->getSetting(Modules_Runway_App::PENDING_KEY);
foreach ([['workers' => [['name' => 'queue', 'command' => './queue']]],
             ['buildCmd' => 'make', 'workers' => [['name' => 'queue', 'command' => './queue']]],
             ['listen' => 'unix'], ['memoryMb' => 256], ['enabled' => false], ['runtime' => 'binary']] as $body) {
    reset_calls();
    $answer = save($body + ['apply' => 'defer']);
    check($answer['status'] === 'error' && $answer['errors'] === ['apply' => ['errorApplyDefer']], 'What cannot wait must be refused: ' . json_encode($body));
    check(!in_array('app-apply', pm_ApiCli::commands(), true) && $domain->getSetting(Modules_Runway_App::SETTING_KEY) === $stored
        && $domain->getSetting(Modules_Runway_App::PENDING_KEY) === $waiting, 'A refused deferral saves nothing');
}
reset_calls();
$answer = save(['healthPath' => '/up', 'apply' => 'defer']);
check($answer['applied'] === true && $answer['effect'] === 'live' && applied() === [false, false, false] && $answer['message'] === 'messageSavedLive'
    && $domain->getSetting(Modules_Runway_App::PENDING_KEY) === $waiting, 'A deferred save of live fields is simply applied');
$stored = $domain->getSetting(Modules_Runway_App::SETTING_KEY);
foreach (['later', 'AUTO', '', 5, true, ['auto']] as $value) {
    reset_calls();
    $answer = save(['healthPath' => '/never', 'apply' => $value]);
    check($answer['status'] === 'error' && $answer['errors'] === ['apply' => ['errorApplyMode']] && pm_ApiCli::$calls === []
        && $domain->getSetting(Modules_Runway_App::SETTING_KEY) === $stored, 'An unknown apply mode must be refused before anything happens: ' . json_encode($value));
}
// A disabled application can defer anything: nothing runs that could depend on it, so nothing
// waits behind a process either (no marker, like a first save).
$domain->setSetting(Modules_Runway_App::PENDING_KEY, '');
save(['enabled' => false]);
reset_calls();
$answer = save(['workers' => [['name' => 'queue', 'command' => './queue']], 'listen' => 'unix', 'apply' => 'defer']);
check($answer['applied'] === false && applied() === [false, false, false] && $answer['message'] === 'messageSavedDisabled'
    && $answer['changed'] === ['workers', 'listen'], 'A disabled application may defer any field');
check($answer['pending'] === null && marker($domain) === null, 'A deferred save of a disabled application writes no marker');
// Enabling it with "defer" stores and renders without starting; what starts later has the new values.
reset_calls();
$answer = save(['enabled' => true, 'startCmd' => './bin/app --later', 'apply' => 'defer']);
check($answer['applied'] === false && applied() === [false, false, false] && $answer['effect'] === 'build'
    && $answer['message'] === 'messageSavedStopped', 'Enabling with defer renders without starting and says that the application does not run');
check($answer['pending'] === null && marker($domain) === null, 'A disabled application that is enabled with defer gets no marker: no process keeps old values');
save(['enabled' => true, 'listen' => 'tcp', 'startCmd' => './bin/app --flag']);
check(marker($domain) === null && (new Modules_Runway_App($domain))->isEnabled(), 'Enabled again, nothing waits');

// The document root: "apply" is no configuration field, so documentRoot alone leaves the application alone.
reset_calls();
$answer = save(['documentRoot' => 'httpdocs', 'apply' => 'auto']);
check(pm_ApiCli::$calls === [] && pm_ApiCli::$utilities === [] && $answer['message'] === 'messageDocumentRootUnchanged'
    && $answer['effect'] === 'none' && $answer['changed'] === [] && $answer['applied'] === true && $answer['job'] === null,
    'documentRoot and apply take the document-root-only path (unchanged root)');
reset_calls();
$answer = save(['documentRoot' => 'apps/site/public', 'apply' => 'defer']);
check(pm_ApiCli::commands() === ['docroot-check', 'docroot-access', 'app-docroot'] && pm_ApiCli::$utilities[0][0] === 'site'
    && $answer['documentRootChanged'] === true && $answer['effect'] === 'live' && $answer['changed'] === ['documentRoot'] && $answer['applied'] === true,
    'A changed document root alone never applies the application, whatever apply says');
reset_calls();
$answer = save(['documentRoot' => 'apps/site/www', 'healthPath' => '/root', 'apply' => 'auto']);
check($answer['effect'] === 'live' && $answer['changed'] === ['healthPath', 'documentRoot'] && applied() === [false, false, false]
    && pm_WebServer::$updates === 0, 'With other fields the document root joins a live save; Plesk regenerates for it by itself');
reset_calls();
$answer = save(['documentRoot' => 'apps/site/www2', 'healthPath' => '/root', 'apply' => 'auto']);
check($answer['effect'] === 'live' && $answer['changed'] === ['documentRoot'] && !in_array('app-apply', pm_ApiCli::commands(), true)
    && in_array('app-docroot', pm_ApiCli::commands(), true), 'A document root with unchanged fields still reaches the helper\'s state');

// ---------------------------------------------------------------------------------------------
// 4. The pending marker through every event that resolves or keeps it
// ---------------------------------------------------------------------------------------------
$fresh = function () use ($domain) { return new Modules_Runway_App($domain); };
/** What the helper's status says about the unit of the web process before an action. */
$unit = function ($state, $pid = 0) {
    pm_ApiCli::$status = ['configured' => true, 'service' => ['active_state' => $state, 'main_pid' => $pid], 'deploy' => ['state' => 'none']];
};
$rows = [
    // event, what happens, restart-level marker afterwards, build-level marker afterwards
    // ($n makes every run of a row a real change: each row runs once per marker level.)
    ['a full save that restarts', function ($n) { save(['buildCmd' => '', 'healthPath' => '/p1']); }, false, true],
    ['a full save that builds', function ($n) { save(['buildCmd' => 'go build -o bin/app .']); }, false, false],
    ['an auto save that restarts', function ($n) { save(['buildCmd' => '', 'apply' => 'auto']); save(['startCmd' => './bin/app --x' . $n, 'apply' => 'auto']); }, false, true],
    ['an auto save that builds', function ($n) { save(['buildCmd' => 'go build -o bin/app' . $n . ' .', 'apply' => 'auto']); }, false, false],
    ['an auto save of live fields', function ($n) { save(['healthPath' => '/p2' . $n, 'apply' => 'auto']); }, true, true],
    ['an auto save that changes nothing', function ($n) { save(['enabled' => true, 'apply' => 'auto']); }, true, true],
    // Start does nothing to an application that runs: only the start of one that did not run
    // resolves the restart level (the helper's status before the action decides).
    ['start of an application that runs', function ($n) use ($unit) { $unit('active', 4242); post('app/control', ['site_id' => 42, 'op' => 'start']); }, true, true],
    ['start of an application that does not run', function ($n) use ($unit) { $unit('inactive'); post('app/control', ['site_id' => 42, 'op' => 'start']); }, false, true],
    ['start of a failed application', function ($n) use ($unit) { $unit('failed'); post('app/control', ['site_id' => 42, 'op' => 'start']); }, false, true],
    ['start while systemd restarts it', function ($n) use ($unit) { $unit('activating'); post('app/control', ['site_id' => 42, 'op' => 'start']); }, true, true],
    ['start with a status that names no unit', function ($n) { pm_ApiCli::$status = []; post('app/control', ['site_id' => 42, 'op' => 'start']); }, true, true],
    ['start when the status cannot be read', function ($n) use ($unit) {
        $unit('inactive');
        pm_ApiCli::$fail['app-status'] = ['error' => 'no'];
        post('app/control', ['site_id' => 42, 'op' => 'start']);
        unset(pm_ApiCli::$fail['app-status']);
    }, true, true],
    ['a bulk start of an application that runs', function ($n) use ($unit) { $unit('active', 4242); post('bulk-control', ['site_ids' => [42], 'op' => 'start']); }, true, true],
    ['a bulk start of one that does not run', function ($n) use ($unit) { $unit('inactive'); post('bulk-control', ['site_ids' => [42], 'op' => 'start']); }, false, true],
    ['restart', function ($n) use ($unit) { $unit('active', 4242); post('app/control', ['site_id' => 42, 'op' => 'restart']); }, false, true],
    ['restart in place', function ($n) { post('app/control', ['site_id' => 42, 'op' => 'restart', 'plain' => true]); }, false, true],
    ['stop', function ($n) { post('app/control', ['site_id' => 42, 'op' => 'stop']); }, true, true],
    ['Build & restart', function ($n) { post('app/control', ['site_id' => 42, 'op' => 'deploy']); }, false, false],
    ['a bulk restart', function ($n) { post('bulk-control', ['site_ids' => [42], 'op' => 'restart']); }, false, true],
    ['a download', function ($n) { post('app/fetch', ['site_id' => 42, 'url' => 'https://example.test/app.tar.gz']); }, false, false],
    ['a sample', function ($n) { post('app/sample', ['site_id' => 42, 'runtime' => 'go', 'listen' => 'tcp', 'force' => true]); }, false, false],
    ['an isolation save', function ($n) { post('app/isolation', ['site_id' => 42, 'options' => ['enabled' => true]]); }, false, false],
    ['reading the isolation policy', function ($n) { get('app/isolation', ['site_id' => 42]); }, true, true],
    ['a rollback', function ($n) { post('app/operations', ['site_id' => 42, 'action' => 'rollback', 'id' => 'r1']); }, false, true],
    ['saving operations options', function ($n) { post('app/operations', ['site_id' => 42, 'action' => 'save', 'options' => ['history' => true]]); }, true, true],
    ['a recovery import', function ($n) use ($fresh) {
        post('app/operations', ['site_id' => 42, 'action' => 'import', 'backup' => ['schema' => 1, 'operations' => [], 'application' => $fresh()->config()]]);
    }, false, false],
    ['disabling', function ($n) { save(['enabled' => false]); save(['enabled' => true, 'apply' => 'defer']); }, true, true],
];
$run = 0;
foreach ($rows as $row) {
    foreach (['restart' => $row[2], 'build' => $row[3]] as $level => $kept) {
        // The step before may have left the application without a build command or with a build to wait for.
        set_marker($domain, $level, $level === 'build' ? ['env', 'buildCmd'] : ['env']);
        $row[1](++$run);
        check((marker($domain) !== null) === $kept, "After {$row[0]} a $level-level marker must be " . ($kept ? 'kept' : 'cleared'));
    }
}
// The status is read for Start only, and only while a restart-level marker waits.
foreach ([[null, 'start', ['app-action']], ['build', 'start', ['app-action']], ['restart', 'start', ['app-status', 'app-action']],
             ['restart', 'restart', ['app-action']], ['restart', 'stop', ['app-action']]] as $case) {
    $domain->setSetting(Modules_Runway_App::PENDING_KEY, '');
    if ($case[0] !== null) {
        set_marker($domain, $case[0], ['env']);
    }
    $unit('active', 4242);
    reset_calls();
    post('app/control', ['site_id' => 42, 'op' => $case[1]]);
    check(pm_ApiCli::commands() === $case[2], "{$case[1]} with " . ($case[0] === null ? 'no' : "a {$case[0]}-level") . ' marker calls the helper for: ' . implode(', ', $case[2]));
}
pm_ApiCli::$status = [];
$domain->setSetting(Modules_Runway_App::PENDING_KEY, '');
// A build that could not start, and a restart-level save of a stopped application, resolve nothing.
set_marker($domain, 'build', ['buildCmd']);
pm_ApiCli::$fail['app-deploy'] = ['error' => 'busy', 'code' => 'deployment_running'];
save(['buildCmd' => 'go build -o bin/app .']);
check(marker($domain) !== null, 'A build that could not start keeps the marker');
unset(pm_ApiCli::$fail['app-deploy']);
set_marker($domain, 'restart', ['env']);
pm_ApiCli::$flags = ['stopped' => true];
save(['startCmd' => './bin/app --y', 'apply' => 'auto']);
check(marker($domain) !== null, 'A stopped application keeps its marker: the changes apply at its next start');
pm_ApiCli::$flags = [];
// A refused action keeps it too.
pm_ApiCli::$fail['app-action'] = ['error' => 'x', 'code' => 'deployment_running'];
post('app/control', ['site_id' => 42, 'op' => 'restart']);
check(marker($domain) !== null, 'A refused restart keeps the marker');
unset(pm_ApiCli::$fail['app-action']);
// Removal forgets the marker and the applied policy.
post('app/remove', ['site_id' => 42]);
check($domain->getSetting(Modules_Runway_App::PENDING_KEY) === '' && $domain->getSetting(Modules_Runway_App::APPLIED_KEY) === ''
    && $domain->getSetting(Modules_Runway_App::SETTING_KEY) === '', 'Removing the application clears the marker and the policy hash');
save(['enabled' => true, 'runtime' => 'go', 'buildCmd' => 'go build -o bin/app .', 'startCmd' => './bin/app']);
check(marker($domain) === null, 'The new first save has no marker');

// The status read: restarts and builds that happened outside the panel.
$since = time() - 600;
$status = function (array $service, array $deploy = ['state' => 'none']) {
    pm_ApiCli::$status = ['configured' => true, 'service' => $service + ['active_state' => 'active'], 'deploy' => $deploy];
    return get('app/status', ['site_id' => 42])['data'];
};
$cases = [
    ['a process that started before the save', ['started_iso' => iso($since - 5)], ['state' => 'none'], true, true],
    ['a process that started in the same second', ['started_iso' => iso($since)], ['state' => 'none'], true, true],
    ['a process that started after the save', ['started_iso' => iso($since + 5)], ['state' => 'none'], false, true],
    ['a process without a start time', ['started_iso' => null], ['state' => 'none'], true, true],
    ['a succeeded build after the save', ['started_iso' => iso($since - 5)],
        ['state' => 'succeeded', 'title_key' => 'deploy_build', 'finished_at' => iso($since + 9)], false, false],
    ['a succeeded download after the save', ['started_iso' => iso($since - 5)],
        ['state' => 'succeeded', 'title_key' => 'deploy_fetch', 'finished_at' => iso($since + 9)], false, false],
    ['a succeeded build of a stopped application', ['started_iso' => iso($since - 5)],
        ['state' => 'succeeded', 'title_key' => 'deploy_build_only', 'finished_at' => iso($since + 9)], false, false],
    ['a succeeded build before the save', ['started_iso' => iso($since - 50)],
        ['state' => 'succeeded', 'title_key' => 'deploy_build', 'finished_at' => iso($since - 9)], true, true],
    ['a failed build after the save', ['started_iso' => iso($since - 5)],
        ['state' => 'failed', 'title_key' => 'deploy_build', 'finished_at' => iso($since + 9)], true, true],
    ['a running build', ['started_iso' => iso($since - 5)], ['state' => 'running', 'title_key' => 'deploy_build', 'finished_at' => null], true, true],
    ['a succeeded restart job after the save (the process started with it)', ['started_iso' => iso($since + 8)],
        ['state' => 'succeeded', 'title_key' => 'deploy_restart', 'finished_at' => iso($since + 9)], false, true],
    ['a succeeded rollback after the save', ['started_iso' => iso($since + 8)],
        ['state' => 'succeeded', 'title_key' => 'deploy_rollback', 'finished_at' => iso($since + 9)], false, true],
];
foreach ($cases as $case) {
    foreach (['restart' => $case[3], 'build' => $case[4]] as $level => $kept) {
        set_marker($domain, $level, ['env'], $since);
        $data = $status($case[1], $case[2]);
        check(array_key_exists('pending', $data) && ($data['pending'] !== null) === $kept && (marker($domain) !== null) === $kept,
            "Status read with {$case[0]}: a $level-level marker must be " . ($kept ? 'kept' : 'cleared'));
        if ($kept) {
            check($data['pending'] === ['level' => $level, 'since' => iso($since), 'fields' => ['env']], 'app/status reports the marker with an ISO time');
        }
    }
}
// Only the marker that was compared is deleted: a deferred save of another request wrote a newer one.
set_marker($domain, 'restart', ['env'], $since);
$concurrent = clone $domain;
set_marker($concurrent, 'restart', ['env', 'startCmd'], $since + 60);
pm_Domain::$fresh = function () use ($concurrent) { return $concurrent; };
$data = $status(['started_iso' => iso($since + 5)]);
pm_Domain::$fresh = null;
check($data['pending'] === ['level' => 'restart', 'since' => iso($since + 60), 'fields' => ['env', 'startCmd']],
    'A newer marker than the compared one is reported and stays');
check(marker($domain)['since'] === $since && marker($concurrent)['since'] === $since + 60, 'A status read must not delete a marker it did not evaluate');
// api/app carries the same marker at the top and inside its status.
set_marker($domain, 'build', ['buildCmd'], $since);
pm_ApiCli::$status = ['configured' => true, 'service' => ['active_state' => 'active', 'started_iso' => iso($since + 5)], 'deploy' => ['state' => 'none']];
$page = get('app', ['site_id' => 42])['data'];
check($page['pending'] === ['level' => 'build', 'since' => iso($since), 'fields' => ['buildCmd']] && $page['status']['pending'] === $page['pending'],
    'api/app reports pending, also inside status');
$domain->setSetting(Modules_Runway_App::PENDING_KEY, '{"level":"soon","since":"x"}');
check(marker($domain) === null && get('app', ['site_id' => 42])['data']['pending'] === null, 'A malformed marker is no marker');
$domain->setSetting(Modules_Runway_App::PENDING_KEY, '');

// ---------------------------------------------------------------------------------------------
// 5. Server policy that rides along: the hash of the last apply and policyDrift
// ---------------------------------------------------------------------------------------------
$domain->setSetting(Modules_Runway_App::APPLIED_KEY, '');
check(get('app', ['site_id' => 42])['data']['policyDrift'] === false, 'Without a recorded apply no drift is claimed');
save(['healthPath' => '/policy', 'apply' => 'auto']);
check(strlen($domain->getSetting(Modules_Runway_App::APPLIED_KEY)) === 64 && get('app', ['site_id' => 42])['data']['policyDrift'] === false,
    'Every apply records the policy block it rendered');
foreach (['memoryMb' => 512, 'buildTasks' => 99, 'buildTimeout' => 120, 'zeroDowntimeMaxReady' => 30] as $setting => $value) {
    $old = Modules_Runway_Settings::get($setting);
    Modules_Runway_Settings::set($setting, $value);
    check(get('app', ['site_id' => 42])['data']['policyDrift'] === true, "A changed server setting $setting is a drift until the next apply");
    Modules_Runway_Settings::set($setting, $old);
    check(get('app', ['site_id' => 42])['data']['policyDrift'] === false, "Back at the applied value of $setting there is no drift");
}
Modules_Runway_Settings::set('memoryMb', 512);
reset_calls();
save(['healthPath' => '/policy2', 'apply' => 'auto']);
check(pm_ApiCli::last('app-apply')['limits']['memory_mb'] === 512 && applied() === [false, false, false]
    && get('app', ['site_id' => 42])['data']['policyDrift'] === false, 'A live save renders the current limits and never restarts for them');
// A save that changes nothing calls no helper, except while the policy drifted: then it renders,
// so that "this save also applies the server's current limits" holds for every save.
$oldTimeout = Modules_Runway_Settings::get('buildTimeout');
Modules_Runway_Settings::set('buildTimeout', $oldTimeout + 1);
set_marker($domain, 'restart', ['env']);
reset_calls();
$answer = save(['healthPath' => '/policy2', 'apply' => 'auto']);
check($answer['effect'] === 'none' && $answer['changed'] === [] && $answer['applied'] === true && $answer['message'] === 'messageSavedLive'
    && pm_ApiCli::commands() === ['app-apply'] && applied() === [false, false, false] && pm_WebServer::$updates === 0
    && pm_ApiCli::last('app-apply')['build_timeout'] === $oldTimeout + 1, 'A save without changes renders while the server policy drifted, without touching the process');
check(get('app', ['site_id' => 42])['data']['policyDrift'] === false && marker($domain) !== null, 'Afterwards there is no drift, and a pending marker is not resolved by it');
reset_calls();
$answer = save(['healthPath' => '/policy2', 'apply' => 'defer']);
check($answer['effect'] === 'none' && pm_ApiCli::$calls === [], 'Without a drift a save that changes nothing calls no helper (defer as well)');
Modules_Runway_Settings::set('buildTimeout', $oldTimeout);
reset_calls();
$answer = save(['healthPath' => '/policy2', 'apply' => 'defer']);
check($answer['effect'] === 'none' && $answer['applied'] === true && pm_ApiCli::commands() === ['app-apply'] && applied() === [false, false, false]
    && get('app', ['site_id' => 42])['data']['policyDrift'] === false, 'The same holds for defer');
$domain->setSetting(Modules_Runway_App::PENDING_KEY, '');
Modules_Runway_Settings::set('memoryMb', 0);
check((new Modules_Runway_App(new pm_Domain(44, 'none.example.test')))->policyDrift() === false, 'A domain without an application has no drift');
unset(pm_Domain::$all[44]);

// ---------------------------------------------------------------------------------------------
// 6. api/app: the application limit and the server-wide webhook
// ---------------------------------------------------------------------------------------------
$neighbour = new pm_Domain(45, 'shop.example.test');
$neighbour->setSetting(Modules_Runway_App::SETTING_KEY, json_encode(['enabled' => true, 'runtime' => 'go']));
check(get('app', ['site_id' => 42])['data']['appLimit'] === ['max' => null, 'used' => null], 'Without a limit nothing is counted');
Modules_Runway_Settings::set('maxAppsPerSubscription', 3);
check(get('app', ['site_id' => 42])['data']['appLimit'] === ['max' => 3, 'used' => 1], 'appLimit: the server limit and the other enabled applications');
Modules_Runway_Settings::set('planPolicies', true);
foreach (Modules_Runway_Runtime::keys() as $key) {
    $domain->permissions['runtime_' . $key] = true;
}
$domain->limits['app_count'] = 2;
check(get('app', ['site_id' => 42])['data']['appLimit'] === ['max' => 2, 'used' => 1], 'appLimit: the smaller of the plan and the server limit');
$domain->limits['app_count'] = 0;
check(get('app', ['site_id' => 42])['data']['appLimit'] === ['max' => 0, 'used' => 1], 'appLimit: a plan that allows none');
// The same limit refuses the save, with the code of the refusal.
save(['enabled' => false]);
$answer = save(['enabled' => true, 'apply' => 'auto']);
check($answer['status'] === 'error' && $answer['errors'] === ['enabled' => ['errorMaxApps']] && $answer['code'] === 'max_apps'
    && $answer['params'] === ['max' => 0], 'Enabling beyond the limit is refused with code max_apps and the limit');
$domain->limits['app_count'] = 1;
$answer = save(['enabled' => true]);
check($answer['status'] === 'error' && $answer['code'] === 'max_apps' && $answer['params'] === ['max' => 1], 'The limit counts the other enabled applications');
$domain->limits = [];
Modules_Runway_Settings::set('maxAppsPerSubscription', 0);
// A customer whose plan does not allow the runtime.
pm_Session::$client->admin = false;
pm_Session::$client->domains = [42];
$domain->permissions['runtime_go'] = false;
$answer = save(['enabled' => true, 'apply' => 'auto']);
check($answer['status'] === 'error' && $answer['errors'] === ['runtime' => ['errorPlanRuntime']] && $answer['code'] === 'plan_runtime'
    && $answer['params'] === ['runtime' => 'go'], 'A runtime outside the plan is refused with code plan_runtime');
$domain->permissions['runtime_zig'] = false;
$answer = post('app/sample', ['site_id' => 42, 'runtime' => 'zig', 'listen' => 'tcp']);
check($answer['status'] === 'error' && $answer['code'] === 'plan_runtime' && $answer['params'] === ['runtime' => 'zig'], 'The sample checks the plan the same way');
$domain->permissions['runtime_go'] = true;
pm_Session::$client->admin = true;
Modules_Runway_Settings::set('planPolicies', false);
save(['enabled' => true, 'runtime' => 'go', 'buildCmd' => 'go build -o bin/app .', 'startCmd' => './bin/app']);
unset(pm_Domain::$all[45]);
// serverWebhook: the helper is asked once, then the remembered answer serves.
pm_Settings::$values[Modules_Runway_Settings::SERVER_WEBHOOK_KEY] = null;
pm_Settings::$values[Modules_Runway_Settings::SERVER_WEBHOOK_ASKED_KEY] = null;
reset_calls();
check(get('app', ['site_id' => 42])['data']['serverWebhook'] === false && in_array('server-notifications', pm_ApiCli::commands(), true),
    'serverWebhook: unknown at first, so the helper is asked');
reset_calls();
check(get('app', ['site_id' => 42])['data']['serverWebhook'] === false && !in_array('server-notifications', pm_ApiCli::commands(), true),
    'serverWebhook: afterwards the remembered answer serves, without a helper call');
check(Modules_Runway_Settings::update(['serverNotifications' => ['notifications' => true, 'notification_url' => 'https://example.test/hook']]) === [],
    'The server-wide webhook saves');
reset_calls();
check(get('app', ['site_id' => 42])['data']['serverWebhook'] === true && !in_array('server-notifications', pm_ApiCli::commands(), true),
    'serverWebhook follows a save of the settings');
pm_ApiCli::$webhook = false;
Modules_Runway_Settings::serverNotifications();
check(Modules_Runway_Settings::serverWebhookEnabled() === false, 'serverWebhook follows every status answer of the helper');
// A helper that cannot answer: unknown and off, and it is not asked again with every request.
pm_Settings::$values[Modules_Runway_Settings::SERVER_WEBHOOK_KEY] = null;
pm_Settings::$values[Modules_Runway_Settings::SERVER_WEBHOOK_ASKED_KEY] = null;
pm_ApiCli::$fail['server-notifications'] = ['error' => 'no'];
reset_calls();
$asked = time();
check(Modules_Runway_Settings::serverWebhookEnabled() === false && pm_Settings::get(Modules_Runway_Settings::SERVER_WEBHOOK_KEY) === null
    && pm_ApiCli::commands() === ['server-notifications'], 'A helper that cannot answer leaves it unknown (and off)');
check((int)pm_Settings::get(Modules_Runway_Settings::SERVER_WEBHOOK_ASKED_KEY) >= $asked, 'The time of the question is remembered');
reset_calls();
check(get('app', ['site_id' => 42])['data']['serverWebhook'] === false && Modules_Runway_Settings::serverWebhookEnabled() === false
    && !in_array('server-notifications', pm_ApiCli::commands(), true), 'Within the retry time an unanswered question is not repeated');
pm_Settings::set(Modules_Runway_Settings::SERVER_WEBHOOK_ASKED_KEY, (string)(time() - Modules_Runway_Settings::SERVER_WEBHOOK_RETRY));
reset_calls();
check(Modules_Runway_Settings::serverWebhookEnabled() === false && pm_ApiCli::commands() === ['server-notifications'], 'After the retry time the helper is asked again');
pm_Settings::set(Modules_Runway_Settings::SERVER_WEBHOOK_ASKED_KEY, (string)(time() + 86400));
reset_calls();
check(Modules_Runway_Settings::serverWebhookEnabled() === false && pm_ApiCli::commands() === ['server-notifications'], 'A time in the future does not silence the question');
unset(pm_ApiCli::$fail['server-notifications']);
pm_ApiCli::$webhook = true;
pm_Settings::set(Modules_Runway_Settings::SERVER_WEBHOOK_ASKED_KEY, (string)(time() - Modules_Runway_Settings::SERVER_WEBHOOK_RETRY));
reset_calls();
check(Modules_Runway_Settings::serverWebhookEnabled() === true && pm_ApiCli::commands() === ['server-notifications'], 'The helper that answers again is believed');
reset_calls();
check(Modules_Runway_Settings::serverWebhookEnabled() === true && pm_ApiCli::$calls === [], 'And its answer is remembered');
pm_ApiCli::$webhook = false;
Modules_Runway_Settings::serverNotifications();

// ---------------------------------------------------------------------------------------------
// 7. The error envelope: code and params where a client reacts to the kind
// ---------------------------------------------------------------------------------------------
pm_ApiCli::$fail['app-apply'] = ['error' => 'A deployment is running for this application. Wait until it finishes, then save again.', 'code' => 'deployment_running'];
$answer = save(['healthPath' => '/busy', 'apply' => 'auto']);
check($answer === ['status' => 'error', 'errors' => ['errorDeploymentRunning'], 'code' => 'deployment_running', 'params' => []],
    'A save during a deployment is refused with the localized sentence and code deployment_running');
check(strpos($GLOBALS['lastJson'], '"params":{}') !== false, 'params is a JSON object, also when empty');
unset(pm_ApiCli::$fail['app-apply']);
foreach (['operation_in_progress' => 'errorOperationInProgress', 'stopped_meanwhile' => 'errorStoppedMeanwhile'] as $code => $sentence) {
    pm_ApiCli::$fail['app-action'] = ['error' => 'English text of the helper', 'code' => $code];
    $answer = post('app/control', ['site_id' => 42, 'op' => 'restart']);
    check($answer['errors'] === [$sentence] && $answer['code'] === $code, "The helper's $code reaches the client with the panel's sentence");
}
pm_ApiCli::$fail['app-action'] = ['error' => 'The application root is not empty', 'code' => 'not_empty'];
$answer = post('app/control', ['site_id' => 42, 'op' => 'restart']);
check($answer === ['status' => 'error', 'errors' => ['The application root is not empty']], 'A helper error in English carries no code: it is a technical detail');
$answer = post('bulk-control', ['site_ids' => [42, 999], 'op' => 'restart'])['data'];
check($answer['results'][0]['ok'] === false && $answer['results'][0]['code'] === null && $answer['failed'] === 2,
    'Bulk rows carry the code of their refusal, null without one');
check($answer['results'][1] === ['site_id' => 999, 'domain' => '#999', 'ok' => false, 'error' => 'errorNoDomain', 'code' => 'not_found'],
    'The bulk row of an unknown domain: the panel\'s sentence and the code not_found, not Plesk\'s English text');
pm_ApiCli::$fail['app-action'] = ['error' => 'x', 'code' => 'deployment_running'];
check(post('bulk-control', ['site_ids' => [42], 'op' => 'restart'])['data']['results'][0]['code'] === 'deployment_running', 'A bulk row names a running deployment');
unset(pm_ApiCli::$fail['app-action']);
pm_ApiCli::$fail['operations'] = ['error' => 'x', 'code' => 'deployment_running'];
check(post('app/operations', ['site_id' => 42, 'action' => 'save', 'options' => ['history' => true]])['code'] === 'deployment_running',
    'The save of operations is refused the same way');
unset(pm_ApiCli::$fail['operations']);
pm_ApiCli::$fail['schedules'] = ['error' => 'x', 'code' => 'deployment_running'];
check(post('app/schedules', ['site_id' => 42, 'action' => 'run', 'index' => 0])['code'] === 'deployment_running', 'And so are scheduled tasks');
unset(pm_ApiCli::$fail['schedules']);
check(get('app', ['site_id' => 999]) === ['status' => 'error', 'errors' => ['errorNoDomain'], 'code' => 'not_found', 'params' => []],
    'An unknown domain: code not_found');
check(get('app')['code'] === 'not_found', 'No domain at all: code not_found');
$empty = new pm_Domain(46, 'empty.example.test');
foreach ([['app/control', ['op' => 'start']], ['app/task', ['command' => 'true']], ['app/fetch', ['url' => 'https://example.test/a']],
             ['app/operations', ['action' => 'status']], ['app/schedules', ['action' => 'save', 'schedules' => []]], ['app/isolation', ['options' => []]]] as $call) {
    $answer = post($call[0], ['site_id' => 46] + $call[1]);
    check($answer['status'] === 'error' && $answer['errors'] === ['errorNotConfigured'] && $answer['code'] === 'not_configured',
        "{$call[0]} of a domain without an application: code not_configured");
}
pm_Session::$client->admin = false;
pm_Session::$client->domains = [42];
// A customer must not learn which domain ids exist: another account's domain answers exactly
// like an unknown one, for every route and in a bulk row (which never names it).
check(get('app', ['site_id' => 46]) === get('app', ['site_id' => 999])
    && get('app', ['site_id' => 46]) === ['status' => 'error', 'errors' => ['errorNoDomain'], 'code' => 'not_found', 'params' => []],
    'A domain of another account answers like an unknown one: code not_found');
foreach ([['app/status', null], ['app/save', ['healthPath' => '/x', 'apply' => 'auto']], ['app/control', ['op' => 'start']]] as $call) {
    $answers = [];
    foreach ([46, 999] as $id) {
        $answers[] = $call[1] === null ? get($call[0], ['site_id' => $id]) : post($call[0], ['site_id' => $id] + $call[1]);
    }
    check($answers[0] === $answers[1] && $answers[0]['code'] === 'not_found', "{$call[0]} of a foreign domain answers like an unknown one");
}
$answer = post('bulk-control', ['site_ids' => [46, 999], 'op' => 'restart'])['data'];
check($answer['results'][0] === ['site_id' => 46, 'domain' => '#46', 'ok' => false, 'error' => 'errorNoDomain', 'code' => 'not_found']
    && $answer['results'][1]['code'] === 'not_found' && strpos($GLOBALS['lastJson'], 'empty.example.test') === false,
    'A bulk row of a foreign domain is not found and does not carry its name');
// The user's own domain without Runway's permission: that is a denial, and it may be named.
pm_Session::$client->permission = false;
check(get('app', ['site_id' => 42]) === ['status' => 'error', 'errors' => ['errorAccessDenied'], 'code' => 'access_denied', 'params' => []],
    'An own domain without the permission: code access_denied');
$answer = post('bulk-control', ['site_ids' => [42], 'op' => 'restart'])['data']['results'][0];
check($answer['code'] === 'access_denied' && $answer['domain'] === 'app.example.test', 'Its bulk row is denied and names the domain');
pm_Session::$client->permission = true;
foreach (['toolchains', 'settings', 'metrics', 'job', 'update'] as $path) {
    $answer = get($path);
    check($answer['status'] === 'error' && $answer['code'] === 'access_denied', "The administrator endpoint $path refuses a customer with code access_denied");
}
check(post('app/isolation', ['site_id' => 42, 'options' => []])['code'] === 'access_denied', 'A customer cannot write the isolation policy');
$answer = save(['healthPath' => 'bad path']);
check($answer['status'] === 'error' && isset($answer['errors']['healthPath']) && !array_key_exists('code', $answer), 'A plain field error has no code');
pm_Session::$client->admin = true;
unset(pm_Domain::$all[46]);

// ---------------------------------------------------------------------------------------------
// 8. api/overview: the row fields, server=0 and server_only=1
// ---------------------------------------------------------------------------------------------
$second = new pm_Domain(47, 'worker.example.test');
$second->setSetting(Modules_Runway_App::SETTING_KEY, json_encode(['enabled' => true, 'runtime' => 'go', 'listen' => 'none', 'mode' => 'worker']));
$third = new pm_Domain(48, 'off.example.test');
$third->setSetting(Modules_Runway_App::SETTING_KEY, json_encode(['enabled' => false, 'runtime' => 'go']));
set_marker($domain, 'build', ['buildCmd']);
set_marker($third, 'restart', ['env']);
$process = function ($name, $state, $sub = 'running', $enabled = true) {
    return ['name' => $name, 'enabled' => $enabled, 'active_state' => $state, 'sub_state' => $sub];
};
pm_ApiCli::$apps = [
    ['domain_id' => 42, 'active_state' => 'active', 'result' => 'success', 'start_limit_hit' => false, 'stopped' => false, 'processes' => [
        $process('queue', 'failed', 'failed'), $process('mailer', 'active'), $process('cron', 'inactive', 'dead', false),
        $process('retry', 'activating', 'auto-restart'), $process('boot', 'activating', 'start'), $process('halt', 'deactivating', 'stop-sigterm')]],
    ['domain_id' => 47, 'active_state' => 'failed', 'result' => 'oom-kill', 'start_limit_hit' => true, 'stopped' => false,
        'processes' => [$process('queue', 'inactive', 'dead')]],
    ['domain_id' => 48, 'active_state' => 'inactive', 'result' => 'success', 'start_limit_hit' => false, 'stopped' => true, 'processes' => []],
];
reset_calls();
$overview = get('overview')['data'];
check(pm_ApiCli::commands() === ['apps-list', 'info'] && $overview['server']['os'] === 'Test OS 1', 'The full overview reads the applications and the server');
$byId = array_column($overview['apps'], null, 'domainId');
check($byId[42]['result'] === 'success' && $byId[42]['startLimitHit'] === false && $byId[42]['stopped'] === false
    && $byId[42]['processesFailed'] === ['count' => 2, 'names' => ['queue', 'retry']] && $byId[42]['pending'] === 'build',
    'A running row: the enabled processes that do not run (a starting or stopping one is not counted) and the pending level');
check($byId[47]['result'] === 'oom-kill' && $byId[47]['startLimitHit'] === true && $byId[47]['state'] === 'failed'
    && $byId[47]['processesFailed'] === ['count' => 0, 'names' => []] && $byId[47]['pending'] === null,
    'A failed row: the result of the unit and the start limit; its processes stopped with it');
check($byId[48]['stopped'] === true && $byId[48]['state'] === 'disabled' && $byId[48]['pending'] === null, 'A disabled row reports no pending marker');
// The application root (the home's search finds an application by it) and, for a domain without an
// application, the application limit of its subscription (A11 on the home's "Add application").
$plain = new pm_Domain(49, 'plain.example.test');
$stored = json_decode($domain->getSetting(Modules_Runway_App::SETTING_KEY), true);
$enabled = count(array_filter([42, 47, 48], function ($id) {
    $config = json_decode(pm_Domain::$all[$id]->getSetting(Modules_Runway_App::SETTING_KEY), true);
    return !empty($config['enabled']);
}));
$overview = get('overview', ['server' => '0'])['data'];
$byId = array_column($overview['apps'], null, 'domainId');
check($byId[42]['appRoot'] === (isset($stored['appRoot']) && $stored['appRoot'] !== '' ? $stored['appRoot'] : 'apps/app.example.test')
    && $byId[48]['appRoot'] === 'apps/off.example.test' && $byId[49]['appRoot'] === null,
    'A row carries the application root (the stored one, else the default); a domain without an application none');
check(array_column($overview['apps'], 'appLimit') === [null, null, null, null], 'Without a limit no row has appLimit');
Modules_Runway_Settings::set('maxAppsPerSubscription', 3);
$overview = get('overview', ['server' => '0'])['data'];
$byId = array_column($overview['apps'], null, 'domainId');
check($byId[49]['appLimit'] === ['max' => 3, 'used' => $enabled] && $byId[42]['appLimit'] === null && $byId[48]['appLimit'] === null,
    'A domain without an application gets the limit of its subscription and the enabled applications of its system user');
Modules_Runway_Settings::set('planPolicies', true);
$plain->limits['app_count'] = 0;
$overview = get('overview', ['server' => '0'])['data'];
$byId = array_column($overview['apps'], null, 'domainId');
check($byId[49]['appLimit'] === ['max' => 0, 'used' => $enabled], 'A plan that allows no application: the limit is 0');
// More domains without an application in the same subscription (system user): the limit of the
// plan is read once per subscription and poll, not once per domain.
$extra = [new pm_Domain(50, 'free1.example.test'), new pm_Domain(51, 'free2.example.test')];
pm_Domain::$limitReads = [];
$overview = get('overview', ['server' => '0'])['data'];
$byId = array_column($overview['apps'], null, 'domainId');
check(pm_Domain::$limitReads === ['app_count'] && $byId[50]['appLimit'] === ['max' => 0, 'used' => $enabled]
    && $byId[51]['appLimit'] === $byId[49]['appLimit'], 'The application limit is read once per subscription, and every free domain of it carries it');
unset(pm_Domain::$all[50], pm_Domain::$all[51]);
Modules_Runway_Settings::set('planPolicies', false);
Modules_Runway_Settings::set('maxAppsPerSubscription', 0);
unset(pm_Domain::$all[49]);
reset_calls();
$overview = get('overview', ['server' => '0'])['data'];
check(pm_ApiCli::commands() === ['apps-list'] && $overview['server'] === null && count($overview['apps']) === 3, 'server=0 skips the server facts');
reset_calls();
$overview = get('overview', ['server_only' => '1']);
check(pm_ApiCli::commands() === ['info'] && $overview['data']['server']['arch'] === 'x86_64' && !array_key_exists('apps', $overview['data'])
    && $overview['data']['errors'] === [], 'server_only=1 answers the server facts alone and reads no application');
pm_Session::$client->admin = false;
reset_calls();
$overview = get('overview', ['server_only' => '1'])['data'];
check(pm_ApiCli::$calls === [] && $overview === ['server' => null, 'errors' => []], 'A customer gets no server facts and no helper call');
pm_Session::$client->admin = true;
$domain->setSetting(Modules_Runway_App::PENDING_KEY, '');
unset(pm_Domain::$all[47], pm_Domain::$all[48]);

// ---------------------------------------------------------------------------------------------
// 9. api/app/logs and api/app/log-download: the process filter
// ---------------------------------------------------------------------------------------------
save(['workers' => [['name' => 'queue', 'command' => './queue'], ['name' => 'mailer', 'command' => './mailer', 'enabled' => false]]]);
reset_calls();
$logs = get('app/logs', ['site_id' => 42])['data'];
check($logs === ['log' => 'log of every unit', 'kind' => 'app', 'process' => null] && !array_key_exists('process', pm_ApiCli::last('app-logs')),
    'Without process the helper merges every unit, as before');
foreach (['web', 'queue', 'mailer'] as $name) {
    $logs = get('app/logs', ['site_id' => 42, 'process' => $name])['data'];
    check($logs['process'] === $name && pm_ApiCli::last('app-logs')['process'] === $name, "process=$name reaches the helper");
}
foreach (['nobody', 'Queue', '../x', 'queue mailer'] as $name) {
    reset_calls();
    $answer = get('app/logs', ['site_id' => 42, 'process' => $name]);
    check($answer['status'] === 'error' && $answer['errors'] === ['process' => ['errorInvalidValue']] && !in_array('app-logs', pm_ApiCli::commands(), true),
        "An unknown process ($name) is a field error and never reaches the helper");
}
get('app/logs', ['site_id' => 42, 'kind' => 'deploy', 'process' => 'queue']);
check(!array_key_exists('process', pm_ApiCli::last('app-logs')) && pm_ApiCli::last('app-logs')['kind'] === 'deploy', 'The deployment log has no processes');
check(get('app/logs', ['site_id' => 42, 'process' => ''])['data']['process'] === null, 'An empty process means every unit');

// ---------------------------------------------------------------------------------------------
// 10. uiState(): the rows the frontend's status model shares (tests/frontend/fixtures/stateRows.json)
// ---------------------------------------------------------------------------------------------
$shared = json_decode(file_get_contents(dirname(__DIR__) . '/frontend/fixtures/stateRows.json'), true);
check(is_array($shared) && count($shared['rows']) >= 18, 'The shared state rows must be readable');
$states = [];
foreach ($shared['rows'] as $row) {
    check(Modules_Runway_App::uiState($row['config'], $row['helper']) === $row['state'], "uiState of the row \"{$row['name']}\" must be {$row['state']}");
    $states[$row['state']] = true;
}
check(array_keys($states) === ['notConfigured', 'disabled', 'suspended', 'tampered', 'starting', 'stopping', 'failed', 'stopped', 'running'],
    'The rows cover every state, in the order the first match wins');

echo "PHP save/apply, pending, error code, overview and log filter contracts passed.\n";
