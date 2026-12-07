<?php
require __DIR__ . '/_common.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    wov_fail(405, 'Method not allowed');
}

$key = wov_config()['wolvesville_api_key'] ?? '';
if (!is_string($key) || $key === '') {
    wov_fail(503, 'Role catalog is temporarily unavailable.');
}

// File cache, like the Worker's in-memory cache: 5 minutes for a good catalog, 60 seconds after a failure.
$cacheFile = sys_get_temp_dir() . '/wov-roles-' . md5(__DIR__) . '.json';
$failFile = $cacheFile . '.fail';
$now = time();

function wov_send_catalog(string $json): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: public, max-age=300');
    header('X-Content-Type-Options: nosniff');
    echo $json;
    exit;
}

if (is_file($cacheFile) && $now - filemtime($cacheFile) < 300) {
    wov_send_catalog((string) file_get_contents($cacheFile));
}
if (is_file($failFile) && $now - filemtime($failFile) < 60) {
    wov_fail(502, 'Role catalog is temporarily unavailable.');
}

$response = wov_fetch('https://api.wolvesville.com/roles?locale=en', WOV_MAX_CATALOG_BYTES, [
    'Authorization: Bot ' . $key,
    'Accept: application/json',
    'Content-Type: application/json',
]);
$catalog = $response['ok'] && $response['status'] === 200 && $response['type'] === 'application/json'
    ? json_decode($response['body'], true)
    : null;

if (!is_array($catalog) || !isset($catalog['roles']) || !is_array($catalog['roles'])) {
    touch($failFile);
    wov_fail(502, 'Role catalog is temporarily unavailable.');
}

$roles = [];
foreach ($catalog['roles'] as $role) {
    if (!is_array($role)
        || !is_string($role['id'] ?? null)
        || !is_string($role['name'] ?? null)
        || !is_string($role['team'] ?? null)) {
        continue;
    }
    $image = wov_allowed_image_url($role['image']['url'] ?? null);
    if ($image === null) {
        continue;
    }
    $roles[] = [
        'id' => $role['id'],
        'name' => $role['name'],
        'team' => $role['team'],
        'eventId' => !empty($role['eventId']) ? $role['eventId'] : null,
        'src' => '/api/role-image?url=' . rawurlencode($image),
    ];
}

$mapping = $catalog['advancedRolesMapping'] ?? null;
$json = json_encode([
    'roles' => $roles,
    'advancedRolesMapping' => is_array($mapping) && $mapping ? $mapping : (object) [],
], JSON_UNESCAPED_SLASHES);

file_put_contents($cacheFile, $json);
if (is_file($failFile)) {
    unlink($failFile);
}
wov_send_catalog($json);
