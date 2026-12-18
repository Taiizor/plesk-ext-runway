<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.
// Stops and removes every application service, the toolchains and all state.
// Application files in the subscriptions are NOT touched.

pm_Context::init('runway');

try {
    pm_Scheduler::getInstance()->removeAllTasks();
} catch (Exception $e) {
    echo 'Runway: warning: ' . $e->getMessage() . "\n";
}

$domains = [];
try {
    foreach (pm_Domain::getAllDomains() as $domain) {
        // Every configured domain (also disabled or suspended ones) loses its settings below.
        if ($domain->getSetting(Modules_Runway_App::SETTING_KEY, '') !== '') {
            $domains[] = $domain;
        }
    }
} catch (Exception $e) {
    echo 'Runway: warning: ' . $e->getMessage() . "\n";
}

try {
    $result = Modules_Runway_Helper::call('uninstall', ['keep_toolchains' => false]);
    // Applications that could not be removed cleanly, and leftover units that were deleted.
    foreach (isset($result['errors']) && is_array($result['errors']) ? $result['errors'] : [] as $error) {
        echo 'Runway: warning: ' . $error . "\n";
    }
} catch (Exception $e) {
    // Never block the uninstallation; report what could not be cleaned up.
    echo 'Runway: warning: cleanup failed: ' . $e->getMessage() . "\n";
}

// The interface preferences of every account (client settings, or the fallback extension settings).
try {
    Modules_Runway_Prefs::forgetAll();
} catch (Exception $e) {
    echo 'Runway: warning: ' . $e->getMessage() . "\n";
}

// Remove the proxy snippets: clear the setting first so the hook returns nothing.
foreach ($domains as $domain) {
    try {
        $domain->setSetting(Modules_Runway_App::SETTING_KEY, '');
        // What the panel remembered about the applied state goes with the application.
        $domain->setSetting(Modules_Runway_App::PENDING_KEY, '');
        $domain->setSetting(Modules_Runway_App::APPLIED_KEY, '');
        Modules_Runway_WebConfig::reconfigure($domain);
    } catch (Exception $e) {
        echo 'Runway: warning: ' . $domain->getName() . ': ' . $e->getMessage() . "\n";
    }
}

exit(0);
