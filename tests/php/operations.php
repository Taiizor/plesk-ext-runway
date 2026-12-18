<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.
// Pure fixtures: no Plesk installation, helper process or service is contacted.

class pm_Settings
{
    public static $values = [];
    public static function get($key, $default = null) { return array_key_exists($key, self::$values) ? self::$values[$key] : $default; }
    public static function set($key, $value) { self::$values[$key] = $value; }
}
class pm_Locale
{
    public static function lmsg($key, $params = []) { return $key; }
}
class pm_Exception extends Exception {}
class pm_Domain
{
    public $settings = [];
    public $limits = [];
    public $permissions = [];
    public static $all = [];
    public function getId() { return 17; }
    public function getName() { return 'api.test'; }
    public function getHomePath() { return '/srv/fixture'; }
    public function getDocumentRoot() { return '/srv/fixture/httpdocs'; }
    public function getSysUserLogin() { return 'fixture'; }
    public function getSetting($key, $default = '') { return isset($this->settings[$key]) ? $this->settings[$key] : $default; }
    public function setSetting($key, $value) { $this->settings[$key] = $value; }
    public function getLimit($key) { return array_key_exists($key, $this->limits) ? $this->limits[$key] : false; }
    public function hasPermission($key) { return !empty($this->permissions[$key]); }
    public function hasHosting() { return true; }
    public function isActive() { return true; }
    public static function getAllDomains() { return self::$all; }
}
abstract class pm_Hook_Limits { const PLACE_ADDITIONAL = 'additional'; }
abstract class pm_Hook_Permissions { const PLACE_MAIN = 'main'; const PLACE_ADDITIONAL = 'additional'; }
abstract class pm_Hook_Backup_Domain
{
    public function backup(pm_Domain $domain) { return []; }
    public function restore(pm_Domain $domain, $pleskVersion, $extVersion, $config, $contentDir) {}
}
class Modules_Runway_Runtime
{
    const TOOLCHAIN_NONE = 'none';
    /** @var string[] What the helper reports now (keys()) and what it reported last (knownKeys()) */
    public static $keys = ['go', 'rust', 'bun', 'java', 'dotnet', 'python', 'ruby', 'php', 'binary'];
    public static $known = [];
    public static function keys() { return self::$keys; }
    public static function knownKeys() { return self::$known; }
    public static function get($runtime) { return ['default_listen' => 'tcp']; }
    public static function toolchainKind($runtime) { return self::TOOLCHAIN_NONE; }
    public static function isValidVersion($runtime, $version) { return true; }
    public static function unixSupported($runtime, $version) { return true; }
}
class Modules_Runway_Access
{
    const PERMISSION = 'manage_runway_apps';
    public static $manage = true;
    public static function isAdmin() { return false; }
    public static function canManage($domain) { return self::$manage; }
}
class Modules_Runway_WebConfig
{
    public static function reconfigure($domain) {}
}
class Modules_Runway_Log
{
    public static function info($message) {}
    public static function debug($message) {}
    public static function warn($message) {}
    public static function err($message) {}
}
class Modules_Runway_Helper
{
    public static $calls = [];
    public static $backup = false;
    public static $apps = [];
    public static function call($command, array $payload = [])
    {
        self::$calls[] = [$command, $payload];
        if ($command === 'apps-list') {
            return ['apps' => self::$apps];
        }
        if ($command === 'app-apply') {
            return ['port' => 25001, 'switchable' => false];
        }
        if ($command === 'server-notifications') {
            $url = isset($payload['options']['notification_url']) ? $payload['options']['notification_url'] : '';
            if ($payload['action'] === 'save' && $url === 'https://rejected.test') {
                throw new Modules_Runway_Exception('Notification endpoints must use public addresses');
            }
            if ($payload['action'] === 'save' && isset($payload['options']['notification_secret'])
                    && $payload['options']['notification_secret'] === 'short') {
                throw new Modules_Runway_Exception('The notification signing secret must contain 16 to 256 characters');
            }
            return ['options' => ['notifications' => false, 'notification_secret' => ''], 'last' => null];
        }
        if ($command === 'schedules' && $payload['action'] === 'check') {
            return ['results' => array_map(function ($expression) {
                if ($expression === 'bogus') {
                    return ['ok' => false, 'code' => 'schedule_invalid'];
                }
                return $expression === '*:*:0/10' ? ['ok' => false, 'code' => 'schedule_too_frequent'] : ['ok' => true, 'next' => null];
            }, $payload['schedules'])];
        }
        if ($command === 'schedules') {
            return ['schedules' => isset($payload['schedules']) ? $payload['schedules'] : [], 'runs' => [], 'running' => [], 'next' => []];
        }
        if ($command === 'operations' && $payload['action'] === 'export') {
            return ['bundle' => ['schema' => 1, 'operations' => ['backup' => true]]];
        }
        if ($command === 'operations' && $payload['action'] === 'validate-import') {
            if ($payload['backup']['schema'] !== 1) {
                throw new Modules_Runway_Exception('Invalid bundle');
            }
            return ['valid' => true];
        }
        return ['options' => ['backup' => self::$backup], 'restored' => true];
    }
}

