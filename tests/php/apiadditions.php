<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.
// Pure fixtures of the API additions A4, A5 and A12 to A14 (docs/DESIGN.md section 6;
// docs/UI-REDESIGN.md section 7.4): the interface preferences of an account (api/prefs and the
// prefs of api/context), the inspection of another folder (api/app?app_root=), the limit defaults
// and overrides, the ranges of the number fields (fieldLimits) and domain names instead of ids,
// through the real library classes and the real ApiController. No Plesk server and no helper
// process: Plesk's classes are stand-ins (tests/php/saveapply.php has the same ones), and the
// helper is a scripted answer behind pm_ApiCli::callSbin().

class pm_Settings
{
    public static $values = [];
    public static function get($key, $default = null) { return array_key_exists($key, self::$values) ? self::$values[$key] : $default; }
    public static function set($key, $value)
    {
        if ($value === null) {
            unset(self::$values[$key]);
        } else {
            self::$values[$key] = $value;
        }
    }
    public static function clean($prefix = '')
    {
        foreach (array_keys(self::$values) as $key) {
            if (strpos($key, $prefix) === 0) {
                unset(self::$values[$key]);
            }
        }
    }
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
    public static function init($id) {}
}
interface EventListener {}
class pm_Client
{
    /** @var pm_Client[] id => client: what getByClientId() and getAll() know */
    public static $all = [];
    public $id;
    /** @var array Extension settings of the client (Plesk keeps them in its client parameters) */
    public $settings = [];
    public function __construct($id = 1, $admin = true)
    {
        $this->id = $id;
        $this->admin = $admin;
        self::$all[$id] = $this;
    }
    public function getId() { return $this->id; }
    /**
     * @var array|null What Plesk's cache of the request holds, when it differs from the stored
     *                 settings (another request stored meanwhile): getSetting() answers from it
     */
    public $stale = null;
    /** @var int Calls of deleteSettings() */
    public static $deletes = 0;
    public function getSetting($key, $default = null)
    {
        $settings = $this->stale !== null ? $this->stale : $this->settings;
        return array_key_exists($key, $settings) ? $settings[$key] : $default;
    }
    /** Removes the settings whose name starts with the prefix (Plesk's pm_Client::deleteSettings()). */
    public function deleteSettings($prefix = '')
    {
        self::$deletes++;
        foreach (array_keys($this->settings) as $key) {
            if (strpos($key, $prefix) === 0) {
                unset($this->settings[$key]);
            }
        }
    }
    public function setSetting($key, $value)
    {
        if ($value === null) {
            unset($this->settings[$key]);
        } else {
            $this->settings[$key] = (string)$value;
        }
    }
    public static function getByClientId($id)
    {
        if (!isset(self::$all[$id])) {
            throw new pm_Exception('Client not found');
        }
        return self::$all[$id];
    }
    public static function getAll() { return array_values(self::$all); }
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
}
class pm_Session
{
    public static $client;
    /** @var bool An administrator is logged in as the client of the session */
    public static $impersonated = false;
    public static function getClient() { return self::$client; }
    public static function isImpersonated() { return self::$impersonated; }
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
    /** @var string The home directory of every domain */
    public static $homePath = '/srv/customer';
    public function getHomePath() { return self::$homePath; }
    public function getDocumentRoot() { return '/srv/customer/httpdocs'; }
    public function getSysUserLogin() { return 'customer'; }
    public function getClient() { return pm_Session::getClient(); }
    public function getSetting($key, $default = '') { return isset($this->settings[$key]) ? $this->settings[$key] : $default; }
    public function setSetting($key, $value) { $this->settings[$key] = $value; }
    public function getLimit($key) { return array_key_exists($key, $this->limits) ? $this->limits[$key] : false; }
    public function hasPermission($key) { return !empty($this->permissions[$key]); }
    public function hasHosting() { return true; }
    public function isActive() { return $this->active; }
    public static function getAllDomains() { return array_values(self::$all); }
    public static function getByName($name)
    {
        foreach (self::$all as $domain) {
            if (strtolower($domain->name) === strtolower((string)$name)) {
                return $domain;
            }
        }
        throw new pm_Exception("Can not find domain by name '$name'");
    }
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
    /** @var string[] Folders (relative to the home directory) that are, or lie below, a symbolic link */
    public static $links = [];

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
        // The helper's check of a typed folder (app-page "no_links"), before it reads anything.
        if ($command === 'app-page' && !empty($payload['no_links']) && in_array($payload['app_root'], self::$links, true)) {
            return ['stdout' => json_encode(['ok' => false, 'error' => 'The application root must not be a symbolic link', 'code' => 'app_root_link']), 'stderr' => ''];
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
                // The inspection describes the folder it was given (the helper's app-page).
                return ['status' => self::$status, 'config' => ['env' => self::$env], 'toolchains' => [],
                    'defaults' => ['go' => ['build_cmd' => 'go build -o bin/app ./' . basename($payload['app_root']), 'start_cmd' => './bin/app']],
                    'inspect' => ['exists' => true, 'path' => '/srv/customer/' . $payload['app_root'], 'home' => '/srv/customer',
                        'document_root' => strpos($payload['app_root'], 'httpdocs/') === 0 ? 'httpdocs' : null,
                        'public_dirs' => ['go' => ['public'], 'php' => ['public', 'web']]],
                    'build_deps' => []];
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
$listener = require $root . 'library/EventListener.php';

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

$admin = new pm_Client(1, true);
$customer = new pm_Client(2, false);
$other = new pm_Client(3, false);
pm_Session::$client = $admin;
pm_ApiCli::$runtimes = [['key' => 'go', 'label' => 'Go', 'toolchain' => 'none', 'version_re' => '', 'hint' => '', 'docs_url' => '',
    'default_listen' => 'tcp', 'supports_build' => true, 'install_help' => '']];
$domain = new pm_Domain(42, 'app.example.test');
$foreign = new pm_Domain(77, 'foreign.example.test');
$customer->domains = [42];
$other->domains = [77];
/** The stored limits of a domain, decoded (null: none stored). */
function stored_limits(pm_Domain $domain)
{
    $raw = $domain->getSetting(Modules_Runway_App::LIMITS_KEY, '');
    return $raw === '' ? null : json_decode($raw, true);
}
/** The errors of a refused answer, or a note that it was not refused. */
function refused(array $answer)
{
    return $answer['status'] === 'error' ? $answer['errors'] : ['not refused' => [json_encode($answer)]];
}
$none = ['view' => null, 'homeShortcuts' => null, 'pageSize' => null, 'confirmRestart' => null, 'serverSetup' => null, 'checklist' => null];

// ---------------------------------------------------------------------------------------------
// 1. A4: api/prefs and the prefs of api/context
// ---------------------------------------------------------------------------------------------
$answer = get('prefs');
check($answer['status'] === 'success' && $answer['data'] === $none, 'An account that never chose has every key, each null');
check(strpos($GLOBALS['lastJson'], '"data":{"view":null,') !== false, 'The preferences are a JSON object in the documented order');
$context = get('context')['data'];
check($context['prefs'] === $none && $context['prefsReadOnly'] === false, 'api/context carries the same preferences, writable');
check(preg_match('/^[0-9a-f]{24}$/', $context['userKey']) === 1 && $context['userKey'] === Modules_Runway_Prefs::userKey($admin),
    'userKey is an opaque hash of the client id, the same in every session');
check(pm_ApiCli::commands() === ['runtimes'], 'Reading the preferences never starts the helper');
// The addresses the frontend may need include the wizard's route (WP4.1, /add).
check($context['urls']['add'] === '/modules/runway/index.php/add' && $context['urls']['domain'] === '/modules/runway/index.php/domain',
    'api/context names the "Add application" page next to the application page');

$answer = post('prefs', ['view' => 'advanced']);
check($answer['status'] === 'success' && $answer['data'] === array_merge($none, ['view' => 'advanced']), 'A choice is stored and answered');
check($admin->settings === ['uiPrefs.view' => '"advanced"'], 'Only the chosen key is stored, as a client setting of its own (JSON)');
check(get('prefs')['data']['view'] === 'advanced' && get('context')['data']['prefs']['view'] === 'advanced', 'It is read back');

// Unknown keys and values: a field error, and nothing is stored (also not the valid key next to it).
foreach ([
    [['view' => 'expert'], ['view']],
    [['view' => 'simple', 'theme' => 'dark'], ['theme']],
    [['pageSize' => '50'], ['pageSize']],
    [['pageSize' => 30], ['pageSize']],
    [['confirmRestart' => 'false'], ['confirmRestart']],
    [['confirmRestart' => 0], ['confirmRestart']],
    [['checklist' => ['hidden']], ['checklist']],
    [['view' => 'simple', '../x' => 1], ['prefs']],
    [['advanced'], ['prefs']],
] as $case) {
    $answer = post('prefs', $case[0]);
    check(array_keys(refused($answer)) === $case[1] && $answer['errors'][$case[1][0]] === ['errorPrefs'],
        'Refused with a field error: ' . json_encode($case[0]));
    check($admin->settings === ['uiPrefs.view' => '"advanced"'], 'A refused request stores nothing: ' . json_encode($case[0]));
}
$many = [];
for ($i = 0; $i < 40; $i++) {
    $many['k' . $i] = 1;
}
check(array_keys(refused(post('prefs', $many))) === ['prefs'], 'A request with too many keys is refused at once');

$answer = post('prefs', ['pageSize' => 50, 'confirmRestart' => false, 'checklist' => 'hidden']);
check($answer['data'] === ['view' => 'advanced', 'homeShortcuts' => null, 'pageSize' => 50, 'confirmRestart' => false, 'serverSetup' => null, 'checklist' => 'hidden'],
    'Several keys at once; false stays false and a number stays a number');
check(strpos($GLOBALS['lastJson'], '"pageSize":50,"confirmRestart":false') !== false, 'JSON types are kept');
check($admin->settings === ['uiPrefs.view' => '"advanced"', 'uiPrefs.pageSize' => '50', 'uiPrefs.confirmRestart' => 'false', 'uiPrefs.checklist' => '"hidden"'],
    'Each key in its own setting');
$answer = post('prefs', ['confirmRestart' => null, 'checklist' => null]);
check($answer['data']['confirmRestart'] === null && $answer['data']['checklist'] === null && $answer['data']['pageSize'] === 50,
    'null forgets a choice (the restart question follows the mode again)');
check($admin->settings === ['uiPrefs.view' => '"advanced"', 'uiPrefs.pageSize' => '50'], 'A forgotten choice leaves no setting');
check(post('prefs', [])['data'] === get('prefs')['data'], 'An empty request changes nothing');

// Requests at once: each writes its own keys only. Plesk answers getSetting() from a cache that it
// fills before the API runs, so a request does not see what another one stored meanwhile; with
// one setting per key nothing it did not send is written back.
$cached = $admin->settings;
$admin->stale = $cached;
$admin->settings['uiPrefs.homeShortcuts'] = '"hidden"';
$answer = post('prefs', ['view' => 'simple']);
$admin->stale = null;
check($answer['data']['view'] === 'simple' && $answer['data']['homeShortcuts'] === null, 'The answer: the request\'s own key as stored, the others as it read them');
check($admin->settings === ['uiPrefs.view' => '"simple"', 'uiPrefs.pageSize' => '50', 'uiPrefs.homeShortcuts' => '"hidden"'],
    'The key another request stored meanwhile is kept');
check(get('prefs')['data']['homeShortcuts'] === 'hidden', 'and read by the next request');
post('prefs', ['view' => 'advanced', 'homeShortcuts' => null]);

// One account never reads another's.
pm_Session::$client = $customer;
check(get('prefs')['data'] === $none, 'Another account reads its own (none), not the administrator\'s');
$customerContext = get('context')['data'];
check($customerContext['userKey'] !== $context['userKey'] && $customerContext['prefs'] === $none && $customerContext['isAdmin'] === false,
    'Another account has another userKey');
check(post('prefs', ['view' => 'simple', 'homeShortcuts' => 'hidden'])['data']['homeShortcuts'] === 'hidden', 'A customer stores its own choices');
check($customer->settings === ['uiPrefs.view' => '"simple"', 'uiPrefs.homeShortcuts' => '"hidden"'], 'In its own client settings');
pm_Session::$client = $admin;
check(get('prefs')['data']['view'] === 'advanced' && get('prefs')['data']['homeShortcuts'] === null, 'The administrator\'s choices are untouched');

// Logged in as the customer: the customer's preferences, read-only.
pm_Session::$client = $customer;
pm_Session::$impersonated = true;
$impersonated = get('context')['data'];
check($impersonated['prefs']['homeShortcuts'] === 'hidden' && $impersonated['prefsReadOnly'] === true
    && $impersonated['userKey'] === $customerContext['userKey'], 'Logged in as the customer: the customer\'s preferences, read-only');
$answer = post('prefs', ['view' => 'advanced', 'homeShortcuts' => null]);
check($answer['status'] === 'success' && $answer['data']['view'] === 'simple' && $answer['data']['homeShortcuts'] === 'hidden',
    'The write is ignored: the answer is the customer\'s unchanged preferences, no error');
check($customer->settings === ['uiPrefs.view' => '"simple"', 'uiPrefs.homeShortcuts' => '"hidden"'], 'Nothing is stored for the customer');
check(array_keys(refused(post('prefs', ['view' => 'expert']))) === ['view'], 'A wrong request is still refused');
pm_Session::$impersonated = false;
check(get('prefs')['data']['view'] === 'simple', 'The customer sees afterwards what the customer chose');

// Stored values that are not the JSON of an allowed value hold no choice.
$customer->settings = ['uiPrefs.view' => 'advanced', 'uiPrefs.pageSize' => '"50"', 'uiPrefs.confirmRestart' => '0', 'uiPrefs.checklist' => '"maybe"',
    'uiPrefs.serverSetup' => '"' . str_repeat('x', 80) . '"', 'uiPrefs.homeShortcuts' => '"hidden"', 'uiPrefs.theme' => '"dark"'];
check(get('prefs')['data'] === array_merge($none, ['homeShortcuts' => 'hidden']), 'A malformed or unknown stored value is dropped, the valid one counts');
check(post('prefs', ['view' => 'simple'])['data']['view'] === 'simple' && $customer->settings['uiPrefs.view'] === '"simple"', 'A write replaces a broken value');
check([Modules_Runway_Prefs::encode('advanced'), Modules_Runway_Prefs::encode(50), Modules_Runway_Prefs::encode(false), Modules_Runway_Prefs::encode(null)]
    === ['"advanced"', '50', 'false', null] && Modules_Runway_Prefs::decode('pageSize', '100') === 100 && Modules_Runway_Prefs::decode('confirmRestart', 'true') === true
    && Modules_Runway_Prefs::decode('pageSize', '"100"') === null && Modules_Runway_Prefs::decode('theme', '"dark"') === null,
    'encode() and decode(): JSON of the allowed values only');
$customer->settings = [];
pm_Session::$client = $admin;

// Removed with the client, and on uninstall (the fallback settings too).
pm_Session::$client = $customer;
post('prefs', ['view' => 'advanced', 'pageSize' => 25]);
pm_Session::$client = $other;
post('prefs', ['pageSize' => 100]);
pm_Session::$client = $admin;
pm_Settings::set('uiPrefs.2.view', '"simple"');
pm_Settings::set('uiPrefs.20.view', '"simple"');
pm_Settings::set('uiPrefsKeep', 'x');
$customer->settings['other'] = 'kept';
$listener->handleEvent('client', 2, 'client_delete', [], []);
check($customer->settings === ['other' => 'kept'] && pm_Settings::get('uiPrefs.2.view') === null, 'A deleted customer loses its preferences (and nothing else)');
check($other->settings === ['uiPrefs.pageSize' => '100'] && $admin->settings !== [] && pm_Settings::get('uiPrefs.20.view') === '"simple"', 'Nobody else does');
check(in_array('client_delete', $listener->filterActions(), true) && in_array('reseller_delete', $listener->filterActions(), true),
    'The listener hears deleted customers and resellers');
pm_Settings::set('uiPrefs.3.pageSize', '50');
pm_Client::$deletes = 0;
Modules_Runway_Prefs::forgetAll();
check($admin->settings === [] && $other->settings === [] && $customer->settings === ['other' => 'kept'] && pm_Settings::get('uiPrefs.3.pageSize') === null
    && pm_Settings::get('uiPrefs.20.view') === null && pm_Settings::get('uiPrefsKeep') === 'x', 'Uninstall removes every account\'s preferences and nothing else');
check(pm_Client::$deletes === 2, 'Only the clients with a choice get a write (one prefix delete each)');
unset($customer->settings['other']);
reset_calls();

// Five processes write one key each at once, through the real update(), against a client whose
// settings the processes share and of which each process reads a copy when it starts, as Plesk's
// cache of a request does (tests/php/prefs-writer.php): every key is kept, every answer holds its value.
$work = sys_get_temp_dir() . '/runway-prefs-' . getmypid();
@mkdir($work, 0700, true);
$store = $work . '/client.json';
file_put_contents($store, '{}');
$bodies = [['view' => 'advanced'], ['pageSize' => 50], ['checklist' => 'hidden'], ['homeShortcuts' => 'hidden'], ['confirmRestart' => false]];
$children = [];
foreach ($bodies as $body) {
    $pipes = [];
    $process = proc_open([PHP_BINARY, __DIR__ . '/prefs-writer.php', $store, json_encode($body)], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
    check(is_resource($process), 'A writer process starts');
    $children[] = [$process, $pipes, $body];
}
foreach ($children as $child) {
    list($process, $pipes, $body) = $child;
    $out = stream_get_contents($pipes[1]);
    $err = stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    check(proc_close($process) === 0 && $err === '', 'A writer process ends without an error: ' . $err . $out);
    $answer = json_decode($out, true);
    $key = key($body);
    check(is_array($answer) && $answer[$key] === $body[$key], 'Its answer holds the value it stored: ' . json_encode($body));
}
$rows = json_decode(file_get_contents($store), true);
$kept = [];
foreach (array_keys(Modules_Runway_Prefs::VALUES) as $key) {
    $kept[$key] = Modules_Runway_Prefs::decode($key, isset($rows['uiPrefs.' . $key]) ? $rows['uiPrefs.' . $key] : null);
}
check($kept === ['view' => 'advanced', 'homeShortcuts' => 'hidden', 'pageSize' => 50, 'confirmRestart' => false, 'serverSetup' => null, 'checklist' => 'hidden'],
    'Five writes at once keep every key: ' . json_encode($rows));
unlink($store);
rmdir($work);

// ---------------------------------------------------------------------------------------------
// 2. A13: fieldLimits, the same ranges the validation uses
// ---------------------------------------------------------------------------------------------
$limits = get('context')['data']['fieldLimits'];
check(array_keys($limits) === ['app', 'operations', 'schedules', 'task', 'settings'], 'fieldLimits by endpoint');
check($limits['app']['healthWatchInterval'] === ['min' => 10, 'max' => 3600] && $limits['app']['healthWatchFailures'] === ['min' => 1, 'max' => 20]
    && $limits['app']['proxyTimeout'] === ['min' => 10, 'max' => 3600, 'zero' => true]
    && $limits['app']['readyTimeout'] === ['min' => 5, 'max' => 120] && $limits['app']['drainSeconds'] === ['min' => 0, 'max' => 30]
    && $limits['app']['memoryMb'] === ['min' => 0, 'max' => 1048576], 'The number fields of a save');
check($limits['operations'] === ['history_limit' => ['min' => 1, 'max' => 200], 'min_free_mb' => ['min' => 0, 'max' => 1048576],
    'release_limit' => ['min' => 2, 'max' => 20], 'release_max_mb' => ['min' => 1, 'max' => 1048576]], 'The number options of the operations');
check($limits['schedules'] === ['timeout' => ['min' => 10, 'max' => 21600]] && $limits['task'] === ['timeout' => ['min' => 5, 'max' => 300]],
    'The timeouts of a scheduled task and of a one-off command');
pm_Settings::set('zeroDowntimeMaxReady', 300);
check(get('context')['data']['fieldLimits']['app']['readyTimeout']['max'] === 300, 'The readiness timeout ends at the server\'s cap');
pm_Settings::set('zeroDowntimeMaxReady', null);
// Every bound of a save is exactly what the validation accepts.
$probe = new Modules_Runway_App($domain);
foreach ($limits['app'] as $field => $range) {
    foreach ([[$range['min'], true], [$range['max'], true], [$range['max'] + 1, false]] as $case) {
        $errors = $probe->update([$field => $case[0]], true);
        check(empty($errors[$field]) === $case[1], "$field = {$case[0]} must " . ($case[1] ? 'pass' : 'be refused'));
    }
    if ($range['min'] > 0) {
        $errors = $probe->update([$field => $range['min'] - 1], true);
        check(!empty($errors[$field]), "$field below its minimum must be refused");
    }
}
check(empty($probe->update(['proxyTimeout' => 0], true)['proxyTimeout']) && !empty($probe->update(['proxyTimeout' => 9], true)['proxyTimeout']),
    'proxyTimeout: 0 (off) or 10 to 3600');
$reflect = new ReflectionMethod('Modules_Runway_Settings', 'validateOpsDefaults');
$reflect->setAccessible(true);
foreach ($limits['operations'] as $key => $range) {
    $errors = [];
    $reflect->invokeArgs(null, [[$key => $range['max']], Modules_Runway_Settings::opsDefaults(), &$errors]);
    $high = [];
    $reflect->invokeArgs(null, [[$key => $range['max'] + 1], Modules_Runway_Settings::opsDefaults(), &$high]);
    check($errors === [] && isset($high['ops_' . $key]), "The operations range of $key is the one the validation uses");
}
// The server settings (the cards of the Server page): every bound is what Settings::update() accepts.
check($limits['settings']['portMin'] === ['min' => 1024, 'max' => 65535] && $limits['settings']['buildTimeout'] === ['min' => 60, 'max' => 21600]
    && $limits['settings']['zeroDowntimeMaxDrain'] === ['min' => 0, 'max' => 300] && count($limits['settings']) === 12, 'The ranges of the server settings');
$settingsBefore = Modules_Runway_Settings::all();
foreach ($limits['settings'] as $key => $range) {
    $valid = [$key => $range['max']];
    if ($key === 'portMin') {
        // portMin above portMax is refused on its own; the bound is checked with the largest last port.
        $valid['portMax'] = $range['max'];
    }
    $low = [$key => $range['min']];
    if ($key === 'portMax') {
        $low['portMin'] = $range['min'];
    }
    check(Modules_Runway_Settings::update($valid) === [] && Modules_Runway_Settings::update($low) === []
        && isset(Modules_Runway_Settings::update([$key => $range['max'] + 1])[$key]), "The server setting range of $key is the one the validation uses");
    if ($range['min'] > 0) {
        check(isset(Modules_Runway_Settings::update([$key => $range['min'] - 1])[$key]), "$key below its minimum must be refused");
    }
}
foreach ($settingsBefore as $key => $value) {
    if ($key !== 'opsDefaults') {
        Modules_Runway_Settings::set($key, $value);
    }
}

// ---------------------------------------------------------------------------------------------
// 3. A5: api/app?app_root=
// ---------------------------------------------------------------------------------------------
reset_calls();
$page = get('app', ['site_id' => 42])['data'];
check($page['inspectedRoot'] === 'apps/app.example.test' && pm_ApiCli::last('app-page')['app_root'] === 'apps/app.example.test'
    && !isset(pm_ApiCli::last('app-page')['no_links']), 'Without app_root the stored (or default) root is inspected, as before');
reset_calls();
$answer = get('app', ['site_id' => 42, 'app_root' => ' apps/other/ ']);
check($answer['status'] === 'success' && $answer['data']['inspectedRoot'] === 'apps/other', 'app_root names another folder');
check(pm_ApiCli::commands() === ['app-page'] && pm_ApiCli::last('app-page')['app_root'] === 'apps/other' && pm_ApiCli::last('app-page')['no_links'] === true,
    'One helper call, with the folder and the link check');
check($answer['data']['inspect']['path'] === '/srv/customer/apps/other', 'The inspection describes that folder');
check($answer['data']['defaults']['go']['build_cmd'] === 'go build -o bin/app ./other', 'So do the default commands');
check($answer['data']['documentRootSuggestions'] === ['go' => ['apps/other/public']], 'And the document root suggestions');
check($answer['data']['config']['appRoot'] === 'apps/app.example.test', 'The stored configuration is unchanged');
$answer = get('app', ['site_id' => 42, 'app_root' => 'httpdocs/api']);
check($answer['data']['appRootDocumentRoot']['path'] === 'httpdocs' && $page['appRootDocumentRoot'] === null,
    'appRootDocumentRoot describes the inspected folder');
$answer = get('app', ['site_id' => 42, 'app_root' => '/srv/customer/apps/pasted']);
check($answer['status'] === 'success' && $answer['data']['inspectedRoot'] === 'apps/pasted', 'An absolute path inside the home directory is taken relative to it');
// A home directory below a symbolic link (/var/www/vhosts as a link): a path pasted with the link
// resolved lies inside it as well; the rest of the resolved tree is still outside.
$tree = realpath(sys_get_temp_dir()) . '/runway-home-' . getmypid();
@mkdir($tree . '/real/customer', 0700, true);
@mkdir($tree . '/real/other', 0700, true);
symlink($tree . '/real', $tree . '/vhosts');
pm_Domain::$homePath = $tree . '/vhosts/customer';
foreach ([$tree . '/real/customer/apps/pasted' => 'apps/pasted', $tree . '/vhosts/customer/apps/typed' => 'apps/typed'] as $value => $relative) {
    $answer = get('app', ['site_id' => 42, 'app_root' => $value]);
    check($answer['status'] === 'success' && $answer['data']['inspectedRoot'] === $relative, 'Inside the home directory, either spelling: ' . $value);
}
foreach ([$tree . '/real/other/apps', $tree . '/real/customer', $tree . '/real', $tree . '/real/customerx/apps'] as $value) {
    reset_calls();
    check(refused(get('app', ['site_id' => 42, 'app_root' => $value])) === ['app_root' => ['errorAppRoot']] && pm_ApiCli::$calls === [],
        'Outside the home directory with its link resolved as well: ' . $value);
}
pm_Domain::$homePath = '/srv/customer';
unlink($tree . '/vhosts');
rmdir($tree . '/real/customer');
rmdir($tree . '/real/other');
rmdir($tree . '/real');
rmdir($tree);
check(!isset($domain->settings[Modules_Runway_App::SETTING_KEY]) && pm_ApiCli::last('app-apply') === null, 'Nothing is stored or applied');
foreach (['../etc', 'apps/../../etc', 'apps/./x', '/etc', '/srv/customerx/app', '/srv/customer', '', '   ', 'a b', "apps/x\ny", 'apps/x;rm'] as $value) {
    reset_calls();
    $answer = get('app', ['site_id' => 42, 'app_root' => $value]);
    check(refused($answer) === ['app_root' => ['errorAppRoot']] && pm_ApiCli::$calls === [],
        'Field error app_root and nothing inspected: ' . json_encode($value));
}
pm_ApiCli::$links = ['apps/linked', 'apps/linked/deeper'];
reset_calls();
$answer = get('app', ['site_id' => 42, 'app_root' => 'apps/linked/deeper']);
check(refused($answer) === ['app_root' => ['errorAppRootLink']] && !isset($answer['code']), 'A symbolic link on the way is a field error');
check(pm_ApiCli::commands() === ['app-page'], 'The helper refused it before reading (its only call)');
reset_calls();
$domain->settings[Modules_Runway_App::SETTING_KEY] = json_encode(['enabled' => false, 'runtime' => 'go', 'appRoot' => 'apps/linked', 'startCmd' => './bin/app']);
check(get('app', ['site_id' => 42])['status'] === 'success' && !isset(pm_ApiCli::last('app-page')['no_links']),
    'The stored application root is inspected as before (no link check)');
unset($domain->settings[Modules_Runway_App::SETTING_KEY]);
pm_ApiCli::$links = [];
// A customer: the own domain, never a foreign one (refused before app_root is looked at).
pm_Session::$client = $customer;
check(get('app', ['site_id' => 42, 'app_root' => 'apps/other'])['data']['inspectedRoot'] === 'apps/other', 'A customer inspects a folder of the own domain');
$unknown = get('app', ['site_id' => 99, 'app_root' => '../x']);
check(get('app', ['site_id' => 77, 'app_root' => '../x']) === $unknown && $unknown['code'] === 'not_found', 'A foreign domain answers like an unknown one, also with app_root');
pm_Session::$client = $admin;

// ---------------------------------------------------------------------------------------------
// 4. A12: limit defaults and overrides
// ---------------------------------------------------------------------------------------------
pm_Settings::set('memoryMb', 1024);
pm_Settings::set('cpuPercent', 200);
pm_Settings::set('tasks', 64);
save(['enabled' => true, 'runtime' => 'go', 'startCmd' => './bin/app']);
$page = get('app', ['site_id' => 42])['data'];
check($page['limitDefaults'] === ['memoryMb' => 1024, 'cpuPercent' => 200, 'tasks' => 64], 'limitDefaults are the server defaults');
// Under a plan with limits (subscription policies on) a default is capped like every value:
// limitDefaults is what the domain gets while it follows the default, as "limits" is.
pm_Settings::set('planPolicies', true);
pm_Settings::set('cpuPercent', 0);
$domain->limits = ['app_memory_mb' => 512, 'app_cpu_percent' => 150];
$capped = get('app', ['site_id' => 42])['data'];
check($capped['limitDefaults'] === ['memoryMb' => 512, 'cpuPercent' => 150, 'tasks' => 64] && $capped['limits'] === $capped['limitDefaults'],
    'A default above the plan\'s limit, or unlimited (0) under one, is the plan\'s limit');
pm_Settings::set('planPolicies', null);
pm_Settings::set('cpuPercent', 200);
$domain->limits = [];
check($page['limitOverrides'] === ['memoryMb' => false, 'cpuPercent' => false, 'tasks' => false] && stored_limits($domain) === null,
    'A domain without limits of its own overrides none');
$answer = save(['memoryMb' => 512, 'apply' => 'auto']);
check(stored_limits($domain) === ['memoryMb' => 512], 'Changing one limit stores that one only');
check($answer['limitOverrides'] === ['memoryMb' => true, 'cpuPercent' => false, 'tasks' => false] && $answer['limits']['memoryMb'] === 512
    && $answer['effect'] === 'restart', 'The save answers the overrides');
save(['cpuPercent' => '50', 'apply' => 'auto']);
check(stored_limits($domain) === ['memoryMb' => 512, 'cpuPercent' => 50], 'A second one joins it');
pm_Settings::set('tasks', 128);
check(get('app', ['site_id' => 42])['data']['limits']['tasks'] === 128, 'A limit without a value of its own follows a changed server default');
$answer = save(['memoryMb' => 'default', 'apply' => 'auto']);
check(stored_limits($domain) === ['cpuPercent' => 50] && $answer['limits']['memoryMb'] === 1024
    && $answer['limitOverrides'] === ['memoryMb' => false, 'cpuPercent' => true, 'tasks' => false], '"default" removes one override and leaves the other');
check($answer['changed'] === ['memoryMb'] && $answer['effect'] === 'restart', 'It is a change of that limit like any other');
// A domain from before A12 stores all three: "default" removes exactly one of them.
$domain->setSetting(Modules_Runway_App::LIMITS_KEY, json_encode(['memoryMb' => 256, 'cpuPercent' => 100, 'tasks' => 0]));
check(get('app', ['site_id' => 42])['data']['limitOverrides'] === ['memoryMb' => true, 'cpuPercent' => true, 'tasks' => true], 'All three stored: all three overridden');
save(['tasks' => 'default', 'apply' => 'auto']);
check(stored_limits($domain) === ['memoryMb' => 256, 'cpuPercent' => 100], '"default" removes one override and leaves the other two');
// The same value as the server default: nothing to apply, the override still goes.
save(['memoryMb' => 1024, 'apply' => 'auto']);
check(stored_limits($domain) === ['memoryMb' => 1024, 'cpuPercent' => 100], 'A number equal to the default is an override');
reset_calls();
$answer = save(['memoryMb' => 'default', 'apply' => 'auto']);
check($answer['effect'] === 'none' && $answer['changed'] === [] && pm_ApiCli::last('app-apply') === null && stored_limits($domain) === ['cpuPercent' => 100],
    'A "default" that changes no value calls no helper and is still stored');
save(['cpuPercent' => 'default', 'apply' => 'auto']);
check($domain->getSetting(Modules_Runway_App::LIMITS_KEY, '') === '', 'No override left: nothing stored');
check(array_keys(refused(save(['tasks' => 'Default']))) === ['tasks'] && array_keys(refused(save(['tasks' => 'none']))) === ['tasks']
    && array_keys(refused(save(['tasks' => ' default ']))) === ['tasks'] && array_keys(refused(save(['tasks' => "default\n"]))) === ['tasks'],
    'Only the exact word "default" (no spaces around it) or a number');
save(['memoryMb' => 300]);
check(stored_limits($domain) === ['memoryMb' => 300], 'A save without apply stores only what it overrides as well');
// Customers neither see nor change them.
pm_Session::$client = $customer;
$page = get('app', ['site_id' => 42])['data'];
check($page['limitDefaults'] === null && $page['limitOverrides'] === null, 'A customer gets neither the defaults nor the overrides');
$answer = save(['memoryMb' => 'default', 'healthPath' => '/c', 'apply' => 'auto']);
check($answer['limitOverrides'] === null && stored_limits($domain) === ['memoryMb' => 300], 'A customer\'s "default" is ignored like a number');
pm_Session::$client = $admin;

// ---------------------------------------------------------------------------------------------
// 5. A14: domain=<name>
// ---------------------------------------------------------------------------------------------
foreach (['app.example.test', 'APP.Example.Test', ' app.example.test. '] as $name) {
    $answer = get('app', ['domain' => $name]);
    check($answer['status'] === 'success' && $answer['data']['domain']['id'] === 42, 'domain=' . json_encode($name) . ' resolves the domain');
}
check(get('app/status', ['domain' => 'app.example.test'])['status'] === 'success', 'Sub-routes accept the name');
$answer = post('app/save', ['domain' => 'app.example.test', 'healthPath' => '/by-name', 'apply' => 'auto']);
check($answer['status'] === 'success' && $answer['data']['config']['healthPath'] === '/by-name', 'A save names the domain in its body');
check(get('app', ['site_id' => 42, 'domain' => 'foreign.example.test'])['data']['domain']['id'] === 42, 'site_id wins over domain');
reset_calls();
$answer = post('app/save', ['domain' => 'app.example.test', 'documentRoot' => 'httpdocs']);
check($answer['status'] === 'success' && $answer['data']['documentRootChanged'] === false && pm_ApiCli::last('app-apply') === null,
    'A body of the name and the document root takes the document-root-only path, like one of site_id');
$unknownId = get('app', ['site_id' => 999]);
foreach (['nope.example.test', 'bad name!', str_repeat('a', 260), '..', ''] as $name) {
    $answer = get('app', ['domain' => $name]);
    check($answer === $unknownId, 'An unknown or malformed name answers like an unknown id: ' . json_encode(substr($name, 0, 20)));
}
check(get('app', [])['code'] === 'not_found', 'Neither id nor name: not_found');
pm_Session::$client = $customer;
check(get('app', ['domain' => 'app.example.test'])['data']['domain']['id'] === 42, 'A customer reaches the own domain by name');
check(get('app', ['domain' => 'foreign.example.test']) === get('app', ['domain' => 'nope.example.test']),
    'A domain of another account answers like an unknown name');
$customer->permission = false;
check(get('app', ['domain' => 'app.example.test'])['code'] === 'access_denied', 'The own domain without the permission: access_denied, as by id');
$customer->permission = true;
pm_Session::$client = $admin;
check(get('app', ['domain' => 'foreign.example.test'])['data']['domain']['id'] === 77, 'The administrator reaches every domain by name');

echo "apiadditions.php: all checks passed\n";
