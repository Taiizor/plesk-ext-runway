<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.
// Pure fixtures: tests App, WebConfig, Settings and Access without a Plesk server.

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
class pm_Client
{
    public $admin = false;
    public $access = true;
    public $perms = [];
    public $corePerms = [];
    public function isAdmin() { return $this->admin; }
    public function hasAccessToDomain($id) { return $this->access; }
    public function hasPermission($perm, $domain = null) { return !empty($this->perms[$perm]); }
    public function hasCorePermission($perm) { return !empty($this->corePerms[$perm]); }
}
class pm_Session
{
    public static $client;
    public static function getClient()
    {
        if (!self::$client) {
            self::$client = new pm_Client();
        }
        return self::$client;
    }
}
class pm_Domain
{
    public $settings = [];
    public static $all = [];
    public function getId() { return 42; }
    public function getName() { return 'app.example.test'; }
    public function getDisplayName() { return 'app.example.test'; }
    public function getHomePath() { return '/srv/customer'; }
    public function getDocumentRoot() { return '/srv/customer/httpdocs'; }
    public function getSysUserLogin() { return 'customer'; }
    public function getSetting($key, $default = '') { return isset($this->settings[$key]) ? $this->settings[$key] : $default; }
    public function setSetting($key, $value) { $this->settings[$key] = $value; }
    public function getLimit($key) { return false; }
    public function hasPermission($perm, $domain = null) { return false; }
    public function hasHosting() { return true; }
    public function isActive() { return true; }
    public static function getAllDomains() { return self::$all; }
}
class pm_ApiCli
{
    public static function call($command, $args = []) { return ['code' => 0, 'stdout' => '', 'stderr' => '']; }
}
class pm_WebServer
{
    public function updateDomainConfiguration($domain) {}
}
class Modules_Runway_Exception extends Exception {}
class Modules_Runway_Runtime
{
    const TOOLCHAIN_NONE = 'none';
    public static function keys() { return ['go', 'rust', 'bun', 'java', 'dotnet', 'python', 'ruby', 'php', 'binary']; }
    public static function get($runtime) { return ['default_listen' => 'tcp']; }
    public static function toolchainKind($runtime) { return self::TOOLCHAIN_NONE; }
    public static function isValidVersion($runtime, $version) { return true; }
    public static function unixSupported($runtime, $version) { return true; }
}
class Modules_Runway_Log
{
    public static function info($message) {}
    public static function debug($message) {}
    public static function err($message) {}
}
class Modules_Runway_Helper
{
    public static $calls = [];
    public static function call($command, array $payload = [])
    {
        self::$calls[] = [$command, $payload];
        return ['ok' => true, 'exit_code' => 0, 'output' => 'ok', 'timed_out' => false, 'duration_seconds' => 0.1];
    }
}

$root = dirname(__DIR__, 2) . '/src/plib/library/';
foreach (['ValidationException.php', 'Settings.php', 'Access.php', 'Policies.php', 'WebConfig.php', 'App.php'] as $file) {
    require $root . $file;
}

function assert_true($cond, $msg)
{
    if (!$cond) {
        throw new RuntimeException($msg);
    }
}

// 1. Access control checks
pm_Session::getClient()->admin = false;
$denied = false;
try {
    Modules_Runway_Access::requireAdmin();
} catch (pm_Exception $e) {
    $denied = true;
}
assert_true($denied, 'requireAdmin must reject non-admin clients');
pm_Session::getClient()->admin = true;
Modules_Runway_Access::requireAdmin();

// Verify metricsAction in ApiController strictly guards with requireAdmin() and forwards summary_only
$apiSource = file_get_contents(dirname(__DIR__, 2) . '/src/plib/controllers/ApiController.php');
assert_true(
    preg_match('/public function metricsAction\(\)\s*\{(?:(?!\n    public function ).)*?Modules_Runway_Access::requireAdmin\(\);.*?summary_only/s', $apiSource) === 1,
    'ApiController::metricsAction must call requireAdmin() and forward summary_only'
);

// 2. App::parseEnv / formatEnv quote & backslash round-tripping
$envInput = [
    'PLAIN' => 'simple',
    'WITH_SPACES' => 'hello world',
    'WITH_QUOTES' => 'say "hi"',
    'WITH_BSLASH' => 'C:\\dir\\app',
    'BOTH' => 'a"b\\c',
    'TRAILING_SPACE' => 'abc ',
];
$formatted = Modules_Runway_App::formatEnv($envInput);
$errors = [];
$parsed = Modules_Runway_App::parseEnv($formatted, $errors);
assert_true($errors === [], 'formatEnv output must parse without errors: ' . implode('; ', $errors));
assert_true($parsed === $envInput, 'parseEnv must round-trip quotes and backslashes faithfully');