$root = dirname(__DIR__, 2) . '/src/plib/';
foreach (['library/Text.php', 'library/Exception.php', 'library/ValidationException.php',
             'library/Settings.php', 'library/Policies.php', 'library/App.php', 'library/Operations.php', 'library/Reconcile.php',
             'library/Schedules.php',
             'hooks/Limits.php', 'hooks/Permissions.php', 'hooks/Backup/Domain.php'] as $file) {
    require $root . $file;
}
function check($condition, $message)
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}
$domain = new pm_Domain();
pm_Domain::$all = [$domain];
$domain->limits = ['app_memory_mb' => 256, 'app_cpu_percent' => 50, 'app_tasks' => 128, 'app_count' => 0];
$raw = ['memoryMb' => 1024, 'cpuPercent' => 0, 'tasks' => 512];
check(Modules_Runway_Settings::get('planPolicies') === false, 'Plan policies must default off');
check(Modules_Runway_Policies::clamp($domain, $raw) === $raw, 'Disabled policies must not clamp');
check(Modules_Runway_Policies::allows($domain, 'binary'), 'Disabled policies must not deny runtimes');
Modules_Runway_Settings::set('planPolicies', true);
check(Modules_Runway_Policies::clamp($domain, $raw) === ['memoryMb' => 256, 'cpuPercent' => 50, 'tasks' => 128], 'Positive plan caps must apply');
$app = new Modules_Runway_App($domain);
check(isset($app->update(['runtime' => 'binary'], false)['runtime']), 'New forbidden runtime must fail');
$domain->permissions['runtime_binary'] = true;
check(isset($app->update(['runtime' => 'binary', 'enabled' => true], false)['enabled']), 'Zero application allowance must deny enabling');
$domain->limits['app_count'] = false;
check(!$app->update(['runtime' => 'binary', 'enabled' => true, 'memoryMb' => 1024, 'cpuPercent' => 0, 'tasks' => 512], true), 'Administrator configuration should validate');
$app->save();
check($app->limits() === ['memoryMb' => 256, 'cpuPercent' => 50, 'tasks' => 128], 'Effective limits must be clamped');
check(json_decode($domain->getSetting(Modules_Runway_App::LIMITS_KEY), true) === $raw, 'Requested admin limits must be preserved');
check($app->payload()['limits'] === ['memory_mb' => 256, 'cpu_percent' => 50, 'tasks' => 128], 'Helper must receive effective limits');
$app = new Modules_Runway_App($domain);
$domain->permissions['runtime_binary'] = false;
check(!$app->update(['buildCmd' => 'echo build'], false), 'Permission changes must preserve existing enabled apps');
check(isset($app->update(['runtime' => 'go'], false)['runtime']), 'Switching to a forbidden runtime must fail');
check(!$app->update(['enabled' => false], false), 'Disabling must always remain possible');
check(isset($app->update(['enabled' => true], false)['runtime']), 'Re-enabling must check runtime permission');

Modules_Runway_Settings::set('planPolicies', false);
$app = new Modules_Runway_App($domain);
$app->apply(false, false);
Modules_Runway_Settings::set('planPolicies', true);
Modules_Runway_Helper::$apps = [['domain_id' => 17, 'domain' => 'api.test', 'sysuser' => 'fixture',
    'enabled' => true, 'suspended' => false, 'active_state' => 'active', 'switchable' => false, 'port' => 25001,
    'limits' => ['memory_mb' => 1024, 'cpu_percent' => 0, 'tasks' => 512]]];
