<?php

namespace Grocy\Services;

use GuzzleHttp\Client;
use GuzzleHttp\Exception\GuzzleException;

class HomeAssistantClient
{
	private $Http;

	public function __construct(string $url, string $token, ?callable $handler = null)
	{
		$options = [
			'base_uri' => $url,
			'headers' => ['Authorization' => 'Bearer ' . $token, 'Accept' => 'application/json'],
			'connect_timeout' => 5,
			'timeout' => 15,
			'http_errors' => false,
			// The token must not travel to another address
			'allow_redirects' => false
		];
		if ($handler !== null)
		{
			$options['handler'] = $handler;
		}

		$this->Http = new Client($options);
	}

	public function GetLists(): array
	{
		$lists = [];
		foreach ($this->Request('GET', '/api/states') as $state)
		{
			$id = $state['entity_id'] ?? '';
			if (str_starts_with($id, 'todo.'))
			{
				$lists[] = ['id' => $id, 'name' => $state['attributes']['friendly_name'] ?? $id];
			}
		}

		return $lists;
	}

	public function GetOpenItems(string $entityId): array
	{
		$data = $this->Request('POST', '/api/services/todo/get_items?return_response', ['entity_id' => $entityId, 'status' => 'needs_action']);
		$items = $data['service_response'][$entityId]['items'] ?? null;
		if (!is_array($items))
		{
			throw new \Exception('Home Assistant list does not exist');
		}

		$open = [];
		foreach ($items as $item)
		{
			if (($item['status'] ?? 'needs_action') === 'needs_action')
			{
				$summary = (string)($item['summary'] ?? '');
				$open[] = ['uid' => (string)($item['uid'] ?? $summary), 'summary' => $summary];
			}
		}

		return $open;
	}

	public function RemoveItem(string $entityId, string $item): void
	{
		$this->Request('POST', '/api/services/todo/remove_item', ['entity_id' => $entityId, 'item' => $item]);
	}

	private function Request(string $method, string $path, ?array $body = null): array
	{
		try
		{
			$response = $this->Http->request($method, $path, $body === null ? [] : ['json' => $body]);
		}
		catch (GuzzleException $ex)
		{
			throw new \Exception('Home Assistant is not reachable');
		}

		$status = $response->getStatusCode();
		if ($status === 401 || $status === 403)
		{
			throw new \Exception('Home Assistant rejected the token');
		}

		if ($status >= 400 && $status !== 404)
		{
			throw new \Exception("Home Assistant reported an error ($status)");
		}

		$data = json_decode((string)$response->getBody(), true);
		if ($status >= 300 || !is_array($data))
		{
			throw new \Exception('Home Assistant did not answer at this address');
		}

		return $data;
	}
}
