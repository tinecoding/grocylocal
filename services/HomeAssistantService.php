<?php

namespace Grocy\Services;

// Takes over the entries of a Home Assistant to-do list (e. g. the one of Alexa) into the shopping list
class HomeAssistantService extends BaseService
{
	const MAX_REMOVE_FAILURES = 3;
	const PLURAL_ENDINGS = ['e', 'en', 'er', 'n', 's'];

	private $CreateClient;

	public function __construct(?callable $createClient = null)
	{
		parent::__construct();
		$this->CreateClient = $createClient ?? fn($url, $token) => new HomeAssistantClient($url, $token);
	}

	public function GetStatus(): array
	{
		$connection = $this->Read($this->ConnectionFile());
		$settings = $this->GetSettings();
		$state = $this->Read($this->StateFile());

		return [
			'connected' => !empty($connection['token']),
			'url' => $connection['url'] ?? null,
			'entity_id' => $settings['entity_id'],
			'list_id' => $settings['list_id'],
			'enabled' => $settings['enabled'] && !empty($connection['token']),
			'names' => array_values($settings['names']),
			'last_run' => $state['last_run'] ?? null,
			'last_error' => $state['last_error'] ?? null
		];
	}

	// Checks the connection before saving it and returns the lists of Home Assistant
	public function Connect(string $url, string $token): array
	{
		$url = self::CleanUrl($url);
		$token = trim($token);
		if ($token === '')
		{
			$saved = $this->Read($this->ConnectionFile());
			if (empty($saved['token']) || $saved['url'] !== $url)
			{
				throw new \Exception('A new Home Assistant address needs a new token');
			}
			$token = $saved['token'];
		}
		if (preg_match('/[^\x21-\x7e]/', $token))
		{
			throw new \Exception('Home Assistant rejected the token');
		}

		$lists = ($this->CreateClient)($url, $token)->GetLists();
		$this->Write($this->ConnectionFile(), ['url' => $url, 'token' => $token]);
		$this->UpdateSettings(function ($settings) use ($lists)
		{
			if (!in_array($settings['entity_id'], array_column($lists, 'id')))
			{
				$settings['entity_id'] = null;
				$settings['enabled'] = false;
			}
			return $settings;
		});

		return $lists;
	}

	public function GetLists(): array
	{
		return $this->GetClient()->GetLists();
	}

	public function SaveSettings(?string $entityId, int $listId, bool $enabled): void
	{
		if (!preg_match('/^todo\.[a-z0-9_]+$/', $entityId ?? ''))
		{
			throw new \Exception('Home Assistant list does not exist');
		}
		$this->CheckShoppingList($listId);

		$this->UpdateSettings(fn($settings) => ['entity_id' => $entityId, 'list_id' => $listId, 'enabled' => $enabled] + $settings);
	}

	public function Disconnect(): void
	{
		$this->UpdateSettings(fn($settings) => ['enabled' => false, 'entity_id' => null] + $settings);
		foreach ([$this->ConnectionFile(), $this->StateFile()] as $file)
		{
			if (file_exists($file))
			{
				unlink($file);
			}
		}
	}

	// Remembers which product is meant by a spoken name, without a product the name is forgotten
	public function SetName(string $name, ?int $productId): void
	{
		$name = self::CleanName($name);
		$key = self::Normalize($name);
		if ($productId !== null && $this->DB->products()->where('id = ? AND active = 1', $productId)->fetch() === null)
		{
			throw new \Exception('Product does not exist or is inactive');
		}

		$this->UpdateSettings(function ($settings) use ($key, $name, $productId)
		{
			unset($settings['names'][$key]);
			if ($productId !== null && $key !== '')
			{
				$settings['names'][$key] = ['name' => $name, 'product_id' => $productId];
			}
			return $settings;
		});
	}

	// Returns false when there was nothing to do because it is switched off or already running
	public function Sync(): bool
	{
		if (!$this->GetStatus()['enabled'])
		{
			return false;
		}

		$lock = fopen($this->PrivatePath() . '/sync.lock', 'c');
		if (!flock($lock, LOCK_EX | LOCK_NB))
		{
			return false;
		}

		$state = $this->Read($this->StateFile()) + ['taken' => []];
		try
		{
			$error = $this->TakeOver($state);
		}
		catch (\Exception $ex)
		{
			$error = $ex->getMessage();
		}

		// Switched off or disconnected in the meantime, so don't bring the state back
		if ($this->GetStatus()['connected'])
		{
			$this->Write($this->StateFile(), ['taken' => $state['taken'], 'last_run' => date('c'), 'last_error' => $error]);
		}
		flock($lock, LOCK_UN);
		return true;
	}

	public static function CleanUrl(string $url): string
	{
		$url = trim($url);
		$parts = parse_url(str_contains($url, '://') ? $url : 'http://' . $url);
		$scheme = strtolower($parts['scheme'] ?? '');
		if (empty($parts['host']) || !in_array($scheme, ['http', 'https']))
		{
			throw new \Exception('Home Assistant address is not valid');
		}

		return $scheme . '://' . strtolower($parts['host']) . (isset($parts['port']) ? ':' . $parts['port'] : '');
	}