Modules_Runway_Helper::$calls = [];
$reconciled = Modules_Runway_Reconcile::run();
check(!$reconciled['errors'] && $reconciled['reapplied'] === [17], 'Reconcile must apply changed plan caps');
$applies = array_values(array_filter(Modules_Runway_Helper::$calls, function ($item) { return $item[0] === 'app-apply'; }));
check($applies[0][1]['restart'] && $applies[0][1]['limits']['memory_mb'] === 256, 'Changed policy caps must restart with effective limits');
Modules_Runway_Helper::$apps[0]['limits'] = $applies[0][1]['limits'];
Modules_Runway_Settings::set('planPolicies', false);
Modules_Runway_Helper::$calls = [];
$reconciled = Modules_Runway_Reconcile::run();
check(!$reconciled['errors'] && $reconciled['reapplied'] === [17], 'Disabling policy must restore earlier requested limits');
$applies = array_values(array_filter(Modules_Runway_Helper::$calls, function ($item) { return $item[0] === 'app-apply'; }));
check($applies[0][1]['limits']['memory_mb'] === 1024, 'Original admin limit must survive the round trip');
Modules_Runway_Helper::$apps = [];

$limits = (new Modules_Runway_Limits())->getLimits();
check(count($limits) === 4 && $limits['app_count']['default'] === false, 'Plesk limits must default unlimited');
$permissions = (new Modules_Runway_Permissions())->getPermissions();
check(count($permissions) === 10 && $permissions['runtime_dotnet']['default'] === true, 'Runtime permissions should preserve existing plan access');
// The runtime list of the plan permissions follows the helper (docs/UI-REDESIGN.md section 4.3): a
// runtime it adds later ("zig" does not exist) gets its permission, instead of being "not in your
// plan" for every customer. The hook reads the keys the helper reported last and never asks it;
// the nine built-in permissions stay declared whatever that list says.
Modules_Runway_Runtime::$known = ['go', 'zig'];
$permissions = (new Modules_Runway_Permissions())->getPermissions();
check(count($permissions) === 11 && $permissions['runtime_zig']['default'] === true
    && $permissions['runtime_zig']['name'] === 'permissionRuntime', 'A runtime the helper added must get its plan permission');
check(array_keys($permissions) === ['manage_runway_apps', 'runtime_go', 'runtime_zig', 'runtime_rust', 'runtime_bun', 'runtime_java',
    'runtime_dotnet', 'runtime_python', 'runtime_ruby', 'runtime_php', 'runtime_binary'], 'The helper\'s runtimes come first, the built-in ones follow');
Modules_Runway_Runtime::$known = [];
check(count((new Modules_Runway_Permissions())->getPermissions()) === 10, 'Without a reported list the built-in permissions remain');
Modules_Runway_Runtime::$keys[] = 'zig';
Modules_Runway_Settings::set('planPolicies', true);
check(Modules_Runway_Policies::runtimes() === ['go', 'rust', 'bun', 'java', 'dotnet', 'python', 'ruby', 'php', 'binary', 'zig'],
    'Policies must take its runtime list from the runtime metadata');
$domain->permissions = ['runtime_zig' => true, 'runtime_go' => true];
check(Modules_Runway_Policies::describe($domain)['allowedRuntimes'] === ['go', 'zig'], 'The plan policy must name an allowed runtime the helper added');
check(Modules_Runway_Policies::allows($domain, 'zig') && !Modules_Runway_Policies::allows($domain, 'rust'), 'allows() follows the permission of any runtime key');
$domain->permissions = ['runtime_binary' => false];
array_pop(Modules_Runway_Runtime::$keys);
$customerOps = Modules_Runway_Operations::call($app, ['action' => 'status']);
check(array_key_exists('serverDefaults', $customerOps) && $customerOps['serverDefaults'] === null, 'Customer operations status must hide admin serverDefaults');

