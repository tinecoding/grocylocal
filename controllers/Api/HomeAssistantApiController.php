<?php

namespace Grocy\Controllers\Api;

use Grocy\Controllers\Users\User;
use Grocy\Services\HomeAssistantService;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Message\ServerRequestInterface as Request;

class HomeAssistantApiController extends BaseApiController
{
	public function GetStatus(Request $request, Response $response, array $args)
	{
		User::CheckPermission($request, User::PERMISSION_ADMIN);

		return $this->Answer($response, fn() => HomeAssistantService::GetInstance()->GetStatus());
	}

	public function GetLists(Request $request, Response $response, array $args)
	{
		User::CheckPermission($request, User::PERMISSION_ADMIN);

		return $this->Answer($response, fn() => HomeAssistantService::GetInstance()->GetLists());
	}

	public function Connect(Request $request, Response $response, array $args)
	{
		User::CheckPermission($request, User::PERMISSION_ADMIN);

		$requestBody = $this->GetParsedAndFilteredRequestBody($request);
		return $this->Answer($response, fn() => HomeAssistantService::GetInstance()->Connect($requestBody['url'] ?? '', $requestBody['token'] ?? ''));
	}

	public function Disconnect(Request $request, Response $response, array $args)
	{
		User::CheckPermission($request, User::PERMISSION_ADMIN);

		return $this->Answer($response, fn() => HomeAssistantService::GetInstance()->Disconnect());
	}

	public function SaveSettings(Request $request, Response $response, array $args)
	{
		User::CheckPermission($request, User::PERMISSION_ADMIN);

		$requestBody = $this->GetParsedAndFilteredRequestBody($request);
		return $this->Answer($response, function () use ($requestBody)
		{
			$service = HomeAssistantService::GetInstance();
			$service->SaveSettings($requestBody['entity_id'] ?? null, intval($requestBody['list_id'] ?? 0), ($requestBody['enabled'] ?? false) === true);
			return $service->GetStatus();
		});
	}

	public function Sync(Request $request, Response $response, array $args)
	{
		User::CheckPermission($request, User::PERMISSION_ADMIN);

		return $this->Answer($response, function ()
		{
			$service = HomeAssistantService::GetInstance();
			$service->Sync();
			return $service->GetStatus();
		});
	}

	public function SetName(Request $request, Response $response, array $args)
	{
		User::CheckPermission($request, User::PERMISSION_SHOPPINGLIST_ITEMS_ADD);

		$requestBody = $this->GetParsedAndFilteredRequestBody($request);
		return $this->Answer($response, fn() => HomeAssistantService::GetInstance()->SetName($requestBody['name'] ?? '', empty($requestBody['product_id']) ? null : intval($requestBody['product_id'])));
	}

	private function Answer(Response $response, callable $action): Response
	{
		try
		{
			$data = $action();
			return $data === null ? $this->EmptyApiResponse($response) : $this->ApiResponse($response, $data);
		}
		catch (\Exception $ex)
		{
			return $this->GenericErrorResponse($response, $ex->getMessage());
		}
	}
}