$errors = [];
$fromExport = Modules_Runway_App::parseEnv("# comment\nexport FOO='bar!'\nPORT=8080\n", $errors);
assert_true($fromExport === ['FOO' => 'bar!'], 'export single-quoted vars parse and reserved PORT is rejected');
assert_true(count($errors) === 1 && $errors[0] === 'errorEnvReserved', 'PORT must trigger reserved env error');

// 3. App proxyTimeout & proxyBuffering validation + compact storage + proxyTarget()
$domain = new pm_Domain();
$app = new Modules_Runway_App($domain);
assert_true($app->update(['enabled' => true, 'startCmd' => './app', 'proxyTimeout' => 120, 'proxyBuffering' => false], true) === [], 'Valid proxy settings must pass');
$app->save();
$stored = json_decode($domain->getSetting(Modules_Runway_App::SETTING_KEY), true);
assert_true($stored['proxyTimeout'] === 120 && $stored['proxyBuffering'] === false, 'Non-default proxy tuning must be stored');
$stored['port'] = 25001;
$domain->setSetting(Modules_Runway_App::SETTING_KEY, json_encode($stored));
$target = Modules_Runway_App::proxyTarget($domain);
assert_true(is_array($target) && $target['proxyTimeout'] === 120 && $target['proxyBuffering'] === false, 'proxyTarget must expose proxy tuning');

$nginx = Modules_Runway_WebConfig::nginx($target);
assert_true(strpos($nginx, 'proxy_read_timeout 120s;') !== false, 'nginx snippet must include proxy_read_timeout');
assert_true(strpos($nginx, 'proxy_send_timeout 120s;') !== false, 'nginx snippet must include proxy_send_timeout');
assert_true(strpos($nginx, 'proxy_buffering off;') !== false, 'nginx snippet must disable proxy_buffering');
assert_true(strpos($nginx, 'proxy_cache off;') !== false, 'nginx snippet must disable proxy_cache');

$apache = Modules_Runway_WebConfig::apache($target);
assert_true(strpos($apache, 'timeout=120') !== false, 'apache snippet must include timeout=120');
assert_true(strpos($apache, 'flushpackets=on') !== false, 'apache snippet must include flushpackets=on');

$badTimeout = $app->update(['proxyTimeout' => 5], true);
assert_true(isset($badTimeout['proxyTimeout']), 'proxyTimeout=5 (between 1..9) must fail validation');
assert_true($app->update(['proxyTimeout' => 0, 'proxyBuffering' => true], true) === [], 'Default proxy settings must pass');
$app->save();
$storedDefault = json_decode($domain->getSetting(Modules_Runway_App::SETTING_KEY), true);
assert_true(!isset($storedDefault['proxyTimeout']) && !isset($storedDefault['proxyBuffering']), 'Default proxy values must be omitted from compact storage');

// 4. Settings validation and opsDefaults
$settingsErrors = Modules_Runway_Settings::update(['portMin' => 30000, 'portMax' => 29000, 'updateAuto' => 'bad']);
assert_true(isset($settingsErrors['portMax']) && isset($settingsErrors['updateAuto']), 'Settings::update must validate port ranges and booleans');
$badOps = Modules_Runway_Settings::update([
    'opsDefaults' => [
        'notifications' => true,
        'notification_url' => 'http://127.0.0.1/hook',
        'history_limit' => 999,
    ],
]);
assert_true(isset($badOps['ops_notification_url']) && isset($badOps['ops_history_limit']), 'Settings opsDefaults must validate webhook URL and bounds');
assert_true(Modules_Runway_Settings::update([
    'portMin' => 26000,
    'portMax' => 27000,
    'updateAuto' => false,
    'opsDefaults' => [
        'history' => true,
        'history_limit' => 50,
        'notification_format' => 'slack',
        'notification_url' => 'https://hooks.slack.com/services/T0/B0/XYZ',
        'notification_events' => ['deploy_failed', 'app_stop'],
    ],
]) === [], 'Valid settings with opsDefaults must save');
assert_true(Modules_Runway_Settings::get('portMin') === 26000 && Modules_Runway_Settings::get('updateAuto') === false, 'Updated settings must persist');
$allSettings = Modules_Runway_Settings::all();
assert_true(
    $allSettings['opsDefaults']['history'] === true
    && $allSettings['opsDefaults']['history_limit'] === 50
    && $allSettings['opsDefaults']['notification_format'] === 'slack',
    'Settings::all must expose validated opsDefaults'
);

// 5. App::control() and App::runTask()
$app = new Modules_Runway_App($domain);
Modules_Runway_Helper::$calls = [];
$taskResult = $app->runTask('echo ok', 30, 'admin');
assert_true($taskResult['exit_code'] === 0 && end(Modules_Runway_Helper::$calls)[0] === 'app-task', 'runTask must invoke helper app-task');
$taskBadCmd = false;
try {
    $app->runTask("bad\ncmd", 30, 'admin');
} catch (Modules_Runway_ValidationException $e) {
    $taskBadCmd = isset($e->getErrors()['command']);
}
assert_true($taskBadCmd, 'runTask must reject multiline commands');
$taskBadTimeout = false;
try {
    $app->runTask('echo ok', 2, 'admin');
} catch (Modules_Runway_ValidationException $e) {
    $taskBadTimeout = isset($e->getErrors()['timeout']);
}
assert_true($taskBadTimeout, 'runTask must reject out-of-range timeouts');
$ctl = $app->control('restart', true);
assert_true($ctl['message'] === 'messageAction_restartPlain' && end(Modules_Runway_Helper::$calls)[1]['plain'] === true, 'control plain restart must forward plain flag');

