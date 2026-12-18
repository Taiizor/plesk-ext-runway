<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Adds a permission to service plans / subscriptions so the administrator can
 * decide which customers may run applications with Runway.
 */
class Modules_Runway_Permissions extends pm_Hook_Permissions
{
    public function getPermissions()
    {
        $permissions = [
            Modules_Runway_Access::PERMISSION => [
                'default' => false,
                'place' => self::PLACE_MAIN,
                'name' => pm_Locale::lmsg('permissionName'),
                'description' => pm_Locale::lmsg('permissionDescription'),
            ],
        ];
        // One permission per runtime of the helper (the keys it last reported: this hook runs on
        // almost every page of the panel and never starts the helper itself).
        foreach (Modules_Runway_Policies::runtimes(false) as $runtime) {
            $permissions['runtime_' . $runtime] = ['default' => true, 'place' => self::PLACE_ADDITIONAL,
                'name' => Modules_Runway_Text::lmsg('permissionRuntime', ['runtime' => $runtime]),
                'description' => pm_Locale::lmsg('permissionRuntimeDescription')];
        }
        return $permissions;
    }
}