	private function TakeOver(array &$state): ?string
	{
		$settings = $this->GetSettings();
		$client = $this->GetClient();
		$items = $client->GetOpenItems($settings['entity_id']);
		$this->CheckShoppingList($settings['list_id']);

		// Home Assistant may still show removed entries for a while, so only forget them once they are gone
		$state['taken'] = array_intersect_key($state['taken'], array_column($items, 'summary', 'uid'));

		$products = null;
		$takenItems = [];
		foreach ($items as $item)
		{
			$name = self::CleanName($item['summary']);
			if ($name === '')
			{
				continue;
			}

			if (($state['taken'][$item['uid']] ?? null) !== $item['summary'])
			{
				$products ??= $this->GetProducts();
				$this->AddToShoppingList($name, $this->FindProduct($name, $products, $settings['names']), $settings['list_id']);
				$state['taken'][$item['uid']] = $item['summary'];
				$this->Write($this->StateFile(), $state);
			}
			$takenItems[] = $item;
		}

		$error = null;
		$failures = 0;
		foreach ($takenItems as $item)
		{
			try
			{
				$client->RemoveItem($settings['entity_id'], $item['uid']);
			}
			catch (\Exception $ex)
			{
				$error = $ex->getMessage();
				if (++$failures >= self::MAX_REMOVE_FAILURES)
				{
					break;
				}
			}
		}

		return $error;
	}

	private function AddToShoppingList(string $name, ?int $productId, int $listId): void
	{
		$existing = null;
		foreach ($this->DB->shopping_list()->where('shopping_list_id', $listId) as $entry)
		{
			$isSame = $productId === null
				? empty($entry->product_id) && self::Normalize($entry->note ?? '') === self::Normalize($name)
				: (int)$entry->product_id === $productId;
			if ($isSame && ($existing === null || $existing->done == 1))
			{
				$existing = $entry;
			}
		}

		if ($existing === null)
		{
			$this->DB->shopping_list()->createRow([
				'product_id' => $productId,
				'note' => $productId === null ? $name : null,
				'amount' => 1,
				'shopping_list_id' => $listId
			] + ($productId === null ? [] : ['qu_id' => $this->DB->products($productId)->qu_id_purchase]))->save();
		}
		elseif ($existing->done == 1)
		{
			$existing->update(['done' => 0, 'amount' => 1, 'row_created_timestamp' => date('Y-m-d H:i:s')]);
		}
	}

	private function GetProducts(): array
	{
		$products = [];
		foreach ($this->DB->products()->where('active = 1') as $product)
		{
			$products[(int)$product->id] = self::Normalize($product->name);
		}

		return $products;
	}

	private function FindProduct(string $name, array $products, array $names): ?int
	{
		$search = self::Normalize($name);
		$remembered = $names[$search]['product_id'] ?? null;
		if ($remembered !== null && isset($products[$remembered]))
		{
			return $remembered;
		}

		$matches = array_keys($products, $search, true);
		if (count($matches) === 0)
		{
			$matches = array_keys(array_filter($products, fn($product) => self::IsPlural($search, $product) || self::IsPlural($product, $search)));
		}

		return count($matches) === 1 ? $matches[0] : null;
	}

	private static function IsPlural(string $singular, string $plural): bool
	{
		return mb_strlen($singular) > 1 && str_starts_with($plural, $singular) && in_array(substr($plural, strlen($singular)), self::PLURAL_ENDINGS, true);
	}

	// Notes are shown as HTML in the classic view
	private static function CleanName(string $name): string
	{
		return mb_substr(trim(preg_replace('/\s+/u', ' ', str_replace(['<', '>'], '', mb_scrub($name)))), 0, 200);
	}

	private static function Normalize(string $text): string
	{
		$text = \Normalizer::normalize(mb_strtolower(self::CleanName($text)), \Normalizer::FORM_D);
		return preg_replace('/\p{Mn}/u', '', $text);
	}

	private function CheckShoppingList(int $listId): void
	{
		if ($this->DB->shopping_lists()->where('id', $listId)->fetch() === null)
		{
			throw new \Exception('Shopping list does not exist');
		}
	}

	private function GetClient(): HomeAssistantClient
	{
		$connection = $this->Read($this->ConnectionFile());
		if (empty($connection['token']))
		{
			throw new \Exception('Home Assistant is not connected');
		}

		return ($this->CreateClient)($connection['url'], $connection['token']);
	}

	private function GetSettings(): array
	{
		return $this->Read($this->SettingsFile()) + ['entity_id' => null, 'list_id' => 1, 'enabled' => false, 'names' => []];
	}

	private function UpdateSettings(callable $change): void
	{
		$lock = fopen($this->PrivatePath() . '/settings.lock', 'c');
		flock($lock, LOCK_EX);
		$this->Write($this->SettingsFile(), $change($this->GetSettings()));
		flock($lock, LOCK_UN);
	}

	// Included in backups of the data folder, so never store the token here
	private function SettingsFile(): string
	{
		return GROCY_DATAPATH . '/homeassistant.json';
	}

	private function ConnectionFile(): string
	{
		return $this->PrivatePath() . '/connection.json';
	}

	private function StateFile(): string
	{
		return $this->PrivatePath() . '/state.json';
	}

	// Set HOMEASSISTANT_PATH in config.php to a folder outside of the data folder to keep the token out of backups
	private function PrivatePath(): string
	{
		$path = defined('GROCY_HOMEASSISTANT_PATH') ? GROCY_HOMEASSISTANT_PATH : GROCY_DATAPATH . '/homeassistant';
		if (!is_dir($path) && !@mkdir($path, 0700) && !is_dir($path))
		{
			throw new \Exception('Home Assistant settings could not be saved');
		}

		return $path;
	}

	private function Read(string $file): array
	{
		$data = file_exists($file) ? json_decode(file_get_contents($file), true) : null;
		return is_array($data) ? $data : [];
	}

	private function Write(string $file, array $data): void
	{
		// tempnam creates the file readable only for the owner
		$temp = @tempnam(dirname($file), 'tmp');
		if ($temp === false || dirname($temp) !== realpath(dirname($file)) || file_put_contents($temp, json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)) === false || !rename($temp, $file))
		{
			throw new \Exception('Home Assistant settings could not be saved');
		}
	}
}