Modules_Runway_Settings::set('planPolicies', false);
$app = new Modules_Runway_App($domain);
$bundle = ['schema' => 1, 'operations' => ['backup' => true, 'restore_start' => false], 'application' => $app->config()];
$bundle['application'] += ['env' => 'INJECTED=bad', 'documentRoot' => 'apps/api'];
$bundle['application']['port'] = 19999;
$bundle['application']['switchable'] = true;
Modules_Runway_Helper::$calls = [];
$result = Modules_Runway_Operations::restore($app, $bundle, false, true);
check($result['requiresStart'] === true && !$app->isEnabled(), 'Native recovery must default disabled/manual start');
$applies = array_values(array_filter(Modules_Runway_Helper::$calls, function ($item) { return $item[0] === 'app-apply'; }));
check(count($applies) === 2, 'Native restore must reconstruct and apply destination state');
$payload = $applies[0][1];
check($payload['domain_id'] === 17 && $payload['sysuser'] === 'fixture' && $payload['port'] === 0, 'Recovery must rebuild destination identity and ports');
check(!isset($payload['env']) && !$payload['start'], 'Recovery must not import environment through application settings or auto-start');
check($payload['document_root'] === 'httpdocs', 'Recovery must preserve the destination document root');
Modules_Runway_Helper::$calls = [];
$bundle['schema'] = 9;
try {
    Modules_Runway_Operations::restore(new Modules_Runway_App($domain), $bundle, false, true);
    throw new RuntimeException('Invalid recovery bundle accepted');
} catch (Modules_Runway_Exception $expected) {
    check(count(Modules_Runway_Helper::$calls) === 1, 'Invalid bundle must fail before applying settings');
}
// The size limit counts UTF-8 bytes, as the helper's export limit does: an export full of
// non-ASCII values (300 KB here, 900 KB with json_encode's \u escapes) restores.
$large = ['schema' => 1, 'operations' => ['backup' => true, 'restore_start' => false],
    'application' => (new Modules_Runway_App($domain))->config(), 'environment' => ['NOTE' => str_repeat("\u{015F}", 150000)]];
Modules_Runway_Helper::$calls = [];
Modules_Runway_Operations::restore(new Modules_Runway_App($domain), $large, false, true);
check(count(Modules_Runway_Helper::$calls) > 1, 'A large non-ASCII export within the helper limit must restore');
$large['environment']['NOTE'] = str_repeat('a', 520 * 1024);
Modules_Runway_Helper::$calls = [];
try {
    Modules_Runway_Operations::restore(new Modules_Runway_App($domain), $large, false, true);
    throw new RuntimeException('Oversized recovery bundle accepted');
} catch (Modules_Runway_Exception $expected) {
    check(!Modules_Runway_Helper::$calls, 'An oversized bundle must fail before the helper is called');
}

$hook = new Modules_Runway_Backup_Domain();
Modules_Runway_Helper::$calls = [];
$domain->setSetting('runwayRecoveryBackup', '0');
check($hook->backup($domain) === ['', [], [], []], 'Native backup must be opt-in');
check(!Modules_Runway_Helper::$calls, 'Disabled native backup must not depend on the helper');
Modules_Runway_Helper::$backup = true;
$domain->setSetting('runwayRecoveryBackup', '1');
$backup = $hook->backup($domain);
check(json_decode($backup[0], true)['application']['runtime'] === 'binary', 'Native backup must include application configuration');
check(array_slice($backup, 1) === [[], [], []], 'Native backup must not duplicate or claim shared content');
// Server-wide webhook: only known keys reach the helper, which validates before anything is saved.
Modules_Runway_Helper::$calls = [];
$errors = Modules_Runway_Settings::update(['buildTimeout' => 120, 'serverNotifications' => [
    'notifications' => true, 'notification_url' => 'https://example.com/hook', 'notification_secret' => 'abcdefghijklmnop',
    'injected' => 'x']]);
check(!$errors && Modules_Runway_Settings::get('buildTimeout') === 120, 'A valid server webhook must save with the settings');
check(Modules_Runway_Helper::$calls === [['server-notifications', ['action' => 'save', 'options' => [
    'notifications' => true, 'notification_url' => 'https://example.com/hook', 'notification_secret' => 'abcdefghijklmnop']]]],
    'Only server webhook fields may reach the helper');
$errors = Modules_Runway_Settings::update(['buildTimeout' => 600, 'serverNotifications' => ['notification_url' => 'https://rejected.test']]);
check(isset($errors['srv_notification_url']) && Modules_Runway_Settings::get('buildTimeout') === 120,
    'A rejected server webhook must leave every other setting unchanged');
