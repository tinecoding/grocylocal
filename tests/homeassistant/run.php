<?php

// Run with: php tests/homeassistant/run.php

use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Grocy\Services\DatabaseService;
use Grocy\Services\HomeAssistantClient;
use Grocy\Services\HomeAssistantService;

define('TEST_PATH', sys_get_temp_dir() . '/grocy-ha-' . bin2hex(random_bytes(6)));
define('GROCY_DATAPATH', TEST_PATH . '/data');
define('GROCY_HOMEASSISTANT_PATH', TEST_PATH . '/private');
define('GROCY_MODE', 'production');
define('GROCY_USER_ID', 1);
mkdir(GROCY_DATAPATH, 0700, true);
register_shutdown_function(function ()
{
	foreach ([...glob(TEST_PATH . '/*/*'), ...glob(TEST_PATH . '/*/.*')] as $file)
	{
		is_file($file) && unlink($file);
	}
	@rmdir(GROCY_DATAPATH);
	@rmdir(GROCY_HOMEASSISTANT_PATH);
	@rmdir(TEST_PATH);
});

require_once __DIR__ . '/../../packages/autoload.php';

$pdo = DatabaseService::GetInstance()->GetDbConnectionRaw();
$pdo->exec('CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, active INTEGER DEFAULT 1, qu_id_purchase INTEGER DEFAULT 2)');
$pdo->exec('CREATE TABLE shopping_lists (id INTEGER PRIMARY KEY, name TEXT)');
$pdo->exec('CREATE TABLE shopping_list (id INTEGER PRIMARY KEY, product_id INTEGER, note TEXT, amount DECIMAL DEFAULT 0, shopping_list_id INTEGER DEFAULT 1, done INTEGER DEFAULT 0, qu_id INTEGER, row_created_timestamp DATETIME DEFAULT \'2020-01-01 08:00:00\')');

class FakeHomeAssistant extends HomeAssistantClient
{
	public $Items = [];
	public $RemoveFails = false;
	public $Removed = [];
	public $RemoveAttempts = 0;

	public function __construct()
	{
	}

	public function GetLists(): array
	{
		return [['id' => 'todo.alexa', 'name' => 'Alexa'], ['id' => 'todo.other', 'name' => 'Other']];
	}

	public function GetOpenItems(string $entityId): array
	{
		return $this->Items;
	}

	public function RemoveItem(string $entityId, string $item): void
	{
		$this->RemoveAttempts++;
		if ($this->RemoveFails)
		{
			throw new \Exception('Home Assistant is not reachable');
		}
		$this->Removed[] = $item;
		$this->Items = array_values(array_filter($this->Items, fn($entry) => $entry['uid'] !== $item));
	}
}

function reset_all(array $products = [], array $list = []): array
{
	$pdo = DatabaseService::GetInstance()->GetDbConnectionRaw();
	$pdo->exec('DELETE FROM products; DELETE FROM shopping_lists; DELETE FROM shopping_list;');
	$pdo->exec("INSERT INTO shopping_lists VALUES (1, 'Liste'), (2, 'Zweite')");
	foreach ($products as $id => $name)
	{
		$pdo->prepare('INSERT INTO products (id, name) VALUES (?, ?)')->execute([$id, $name]);
	}
	foreach ($list as $row)
	{
		$pdo->prepare('INSERT INTO shopping_list (product_id, note, amount, done, shopping_list_id) VALUES (?, ?, ?, ?, ?)')->execute([$row[0], $row[1], $row[2], $row[3], $row[4] ?? 1]);
	}
	foreach ([...glob(GROCY_DATAPATH . '/*.json'), ...glob(GROCY_HOMEASSISTANT_PATH . '/*')] as $file)
	{
		unlink($file);
	}

	$fake = new FakeHomeAssistant();
	$service = new HomeAssistantService(fn() => $fake);
	$service->Connect('http://ha:8123', 'secret-token');
	$service->SaveSettings('todo.alexa', 1, true);
	return [$service, $fake];
}