// 6. Additional processes (workers): validation, storage, config() and the helper payload
$domain = new pm_Domain();
$app = new Modules_Runway_App($domain);
assert_true($app->config()['workers'] === [], 'A new application has no additional processes');
$valid = [
    ['name' => 'queue', 'command' => ' php artisan queue:work ', 'enabled' => true],
    ['name' => 'scheduler-2', 'command' => 'php artisan schedule:work', 'enabled' => 'false'],
    ['name' => 'tick', 'command' => 'while true; do echo tick; sleep 5; done'],
];
assert_true($app->update(['enabled' => true, 'startCmd' => './app', 'workers' => $valid], false) === [], 'Valid processes must pass (customers too)');
$config = $app->config();
assert_true($config['workers'] === [
    ['name' => 'queue', 'command' => 'php artisan queue:work', 'enabled' => true],
    ['name' => 'scheduler-2', 'command' => 'php artisan schedule:work', 'enabled' => false],
    ['name' => 'tick', 'command' => 'while true; do echo tick; sleep 5; done', 'enabled' => true],
], 'config() must return the trimmed processes with booleans');
assert_true($app->payload()['workers'] === $config['workers'], 'The helper payload must carry the processes as workers');
$app->save();
$stored = json_decode($domain->getSetting(Modules_Runway_App::SETTING_KEY), true);
assert_true(count($stored['workers']) === 3, 'Processes must be stored with the configuration');
$reloaded = new Modules_Runway_App($domain);
assert_true($reloaded->config()['workers'] === $config['workers'], 'Stored processes must load again');
$invalid = [
    'workers[0][name]' => [['name' => 'Queue', 'command' => 'x']],
    'workers[1][name]' => [['name' => 'a', 'command' => 'x'], ['name' => 'a', 'command' => 'y']],
    'workers[0][command]' => [['name' => 'a', 'command' => "x\ny"]],
];
foreach ($invalid as $field => $workers) {
    $errors = $app->update(['workers' => $workers], false);
    assert_true(isset($errors[$field]), "Invalid processes must report $field");
}
foreach ([['name' => '1a', 'command' => 'x'], ['name' => str_repeat('a', 31), 'command' => 'x'], ['name' => 'a_b', 'command' => 'x'],
             ['name' => "a\nb", 'command' => 'x'], ['name' => '', 'command' => 'x'], ['name' => 5, 'command' => 'x']] as $worker) {
    assert_true(isset($app->update(['workers' => [$worker]], false)['workers[0][name]']), 'Invalid process names must be refused');
}
foreach (['', '   ', str_repeat('x', 1001), "a\tb"] as $command) {
    assert_true(isset($app->update(['workers' => [['name' => 'a', 'command' => $command]]], false)['workers[0][command]']),
        'Empty, long or multi-line process commands must be refused');
}
assert_true(isset($app->update(['workers' => [['name' => 'a', 'command' => 'x', 'enabled' => 'maybe']]], false)['workers[0][enabled]']),
    'A non-boolean enabled flag must be refused');
$six = array_map(function ($i) { return ['name' => 'p' . $i, 'command' => 'x']; }, range(1, 6));
assert_true(isset($app->update(['workers' => $six], false)['workers']), 'At most five processes are allowed');
assert_true(isset($app->update(['workers' => 'queue'], false)['workers']), 'A non-list value must be refused');
assert_true(isset($app->update(['workers' => ['a' => ['name' => 'a', 'command' => 'x']]], false)['workers']), 'An object must be refused');
// The processes count toward the size of the stored configuration (Plesk's varchar(5000)).
$long = array_map(function ($i) { return ['name' => 'p' . $i, 'command' => str_repeat('x', 1000)]; }, range(1, 5));
$tooLarge = $app->update(['workers' => $long], false);
assert_true(isset($tooLarge['workers']) && $tooLarge['workers'][0] === 'errorConfigTooLarge', 'Long processes must report errorConfigTooLarge on workers');
assert_true($app->config()['workers'] === $config['workers'], 'A refused update must keep the stored processes');
assert_true($app->update(['workers' => []], false) === [], 'Removing every process must pass');
$app->save();
$stored = json_decode($domain->getSetting(Modules_Runway_App::SETTING_KEY), true);
assert_true(!array_key_exists('workers', $stored), 'An application without processes stores no workers key');
assert_true($app->payload()['workers'] === [], 'The payload of an application without processes sends an empty list');

echo "PHP core contracts passed.\n";
