<?php

// Takes over the Home Assistant to-do list into the shopping list, run it every minute as the user of the web server:
// GROCY_DATAPATH=/path/to/data php scripts/homeassistant-sync.php

if (PHP_SAPI !== 'cli')
{
	exit(1);
}

$datapath = getenv('GROCY_DATAPATH') ?: __DIR__ . '/../data';
if (!file_exists($datapath . '/config.php'))
{
	fwrite(STDERR, "No config.php in $datapath\n");
	exit(1);
}

define('GROCY_IS_EMBEDDED_INSTALL', false);
define('GROCY_DATAPATH', $datapath);
define('GROCY_USER_ID', 1);

require_once __DIR__ . '/../packages/autoload.php';
require_once GROCY_DATAPATH . '/config.php';
require_once __DIR__ . '/../config-dist.php';

$service = Grocy\Services\HomeAssistantService::GetInstance();
$before = $service->GetStatus()['last_error'];
$service->Sync();
$after = $service->GetStatus()['last_error'];

// Only changes, otherwise an unreachable Home Assistant fills the log every minute
if ($after !== $before)
{
	echo ($after ?? 'Home Assistant works again') . PHP_EOL;
}