function items(string ...$names): array
{
	return array_map(fn($name, $index) => ['uid' => 'u' . $index, 'summary' => $name], $names, array_keys($names));
}

function shopping_list(): array
{
	return DatabaseService::GetInstance()->GetDbConnectionRaw()->query('SELECT product_id, note, amount, done FROM shopping_list ORDER BY id')->fetchAll(\PDO::FETCH_NUM);
}

function same($expected, $actual, string $what = ''): void
{
	if ($expected !== $actual)
	{
		throw new \Exception(trim($what . ' expected ' . json_encode($expected, JSON_UNESCAPED_UNICODE) . ', got ' . json_encode($actual, JSON_UNESCAPED_UNICODE)));
	}
}

function fails(string $message, callable $action): void
{
	try
	{
		$action();
	}
	catch (\Exception $ex)
	{
		same($message, $ex->getMessage());
		return;
	}
	throw new \Exception("expected error: $message");
}

function client(array $responses, array &$requests = []): HomeAssistantClient
{
	$stack = HandlerStack::create(new MockHandler($responses));
	$stack->push(Middleware::history($requests));
	return new HomeAssistantClient('http://ha:8123', 'secret-token', $stack);
}

$tests = [
	'known names become products and leave Alexa' => function ()
	{
		[$service, $fake] = reset_all([7 => 'Milch', 8 => 'Milchschokolade']);
		$fake->Items = items(' milch ', 'Klebeband');
		$service->Sync();
		same([[7, null, 1, 0], [null, 'Klebeband', 1, 0]], shopping_list());
		same(['u0', 'u1'], $fake->Removed);
		same(null, $service->GetStatus()['last_error']);
	},
	'part of a name is never guessed' => function ()
	{
		[$service, $fake] = reset_all([8 => 'Milchschokolade', 9 => 'Butter Milsani']);
		$fake->Items = items('Milch', 'Butter');
		$service->Sync();
		same([[null, 'Milch', 1, 0], [null, 'Butter', 1, 0]], shopping_list());
	},
	'singular and plural belong together, also with umlauts' => function ()
	{
		[$service, $fake] = reset_all([1 => 'Tomate', 2 => 'Apfel', 3 => 'Nudeln', 4 => 'Ei', 5 => 'Nüsse']);
		$fake->Items = items('Tomaten', 'Äpfel', 'Nudel', 'Eier', 'Nuss');
		$service->Sync();
		same([1, 2, 3, 4, 5], array_column(shopping_list(), 0));
	},
	'an exact name wins, several similar ones stay text' => function ()
	{
		[$service, $fake] = reset_all([1 => 'Tomate', 2 => 'Tomaten', 3 => 'Birne', 4 => 'Birnen']);
		$fake->Items = items('Tomaten');
		$service->Sync();
		same([[2, null, 1, 0]], shopping_list());
		[$service, $fake] = reset_all([3 => 'Kart', 4 => 'Karten']);
		$fake->Items = items('Karte');
		$service->Sync();
		same([[null, 'Karte', 1, 0]], shopping_list());
	},
	'inactive products are not used' => function ()
	{
		[$service, $fake] = reset_all([1 => 'Milch']);
		DatabaseService::GetInstance()->GetDbConnectionRaw()->exec('UPDATE products SET active = 0');
		$service->SetName('Milch', null);
		$fake->Items = items('Milch');
		$service->Sync();
		same([[null, 'Milch', 1, 0]], shopping_list());
	},
	'remembered names are used and can be forgotten' => function ()
	{
		[$service, $fake] = reset_all([9 => 'Butter Milsani']);
		$service->SetName('Butter', 9);
		same([['name' => 'Butter', 'product_id' => 9]], $service->GetStatus()['names']);
		$fake->Items = items('butter');
		$service->Sync();
		same([[9, null, 1, 0]], shopping_list());
		$service->SetName('BUTTER', null);
		same([], $service->GetStatus()['names']);
		fails('Product does not exist or is inactive', fn() => $service->SetName('Butter', 99));
	},
	'open entries are not doubled, done ones are opened again' => function ()
	{
		[$service, $fake] = reset_all([1 => 'Milch', 2 => 'Brot'], [[1, 'die gute', 3, 0], [2, null, 4, 1], [null, 'Klebeband', 1, 0], [null, 'Kerzen', 1, 1], [null, 'Tee', 1, 0, 2]]);
		$fake->Items = items('Milch', 'Brot', 'klebeband', 'Kerzen', 'Tee', 'Tee');
		$service->Sync();
		same([[1, 'die gute', 3, 0], [2, null, 1, 0], [null, 'Klebeband', 1, 0], [null, 'Kerzen', 1, 0], [null, 'Tee', 1, 0], [null, 'Tee', 1, 0]], shopping_list());
		$dates = DatabaseService::GetInstance()->GetDbConnectionRaw()->query('SELECT note, row_created_timestamp FROM shopping_list WHERE id IN (3, 4) ORDER BY id')->fetchAll(\PDO::FETCH_NUM);
		same(['Klebeband', '2020-01-01 08:00:00'], $dates[0], 'open entries keep their date');
		same(date('Y-m-d'), substr($dates[1][1], 0, 10), 'reopened entries count as added today');
	},
	'an entry that could not be removed is not added again' => function ()
	{
		[$service, $fake] = reset_all([1 => 'Milch']);
		$fake->Items = items('Milch');
		$fake->RemoveFails = true;
		$service->Sync();
		same('Home Assistant is not reachable', $service->GetStatus()['last_error']);
		DatabaseService::GetInstance()->GetDbConnectionRaw()->exec('DELETE FROM shopping_list');
		$fake->RemoveFails = false;
		$service->Sync();
		same([], shopping_list());
		same(['u0'], $fake->Removed);
		same(null, $service->GetStatus()['last_error']);
		$fake->Items = [['uid' => 'new', 'summary' => 'Milch']];
		$service->Sync();
		same([[1, null, 1, 0]], shopping_list(), 'said again');
	},
	'a removed entry that Home Assistant still shows is not added again' => function ()
	{
		[$service, $fake] = reset_all([1 => 'Milch']);
		$fake->Items = items('Milch');
		$service->Sync();
		DatabaseService::GetInstance()->GetDbConnectionRaw()->exec('DELETE FROM shopping_list');
		$fake->Items = items('Milch');
		$service->Sync();
		same([], shopping_list());
	},
	'removing stops after three failures, but everything is on the list' => function ()
	{
		[$service, $fake] = reset_all();
		$fake->Items = items('a', 'b', 'c', 'd', 'e');
		$fake->RemoveFails = true;
		$service->Sync();
		same(3, $fake->RemoveAttempts);
		same(5, count(shopping_list()));
	},
	'nothing leaves Alexa when the shopping list is gone' => function ()
	{
		[$service, $fake] = reset_all();
		DatabaseService::GetInstance()->GetDbConnectionRaw()->exec('DELETE FROM shopping_lists');
		$fake->Items = items('Milch');
		$service->Sync();
		same(0, $fake->RemoveAttempts);
		same('Shopping list does not exist', $service->GetStatus()['last_error']);
	},
	'markup and empty names are harmless' => function ()
	{
		[$service, $fake] = reset_all();
		$fake->Items = items('<img src=x onerror=alert(1)>', '  ');
		$service->Sync();
		same([[null, 'img src=x onerror=alert(1)', 1, 0]], shopping_list());
		same(['u0'], $fake->Removed);
	},
	'nothing happens while switched off' => function ()
	{
		[$service, $fake] = reset_all();
		$fake->Items = items('Milch');
		$service->SaveSettings('todo.alexa', 1, false);
		same(false, $service->Sync());
		same([], shopping_list());
	},
	'the token stays secret and belongs to its address' => function ()
	{
		[$service] = reset_all();
		$status = $service->GetStatus();
		same(true, $status['connected']);
		same(false, str_contains(json_encode($status), 'secret-token'));
		same(false, str_contains(file_get_contents(GROCY_DATAPATH . '/homeassistant.json'), 'secret-token'));
		same('0700', substr(sprintf('%o', fileperms(GROCY_HOMEASSISTANT_PATH)), -4));
		same('0600', substr(sprintf('%o', fileperms(GROCY_HOMEASSISTANT_PATH . '/connection.json')), -4));
		fails('A new Home Assistant address needs a new token', fn() => $service->Connect('http://evil:8123', ''));
		$service->Connect('http://ha:8123/', '');
		same('http://ha:8123', $service->GetStatus()['url']);
		$service->Disconnect();
		same(false, file_exists(GROCY_HOMEASSISTANT_PATH . '/connection.json'));
		same(false, $service->GetStatus()['connected']);
		same(false, $service->GetStatus()['enabled']);
	},
	'addresses are cleaned up' => function ()
	{
		same('http://ha:8123', HomeAssistantService::CleanUrl(' ha:8123/lovelace/0 '));
		same('https://ha.example', HomeAssistantService::CleanUrl('https://user:pw@ha.example/?a=b'));
		foreach (['', 'ftp://ha', 'file:///etc/passwd', 'http://'] as $url)
		{
			fails('Home Assistant address is not valid', fn() => HomeAssistantService::CleanUrl($url));
		}
	},
	'only existing lists can be chosen' => function ()
	{
		[$service] = reset_all();
		fails('Shopping list does not exist', fn() => $service->SaveSettings('todo.alexa', 99, true));
		fails('Home Assistant list does not exist', fn() => $service->SaveSettings('light.kitchen', 1, true));
	},
	'the client asks Home Assistant the documented way' => function ()
	{
		$requests = [];
		$client = client([
			new Response(200, [], json_encode([
				['entity_id' => 'light.kitchen', 'state' => 'on', 'attributes' => []],
				['entity_id' => 'todo.alexa', 'state' => '2', 'attributes' => ['friendly_name' => 'Einkauf']]
			])),
			new Response(200, [], json_encode(['changed_states' => [], 'service_response' => ['todo.alexa' => ['items' => [
				['summary' => 'Milch', 'uid' => 'x', 'status' => 'needs_action'], ['summary' => 'Alt', 'uid' => 'y', 'status' => 'completed']
			]]]])),
			new Response(200, [], '[]')
		], $requests);
		same([['id' => 'todo.alexa', 'name' => 'Einkauf']], $client->GetLists());
		same([['uid' => 'x', 'summary' => 'Milch']], $client->GetOpenItems('todo.alexa'));
		$client->RemoveItem('todo.alexa', 'x');
		same('http://ha:8123/api/services/todo/get_items?return_response', (string)$requests[1]['request']->getUri());
		same('Bearer secret-token', $requests[1]['request']->getHeaderLine('Authorization'));
		same('{"entity_id":"todo.alexa","item":"x"}', (string)$requests[2]['request']->getBody());
	},
	'the client explains what is wrong' => function ()
	{
		fails('Home Assistant is not reachable', fn() => client([new ConnectException('no', new Request('GET', '/'))])->GetLists());
		fails('Home Assistant rejected the token', fn() => client([new Response(401)])->GetLists());
		fails('Home Assistant did not answer at this address', fn() => client([new Response(302, ['Location' => 'http://evil/'])])->GetLists());
		fails('Home Assistant did not answer at this address', fn() => client([new Response(200, [], '<html>')])->GetLists());
		fails('Home Assistant reported an error (500)', fn() => client([new Response(500)])->GetLists());
		fails('Home Assistant list does not exist', fn() => client([new Response(200, [], '{"service_response":{}}')])->GetOpenItems('todo.x'));
	}
];

$failed = 0;
foreach ($tests as $name => $test)
{
	try
	{
		$test();
		echo "ok   $name\n";
	}
	catch (\Throwable $ex)
	{
		$failed++;
		echo "FAIL $name: {$ex->getMessage()} ({$ex->getFile()}:{$ex->getLine()})\n";
	}
}
echo count($tests) - $failed . '/' . count($tests) . " passed\n";
exit($failed > 0 ? 1 : 0);
