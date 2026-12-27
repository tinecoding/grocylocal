<?php

namespace Grocy\Controllers;

use Grocy\Controllers\Users\User;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Message\ServerRequestInterface as Request;

class AppController extends BaseController
{
	public function App(Request $request, Response $response, array $args)
	{
		return $this->RenderPage($response, 'app', $this->GetTouchFiles() + [
			'isAdmin' => User::HasPermissions(User::PERMISSION_ADMIN),
			'canEditProducts' => User::HasPermissions(User::PERMISSION_MASTER_DATA_EDIT)
		]);
	}

	// Browsers keep the frontend files for a while, so their addresses must change with every update
	private function GetTouchFiles(): array
	{
		$root = __DIR__ . '/../public/touch';
		$hashes = [];
		foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root, \FilesystemIterator::SKIP_DOTS)) as $file)
		{
			if (in_array($file->getExtension(), ['js', 'css']))
			{
				$path = '/touch' . str_replace('\\', '/', substr($file->getPathname(), strlen($root)));
				$hashes[$path] = md5_file($file->getPathname());
			}
		}

		ksort($hashes);
		return [
			'touchVersion' => substr(md5(json_encode($hashes)), 0, 12),
			'touchScripts' => array_values(array_filter(array_keys($hashes), fn($path) => str_ends_with($path, '.js')))
		];
	}
}