check(array_keys(Modules_Runway_Settings::update(['serverNotifications' => ['notification_secret' => 'short']])) === ['srv_notification_secret'],
    'A rejected signing secret must be reported on its own field');
check(Modules_Runway_Settings::update(['serverNotifications' => 'bad']) === ['srv_notification_url' => ['errorInvalidValue']],
    'A malformed server webhook must be rejected');
Modules_Runway_Helper::$calls = [];
Modules_Runway_Settings::testServerNotification(['notification_url' => 'https://example.com/try', 'notifications' => true,
    'notification_events' => ['app_crashed']]);
check(Modules_Runway_Helper::$calls === [['server-notifications', ['action' => 'test', 'options' => [
    'notification_url' => 'https://example.com/try']]]], 'A webhook test must pass only delivery fields');
check(Modules_Runway_Settings::serverNotifications()['options']['notification_secret'] === '', 'Server webhook status must come from the helper');
check(!Modules_Runway_Settings::update(['opsDefaults' => ['notification_format' => 'teams', 'notification_events' => ['app_crashed', 'deploy_started']]]),
    'New payload formats and events must be valid server defaults');
check(Modules_Runway_Settings::opsDefaults()['notification_format'] === 'teams', 'Saved server default format must be kept');
check(isset(Modules_Runway_Settings::update(['opsDefaults' => ['notification_format' => 'smtp']])['ops_notification_format']),
    'Unknown payload formats must be rejected');
// Resource alerts: memory_high and cpu_high are application events; disk_low has no domain and is
// selectable for the server-wide webhook only.
check(!Modules_Runway_Settings::update(['opsDefaults' => ['notification_events' => ['memory_high', 'cpu_high']]]),
    'Resource alerts must be valid server defaults');
check(isset(Modules_Runway_Settings::update(['opsDefaults' => ['notification_events' => ['disk_low']]])['ops_notification_events']),
    'A server event must not be selectable in the per-domain template');
Modules_Runway_Helper::$calls = [];
check(!Modules_Runway_Settings::update(['serverNotifications' => ['notification_events' => ['disk_low', 'memory_high']]]),
    'disk_low must be selectable for the server-wide webhook');
check(Modules_Runway_Helper::$calls === [['server-notifications', ['action' => 'save', 'options' => [
    'notification_events' => ['disk_low', 'memory_high']]]]], 'Server webhook events must reach the helper');
Modules_Runway_Helper::$calls = [];
foreach ([['disk_full'], 'disk_low', ['first' => 'disk_low'], [['disk_low']]] as $events) {
    check(Modules_Runway_Settings::update(['serverNotifications' => ['notification_events' => $events]])
        === ['srv_notification_events' => ['errorInvalidValue']], 'Invalid server webhook events must be rejected');
}
check(!Modules_Runway_Helper::$calls, 'Invalid server webhook events must not reach the helper');
// Scheduled tasks: customers who may manage the application edit them; the panel validates every
// field before the helper (systemd-analyze) checks the expressions, and nothing is saved on an error.
$app = new Modules_Runway_App($domain);
$schedules = function (array $body, $write = true) use ($app) {
    return Modules_Runway_Schedules::call($app, $body, $write);
};
$rejects = function (array $body) use ($schedules) {
    try {
        $schedules($body);
    } catch (Modules_Runway_ValidationException $e) {
        return $e->getErrors();
    } catch (Modules_Runway_Exception $e) {
        return $e->getMessage();
    }
    throw new RuntimeException('Scheduled task request accepted: ' . json_encode($body));
};
$helperCommands = function () {
    return array_map(function ($call) { return $call[0] . ':' . $call[1]['action']; }, Modules_Runway_Helper::$calls);
};
$task = ['name' => ' Cleanup ', 'command' => ' php artisan cleanup ', 'schedule' => ' hourly ', 'timeout' => '900', 'enabled' => true];
Modules_Runway_Helper::$calls = [];
$status = $schedules([], false);
check($status['canEdit'] === true && Modules_Runway_Helper::$calls === [['schedules', ['domain_id' => 17, 'action' => 'status']]],
    'Scheduled task status must come from the helper with the edit permission');
