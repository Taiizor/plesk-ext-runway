<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Access control helpers.
 */
class Modules_Runway_Access
{
    /** Permission name declared by the Permissions hook (service plan / subscription level). */
    const PERMISSION = 'manage_runway_apps';

    /**
     * Plesk's own permission "Hosting settings management" of a subscription: the document root is
     * one of the hosting settings (docs/DESIGN.md section 6). pm_Client::hasPermission() only knows
     * the permissions of the extension; Plesk's own ones are checked with hasCorePermission().
     */
    const HOSTING_PERMISSION = 'manage_phosting';

    /**
     * @return bool
     */
    public static function isAdmin()
    {
        return pm_Session::getClient()->isAdmin();
    }

    /**
     * @throws pm_Exception
     */
    public static function requireAdmin()
    {
        if (!self::isAdmin()) {
            throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorAccessDenied'), 'access_denied');
        }
    }

    /**
     * Whether the current user may manage the application of the given domain.
     *
     * @param pm_Domain $domain
     * @return bool
     */
    public static function canManage(pm_Domain $domain)
    {
        $client = pm_Session::getClient();
        if ($client->isAdmin()) {
            return true;
        }
        if (!$client->hasAccessToDomain($domain->getId())) {
            return false;
        }
        try {
            return (bool)$client->hasPermission(self::PERMISSION, $domain);
        } catch (Exception $e) {
            Modules_Runway_Log::debug('Permission check failed: ' . $e->getMessage());
            return false;
        }
    }

    /**
     * Whether the current user may change the document root of the domain through Runway:
     * administrators always; customers and resellers (who go through the same checks as for
     * canManage()) only with Runway's permission and Plesk's own permission to manage the hosting
     * settings of that domain, so that Runway, which changes the setting with administrator rights
     * (pm_ApiCli), never lets anybody do what Plesk would not let them do. Plesk versions without
     * pm_Client::hasCorePermission() leave the document root to administrators.
     *
     * @param pm_Domain $domain
     * @return bool
     */
    public static function canChangeDocumentRoot(pm_Domain $domain)
    {
        $client = pm_Session::getClient();
        if ($client->isAdmin()) {
            return true;
        }
        if (!self::canManage($domain) || !method_exists($client, 'hasCorePermission')) {
            return false;
        }
        try {
            return (bool)$client->hasCorePermission(self::HOSTING_PERMISSION, $domain);
        } catch (Exception $e) {
            Modules_Runway_Log::debug('Hosting permission check failed: ' . $e->getMessage());
            return false;
        }
    }

    /**
     * The domain with this id, as far as the current user may know of it. An unknown id and, for
     * everybody but the administrator, a domain of another account get the same refusal (code
     * not_found, the same sentence): the answers must not tell which ids exist on the server, and
     * no name of such a domain may leave this method.
     *
     * @param int $id
     * @return pm_Domain
     * @throws Modules_Runway_Exception With the code not_found
     */
    public static function visibleDomain($id)
    {
        try {
            $domain = pm_Domain::getByDomainId((int)$id);
            $client = pm_Session::getClient();
            if ($client->isAdmin() || $client->hasAccessToDomain($domain->getId())) {
                return $domain;
            }
        } catch (Exception $e) {
            // Plesk's own sentence ("Can not find domain by id N") is English: the panel words it.
        }
        throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorNoDomain'), 'not_found');
    }

    /**
     * The domain with this name (API addition A14: links from runbooks, monitoring alerts and logs
     * name a domain, not its id), as far as the current user may know of it: an unknown name, a
     * malformed one and, for everybody but the administrator, a domain of another account get the
     * refusal of an unknown id (visibleDomain()). The name is compared without case and without a
     * trailing dot; an internationalized name is tried in its ASCII form as well.
     *
     * @param string $name
     * @return pm_Domain
     * @throws Modules_Runway_Exception With the code not_found
     */
    public static function visibleDomainByName($name)
    {
        $name = is_string($name) ? rtrim(trim($name), '.') : '';
        $name = function_exists('mb_strtolower') ? mb_strtolower($name, 'UTF-8') : strtolower($name);
        if ($name !== '' && strlen($name) <= 253 && preg_match('/^[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)*$/uD', $name)) {
            $candidates = [$name];
            if (preg_match('/[^\x00-\x7f]/', $name) && function_exists('idn_to_ascii')) {
                $ascii = defined('INTL_IDNA_VARIANT_UTS46') ? idn_to_ascii($name, 0, INTL_IDNA_VARIANT_UTS46) : idn_to_ascii($name);
                if (is_string($ascii) && $ascii !== '') {
                    $candidates[] = $ascii;
                }
            }
            foreach ($candidates as $candidate) {
                try {
                    $domain = pm_Domain::getByName($candidate);
                } catch (Exception $e) {
                    continue;
                }
                return self::visibleDomain($domain->getId());
            }
        }
        throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorNoDomain'), 'not_found');
    }

    /**
     * Resolves the domain of a request and enforces access. The id is taken from the JSON
     * body (site_id) when given, otherwise from the query string (site_id, id, dom_id); without
     * an id, the domain's name (domain, body or query string; visibleDomainByName()).
     *
     * The refusals carry a code for the client (docs/DESIGN.md section 6): not_found for an
     * unknown domain and for one of another account (visibleDomain()), access_denied for a domain
     * of the user's own account that the user may not manage (no permission).
     *
     * @param Zend_Controller_Request_Abstract $request
     * @param array $body Decoded JSON body of a POST request
     * @return pm_Domain
     * @throws pm_Exception
     */
    public static function domainFromRequest($request, array $body = [])
    {
        $id = 0;
        $candidates = [isset($body['site_id']) && is_scalar($body['site_id']) ? $body['site_id'] : null];
        // contextParams: site_id = the domain, dom_id = its subscription (main domain).
        foreach (['site_id', 'id', 'dom_id'] as $param) {
            $candidates[] = $request->getParam($param);
        }
        foreach ($candidates as $value) {
            if ($value !== null && ctype_digit((string)$value) && (int)$value > 0) {
                $id = (int)$value;
                break;
            }
        }
        if ($id > 0) {
            $domain = self::visibleDomain($id);
        } else {
            $name = isset($body['domain']) && is_string($body['domain']) ? $body['domain'] : $request->getParam('domain');
            if (!is_string($name) || trim($name) === '') {
                throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorNoDomain'), 'not_found');
            }
            $domain = self::visibleDomainByName($name);
        }
        if (!self::canManage($domain)) {
            throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorAccessDenied'), 'access_denied');
        }
        if (!$domain->hasHosting()) {
            throw new pm_Exception(pm_Locale::lmsg('errorNoHosting'));
        }
        return $domain;
    }
}