Modules_Runway_Access::$manage = false;
Modules_Runway_Helper::$calls = [];
check($rejects(['action' => 'save', 'schedules' => [$task]]) === 'errorAccessDenied' && !Modules_Runway_Helper::$calls,
    'Users who may not manage the application must not edit its scheduled tasks');
check($schedules([], false)['canEdit'] === false, 'Status must report a read-only view');
Modules_Runway_Access::$manage = true;
Modules_Runway_Helper::$calls = [];
$errors = $rejects(['action' => 'save', 'schedules' => [
    ['name' => '', 'command' => "echo\nrm", 'schedule' => '%n', 'timeout' => 5, 'enabled' => 'yes'],
    ['name' => str_repeat('x', 61), 'command' => str_repeat('x', 1001), 'schedule' => '-h', 'timeout' => '21601'],
]]);
check(array_keys($errors) === ['tasks[0][name]', 'tasks[0][command]', 'tasks[0][schedule]', 'tasks[0][timeout]', 'tasks[0][enabled]',
    'tasks[1][name]', 'tasks[1][command]', 'tasks[1][schedule]', 'tasks[1][timeout]'], 'Every invalid task field must be reported');
check($errors['tasks[0][schedule]'] === ['errorScheduleExpression'] && $errors['tasks[0][command]'] === ['errorTaskCmd'],
    'Task field errors must use the panel wording');
check(!Modules_Runway_Helper::$calls, 'Invalid task fields must not reach the helper');
check($rejects(['action' => 'save', 'schedules' => array_fill(0, 11, $task)]) === ['tasks' => ['errorScheduleCount']],
    'More than ten tasks must be refused');
check($rejects(['action' => 'save', 'schedules' => ['a' => $task]]) === ['tasks' => ['errorInvalidValue']],
    'Tasks must be a list');
Modules_Runway_Helper::$calls = [];
$errors = $rejects(['action' => 'save', 'schedules' => [$task, ['schedule' => 'bogus'] + $task, ['schedule' => '*:*:0/10'] + $task]]);
check($errors === ['tasks[1][schedule]' => ['errorScheduleExpression'], 'tasks[2][schedule]' => ['errorScheduleInterval']],
    'Expressions systemd refuses must be reported on their task');
check($helperCommands() === ['schedules:check'], 'A refused expression must not save anything');
Modules_Runway_Helper::$calls = [];
$errors = $rejects(['action' => 'save', 'schedules' => [['name' => ''] + $task, ['schedule' => 'bogus'] + $task]]);
check($errors === ['tasks[0][name]' => ['errorScheduleName'], 'tasks[1][schedule]' => ['errorScheduleExpression']]
    && $helperCommands() === ['schedules:check'], 'Field and expression errors must be reported together');
Modules_Runway_Helper::$calls = [];
$saved = $schedules(['action' => 'save', 'schedules' => [['id' => 4] + $task, ['id' => '5', 'timeout' => ''] + $task]]);
check($helperCommands() === ['schedules:check', 'schedules:save'] && $saved['canEdit'] === true, 'A valid save must check, then save');
check(Modules_Runway_Helper::$calls[1][1]['schedules'] === [
    ['name' => 'Cleanup', 'command' => 'php artisan cleanup', 'schedule' => 'hourly', 'timeout' => 900, 'enabled' => true, 'id' => 4],
    ['name' => 'Cleanup', 'command' => 'php artisan cleanup', 'schedule' => 'hourly', 'timeout' => 600, 'enabled' => true],
], 'Saved tasks must be normalized and keep integer ids only');
Modules_Runway_Helper::$calls = [];
$schedules(['action' => 'run', 'index' => 1, 'id' => 4, 'command' => 'injected']);
check(Modules_Runway_Helper::$calls === [['schedules', ['domain_id' => 17, 'action' => 'run', 'index' => 1, 'id' => 4]]],
    'Run now must pass only the task position and id');
foreach ([['action' => 'run'], ['action' => 'output', 'index' => -1], ['action' => 'output', 'index' => 10], ['action' => 'drop']] as $body) {
    check(is_string($rejects($body)), 'Invalid scheduled task actions must be refused');
}
echo "PHP operation, recovery, plan-policy and scheduled task contracts passed.\n";
